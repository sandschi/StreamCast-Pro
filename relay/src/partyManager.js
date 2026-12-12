'use strict';

const { getSupabaseAdmin } = require('./supabaseAdmin');
const { acquireLease } = require('./lease');
const { KaraFunConnection } = require('./karafunConnection');
const { CommandProcessor } = require('./commandProcessor');
const { AutoSort } = require('./autoSort');

const DISCOVERY_INTERVAL_MS = 30_000;
// Matches useKaraokeData.js's own ">90s since lastSeen = offline" threshold
// (dashboard/page.js's presence heartbeat writes every 30s) - reused here as
// a stand-in for "does someone currently have this broadcaster's dashboard
// or overlay open" until real command traffic (a later slice) gives a more
// direct signal.
const PRESENCE_STALE_MS = 90_000;
// How long to keep a healthy party's socket open with no presence detected
// before closing it - avoids holding a connection open for a broadcaster who
// isn't live, per docs/karafun-relay-design.md §4. Presence goes stale after
// PRESENCE_STALE_MS and the sweep runs every DISCOVERY_INTERVAL_MS, so a
// closed dashboard (or a logout) ends the connection after roughly 2-3
// minutes; the margin only bridges a missed heartbeat or two.
const IDLE_CLOSE_MS = 2 * 60_000;

// KaraFun is only wanted when the broadcaster has Karaoke mode ON (the master
// switch in Settings that shows the Karaoke/KaraFun tabs at all), the KaraFun
// connection switched on in the KaraFun tab, and a party ID saved.
function karafunWanted(settingsRow) {
    return !!(settingsRow?.karaoke_enabled && settingsRow?.karafun_enabled && settingsRow?.karafun_party_id);
}

// Decides whether a tracked connection whose broadcaster is no longer in the
// "active" set (fresh presence + KaraFun enabled + party ID) must be closed.
// `configured` is true/false when the settings were read successfully and
// null when that read failed - a failed read must never close a live party.
// Returns the reason, or null to keep the connection.
function closeReason({ configured, live, now, lastPresenceAt }) {
    if (configured === false) return 'Karaoke mode or KaraFun off, or no party ID';
    // Nothing worth keeping alive: the party isn't live (still retrying, or
    // already given up), so stop as soon as nobody is around any more.
    if (!live) return 'party not live and no presence';
    if (now - lastPresenceAt > IDLE_CLOSE_MS) return 'no presence';
    return null;
}

class PartyManager {
    constructor({ supabaseAdmin } = {}) {
        this.supabaseAdmin = supabaseAdmin || getSupabaseAdmin();
        // userId -> { conn: KaraFunConnection, lease, lastPresenceAt }
        this.connections = new Map();
        // userId -> in-flight _stopParty() promise. _stopParty removes its
        // entry from this.connections before it finishes tearing down (see
        // that method's own comment) - a concurrent discovery tick would
        // otherwise see no entry and start a replacement while the old
        // lease's connection is still closing. Each acquireLease() call opens
        // its own independent Postgres connection/advisory lock now (unlike
        // the old TTL-lease design, there's no shared instanceId-keyed row a
        // late release could delete out from under a fresh acquire), but
        // waiting for a teardown to fully finish before starting a
        // replacement is still worth doing to avoid two connections briefly
        // existing for the same user. Tracked here so _tick() can wait.
        this.stopping = new Map();
        this._discoveryTimer = null;
        this._ticking = false;
        // Set only while a tick is actually in flight - stop() awaits this
        // instead of racing an in-progress _tick() that could still call
        // _maybeStartParty (DB round trips can easily outlast shutdown) and
        // start a connection nothing ever gets around to stopping.
        this._tickPromise = null;
        // Early-sweep bookkeeping, see _subscribeToChanges().
        this._changesChannel = null;
        this._requestTimer = null;
        this._tickAgain = false;
        this._stopped = false;
        // channel owner uid -> when we last saw a presence event for it
        this._presenceSeen = new Map();
    }

    async start() {
        await this.tick();
        this._discoveryTimer = setInterval(() => {
            this.tick().catch((err) => console.error('[partyManager] discovery tick failed', err));
        }, DISCOVERY_INTERVAL_MS);
        this._subscribeToChanges();
    }

    // The 30 s sweep alone would make "KaraFun switched on", "party ID
    // changed" and "dashboard just opened" wait up to 30 s. These events only
    // *request* an early sweep (debounced, never run in parallel with one) -
    // all decisions stay in _tick(). Realtime is best-effort: if it drops, the
    // regular sweep still catches everything.
    _subscribeToChanges() {
        this._changesChannel = this.supabaseAdmin
            .channel('relay-discovery')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, (payload) => {
                const row = payload.new;
                // Tracked users (enabled/party ID may have changed or been
                // cleared) and users with KaraFun on; everyone else's
                // appearance edits are not our business.
                if (row && (this.connections.has(row.user_id) || (row.karaoke_enabled && row.karafun_enabled))) this.requestTick();
            })
            // Presence heartbeats arrive every 30 s per open dashboard. Only the
            // first one after a quiet spell (a dashboard was just opened) for a
            // channel we don't serve yet is worth an early sweep.
            .on('postgres_changes', { event: '*', schema: 'public', table: 'online' }, (payload) => {
                const row = payload.new;
                // Only the broadcaster's own dashboard counts (see
                // _findActiveBroadcasters), not mods or viewers of the channel.
                if (!row?.user_id || row.viewer_id !== row.user_id) return;
                const now = Date.now();
                const previous = this._presenceSeen.get(row.user_id) || 0;
                this._presenceSeen.set(row.user_id, now);
                if (now - previous > PRESENCE_STALE_MS && !this.connections.has(row.user_id)) this.requestTick();
            })
            .subscribe((status, err) => {
                if (err) console.error('[partyManager] discovery subscription error:', err.message);
            });
    }

    requestTick(delayMs = 750) {
        if (this._stopped) return;
        if (this._requestTimer) clearTimeout(this._requestTimer);
        this._requestTimer = setTimeout(() => {
            this._requestTimer = null;
            if (this._ticking) {
                this._tickAgain = true;
            } else {
                this.tick().catch((err) => console.error('[partyManager] requested tick failed', err));
            }
        }, delayMs);
    }

    async stop() {
        this._stopped = true;
        if (this._requestTimer) clearTimeout(this._requestTimer);
        if (this._changesChannel) {
            this.supabaseAdmin.removeChannel(this._changesChannel);
            this._changesChannel = null;
        }
        if (this._discoveryTimer) clearInterval(this._discoveryTimer);
        // clearInterval only stops *future* ticks - one already in flight
        // must be allowed to finish (and any party it started added to
        // this.connections) before the stop-all sweep below enumerates keys,
        // or a party it starts after this function returns would never get
        // its lease released.
        if (this._tickPromise) await this._tickPromise.catch(() => {});
        await Promise.all([
            ...[...this.connections.keys()].map((userId) => this._stopParty(userId)),
            // A teardown triggered from outside this sweep (the lease-
            // renewal-failure path) may already be in flight and no longer
            // have an entry in this.connections for the sweep above to
            // find - wait for it too, or a party it's still tearing down
            // could outlive this whole PartyManager's shutdown.
            ...[...this.stopping.values()].map((p) => p.catch(() => {})),
        ]);
    }

    async tick() {
        // A DB round trip inside a tick can outlast DISCOVERY_INTERVAL_MS -
        // setInterval doesn't wait for the previous call, so without this
        // guard two overlapping ticks can both see the same userId as
        // untracked and both call _maybeStartParty, leaking the first
        // KaraFunConnection/CommandProcessor (and its still-live socket)
        // when the second overwrites this.connections - reintroducing the
        // multi-consumer race this relay exists to close.
        if (this._ticking) return;
        this._ticking = true;
        this._tickPromise = this._tick().finally(() => {
            this._ticking = false;
            this._tickPromise = null;
            // An early sweep was requested while this one ran.
            if (this._tickAgain && !this._stopped) {
                this._tickAgain = false;
                this.requestTick(0);
            }
        });
        return this._tickPromise;
    }

    async _tick() {
        const activeBroadcasters = await this._findActiveBroadcasters();
        // null = the presence query itself failed; don't treat that as
        // "everybody left" and tear parties down on a transient DB error.
        if (!activeBroadcasters) return;
        const now = Date.now();

        for (const [userId, cfg] of activeBroadcasters) {
            const entry = this.connections.get(userId);
            if (!entry) {
                // A teardown triggered from outside _tick() (the lease-
                // renewal-failure path) can be mid-flight for this exact
                // user with no entry left to see - wait for it to fully
                // finish (including its releaseLease()) before starting a
                // replacement, or the replacement's own lease acquisition
                // can get clobbered by the original teardown's later
                // release. See the this.stopping field's own comment.
                const inFlight = this.stopping.get(userId);
                if (inFlight) await inFlight.catch(() => {});
                await this._maybeStartParty(userId);
                continue;
            }
            entry.lastPresenceAt = now;
            // A broadcaster can change Party ID while already live (see
            // useKaraFunData.js's handleSavePartyId) - discovery alone
            // wouldn't notice, since this userId is already in
            // this.connections and the branch above only fires for a
            // userId that isn't tracked yet.
            if (entry.conn.partyId !== cfg.partyId) {
                console.log(`[partyManager] party ID changed for ${userId} (${entry.conn.partyId} -> ${cfg.partyId}), restarting`);
                await this._stopParty(userId);
                await this._maybeStartParty(userId);
            }
        }

        for (const [userId, entry] of [...this.connections.entries()]) {
            if (activeBroadcasters.has(userId)) continue;
            const reason = closeReason({
                configured: await this._isKaraFunConfigured(userId),
                live: entry.conn.linkState === 'live',
                now,
                lastPresenceAt: entry.lastPresenceAt,
            });
            if (reason) {
                console.log(`[partyManager] closing party for ${userId}: ${reason}`);
                await this._stopParty(userId);
            }
        }
    }

    // true/false once the settings row was read, null if the read failed.
    async _isKaraFunConfigured(userId) {
        const { data, error } = await this.supabaseAdmin.from('settings').select('karaoke_enabled, karafun_enabled, karafun_party_id').eq('user_id', userId).maybeSingle();
        if (error) return null;
        return karafunWanted(data);
    }

    // Broadcasters with a fresh presence heartbeat in public.online (written
    // by anyone with that broadcaster's dashboard open - see
    // dashboard/page.js), cross-checked against karafun_enabled + a saved
    // party ID. Returns a Map so tick() can reuse the resolved config
    // instead of re-deriving it. Real column (online.user_id), no
    // collectionGroup-style workaround needed - see migration plan §5.
    async _findActiveBroadcasters() {
        const cutoff = new Date(Date.now() - PRESENCE_STALE_MS).toISOString();
        const { data, error } = await this.supabaseAdmin.from('online').select('user_id, viewer_id').gt('last_seen', cutoff);
        if (error) {
            console.error('[partyManager] failed to query active presence:', error.message);
            return null;
        }

        // Only the broadcaster's OWN heartbeat counts (viewer_id = user_id). A
        // mod or viewer with the channel's dashboard open must not keep the
        // relay knocking on KaraFun for a broadcaster who isn't there.
        const candidateUserIds = new Set((data || []).filter((row) => row.viewer_id === row.user_id).map((row) => row.user_id));

        const active = new Map();
        await Promise.all([...candidateUserIds].map(async (userId) => {
            const cfg = await this._getKaraFunConfig(userId);
            if (cfg) active.set(userId, cfg);
        }));
        return active;
    }

    // karafun_enabled/karafun_party_id are first-class columns on `settings`
    // (RLS/column-grant reasons - see supabase/schema/0001_schema.sql), not
    // buried in the appearance jsonb blob - a plain column read, no merge
    // logic needed. karafunPartyId briefly moved to private_config in the
    // Firestore version (see git history) but that broke a mod/singer/
    // viewer session's Karaoke tab entirely (private config is owner-only by
    // policy, so a non-owner session had no way to read it at all), for a
    // security premise that didn't hold anyway: a KaraFun party ID is
    // public-by-design, and the real fix for issue #29 was routing
    // mutations through this relay's command queue, not hiding the ID.
    async _getKaraFunConfig(userId) {
        const { data } = await this.supabaseAdmin.from('settings').select('karaoke_enabled, karafun_enabled, karafun_party_id').eq('user_id', userId).maybeSingle();
        if (karafunWanted(data)) {
            return { partyId: data.karafun_party_id };
        }
        return null;
    }

    async _maybeStartParty(userId) {
        const cfg = await this._getKaraFunConfig(userId);
        if (!cfg) return;

        // onLost fires if the lease's health check ever finds its connection
        // (and therefore its advisory lock) has died out from under it - the
        // direct replacement for the old TTL-lease's renewal-failure path.
        const lease = await acquireLease(userId, cfg.partyId, (err) => {
            console.error(`[partyManager] lost lease for ${userId}, stopping connection:`, err.message);
            this._stopParty(userId).catch(() => {});
        });
        if (!lease) {
            console.log(`[partyManager] lease held by another instance for ${userId}, skipping`);
            return;
        }

        const conn = new KaraFunConnection({ supabaseAdmin: this.supabaseAdmin, userId, partyId: cfg.partyId });
        conn.start();

        // One consumer of this party's command queue - see
        // docs/karafun-relay-design.md §3.1 step 5 and
        // relay/src/commandProcessor.js's own comment for why this is what
        // actually fixes the "DISABLED AGAIN" incident's multiple-poller
        // suspect (§0).
        const cmdProcessor = new CommandProcessor({ supabaseAdmin: this.supabaseAdmin, userId, connection: conn });
        cmdProcessor.start();

        // Only ever acts while karafunAutoSortEnabled is set (checked every
        // tick, off by default) - see docs/karafun-relay-design.md §5/§9.
        // Started unconditionally alongside the connection like
        // cmdProcessor above; it no-ops when the toggle is off.
        const autoSort = new AutoSort({ supabaseAdmin: this.supabaseAdmin, userId, connection: conn });
        autoSort.start();

        this.connections.set(userId, { conn, cmdProcessor, autoSort, lease, lastPresenceAt: Date.now() });
        console.log(`[partyManager] started party ${cfg.partyId} for user ${userId}`);
    }

    async _stopParty(userId) {
        const entry = this.connections.get(userId);
        if (!entry) return;

        // Deleted up front, before any teardown step that could throw - a
        // discovery tick must always be free to call _maybeStartParty fresh
        // for this user on its next pass, regardless of what fails below.
        // Without this, a throw from conn.stop() would leave a zombie entry
        // that _tick() treats as "already tracked" forever, since it only
        // ever starts a party when this.connections has no entry for it.
        this.connections.delete(userId);

        // Tracked so a concurrent discovery tick (see the this.stopping
        // field's own comment) waits for this to fully finish - including
        // releaseLease() below - before starting a replacement for the same
        // user, rather than racing this call's own later release against
        // the replacement's fresh lease acquisition.
        const donePromise = this._teardown(userId, entry);
        this.stopping.set(userId, donePromise);
        try {
            await donePromise;
        } finally {
            // Only clear if we're still the current entry - a fresh
            // start+immediate-restop cycle for this user could otherwise
            // have this stale cleanup delete a newer in-flight teardown's
            // tracking out from under it.
            if (this.stopping.get(userId) === donePromise) this.stopping.delete(userId);
        }
    }

    async _teardown(userId, entry) {
        entry.autoSort.stop();
        entry.cmdProcessor.stop();
        try {
            // Awaited: conn.stop()'s final flush must land before the lease
            // below frees up, or a newly-started instance's own writes
            // could be overwritten by this stale one arriving late.
            await entry.conn.stop();
        } catch (err) {
            console.error(`[partyManager] error stopping KaraFun connection for ${userId}:`, err.message);
        }

        await entry.lease.release().catch((err) => {
            console.error(`[partyManager] failed to release lease for ${userId}:`, err.message);
        });
        console.log(`[partyManager] stopped party for user ${userId}`);
    }
}

module.exports = { PartyManager, closeReason, karafunWanted, IDLE_CLOSE_MS };
