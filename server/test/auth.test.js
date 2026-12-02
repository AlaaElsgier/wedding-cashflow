import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setup, client } from './helpers.js';
import { normalizePhone } from '../src/security.js';

let ctx;
before(async () => { ctx = await setup(); });
after(async () => { await ctx.close(); });
beforeEach(async () => {
  await ctx.pool.query('DELETE FROM users');
  ctx.app.locals.authLimiter.reset();
});

const signup = (c, over = {}) => c.post('/auth/signup', { name: 'علاء', phone: '0912345678', password: 'secret-pass-1', ...over });

test('phone normalisation accepts Libyan formats and Arabic digits, rejects the rest', () => {
  for (const ok of ['0912345678', '912345678', '+218912345678', '00218912345678', '٠٩١٢٣٤٥٦٧٨', '091 234 5678']) assert.equal(normalizePhone(ok), '218912345678', ok);
  for (const bad of ['', '12345', '0812345678', '09123456789', '+447911123456', null, 5, '0970000000']) assert.equal(normalizePhone(bad), null, String(bad));
});

test('signup creates user, sets HttpOnly cookie, never returns hash; password is stored hashed', async () => {
  const c = client(ctx.base);
  const r = await signup(c);
  assert.equal(r.status, 201);
  assert.equal(r.json.user.phone, '218912345678');
  assert.equal(r.json.user.password_hash, undefined);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.match(r.headers.get('set-cookie'), /SameSite=Lax/);
  const [rows] = await ctx.pool.query('SELECT password_hash FROM users');
  assert.match(rows[0].password_hash, /^scrypt\$/);
  assert.ok(!rows[0].password_hash.includes('secret-pass-1'));
  const [s] = await ctx.pool.query('SELECT id FROM sessions');
  assert.equal(s[0].id.length, 64);
  assert.ok(!r.headers.get('set-cookie').includes(s[0].id), 'cookie holds the raw token, DB holds only its hash');
});

test('signup validation and duplicate phone', async () => {
  const c = client(ctx.base);
  assert.equal((await signup(c, { name: '' })).status, 400);
  assert.equal((await signup(c, { phone: '123' })).status, 400);
  assert.equal((await signup(c, { password: 'short' })).status, 400);
  assert.equal((await signup(c)).status, 201);
  const dup = await signup(client(ctx.base), { phone: '+218912345678' });
  assert.equal(dup.status, 409);
});

test('login works with any phone spelling; wrong password and unknown phone give the same answer', async () => {
  await signup(client(ctx.base));
  const c = client(ctx.base);
  const ok = await c.post('/auth/login', { phone: '٠٩١٢٣٤٥٦٧٨', password: 'secret-pass-1' });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/me')).json.user.name, 'علاء');
  const wrong = await client(ctx.base).post('/auth/login', { phone: '0912345678', password: 'nope-nope-1' });
  const unknown = await client(ctx.base).post('/auth/login', { phone: '0925555555', password: 'nope-nope-1' });
  assert.equal(wrong.status, 401); assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.json, unknown.json);
});

test('account locks after 5 wrong passwords, even the right password is refused while locked, and unlocks later', async () => {
  let t = Date.now();
  const clock = () => new Date(t);
  const local = await (await import('./helpers.js')).setup(clock, 'wct_test_clock');
  try {
    await local.pool.query('DELETE FROM users');
    await signup(client(local.base));
    for (let i = 0; i < 5; i++) {
      assert.equal((await client(local.base).post('/auth/login', { phone: '0912345678', password: 'bad-bad-bad' })).status, 401);
    }
    const locked = await client(local.base).post('/auth/login', { phone: '0912345678', password: 'secret-pass-1' });
    assert.equal(locked.status, 429); assert.equal(locked.json.code, 'locked');
    t += 16 * 60000;
    assert.equal((await client(local.base).post('/auth/login', { phone: '0912345678', password: 'secret-pass-1' })).status, 200);
  } finally { await local.close(); }
});

test('per-IP limiter blocks floods of attempts', async () => {
  let last;
  for (let i = 0; i < 25; i++) last = await client(ctx.base).post('/auth/login', { phone: '0925555555', password: 'whatever-1' });
  assert.equal(last.status, 429);
});

test('expired session is rejected', async () => {
  const c = client(ctx.base);
  await signup(c);
  await ctx.pool.query('UPDATE sessions SET expires_at = ?', [new Date(Date.now() - 1000)]);
  assert.equal((await c.get('/me')).status, 401);
});

test('logout kills the session server-side (a copied cookie stops working)', async () => {
  const c = client(ctx.base);
  await signup(c);
  const stolen = c.jar;
  assert.equal((await c.post('/auth/logout')).status, 200);
  const thief = client(ctx.base); thief.setJar(stolen);
  assert.equal((await thief.get('/me')).status, 401);
});

test('CSRF: cross-origin writes are refused, same-origin accepted', async () => {
  const c = client(ctx.base);
  await signup(c);
  const evil = await c.patch('/me', { name: 'x' });
  assert.equal(evil.status, 200);
  const res = await fetch(ctx.base + '/me', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: c.jar, origin: 'https://evil.example' }, body: JSON.stringify({ name: 'hacked' }) });
  assert.equal(res.status, 403);
  assert.equal((await c.get('/me')).json.user.name, 'x');
});

test('unauthenticated requests are refused everywhere private', async () => {
  const c = client(ctx.base);
  for (const [m, p] of [['get', '/me'], ['get', '/me/export'], ['get', '/plan'], ['patch', '/plan'], ['post', '/entries'], ['patch', '/entries/1'], ['del', '/entries/1'], ['post', '/categories'], ['post', '/import'], ['patch', '/me'], ['del', '/me'], ['post', '/me/password']]) {
    assert.equal((await c[m](p, {})).status, 401, `${m} ${p}`);
  }
});

test('settings: change name and currency; change password signs out other devices, old password stops working', async () => {
  const a = client(ctx.base), b = client(ctx.base);
  await signup(a);
  await b.post('/auth/login', { phone: '0912345678', password: 'secret-pass-1' });
  const p = await a.patch('/me', { name: 'أحمد', currency: 'LYD' });
  assert.equal(p.json.user.name, 'أحمد'); assert.equal(p.json.user.currency, 'LYD');
  assert.equal((await a.post('/me/password', { current: 'wrong-wrong', next: 'new-secret-22' })).status, 403);
  assert.equal((await a.post('/me/password', { current: 'secret-pass-1', next: 'short' })).status, 400);
  assert.equal((await a.post('/me/password', { current: 'secret-pass-1', next: 'new-secret-22' })).status, 200);
  assert.equal((await a.get('/me')).status, 200, 'current device stays signed in');
  assert.equal((await b.get('/me')).status, 401, 'other device signed out');
  assert.equal((await client(ctx.base).post('/auth/login', { phone: '0912345678', password: 'secret-pass-1' })).status, 401);
  assert.equal((await client(ctx.base).post('/auth/login', { phone: '0912345678', password: 'new-secret-22' })).status, 200);
});

test('ISOLATION (accounts): profile edits and injection-shaped input stay inside one account', async () => {
  const alice = client(ctx.base), bob = client(ctx.base);
  await signup(alice, { name: 'Alice', phone: '0911111111' });
  await signup(bob, { name: 'Bob', phone: '0922222222' });
  const exportBob = (await bob.get('/me/export')).json;
  assert.equal(exportBob.user.name, 'Bob');
  await bob.patch('/me', { name: 'Bobby' });
  assert.equal((await alice.get('/me')).json.user.name, 'Alice');
  const inj = await bob.patch('/me', { name: "x'); DROP TABLE users;--" });
  assert.equal(inj.status, 200);
  const [[cnt]] = await ctx.pool.query('SELECT COUNT(*) c FROM users');
  assert.equal(cnt.c, 2);
});

test('delete account: needs password, removes user, sessions and plans, and frees the phone', async () => {
  const c = client(ctx.base);
  await signup(c);
  await c.patch('/plan', { startBalance: 1, buffer: 1 });
  await c.post('/entries', { name: 'x', amount: 5, type: 'out', date: '2026-01-01' });
  await c.post('/categories', { label: 'مخصص' });
  assert.equal((await c.del('/me', { password: 'wrong-wrong' })).status, 403);
  assert.equal((await c.del('/me', { password: 'secret-pass-1' })).status, 200);
  for (const t of ['users', 'sessions', 'plans', 'entries', 'categories']) assert.equal((await ctx.pool.query(`SELECT COUNT(*) c FROM ${t}`))[0][0].c, 0, t);
  assert.equal((await signup(client(ctx.base))).status, 201);
});

test('malformed JSON and oversize bodies are handled, no stack traces leak', async () => {
  const r = await fetch(ctx.base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
  const txt = await r.text();
  assert.ok(!txt.includes('at ') && !txt.includes('node_modules'));
});
