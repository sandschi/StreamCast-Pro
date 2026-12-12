'use strict';

// acquireLease() against a fake pg client: checks the order of the SQL it
// sends, not Postgres itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const behavior = { locked: true, failConnect: false, failOn: null };
const clients = [];

class FakeClient {
    constructor() {
        this.queries = [];
        this.ended = 0;
        clients.push(this);
    }
    on() {}
    async connect() { if (behavior.failConnect) throw new Error('connect failed'); }
    async query(sql, params) {
        this.queries.push(sql);
        if (behavior.failOn && sql.includes(behavior.failOn)) throw new Error('query failed');
        if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: behavior.locked }] };
        return { rows: [] };
    }
    async end() { this.ended++; }
}

// Patch before lease.js destructures Client, and stub the Supabase admin client.
require('pg').Client = FakeClient;
const adminPath = require.resolve(path.join('..', 'src', 'supabaseAdmin'));
require.cache[adminPath] = {
    id: adminPath, filename: adminPath, loaded: true,
    exports: {
        getSupabaseAdmin: () => ({
            from: () => ({
                upsert: async () => ({ error: null }),
                delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            }),
        }),
    },
};
const { acquireLease } = require('../src/lease');

test.beforeEach(() => {
    clients.length = 0;
    behavior.locked = true;
    behavior.failConnect = false;
    behavior.failOn = null;
});

test('acquire clears leftover session locks before taking the lock', async () => {
    const lease = await acquireLease('user-1', '240192', () => {});
    assert.ok(lease);
    const [c] = clients;
    assert.match(c.queries[0], /pg_advisory_unlock_all/);
    assert.match(c.queries[1], /pg_try_advisory_lock/);
    await lease.release();
});

test('release unlocks explicitly before closing the connection', async () => {
    const lease = await acquireLease('user-1', '240192', () => {});
    const [c] = clients;
    await lease.release();
    const last = c.queries[c.queries.length - 1];
    assert.match(last, /pg_advisory_unlock\(/);
    assert.equal(c.ended, 1);
});

test('release still closes the connection if the unlock query fails', async (t) => {
    t.mock.method(console, 'error', () => {});
    const lease = await acquireLease('user-1', '240192', () => {});
    const [c] = clients;
    behavior.failOn = 'pg_advisory_unlock(';
    await lease.release();
    assert.equal(c.ended, 1);
});

test('lock held elsewhere: returns null and closes the connection', async () => {
    behavior.locked = false;
    const lease = await acquireLease('user-1', '240192', () => {});
    assert.equal(lease, null);
    assert.equal(clients[0].ended, 1);
});

test('a failing connect or query does not leak the connection', async (t) => {
    t.mock.method(console, 'error', () => {});
    behavior.failConnect = true;
    await assert.rejects(acquireLease('user-1', '240192', () => {}), /connect failed/);
    assert.equal(clients[0].ended, 1);

    behavior.failConnect = false;
    behavior.failOn = 'pg_advisory_unlock_all';
    await assert.rejects(acquireLease('user-1', '240192', () => {}), /query failed/);
    assert.equal(clients[1].ended, 1);
});
