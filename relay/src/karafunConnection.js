'use strict';

const io = require('socket.io-client');

// How long to coalesce rapid queue/status events into a single write -
// KaraFun can emit 'queue' faster than the UI needs. See
// docs/karafun-relay-design.md §3.2.
const STATE_WRITE_DEBOUNCE_MS = 500;

// 'serverUnreacheable' is KaraFun telling us the party channel isn't open
// right now (e.g. the broadcaster's dashboard came up before they actually
// started KaraFun) - it's an application-level rejection, not a transport
// drop, so socket.io's own reconnection logic never fires for it. Without an
// explicit retry here the connection sits inert forever once this fires.
// PartyManager's presence-based idle close (IDLE_CLOSE_MS) is what bounds
// this if the party never comes up - not a retry limit here.
//
// The retry delay grows with every consecutive "unreachable" answer (5 s, 10 s,
// 20 s ... capped at 5 min, +-20 % jitter) so a party that simply isn't open
// doesn't get polled every few seconds. The counter only resets once a real
// 'queue' / 'status' event arrives - a bare 'connect' also happens right before
// KaraFun answers "unreachable", so it proves nothing.
const UNREACHABLE_RETRY_BASE_MS = 5_000;
const UNREACHABLE_RETRY_MAX_MS = 5 * 60_000;
const UNREACHABLE_JITTER = 0.2;

// failures = number of consecutive unreachable answers so far (>= 1).
function unreachableDelayMs(failures, random = Math.random) {
    const exp = Math.min(UNREACHABLE_RETRY_MAX_MS, UNREACHABLE_RETRY_BASE_MS * 2 ** Math.max(0, failures - 1));
    const jitter = 1 + (random() * 2 - 1) * UNREACHABLE_JITTER;
    return Math.min(UNREACHABLE_RETRY_MAX_MS, Math.round(exp * jitter));
}

// A restarted KaraFun party doesn't reliably fire 'disconnect' or
// 'serverUnreacheable' on this socket - the transport can stay technically
// connected while the room session behind it is gone, and even a real
// 'disconnect' has no app-level retry of its own (it depends entirely on
// socket.io-client's built-in reconnection, which can get stuck retrying a
// session that will never come back). Rather than guess at a staleness
// threshold from event silence - a healthy, idle party can legitimately go
// quiet for a long time with zero events - this unconditionally tears down
// and re-establishes the connection on a fixed cadence, regardless of
// believed connection state. 60s: short enough to bound recovery well under
// what was observed live (stuck indefinitely, no self-recovery), long
// enough that the brief reconnect blip this causes (any command emitted in
// that window fails, same as any other transient failure) stays rare over a
// multi-hour stream.
const HARD_REFRESH_INTERVAL_MS = 60_000;

// Mirrors one KaraFun party's live queue/status into public.karafun_state
// (user_id=userId), replacing the direct client-side socket.io connections
// previously opened independently by useKaraFunData.js (dashboard) and
// overlay/[userId]/page.js (overlay). The connect/authenticate handshake and
// the queue/status transform logic below are ported as-is from
// useKaraFunData.js - not reinvented - since that shape was already verified
// live against KaraFun's real protocol (see issue #27, cited in
// docs/karafun-relay-design.md §0/§3.1).
class KaraFunConnection {
    constructor({ supabaseAdmin, userId, partyId, ioFactory = io }) {
        this.supabaseAdmin = supabaseAdmin;
        // Injectable so tests can drive the connection with a fake socket.
        this.io = ioFactory;
        // Consecutive 'serverUnreacheable' answers since the last real event.
        this.unreachableCount = 0;
        this.userId = userId;
        this.partyId = partyId;
        this.socket = null;
        // In-memory accumulator - all merge logic below runs synchronously
        // against this on each event, so only the actual write is debounced.
        // Keeps merge logic free of the read-modify-write race a "read
        // current row, merge, write" approach would have if two flushes ever
        // overlapped.
        this.state = { upcoming: [], currentSong: null, playState: null };
        this.writeTimer = null;
        this.dirty = false;
        this.retryTimer = null;
        // Created once in start() and left running across internal
        // re-starts (a retry, or the refresh itself) - see start()'s own
        // comment for why this fires unconditionally rather than only when
        // this.connected is false.
        this.refreshTimer = null;
        this.stopped = false;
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
        // duplicated. See the HARD_REFRESH_INTERVAL_MS comment for why this
        // fires unconditionally rather than only when this.connected is
        // false: a plain 'disconnect' has no app-level retry of its own
        // (socket.io-client's built-in reconnection can get stuck retrying a
        // session that will never come back), so gating on this.connected
        // would leave exactly that failure mode - connected stuck false
        // forever - uncovered.
        if (!this.refreshTimer) {
            this.refreshTimer = setInterval(() => {
                // Not while waiting out an unreachable backoff, nor while a
                // retry attempt is still waiting for KaraFun's answer: the
                // backoff timer already owns reconnecting then.
                if (this.stopped || this.retryTimer) return;
                if (this.unreachableCount > 0 && !this.connected) return;
                console.log(`[karafun:${this.userId}] periodic refresh reconnect`);
                if (this.socket) this.socket.disconnect();
                this.start();
            }, HARD_REFRESH_INTERVAL_MS);
        }

        // Unique login per connection - avoids duplicate-name rejection on
        // reconnects, same reasoning as the client-side hook.
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const loginName = `StreamCastRelay${suffix}`;

        this.socket = this.io('https://www.karafun.com', {
            query: { remote: `kf${this.partyId}` },
            transports: ['polling', 'websocket'],
            forceNew: true,
            reconnection: true,
            reconnectionDelay: 3000,
            reconnectionAttempts: Infinity,
        });

        this.socket.on('connect', () => {
            this.connected = true;
            console.log(`[karafun:${this.userId}] connected to party ${this.partyId}, authenticating as ${loginName}`);
            this.socket.emit('authenticate', {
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

        this.socket.on('connect_error', (err) => {
            console.error(`[karafun:${this.userId}] connect_error:`, err.message);
        });

        this.socket.on('serverUnreacheable', () => {
            this.unreachableCount += 1;
            const delay = unreachableDelayMs(this.unreachableCount);
            console.error(`[karafun:${this.userId}] party unreachable: ${this.partyId} (attempt ${this.unreachableCount}), retrying in ${delay}ms`);
            this.connected = false;
            this._scheduleWrite();
            this.socket.disconnect();
            // Never two retry chains for one connection.
            if (this.retryTimer) clearTimeout(this.retryTimer);
            this.retryTimer = setTimeout(() => {
                this.retryTimer = null;
                if (!this.stopped) this.start();
            }, delay);
        });

        this.socket.on('disconnect', (reason) => {
            this.connected = false;
            this._scheduleWrite();
            console.log(`[karafun:${this.userId}] disconnected: ${reason}`);
        });

        // Real queue items have top-level: { title, artist, singer, songId, queueId, status }
        this.socket.on('queue', (items) => {
            this.unreachableCount = 0;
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

        this.socket.on('status', (status) => {
            this.unreachableCount = 0;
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
        const { error } = await this.supabaseAdmin.from('karafun_state').upsert({
            user_id: this.userId,
            current_song: this.state.currentSong,
            upcoming: this.state.upcoming,
            play_state: this.state.playState,
            connected: this.connected,
        }, { onConflict: 'user_id' });
        if (error) console.error(`[karafun:${this.userId}] state write failed:`, error.message);
    }

    // Awaited by PartyManager._stopParty before it releases this party's
    // lease - a fire-and-forget final flush here could still be in flight
    // when the lease frees up, letting a newly-started instance's own
    // (merged) writes get clobbered by this stale one landing after it.
    async stop() {
        this.stopped = true;
        this.connected = false;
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

module.exports = { KaraFunConnection, unreachableDelayMs };
