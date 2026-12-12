'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PartyManager, closeReason, IDLE_CLOSE_MS } = require('../src/partyManager');

test('closeReason decisions', () => {
    const now = 1_000_000_000;
    const fresh = now - 1000;
    const old = now - IDLE_CLOSE_MS - 1;
    // KaraFun switched off / party ID removed: close right away, even with recent presence.
    assert.ok(closeReason({ configured: false, unreachable: false, now, lastPresenceAt: fresh }));
    // Party not open and nobody around: close right away.
    assert.ok(closeReason({ configured: true, unreachable: true, now, lastPresenceAt: fresh }));
    // Healthy party, presence just lapsed: keep for the grace period...
    assert.equal(closeReason({ configured: true, unreachable: false, now, lastPresenceAt: fresh }), null);
    // ...then close.
    assert.ok(closeReason({ configured: true, unreachable: false, now, lastPresenceAt: old }));
    // Settings read failed: never close because of that alone.
    assert.equal(closeReason({ configured: null, unreachable: false, now, lastPresenceAt: fresh }), null);
    assert.ok(closeReason({ configured: null, unreachable: false, now, lastPresenceAt: old }));
});

function manager({ active, configured, entry }) {
    const m = new PartyManager({ supabaseAdmin: {} });
    m._findActiveBroadcasters = async () => active;
    m._isKaraFunConfigured = async () => configured;
    const calls = { released: 0, stopped: 0 };
    m.connections.set('user-1', {
        conn: { partyId: '240192', unreachableCount: 0, stop: async () => { calls.stopped++; }, ...entry?.conn },
        cmdProcessor: { stop() {} },
        autoSort: { stop() {} },
        lease: { release: async () => { calls.released++; } },
        lastPresenceAt: entry?.lastPresenceAt ?? Date.now(),
    });
    return { m, calls };
}

test('tick: KaraFun disabled closes the connection immediately', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m, calls } = manager({ active: new Map(), configured: false });
    await m.tick();
    assert.equal(m.connections.size, 0);
    assert.equal(calls.released, 1);
    assert.equal(calls.stopped, 1);
});

test('tick: unreachable party without presence is closed immediately', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({ active: new Map(), configured: true, entry: { conn: { unreachableCount: 3 } } });
    await m.tick();
    assert.equal(m.connections.size, 0);
});

test('tick: healthy party keeps running through a short presence gap', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({ active: new Map(), configured: true });
    await m.tick();
    assert.equal(m.connections.size, 1);
});

test('tick: healthy party closes after the idle grace period', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({ active: new Map(), configured: true, entry: { lastPresenceAt: Date.now() - IDLE_CLOSE_MS - 5000 } });
    await m.tick();
    assert.equal(m.connections.size, 0);
});

test('tick: a failed settings read does not close a live party', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({ active: new Map(), configured: null });
    await m.tick();
    assert.equal(m.connections.size, 1);
});

test('tick: a failed presence query closes nothing', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({ active: null, configured: false });
    await m.tick();
    assert.equal(m.connections.size, 1);
});

test('tick: an active broadcaster is left alone and its presence refreshed', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { m } = manager({
        active: new Map([['user-1', { partyId: '240192' }]]),
        configured: false,
        entry: { lastPresenceAt: 1 },
    });
    await m.tick();
    assert.equal(m.connections.size, 1);
    assert.ok(m.connections.get('user-1').lastPresenceAt > 1);
});
