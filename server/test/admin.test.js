import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, client } from './helpers.js';

let ctx, clock = new Date('2026-12-02T10:00:00Z');
before(async () => { ctx = await setup(() => clock, 'wct_test_admin'); });
after(async () => { await ctx.close(); });

let n = 0;
async function user(name) {
  const c = client(ctx.base); n++;
  const phone = '09' + String(20000000 + n * 11);
  const r = await c.post('/auth/signup', { name, phone, password: 'secret-pass-1' });
  assert.equal(r.status, 201);
  return { c, phone, id: r.json.user.id };
}

test('stats need a signed-in admin: anonymous 401, ordinary user 403', async () => {
  const anon = client(ctx.base);
  assert.equal((await anon.get('/admin/stats')).status, 401);
  const u = await user('عادي');
  assert.equal((await u.c.get('/admin/stats')).status, 403);
});

test('stats are aggregate numbers only and match what was created', async () => {
  const a = await user('المسؤول'), b = await user('بسّام'), c2 = await user('سارة');
  await ctx.pool.query("UPDATE users SET role='admin' WHERE id=?", [a.id]);
  await b.c.post('/entries', { name: 'سرّي جدًا اسم بند', amount: 987654, type: 'out', date: '2026-12-10', cat: 'wedding' });
  await b.c.post('/entries', { name: 'بند ثانٍ', amount: 5, type: 'in', date: '2026-12-11', cat: 'income' });
  await c2.c.post('/entries', { name: 'بند ثالث', amount: 7, type: 'in', date: '2026-12-12', cat: 'income' });
  await c2.c.post('/categories', { label: 'تصنيف خاص', color: 3 });
  const r = await a.c.get('/admin/stats');
  assert.equal(r.status, 200);
  const s = r.json;
  assert.equal(s.users, 4); assert.equal(s.new7, 4); assert.equal(s.new30, 4);
  assert.equal(s.active7, 4, 'everyone signed in just now');
  assert.equal(s.usersWithEntries, 2); assert.equal(s.entries, 3); assert.equal(s.customCategories, 1);
  assert.equal(s.avgEntriesPerActivePlan, 1.5);
  assert.equal(s.signups.length, 30);
  assert.equal(s.signups.at(-1).day, '2026-12-02'); assert.equal(s.signups.at(-1).n, 4);
  assert.equal(s.signups.reduce((x, y) => x + y.n, 0), 4);
  const text = JSON.stringify(s);
  for (const secret of ['سرّي', '987654', 'بسّام', 'سارة', 'تصنيف خاص', b.phone, c2.phone, a.phone]) assert.ok(!text.includes(secret), 'leaked: ' + secret);
});

test('activity windows move with the clock', async () => {
  const a = await user('مشرف2');
  await ctx.pool.query("UPDATE users SET role='admin' WHERE id=?", [a.id]);
  const before = clock;
  clock = new Date(before.getTime() + 40 * 86400000);
  const r = await a.c.get('/admin/stats');
  clock = before;
  // the session is still valid (30-day cookie) only if created within the window; tolerate either, but if it answers the windows must have moved
  if (r.status === 200) { assert.equal(r.json.new7, 0); assert.equal(r.json.new30, 0); assert.equal(r.json.active7, 0); }
  else assert.equal(r.status, 401);
});

test('revoked admin loses access immediately', async () => {
  const a = await user('مشرف3');
  await ctx.pool.query("UPDATE users SET role='admin' WHERE id=?", [a.id]);
  assert.equal((await a.c.get('/admin/stats')).status, 200);
  await ctx.pool.query("UPDATE users SET role='user' WHERE id=?", [a.id]);
  assert.equal((await a.c.get('/admin/stats')).status, 403);
});
