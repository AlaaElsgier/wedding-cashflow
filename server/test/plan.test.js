import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, client } from './helpers.js';

let ctx;
before(async () => { ctx = await setup(undefined, 'wct_test_plan'); });
after(async () => { await ctx.close(); });

let n = 0;
async function user(name = 'U') {
  const c = client(ctx.base); n++;
  const r = await c.post('/auth/signup', { name: name + n, phone: '09' + String(10000000 + n * 7), password: 'secret-pass-1', currency: 'LYD' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return c;
}
const E = (o = {}) => ({ name: 'مهر', amount: 5000, type: 'out', date: '2026-03-10', cat: 'wedding', ...o });

test('new user: empty plan with defaults', async () => {
  const c = await user();
  const r = await c.get('/plan');
  assert.deepEqual(r.json, { plan: { startBalance: 0, startMonth: null, months: 12, buffer: 0 }, categories: [], entries: [] });
});

test('plan settings: validated, partial patch keeps the rest', async () => {
  const c = await user();
  assert.equal((await c.patch('/plan', { startBalance: 12000, startMonth: '2026-01', months: 24, buffer: 3000 })).status, 200);
  const r = await c.patch('/plan', { buffer: 500 });
  assert.deepEqual(r.json.plan, { startBalance: 12000, startMonth: '2026-01', months: 24, buffer: 500 });
  for (const bad of [{ months: 0 }, { months: 61 }, { months: 1.5 }, { startMonth: '2026-13' }, { startMonth: 'x' }, { buffer: -1 }, { startBalance: 'abc' }]) {
    assert.equal((await c.patch('/plan', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await c.get('/plan')).json.plan.buffer, 500, 'bad patches changed nothing');
});

test('entries: create / read back / patch / delete, with series fields', async () => {
  const c = await user();
  const made = await c.post('/entries', E({ repeat: true, times: 6, note: 'قسط' }));
  assert.equal(made.status, 201);
  const id = made.json.entry.id;
  assert.deepEqual({ ...made.json.entry, created: 0, id: 0 }, { id: 0, name: 'مهر', amount: 5000, type: 'out', date: '2026-03-10', cat: 'wedding', on: true, repeat: true, times: 6, skip: [], done: [], note: 'قسط', created: 0 });
  const p = await c.patch('/entries/' + id, { on: false, skip: [2, 2, 4], done: [0, 1], amount: 6000.5 });
  assert.equal(p.status, 200);
  assert.deepEqual([p.json.entry.on, p.json.entry.skip, p.json.entry.done, p.json.entry.amount], [false, [2, 4], [0, 1], 6000.5]);
  assert.equal((await c.patch('/entries/' + id, { repeat: false })).json.entry.times, null, 'non-repeating clears times');
  assert.equal((await c.get('/plan')).json.entries.length, 1);
  assert.equal((await c.del('/entries/' + id)).status, 200);
  assert.equal((await c.del('/entries/' + id)).status, 404);
  assert.equal((await c.get('/plan')).json.entries.length, 0);
});

test('entries: validation', async () => {
  const c = await user();
  for (const bad of [E({ name: '  ' }), E({ amount: 0 }), E({ amount: -5 }), E({ amount: 'x' }), E({ type: 'both' }), E({ date: '2026-02-30' }), E({ date: '26-1-1' }), E({ date: '0005-02-15' }), E({ date: '2300-01-01' }), E({ cat: 'nope' }), E({ repeat: true, times: 0 }), E({ repeat: true, times: 500 })]) {
    assert.equal((await c.post('/entries', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await c.post('/entries', E({ name: 'a'.repeat(400) }))).json.entry.name.length, 120);
  assert.equal((await c.get('/plan')).json.entries.length, 1);
});

test('categories: add, duplicate refused, used by entries, deleting moves entries to other', async () => {
  const c = await user();
  const cat = (await c.post('/categories', { label: 'سيارة', color: 3 })).json.category;
  assert.match(cat.id, /^c\d+$/);
  assert.equal((await c.post('/categories', { label: 'سيارة' })).status, 409);
  assert.equal((await c.post('/categories', { label: '' })).status, 400);
  const e = (await c.post('/entries', E({ cat: cat.id }))).json.entry;
  assert.equal(e.cat, cat.id);
  assert.equal((await c.del('/categories/' + cat.id)).status, 200);
  const after = (await c.get('/plan')).json;
  assert.deepEqual(after.categories, []);
  assert.equal(after.entries[0].cat, 'other');
});

test('ISOLATION: another user can never read, change, delete or reference my plan, entries or categories', async () => {
  const alice = await user('A'), bob = await user('B');
  await alice.patch('/plan', { startBalance: 777777, startMonth: '2026-01', buffer: 4242 });
  const ac = (await alice.post('/categories', { label: 'سرّي' })).json.category;
  const ae = (await alice.post('/entries', E({ name: 'ALICE-SECRET', amount: 31337, cat: ac.id }))).json.entry;

  const b0 = (await bob.get('/plan')).json;
  assert.equal(JSON.stringify(b0).includes('ALICE'), false);
  assert.deepEqual(b0.entries, []); assert.deepEqual(b0.categories, []); assert.equal(b0.plan.startBalance, 0);

  assert.equal((await bob.patch('/entries/' + ae.id, { name: 'hacked', amount: 1 })).status, 404);
  assert.equal((await bob.del('/entries/' + ae.id)).status, 404);
  assert.equal((await bob.del('/categories/' + ac.id)).status, 404);
  // Bob cannot file an entry under Alice's category, nor smuggle ids
  assert.equal((await bob.post('/entries', E({ cat: ac.id }))).status, 400);
  const smuggle = await bob.post('/entries', E({ name: 'bobs', user_id: 1, userId: 1 }));
  assert.equal(smuggle.status, 201);
  const [[owner]] = await ctx.pool.query('SELECT user_id FROM entries WHERE id = ?', [smuggle.json.entry.id]);
  const [[bobRow]] = await ctx.pool.query("SELECT id FROM users WHERE name LIKE 'B%' ORDER BY id DESC LIMIT 1");
  assert.equal(owner.user_id, bobRow.id);

  // Bob's import wipes only Bob's data
  const imp = await bob.post('/import', { items: [E({ name: 'imported' })], settings: { startBalance: 5, startMonth: '2026-02', months: 3, buffer: 1 } });
  assert.equal(imp.status, 200);

  const a1 = (await alice.get('/plan')).json;
  assert.equal(a1.plan.startBalance, 777777); assert.equal(a1.plan.buffer, 4242);
  assert.equal(a1.entries.length, 1); assert.equal(a1.entries[0].name, 'ALICE-SECRET'); assert.equal(a1.entries[0].amount, 31337);
  assert.equal(a1.categories.length, 1);

  const exp = (await bob.get('/me/export')).json;
  assert.equal(exp.entries.length, 1); assert.equal(exp.entries[0].name, 'imported');
  assert.ok(!JSON.stringify(exp).includes('ALICE') && !JSON.stringify(exp).includes('777777'));
});

test('import: old-planner backup format (settings + items + custom cats) is restored faithfully; bad rows are skipped, not fatal', async () => {
  const c = await user();
  await c.post('/entries', E({ name: 'will be replaced' }));
  const backup = {
    settings: { startBalance: 20000, startMonth: '2026-01', months: 12, buffer: 5000 },
    cats: [{ id: 'k1', label: 'ذهب', color: 2 }],
    items: [
      { id: 'a', name: 'راتب', amount: 4000, type: 'in', date: '2026-01-25', on: true, cat: 'income', repeat: true, times: null, skip: [3], done: [0, 1], note: '' },
      { id: 'b', name: 'خاتم', amount: 3000, type: 'out', date: '2026-05-01', on: false, cat: 'k1', repeat: false, times: null, skip: [], done: [], note: 'ن' },
      { id: 'c', name: 'تاريخ خاطئ', amount: 10, type: 'out', date: '2026-02-31', cat: 'other' },
      { id: 'd', name: 'نوع خاطئ', amount: 10, type: '??', date: '2026-02-01', cat: 'other' },
      { id: 'e', name: 'سنة غريبة', amount: 100, type: 'out', date: '0005-02-15', cat: 'zzz' },
    ],
  };
  const r = await c.post('/import', backup);
  assert.equal(r.status, 200);
  assert.equal(r.json.skipped, 2);
  assert.deepEqual(r.json.plan, { startBalance: 20000, startMonth: '2026-01', months: 12, buffer: 5000 });
  assert.equal(r.json.categories.length, 1);
  const byName = Object.fromEntries(r.json.entries.map((e) => [e.name, e]));
  assert.deepEqual([byName['راتب'].repeat, byName['راتب'].skip, byName['راتب'].done], [true, [3], [0, 1]]);
  assert.equal(byName['خاتم'].cat, r.json.categories[0].id);
  assert.equal(byName['خاتم'].on, false);
  assert.equal(byName['سنة غريبة'].cat, 'other', 'unknown category falls back');
  assert.equal(Object.keys(byName).length, 3, 'old entry replaced');
  assert.equal((await c.post('/import', { nonsense: true })).status, 400);
  assert.equal((await c.get('/plan')).json.entries.length, 3, 'failed import left data alone');
});

test('import is atomic: a broken file does not leave a half-restored plan', async () => {
  const c = await user();
  await c.post('/entries', E({ name: 'keep me' }));
  const r = await c.post('/import', { items: [E({ name: 'ok' })], settings: { months: 999 } });
  assert.equal(r.status, 400);
  const after = (await c.get('/plan')).json;
  assert.deepEqual(after.entries.map((e) => e.name), ['keep me']);
});
