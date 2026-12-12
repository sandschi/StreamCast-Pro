'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CommandProcessor } = require('../src/commandProcessor');
const { PartyManager } = require('../src/partyManager');

// ---- 'reconnect' command ---------------------------------------------------

function processor({ role }) {
    const updates = [];
    const supabaseAdmin = {
        from: (table) => ({
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: role ? { role } : null }) }) }) }),
            update: (patch) => ({ eq: async (col, id) => { updates.push({ table, patch, id }); return { error: null }; } }),
        }),
    };
    let reconnects = 0;
    const connection = { requestReconnect: () => { reconnects++; return true; }, state: { upcoming: [], currentSong: null } };
    const p = new CommandProcessor({ supabaseAdmin, userId: 'owner-1', connection });
    return { p, updates, get reconnects() { return reconnects; } };
}

test('reconnect: the broadcaster restarts the connection and the command is marked done', async () => {
    const ctx = processor({ role: null });
    await ctx.p._process({ id: 'c1', action: 'reconnect', params: {}, requested_by: 'owner-1', requested_by_role: 'broadcaster' });
    assert.equal(ctx.reconnects, 1);
    assert.equal(ctx.updates.at(-1).patch.status, 'done');
});

test('reconnect: a mod may do it', async () => {
    const ctx = processor({ role: 'mod' });
    await ctx.p._process({ id: 'c2', action: 'reconnect', params: {}, requested_by: 'mod-1', requested_by_role: 'mod' });
    assert.equal(ctx.reconnects, 1);
});

test('reconnect: singers and viewers are refused', async (t) => {
    t.mock.method(console, 'warn', () => {});
    for (const role of ['singer', 'viewer']) {
        const ctx = processor({ role });
        await ctx.p._process({ id: 'c3', action: 'reconnect', params: {}, requested_by: 'someone', requested_by_role: role });
        assert.equal(ctx.reconnects, 0, role);
        assert.equal(ctx.updates.at(-1).patch.status, 'failed', role);
    }
});

test('unknown actions are still rejected', async (t) => {
    t.mock.method(console, 'error', () => {});
    const ctx = processor({ role: null });
    await ctx.p._process({ id: 'c4', action: 'nope', params: {}, requested_by: 'owner-1', requested_by_role: 'broadcaster' });
    assert.equal(ctx.updates.at(-1).patch.status, 'failed');
});

// ---- early sweeps ----------------------------------------------------------

function managerWithChannel() {
    const handlers = [];
    const channel = { on(type, filter, fn) { handlers.push({ filter, fn }); return channel; }, subscribe() { return channel; } };
    const supabaseAdmin = { channel: () => channel, removeChannel() {} };
    const m = new PartyManager({ supabaseAdmin });
    let ticks = 0;
    m.tick = async () => { ticks++; };
    m._subscribeToChanges();
    const settings = handlers.find((h) => h.filter.table === 'settings').fn;
    const online = handlers.find((h) => h.filter.table === 'online').fn;
    return { m, settings, online, ticks: () => ticks };
}

test('requestTick is debounced into one sweep', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { m, ticks } = managerWithChannel();
    m.requestTick(); m.requestTick(); m.requestTick();
    t.mock.timers.tick(749);
    assert.equal(ticks(), 0);
    t.mock.timers.tick(1);
    assert.equal(ticks(), 1);
});

test('settings changes: only tracked users or KaraFun-enabled users trigger a sweep', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { m, settings, ticks } = managerWithChannel();
    settings({ new: { user_id: 'a', karaoke_enabled: true, karafun_enabled: false } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 0, 'unrelated appearance edit');

    settings({ new: { user_id: 'a', karaoke_enabled: true, karafun_enabled: true, karafun_party_id: '1' } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 1, 'KaraFun switched on / party ID changed');

    m.connections.set('b', {});
    settings({ new: { user_id: 'b', karaoke_enabled: false, karafun_enabled: true } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 2, 'tracked user switched KaraFun off');
});

test('presence: only the first heartbeat after a quiet spell triggers a sweep', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000_000 });
    const { online, ticks } = managerWithChannel();
    online({ new: { user_id: 'a', viewer_id: 'a' } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 1, 'dashboard just opened');

    for (let i = 0; i < 4; i++) {
        t.mock.timers.tick(30_000);
        online({ new: { user_id: 'a', viewer_id: 'a' } });
    }
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 1, 'regular 30 s heartbeats do nothing');

    t.mock.timers.tick(120_000);
    online({ new: { user_id: 'a', viewer_id: 'a' } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 2, 'back after a gap');
});

test('a sweep requested while one is running runs right after it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const m = new PartyManager({ supabaseAdmin: {} });
    let ticks = 0;
    let release;
    m._tick = () => { ticks++; return ticks === 1 ? new Promise((r) => { release = r; }) : Promise.resolve(); };
    const first = m.tick();
    m.requestTick();
    t.mock.timers.tick(750);
    assert.equal(ticks, 1, 'not run in parallel');
    release();
    await first;
    t.mock.timers.tick(0);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ticks, 2, 'ran once the first one finished');
});

test('settings: KaraFun on but Karaoke mode off does not trigger a sweep for an untracked user', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { settings, ticks } = managerWithChannel();
    settings({ new: { user_id: 'z', karaoke_enabled: false, karafun_enabled: true, karafun_party_id: '1' } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 0);
});

test('presence of a mod or viewer on the channel is ignored', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000_000 });
    const { online, ticks } = managerWithChannel();
    online({ new: { user_id: 'owner', viewer_id: 'some-mod' } });
    t.mock.timers.tick(1000);
    assert.equal(ticks(), 0);
});

// ---- who counts as "active" ------------------------------------------------

function discovery({ online, settings }) {
    const supabaseAdmin = {
        from: (table) => {
            if (table === 'online') return { select: () => ({ gt: async () => ({ data: online, error: null }) }) };
            return { select: () => ({ eq: (col, uid) => ({ maybeSingle: async () => ({ data: settings[uid] || null }) }) }) };
        },
    };
    return new PartyManager({ supabaseAdmin });
}

const ON = { karaoke_enabled: true, karafun_enabled: true, karafun_party_id: '240192' };

test('active broadcasters: only the broadcaster\'s own heartbeat counts', async () => {
    const m = discovery({ online: [{ user_id: 'owner', viewer_id: 'a-mod' }, { user_id: 'owner', viewer_id: 'a-viewer' }], settings: { owner: ON } });
    assert.equal((await m._findActiveBroadcasters()).size, 0, 'mods/viewers alone do not make the channel active');

    const m2 = discovery({ online: [{ user_id: 'owner', viewer_id: 'a-mod' }, { user_id: 'owner', viewer_id: 'owner' }], settings: { owner: ON } });
    const active = await m2._findActiveBroadcasters();
    assert.deepEqual([...active.keys()], ['owner']);
});

test('active broadcasters: Karaoke mode, KaraFun and a party ID are all required', async () => {
    const online = [{ user_id: 'owner', viewer_id: 'owner' }];
    for (const [name, row] of [
        ['karaoke off', { ...ON, karaoke_enabled: false }],
        ['karafun off', { ...ON, karafun_enabled: false }],
        ['no party id', { ...ON, karafun_party_id: null }],
        ['no settings row', null],
    ]) {
        const m = discovery({ online, settings: { owner: row } });
        assert.equal((await m._findActiveBroadcasters()).size, 0, name);
    }
    const m = discovery({ online, settings: { owner: ON } });
    assert.equal((await m._findActiveBroadcasters()).size, 1);
});