'use strict';

// Simulation of KaraFunConnection's retry / give-up / reconnect behaviour with
// a fake socket and mocked timers - no network, no real waiting.

const test = require('node:test');
const assert = require('node:assert/strict');
const { KaraFunConnection, retryDelayMs, RETRY_DELAYS_MS } = require('../src/karafunConnection');

class FakeSocket {
    constructor(opts) {
        this.opts = opts;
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

function makeConnection({ upsertImpl } = {}) {
    const sockets = [];
    const writes = [];
    const supabaseAdmin = {
        from: () => ({
            upsert: async (row) => {
                writes.push(row);
                return upsertImpl ? upsertImpl(row) : { error: null };
            },
        }),
    };
    const conn = new KaraFunConnection({
        supabaseAdmin,
        userId: 'user-1',
        partyId: '240192',
        ioFactory: (url, opts) => { const s = new FakeSocket(opts); sockets.push(s); return s; },
    });
    return { conn, sockets, writes };
}

function quiet(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(Math, 'random', () => 0.5); // jitter factor exactly 1
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
}

const last = (sockets) => sockets[sockets.length - 1];
const flushWrites = () => new Promise((resolve) => setImmediate(resolve));

test('retryDelayMs: 5, 10, 20, 40, 60 s, jittered +-20%', () => {
    const mid = () => 0.5;
    assert.deepEqual([1, 2, 3, 4, 5].map((n) => retryDelayMs(n, mid)), [5000, 10000, 20000, 40000, 60000]);
    assert.deepEqual(RETRY_DELAYS_MS, [5000, 10000, 20000, 40000, 60000]);
    assert.equal(retryDelayMs(1, () => 0), 4000);
    assert.equal(retryDelayMs(1, () => 1), 6000);
    assert.equal(retryDelayMs(99, mid), 60000, 'never longer than the last step');
});

test('socket.io is created without its own endless reconnection loop', (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    assert.equal(sockets[0].opts.reconnection, false);
    conn.stop();
});

test('retries with growing delays, then gives up and goes silent', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    assert.equal(sockets.length, 1, 'first attempt happens immediately');

    for (let failure = 1; failure <= RETRY_DELAYS_MS.length; failure++) {
        last(sockets).trigger('connect');
        last(sockets).trigger('serverUnreacheable');
        assert.equal(conn.linkState, 'connecting');
        const delay = RETRY_DELAYS_MS[failure - 1];
        const before = sockets.length;
        t.mock.timers.tick(delay - 1);
        assert.equal(sockets.length, before, `failure ${failure}: nothing before ${delay} ms`);
        t.mock.timers.tick(1);
        assert.equal(sockets.length, before + 1, `failure ${failure}: exactly one new attempt`);
    }
    assert.equal(sockets.length, 6, 'one immediate attempt + five retries');

    // The sixth failure exhausts the budget.
    last(sockets).trigger('connect');
    last(sockets).trigger('serverUnreacheable');
    assert.equal(conn.linkState, 'gave_up');
    assert.equal(conn.retryTimer, null);

    // Ten minutes later still nothing: no retry, no hard refresh.
    t.mock.timers.tick(10 * 60_000);
    assert.equal(sockets.length, 6);
    await conn.stop();
});

test('requestReconnect after giving up starts a fresh round of attempts', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    for (let i = 0; i <= RETRY_DELAYS_MS.length; i++) {
        last(sockets).trigger('serverUnreacheable');
        t.mock.timers.tick(60_000);
    }
    assert.equal(conn.linkState, 'gave_up');
    const before = sockets.length;

    assert.equal(conn.requestReconnect(), true);
    assert.equal(sockets.length, before + 1, 'connects right away');
    assert.equal(conn.linkState, 'connecting');
    assert.equal(conn.failures, 0);

    // And the budget is fresh: first retry after 5 s again.
    last(sockets).trigger('serverUnreacheable');
    t.mock.timers.tick(4999);
    assert.equal(sockets.length, before + 1);
    t.mock.timers.tick(1);
    assert.equal(sockets.length, before + 2);
    await conn.stop();
});

test('requestReconnect also works while waiting out a backoff, without a second chain', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    last(sockets).trigger('serverUnreacheable'); // 5 s timer pending
    conn.requestReconnect();
    const afterManual = sockets.length;
    t.mock.timers.tick(60_000);
    assert.equal(sockets.length, afterManual, 'the old backoff timer was cancelled');
    await conn.stop();
});

test('a real queue/status event marks the party live and resets the budget', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    for (let i = 0; i < 3; i++) {
        last(sockets).trigger('serverUnreacheable');
        t.mock.timers.tick(RETRY_DELAYS_MS[i]);
    }
    assert.equal(conn.failures, 3);
    last(sockets).trigger('connect');
    assert.equal(conn.failures, 3, 'a bare connect proves nothing');
    assert.equal(conn.linkState, 'connecting');
    last(sockets).trigger('queue', []);
    assert.equal(conn.failures, 0);
    assert.equal(conn.linkState, 'live');

    // A later drop starts again at the first, short delay.
    const before = sockets.length;
    last(sockets).trigger('disconnect', 'transport close');
    assert.equal(conn.failures, 1);
    t.mock.timers.tick(5000);
    assert.equal(sockets.length, before + 1);

    last(sockets).trigger('status', { state: 'idle' });
    assert.equal(conn.failures, 0);
    await conn.stop();
});

test('connect_error followed by disconnect is one failure, not two', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    const s = last(sockets);
    s.trigger('connect_error', new Error('xhr poll error'));
    s.trigger('disconnect', 'transport error');
    assert.equal(conn.failures, 1);
    t.mock.timers.tick(5000);
    assert.equal(sockets.length, 2);
    await conn.stop();
});

test('an attempt that never connects counts as a failure', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    t.mock.timers.tick(19_999);
    assert.equal(conn.failures, 0);
    t.mock.timers.tick(1);
    assert.equal(conn.failures, 1);
    t.mock.timers.tick(5000);
    assert.equal(sockets.length, 2);
    await conn.stop();
});

test('events from a replaced socket are ignored', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    const old = last(sockets);
    old.trigger('serverUnreacheable');
    t.mock.timers.tick(5000);
    assert.equal(conn.failures, 1);
    old.trigger('serverUnreacheable');
    old.trigger('queue', []);
    assert.equal(conn.failures, 1);
    assert.equal(conn.linkState, 'connecting');
    await conn.stop();
});

test('hard refresh: runs for a connected party, never while retrying or after giving up', async (t) => {
    quiet(t);
    const { conn, sockets } = makeConnection();
    conn.start();
    last(sockets).trigger('connect');
    last(sockets).trigger('queue', []);
    t.mock.timers.tick(60_000);
    assert.equal(sockets.length, 2, 'connected + live: refreshed after 60 s');

    // Now fail: during the backoff the refresh interval must not add attempts.
    last(sockets).trigger('serverUnreacheable');
    const before = sockets.length;
    t.mock.timers.tick(59_999);
    assert.equal(sockets.length, before + 1, 'only the single scheduled retry happened (after 5 s)');
    await conn.stop();
});

test('link_state is written for every phase, including idle on stop', async (t) => {
    quiet(t);
    const { conn, sockets, writes } = makeConnection();
    conn.start();
    t.mock.timers.tick(500);
    await flushWrites();
    assert.equal(writes.at(-1).link_state, 'connecting');

    last(sockets).trigger('connect');
    last(sockets).trigger('queue', []);
    t.mock.timers.tick(500);
    await flushWrites();
    assert.equal(writes.at(-1).link_state, 'live');
    assert.equal(writes.at(-1).connected, true);

    await conn.stop();
    assert.equal(writes.at(-1).link_state, 'idle');
    assert.equal(writes.at(-1).connected, false);
});

test('gave_up is written to karafun_state', async (t) => {
    quiet(t);
    const { conn, sockets, writes } = makeConnection();
    conn.start();
    for (let i = 0; i <= RETRY_DELAYS_MS.length; i++) {
        last(sockets).trigger('serverUnreacheable');
        t.mock.timers.tick(60_000);
        await flushWrites();
    }
    t.mock.timers.tick(500);
    await flushWrites();
    assert.equal(writes.at(-1).link_state, 'gave_up');
    assert.equal(writes.at(-1).connected, false);
    await conn.stop();
});

test('missing link_state column: keeps writing everything else', async (t) => {
    quiet(t);
    let first = true;
    const { conn, writes } = makeConnection({
        upsertImpl: (row) => {
            if ('link_state' in row && first) { first = false; return { error: { message: "Could not find the 'link_state' column of 'karafun_state'" } }; }
            return { error: null };
        },
    });
    conn.start();
    t.mock.timers.tick(500);
    await flushWrites();
    assert.equal(conn.noLinkStateColumn, true);
    const retried = writes.at(-1);
    assert.ok(!('link_state' in retried), 'second attempt omits the column');
    assert.equal(retried.user_id, 'user-1');
    await conn.stop();
});
