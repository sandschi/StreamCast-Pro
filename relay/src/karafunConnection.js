'use strict';

const io = require('socket.io-client');

// How long to coalesce rapid queue/status events into a single write -
// KaraFun can emit 'queue' faster than the UI needs. See
// docs/karafun-relay-design.md §3.2.
const STATE_WRITE_DEBOUNCE_MS = 500;

// Retry policy. 'serverUnreacheable' is KaraFun telling us the party channel
// isn't open right now (e.g. the broadcaster's dashboard came up before they
// actually started KaraFun). A transport failure (connect_error, a dropped
// socket) is handled the same way. The first attempt happens immediately, so a
// party that is already open is picked up at once; after a failure we wait
// 5 s, 10 s, 20 s, 40 s, 60 s (+-20 % jitter) and try again. When that budget
// is used up the relay GIVES UP: no timers, no further requests to KaraFun,
// link_state = 'gave_up'. It only tries again when the broadcaster clicks
// "Reconnect" in the dashboard (karafun_commands action 'reconnect'), or when
// the connection is recreated (party ID changed, KaraFun re-enabled).
// The failure counter resets only on a real 'queue' / 'status' event - a bare
// 'connect' also happens right before KaraFun answers "unreachable".
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 40_000, 60_000];
const RETRY_JITTER = 0.2;

// failures = number of consecutive failed attempts so far (>= 1).
function retryDelayMs(failures, random = Math.random) {
    const base = RETRY_DELAYS_MS[Math.min(Math.max(failures, 1), RETRY_DELAYS_MS.length) - 1];
    const jitter = 1 + (random() * 2 - 1) * RETRY_JITTER;
    return Math.round(base * jitter);
}

// An attempt that never even reaches 'connect' (hung handshake) counts as a
// failure after this long, so the state machine can never sit in 'connecting'
// forever. Cleared as soon as the transport connects.
const ATTEMPT_TIMEOUT_MS = 20_000;

// A restarted KaraFun party doesn't reliably fire 'disconnect' or
// 'serverUnreacheable' on this socket - the transport can stay technically
// connected while the room session behind it is gone. Rather than guess at a
// staleness threshold from event silence - a healthy, idle party can
// legitimately go quiet for a long time with zero events - a connected
// socket is torn down and re-established on a fixed cadence. 60s: short
// enough to bound recovery well under what was observed live (stuck
// indefinitely, no self-recovery), long enough that the brief reconnect blip
// this causes stays rare over a multi-hour stream. Not applied while the
// relay is retrying or has given up: those states have their own timers.
const HARD_REFRESH_INTERVAL_MS = 60_000;

// Mirrors one KaraFun party's live queue/status into public.karafun_state
// (user_id=userId), replacing the direct client-side socket.io connections
// previously opened independently by useKaraFunData.js (dashboard) and
// overlay/[userId]/page.js (overlay). The connect/authenticate handshake and
// the queue/status transform logic below are ported as-is from
// useKaraFunData.js - not reinvented - since that shape was already verified
// live against KaraFun's real protocol (see issue #27, cited in
// docs/karafun-relay-design.md §0/§3.1).
//
// link_state (mirrored to karafun_state for the dashboard):
//   connecting  attempt in flight or waiting out a backoff
//   live        connected and receiving events
//   gave_up     retry budget used up; idle until requestReconnect()
//   idle        written on stop() only
class KaraFunConnection {
    constructor({ supabaseAdmin, userId, partyId, ioFactory = io }) {
        this.supabaseAdmin = supabaseAdmin;
        // Injectable so tests can drive the connection with a fake socket.
        this.io = ioFactory;
        this.userId = userId;
        this.partyId = partyId;
        this.socket = null;
        this.linkState = 'connecting';
        // Consecutive failed attempts since the last real event.
        this.failures = 0;
        // In-memory accumulator - all merge logic below runs synchronously
        // against this on each event, so only the actual write is debounced.
        // Keeps merge logic free of the read-modify-write race a "read
        // current row, merge, write" approach would have if two flushes ever
        // overlapped.
        this.state = { upcoming: [], currentSong: null, playState: null };
        this.writeTimer = null;
        this.dirty = false;
        this.retryTimer = null;
        this.attemptTimer = null;
        // Created once in start() and left running across internal
        // re-starts (a retry, or the refresh itself).
        this.refreshTimer = null;
        this.stopped = false;
        // Set when the link_state column turns out not to exist yet (schema
        // 0010 not applied) - writes then continue without it.
        this.noLinkStateColumn = false;
        // Tracks the transport-level connection only (fires on 'connect'),
        // not "has KaraFun confirmed this party is real" - a
        // 'serverUnreacheable' can still follow. Good enough for gating
        // command emits: the existing client hook's own emit() never waited
        // for anything stronger than this either (see useKaraFunData.js's
        // canControl comment).
        this.connected = false;
    }

    start() {
        // Created once and left running across internal re-starts (this
        // method runs again on every retry/refresh) - guarded so it's never
        // duplicated.
        if (!this.refreshTimer) {
            this.refreshTimer = setInterval(() => {
                // Only a connected, healthy-looking socket is refreshed. While
                // retrying (retryTimer / attempt in flight) or after giving up
                // nothing may knock on KaraFun from here.
                if (this.stopped || this.retryTimer || this.linkState === 'gave_up' || !this.connected) return;
                console.log(`[karafun:${this.userId}] periodic refresh reconnect`);
                if (this.socket) this.socket.disconnect();
                this.start();
            }, HARD_REFRESH_INTERVAL_MS);
        }

        // Unique login per connection - avoids duplicate-name rejection on
        // reconnects, same reasoning as the client-side hook.
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const loginName = `StreamCastRelay${suffix}`;

        // reconnection:false - socket.io's own retry loop (infinite, every
        // few seconds) is exactly what must not run; every retry decision is
        // made in _onFailure() below.
        const sock = this.io('https://www.karafun.com', {
            query: { remote: `kf${this.partyId}` },
            transports: ['polling', 'websocket'],
            forceNew: true,
            reconnection: false,
        });
        this.socket = sock;
        // Events from a socket we already replaced must never act on the new one.
        const current = () => sock === this.socket;

        // Publish link_state ('connecting' on a first start) right away.
        this._scheduleWrite();
        this._clearAttemptTimer();
        this.attemptTimer = setTimeout(() => {
            this.attemptTimer = null;
            if (current()) this._onFailure('no connection within the attempt timeout');
        }, ATTEMPT_TIMEOUT_MS);

        sock.on('connect', () => {
            if (!current()) return;
            this._clearAttemptTimer();
            this.connected = true;
            console.log(`[karafun:${this.userId}] connected to party ${this.partyId}, authenticating as ${loginName}`);
            sock.emit('authenticate', {
                login: loginName,
                channel: this.partyId,
                role: 'participant',
                app: 'karafun',
                socket_id: null,
            }, null);
            // Mirrored for the dashboard/overlay's own "KaraFun Live" vs.
            // "Unreachable" status (see StatusBar.js's karaFunStatus) - they
            // no longer hold a socket of their own to observe this from.
            this._scheduleWrite();
        });

        sock.on('connect_error', (err) => {
            if (!current()) return;
            console.error(`[karafun:${this.userId}] connect_error:`, err.message);
            this._onFailure(`connect_error: ${err.message}`);
        });

        sock.on('serverUnreacheable', () => {
            if (!current()) return;
            this._onFailure(`party unreachable: ${this.partyId}`);
        });

        sock.on('disconnect', (reason) => {
            if (!current()) return;
            this.connected = false;
            this._scheduleWrite();
            console.log(`[karafun:${this.userId}] disconnected: ${reason}`);
            // A disconnect we asked for ourselves is not a failure.
            if (reason !== 'io client disconnect') this._onFailure(`disconnected: ${reason}`);
        });

        // Real queue items have top-level: { title, artist, singer, songId, queueId, status }
        sock.on('queue', (items) => {
            if (!current()) return;
            this._markLive();
            const upcoming = (items || []).map((item) => ({
                title: item.title || 'Unknown',
                artist: item.artist || '',
                singer: item.singer || '',
                queueId: item.queueId,
            }));
            this.state.upcoming = upcoming;
            // The authoritative "is anything left to play at all" signal -
            // status's own 'idle' is ambiguous (also means "paused, still
            // loaded"), and a real party can send 'status' before OR after
            // this event on a Skip - checking the fresh queue length here
            // (rather than trusting whatever 'status' last said) is what
            // useKaraFunData.js's own comment identifies as the fix for
            // that race. Ported verbatim, not reinvented.
            if (upcoming.length === 0) this.state.currentSong = null;
            this._scheduleWrite();
        });

        sock.on('status', (status) => {
            if (!current()) return;
            this._markLive();
            const cur = status?.songPlaying || status?.current || null;
            if (cur) {
                this.state.currentSong = {
                    title: cur.title || cur.song?.title || 'Unknown',
                    artist: cur.artist || cur.song?.artist || '',
                    singer: cur.singer || cur.singerName || cur.options?.singer || '',
                };
                this.state.playState = status.state;
            } else {
                // 'idle' is ambiguous by itself (loaded-but-paused vs. queue
                // fully empty) - the 'queue' handler above is the
                // authoritative fix for that; this is just a secondary catch
                // for whichever event arrives first, same as the client hook.
                const queueEmpty = (this.state.upcoming?.length ?? 0) === 0;
                const nothingLoaded = status?.state === 'infoscreen' || status?.state === 'stop' || (status?.state === 'idle' && queueEmpty);
                if (nothingLoaded) this.state.currentSong = null;
                this.state.playState = status?.state;
            }
            this._scheduleWrite();
        });
    }

    _clearAttemptTimer() {
        if (this.attemptTimer) {
            clearTimeout(this.attemptTimer);
            this.attemptTimer = null;
        }
    }

    // A real queue/status event: KaraFun confirmed the party is there.
    _markLive() {
        this.failures = 0;
        this._clearAttemptTimer();
        if (this.linkState !== 'live') {
            this.linkState = 'live';
            this._scheduleWrite();
        }
    }

    // The one place that decides what happens after a failed attempt: wait and
    // retry while the budget lasts, give up afterwards. Safe to call several
    // times for the same failure (e.g. connect_error followed by disconnect).
    _onFailure(reason) {
        if (this.stopped || this.retryTimer || this.linkState === 'gave_up') return;
        this._clearAttemptTimer();
        this.failures += 1;
        this.connected = false;
        if (this.socket) this.socket.disconnect();

        if (this.failures > RETRY_DELAYS_MS.length) {
            this.linkState = 'gave_up';
            console.error(`[karafun:${this.userId}] ${reason} - giving up after ${this.failures} failed attempts, waiting for a manual reconnect`);
            this._scheduleWrite();
            return;
        }

        const delay = retryDelayMs(this.failures);
        this.linkState = 'connecting';
        console.error(`[karafun:${this.userId}] ${reason} (failed attempt ${this.failures}/${RETRY_DELAYS_MS.length + 1}), retrying in ${delay}ms`);
        this._scheduleWrite();
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (!this.stopped) this.start();
        }, delay);
    }

    // Manual "Reconnect" from the dashboard: forget the failure history and
    // start a fresh round of attempts right now.
    requestReconnect() {
        if (this.stopped) return false;
        console.log(`[karafun:${this.userId}] manual reconnect requested`);
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        this._clearAttemptTimer();
        this.failures = 0;
        this.linkState = 'connecting';
        this.connected = false;
        if (this.socket) this.socket.disconnect();
        this._scheduleWrite();
        this.start();
        return true;
    }

    isConnected() {
        return this.connected && !!this.socket;
    }

    // Used by CommandProcessor to actually execute an already-authorized
    // command (see relay/src/commandProcessor.js) - this class owns the one
    // socket a party's commands are allowed to go through.
    emit(event, payload) {
        if (!this.isConnected()) throw new Error('not connected to KaraFun');
        this.socket.emit(event, payload);
    }

    _scheduleWrite() {
        // stop() already does one best-effort final flush - without this
        // guard, socket.disconnect() inside stop() fires the 'disconnect'
        // handler (which calls _scheduleWrite() itself), arming a second
        // 500ms timer after teardown that can flush stale state once
        // another instance has already taken the party's lease.
        if (this.stopped) return;
        this.dirty = true;
        if (this.writeTimer) return;
        this.writeTimer = setTimeout(() => {
            this._flush().catch((err) => console.error(`[karafun:${this.userId}] flush failed`, err));
        }, STATE_WRITE_DEBOUNCE_MS);
    }

    async _flush() {
        this.writeTimer = null;
        if (!this.dirty) return;
        this.dirty = false;

        // Only ever touches these 4 columns - never active_singer_id, which
        // AutoSort owns and writes separately (see autoSort.js's own mirror
        // write). This fires far more often (every queue/status event) than
        // that write, so upsert only sending these columns (matching
        // Firestore's old merge:true) is what keeps AutoSort's field intact.
        // currentSong/upcoming are always assigned null/[] explicitly by the
        // handlers above rather than omitted, so this never leaves a stale
        // value behind for those two.
        const row = {
            user_id: this.userId,
            current_song: this.state.currentSong,
            upcoming: this.state.upcoming,
            play_state: this.state.playState,
            connected: this.connected,
        };
        if (!this.noLinkStateColumn) row.link_state = this.linkState;
        let { error } = await this.supabaseAdmin.from('karafun_state').upsert(row, { onConflict: 'user_id' });
        // Schema 0010 (link_state) not applied yet: keep mirroring everything
        // else instead of losing the whole write, and remember not to try again.
        if (error && !this.noLinkStateColumn && /link_state/.test(error.message || '')) {
            console.error(`[karafun:${this.userId}] link_state column missing - apply supabase/schema/0010_karafun_link_state.sql; writing without it`);
            this.noLinkStateColumn = true;
            delete row.link_state;
            ({ error } = await this.supabaseAdmin.from('karafun_state').upsert(row, { onConflict: 'user_id' }));
        }
        if (error) console.error(`[karafun:${this.userId}] state write failed:`, error.message);
    }

    // Awaited by PartyManager._stopParty before it releases this party's
    // lease - a fire-and-forget final flush here could still be in flight
    // when the lease frees up, letting a newly-started instance's own
    // (merged) writes get clobbered by this stale one landing after it.
    async stop() {
        this.stopped = true;
        this.connected = false;
        this.linkState = 'idle';
        this._clearAttemptTimer();
        if (this.writeTimer) {
            clearTimeout(this.writeTimer);
            this.writeTimer = null;
        }
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
            this.refreshTimer = null;
        }
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        // Best-effort final write so a torn-down party doesn't leave
        // connected:true mirrored forever - the debounced write above was
        // just cancelled, not flushed.
        this.dirty = true;
        await this._flush().catch((err) => console.error(`[karafun:${this.userId}] final flush failed`, err));
    }
}

module.exports = { KaraFunConnection, retryDelayMs, RETRY_DELAYS_MS };
