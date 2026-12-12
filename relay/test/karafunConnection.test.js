'use strict';

// Simulation of KaraFunConnection's "party unreachable" handling with a fake
// socket and mocked timers - no network, no real waiting.

const test = require('node:test');
const assert = require('node:assert/strict');
const { KaraFunConnection, unreachableDelayMs } = require('../src/karafunConnection');

class FakeSocket {
    constructor() {
        this.handlers = new Map();
        this.sent = [];
        this.disconnected = false;
    }
    on(event, fn) { this.handlers.set(event, fn); }
    trigger(event, ...args) { const fn = this.handlers.get(event); if (fn) fn(...args); }
    emit(event, payload) { this.sent.push([event, payload]); }
    disconnect() {
        if (this.disconnected) return;
        this.disconnected = true;
        this.trigger('disconnect', 'io client disconnect');
    }
}

const fakeSupabase = { from: () => ({ upsert: async () => ({ error: null }) }) };

function makeConnection() {
    const sockets = [];
    const conn = new KaraFunConnection({
        supabaseAdmin: fakeSupabase,
        userId: 'user-1',
        partyId: '240192',
        ioFactory: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    });
    return { conn, sockets };
}

test('unreachableDelayMs: 5 s doubling, capped at 5 min', () => {
    const mid = () => 0.5; // jitter factor exactly 1
    const seq = [1, 2, 3, 4, 5, 6, 7, 8, 20].map((n) => unreachableDelayMs(n, mid));
    assert.deepEqual(seq, [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000, 300000]);
});

test('unreachableDelayMs: +-20% jitter, never above the cap', () => {
    assert.equal(unreachableDelayMs(1, () => 0), 4000);
    assert.equal(unreachableDelayMs(1, () => 1), 6000);
    assert.equal(unreachableDelayMs(7, () => 1), 300000);
    for (let n = 1; n < 30; n++) {
        const d = unreachableDelayMs(n);
        assert.ok(d > 0 && d <= 300000);
    }
});

test('unreachable answers back off exponentially; no hard refresh during backoff', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(Math, 'random', () => 0.5);
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { conn, sockets } = makeConnection();
    conn.start();
    assert.equal(sockets.length, 1);

    let elapsed = 0;
    for (let attempt = 1; attempt <= 8; attempt++) {
        const socket = sockets[sockets.length - 1];
        socket.trigger('connect');
        socket.trigger('serverUnreacheable');
        assert.equal(conn.unreachableCount, attempt);
        const delay = Math.min(300000, 5000 * 2 ** (attempt - 1));
        const before = sockets.length;
        t.mock.timers.tick(delay - 1);
        assert.equal(sockets.length, before, `attempt ${attempt}: no reconnect before ${delay} ms`);
        t.mock.timers.tick(1);
        assert.equal(sockets.length, before + 1, `attempt ${attempt}: exactly one reconnect after ${delay} ms`);
        elapsed += delay;
    }
    // 8 attempts took 5+10+...+300 s. The 60 s refresh interval ran many times
    // in that window but must not have added any extra connection.
    assert.ok(elapsed > 60_000 * 3);
    assert.equal(sockets.length, 9);
    await conn.stop();
});

test('a real queue/status event resets the backoff', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(Math, 'random', () => 0.5);
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { conn, sockets } = makeConnection();
    conn.start();

    for (let i = 0; i < 3; i++) {
        sockets[sockets.length - 1].trigger('serverUnreacheable');
        t.mock.timers.tick(5000 * 2 ** i);
    }
    assert.equal(conn.unreachableCount, 3);

    // A bare 'connect' proves nothing - the counter stays.
    sockets[sockets.length - 1].trigger('connect');
    assert.equal(conn.unreachableCount, 3);
    sockets[sockets.length - 1].trigger('queue', []);
    assert.equal(conn.unreachableCount, 0);

    sockets[sockets.length - 1].trigger('serverUnreacheable');
    const before = sockets.length;
    t.mock.timers.tick(4999);
    assert.equal(sockets.length, before);
    t.mock.timers.tick(1);
    assert.equal(sockets.length, before + 1, 'back to the 5 s base delay');

    // status resets as well
    assert.equal(conn.unreachableCount, 1);
    sockets[sockets.length - 1].trigger('status', { state: 'idle' });
    assert.equal(conn.unreachableCount, 0);
    await conn.stop();
});

test('a second unreachable answer never starts a second retry chain', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(Math, 'random', () => 0.5);
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { conn, sockets } = makeConnection();
    conn.start();
    const s = sockets[0];
    s.trigger('serverUnreacheable');
    s.trigger('serverUnreacheable');
    t.mock.timers.tick(60_000);
    // Only one reconnect happened despite two events on the same socket.
    assert.equal(sockets.length, 2);
    await conn.stop();
});

test('the periodic hard refresh still works for a healthy, connected party', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const { conn, sockets } = makeConnection();
    conn.start();
    sockets[0].trigger('connect');
    sockets[0].trigger('queue', []);
    t.mock.timers.tick(60_000);
    assert.equal(sockets.length, 2, 'refresh reconnects a connected party every 60 s');
    await conn.stop();
});
