import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

await build({ entryPoints: ['src/lib/offline.ts'], bundle: true, format: 'esm', outfile: '/tmp/offline.mjs', logLevel: 'silent' });
const O = await import('/tmp/offline.mjs');

const net = () => Object.assign(new Error('net'), { status: 0 });
const bad = (status, m = 'x') => Object.assign(new Error(m), { status });

function fakeServer() {
  const calls = []; let n = 100; const entries = new Map(); let down = false;
  const call = async (method, path, body) => {
    if (down) throw net();
    calls.push([method, path, body]);
    if (method === 'POST' && path === '/entries') { const id = String(++n); entries.set(id, body); return { entry: { id, ...body } }; }
    const m = path.match(/^\/entries\/(.+)$/);
    if (m) { if (!entries.has(m[1])) throw bad(404, 'غير موجود'); if (method === 'DELETE') entries.delete(m[1]); else entries.set(m[1], { ...entries.get(m[1]), ...body }); return { ok: true }; }
    if (path === '/plan') return { ok: true };
    throw bad(404);
  };
  return { call, calls, entries, set down(v) { down = v; } };
}

test('queue replays in order and rewrites temporary ids to the real ones', async () => {
  const s = fakeServer();
  const q = { ops: [
    { k: 'add', tmp: 'tmpa1', body: { name: 'A' } },
    { k: 'patch', id: 'tmpa1', body: { amount: 5 } },
    { k: 'plan', body: { buffer: 10 } },
    { k: 'add', tmp: 'tmpa2', body: { name: 'B' } },
    { k: 'del', id: 'tmpa2' },
  ], map: {} };
  const r = await O.flushQueue(q, s.call);
  assert.equal(r.queue.ops.length, 0); assert.equal(r.offline, false); assert.equal(r.dropped.length, 0);
  assert.deepEqual(s.calls.map((c) => c[0] + ' ' + c[1]), ['POST /entries', 'PATCH /entries/101', 'PATCH /plan', 'POST /entries', 'DELETE /entries/102']);
  assert.deepEqual([...s.entries.keys()], ['101']);
  assert.equal(s.entries.get('101').amount, 5);
  assert.deepEqual(r.created.map((c) => c.tmp), ['tmpa1', 'tmpa2']);
});

test('losing the connection midway keeps the failed op and everything after it, and resuming does not repeat finished ones', async () => {
  const s = fakeServer();
  const q = { ops: [{ k: 'add', tmp: 'tmpb1', body: { name: 'A' } }, { k: 'patch', id: 'tmpb1', body: { amount: 1 } }, { k: 'plan', body: { buffer: 1 } }], map: {} };
  let count = 0;
  const flaky = async (...a) => { if (++count === 2) s.down = true; return s.call(...a); };
  const r1 = await O.flushQueue(q, flaky);
  assert.equal(r1.offline, true); assert.equal(r1.queue.ops.length, 2);
  assert.equal(r1.queue.map.tmpb1, '101', 'the id mapping survives for the next attempt');
  s.down = false;
  const r2 = await O.flushQueue(JSON.parse(JSON.stringify(r1.queue)), s.call); // as if reloaded from localStorage
  assert.equal(r2.queue.ops.length, 0);
  assert.equal(s.calls.filter((c) => c[0] === 'POST').length, 1, 'the add was not sent twice');
  assert.equal(s.entries.get('101').amount, 1);
});

test('a change the server refuses is dropped and does not block later ones', async () => {
  const s = fakeServer();
  const q = { ops: [{ k: 'patch', id: '999', body: { amount: 1 } }, { k: 'plan', body: { buffer: 7 } }], map: {} };
  const r = await O.flushQueue(q, s.call);
  assert.equal(r.dropped.length, 1); assert.equal(r.dropped[0].op.k, 'patch');
  assert.equal(r.queue.ops.length, 0); assert.equal(s.calls.at(-1)[1], '/plan');
});

test('server trouble (500, signed out, rate limit) pauses the queue instead of dropping work', async () => {
  for (const status of [500, 502, 401, 429]) {
    const q = { ops: [{ k: 'plan', body: { buffer: 1 } }], map: {} };
    const r = await O.flushQueue(q, async () => { throw bad(status); });
    assert.equal(r.offline, true, String(status)); assert.equal(r.queue.ops.length, 1); assert.equal(r.dropped.length, 0);
  }
});

test('an edit to an entry whose creation never reached the server is dropped, not sent to a made-up id', async () => {
  const s = fakeServer();
  const r = await O.flushQueue({ ops: [{ k: 'patch', id: 'tmpzzz', body: { amount: 1 } }], map: {} }, s.call);
  assert.equal(r.dropped.length, 1); assert.equal(s.calls.length, 0);
});

test('storage helpers: round trip, tolerate garbage and a blocked localStorage', () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  O.saveCache(7, { a: 1 }); assert.deepEqual(O.loadCache(7), { a: 1 }); assert.equal(O.loadCache(8), null);
  O.saveQueue(7, { ops: [{ k: 'plan', body: {} }], map: {} }); assert.equal(O.pendingCount(7), 1);
  O.saveQueue(7, O.emptyQueue()); assert.equal(mem.has('wct-queue-7'), false, 'an empty queue leaves no key behind');
  mem.set('wct-queue-7', '{not json'); assert.equal(O.pendingCount(7), 0);
  mem.set('wct-queue-7', JSON.stringify({ ops: 'x' })); assert.equal(O.pendingCount(7), 0);
  O.saveCache(7, 1); O.saveQueue(7, { ops: [{ k: 'del', id: '1' }], map: {} }); O.clearUserData(7);
  assert.equal(O.loadCache(7), null); assert.equal(O.pendingCount(7), 0);
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  O.saveCache(1, {}); assert.equal(O.loadCache(1), null); assert.equal(O.pendingCount(1), 0); O.clearUserData(1);
  assert.notEqual(O.tmpId(), O.tmpId()); assert.ok(O.isTmp(O.tmpId()));
});
