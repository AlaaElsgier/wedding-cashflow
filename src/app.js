import express from 'express';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import { cleanSettingsPatch, cleanEntry, validDate as validDate2, rowToEntry, entryToCols, BUILTIN_CATS, LIMITS } from './plan.js';
import { hashPassword, verifyPassword, DUMMY_HASH, newToken, tokenId, normalizePhone, createLimiter } from './security.js';

const COOKIE = 'wct_sid';
const err = (res, status, message, code) => res.status(status).json({ error: message, code });

const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, currency: u.currency, role: u.role, createdAt: u.created_at });

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');

export function createApp({ pool, now = () => new Date(), cfg = config } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (cfg.trustProxy) app.set('trust proxy', cfg.trustProxy);

  const authLimiter = createLimiter(20, 15 * 60 * 1000);
  app.locals.authLimiter = authLimiter;

  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));

  // --- CSRF guard: JSON bodies only + same-origin check on anything that changes data.
  api.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      let host;
      try { host = new URL(origin).host; } catch { return err(res, 403, 'طلب غير مسموح.', 'bad_origin'); }
      if (host !== req.get('host')) return err(res, 403, 'طلب غير مسموح.', 'bad_origin');
    }
    if (req.get('content-length') !== '0' && req.body && Object.keys(req.body).length === 0 && req.is('application/json') === false && req.method !== 'DELETE') {
      return err(res, 415, 'نوع المحتوى غير مدعوم.', 'bad_type');
    }
    next();
  });

  // --- sessions
  async function createSession(res, userId) {
    const token = newToken();
    const created = now();
    const expires = new Date(created.getTime() + cfg.sessionDays * 86400000);
    await pool.query('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?,?,?,?)', [tokenId(token), userId, created, expires]);
    const parts = [`${COOKIE}=${token}`, 'HttpOnly', 'SameSite=Lax', `Path=${cfg.basePath || '/'}`, `Max-Age=${cfg.sessionDays * 86400}`];
    if (cfg.production) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }
  const clearCookie = (res) => res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=${cfg.basePath || '/'}; Max-Age=0${cfg.production ? '; Secure' : ''}`);

  async function requireUser(req, res, next) {
    try {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (!token) return err(res, 401, 'سجّل الدخول أولًا.', 'unauthenticated');
      const [rows] = await pool.query(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?`,
        [tokenId(token), now()],
      );
      if (!rows[0]) { clearCookie(res); return err(res, 401, 'انتهت الجلسة. سجّل الدخول من جديد.', 'unauthenticated'); }
      req.user = rows[0];
      req.sessionId = tokenId(token);
      next();
    } catch (e) { next(e); }
  }

  const limitAuth = (req, res, next) => (authLimiter.hit(req.ip) ? next() : err(res, 429, 'محاولات كثيرة. حاول بعد قليل.', 'rate_limited'));

  // --- auth
  api.post('/auth/signup', limitAuth, async (req, res, next) => {
    try {
      const name = cleanText(req.body?.name, 80);
      const phone = normalizePhone(req.body?.phone);
      const password = req.body?.password;
      if (!name) return err(res, 400, 'اكتب اسمك.', 'bad_name');
      if (!phone) return err(res, 400, 'رقم الهاتف غير صحيح. مثال: 0912345678', 'bad_phone');
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) return err(res, 400, 'كلمة السر يجب أن تكون 8 أحرف على الأقل.', 'bad_password');
      const hash = await hashPassword(password);
      let id;
      try {
        const [r] = await pool.query('INSERT INTO users (phone, name, password_hash, created_at, last_login_at) VALUES (?,?,?,?,?)', [phone, name, hash, now(), now()]);
        id = r.insertId;
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') return err(res, 409, 'هذا الرقم مسجّل مسبقًا. جرّب تسجيل الدخول.', 'phone_taken');
        throw e;
      }
      await createSession(res, id);
      const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [id]);
      res.status(201).json({ user: publicUser(rows[0]) });
    } catch (e) { next(e); }
  });

  api.post('/auth/login', limitAuth, async (req, res, next) => {
    try {
      const phone = normalizePhone(req.body?.phone);
      const password = req.body?.password;
      const fail = () => err(res, 401, 'الرقم أو كلمة السر غير صحيحة.', 'bad_credentials');
      if (!phone || typeof password !== 'string' || password.length > 128) { await verifyPassword('x', DUMMY_HASH); return fail(); }
      const [rows] = await pool.query('SELECT * FROM users WHERE phone = ?', [phone]);
      const u = rows[0];
      if (!u) { await verifyPassword(password, DUMMY_HASH); return fail(); }
      if (u.locked_until && new Date(u.locked_until) > now()) return err(res, 429, 'تم إيقاف المحاولات مؤقتًا. حاول بعد 15 دقيقة.', 'locked');
      const ok = await verifyPassword(password, u.password_hash);
      if (!ok) {
        const n = u.failed_logins + 1;
        const lock = n >= cfg.maxFailedLogins ? new Date(now().getTime() + cfg.lockMinutes * 60000) : null;
        await pool.query('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', [lock ? 0 : n, lock, u.id]);
        return fail();
      }
      await pool.query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', [now(), u.id]);
      await createSession(res, u.id);
      res.json({ user: publicUser(u) });
    } catch (e) { next(e); }
  });

  api.post('/auth/logout', async (req, res, next) => {
    try {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (token) await pool.query('DELETE FROM sessions WHERE id = ?', [tokenId(token)]);
      clearCookie(res);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // --- me
  api.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

  api.patch('/me', requireUser, async (req, res, next) => {
    try {
      const sets = [], vals = [];
      if (req.body?.name !== undefined) {
        const name = cleanText(req.body.name, 80);
        if (!name) return err(res, 400, 'اكتب اسمك.', 'bad_name');
        sets.push('name = ?'); vals.push(name);
      }
      if (req.body?.currency !== undefined) {
        const cur = cleanText(req.body.currency, 8);
        if (!cur) return err(res, 400, 'اكتب رمز العملة.', 'bad_currency');
        sets.push('currency = ?'); vals.push(cur);
      }
      if (!sets.length) return err(res, 400, 'لا يوجد ما يُحدَّث.', 'empty');
      await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...vals, req.user.id]);
      const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
      res.json({ user: publicUser(rows[0]) });
    } catch (e) { next(e); }
  });

  api.post('/me/password', requireUser, limitAuth, async (req, res, next) => {
    try {
      const { current, next: nextPw } = req.body || {};
      if (typeof current !== 'string' || !(await verifyPassword(current, req.user.password_hash))) return err(res, 403, 'كلمة السر الحالية غير صحيحة.', 'bad_current');
      if (typeof nextPw !== 'string' || nextPw.length < 8 || nextPw.length > 128) return err(res, 400, 'كلمة السر الجديدة يجب أن تكون 8 أحرف على الأقل.', 'bad_password');
      await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(nextPw), req.user.id]);
      await pool.query('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [req.user.id, req.sessionId]); // sign out other devices
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  api.get('/me/export', requireUser, async (req, res, next) => {
    try {
      const data = await loadAll(req.user.id);
      res.setHeader('Content-Disposition', 'attachment; filename="wedding-cashflow-backup.json"');
      res.json({ app: 'wedding-cashflow-tracker', version: 2, exportedAt: now().toISOString(), user: { name: req.user.name, currency: req.user.currency }, ...data });
    } catch (e) { next(e); }
  });

  api.delete('/me', requireUser, limitAuth, async (req, res, next) => {
    try {
      const pw = req.body?.password;
      if (typeof pw !== 'string' || !(await verifyPassword(pw, req.user.password_hash))) return err(res, 403, 'كلمة السر غير صحيحة.', 'bad_current');
      await pool.query('DELETE FROM users WHERE id = ?', [req.user.id]); // sessions + plans cascade
      clearCookie(res);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // --- plan, categories, entries. Every query is scoped by the signed-in user's id; ids are never trusted from the client.
  const planOut = (r) => ({ startBalance: r ? Number(r.start_balance) : 0, startMonth: r ? r.start_month : null, months: r ? r.months : 12, buffer: r ? Number(r.buffer) : 0 });
  const catOut = (r) => ({ id: 'c' + r.id, label: r.label, color: r.color });

  async function loadAll(uid) {
    const [[p], [cats], [rows]] = await Promise.all([
      pool.query('SELECT * FROM plans WHERE user_id = ?', [uid]),
      pool.query('SELECT * FROM categories WHERE user_id = ? ORDER BY id', [uid]),
      pool.query('SELECT * FROM entries WHERE user_id = ? ORDER BY date, id', [uid]),
    ]);
    return { plan: planOut(p[0]), categories: cats.map(catOut), entries: rows.map(rowToEntry) };
  }

  const entryId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

  api.get('/plan', requireUser, async (req, res, next) => {
    try { res.json(await loadAll(req.user.id)); } catch (e) { next(e); }
  });

  api.patch('/plan', requireUser, async (req, res, next) => {
    try {
      const { value, error } = cleanSettingsPatch(req.body);
      if (error) return err(res, 400, error, 'bad_plan');
      const cur = (await pool.query('SELECT * FROM plans WHERE user_id = ?', [req.user.id]))[0][0];
      const m = { ...planOut(cur), ...value };
      await pool.query(
        `INSERT INTO plans (user_id, start_balance, start_month, months, buffer, updated_at) VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE start_balance = VALUES(start_balance), start_month = VALUES(start_month), months = VALUES(months), buffer = VALUES(buffer), updated_at = VALUES(updated_at)`,
        [req.user.id, m.startBalance, m.startMonth, m.months, m.buffer, now()],
      );
      res.json({ plan: m });
    } catch (e) { next(e); }
  });

  api.post('/categories', requireUser, async (req, res, next) => {
    try {
      const label = cleanText(req.body?.label, 30);
      if (!label) return err(res, 400, 'اكتب اسم التصنيف.', 'bad_category');
      const color = Number.isInteger(req.body?.color) && req.body.color >= 0 && req.body.color < 12 ? req.body.color : 0;
      const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM categories WHERE user_id = ?', [req.user.id]);
      if (n >= LIMITS.categories) return err(res, 400, 'وصلت إلى الحد الأقصى للتصنيفات.', 'too_many');
      try {
        const [r] = await pool.query('INSERT INTO categories (user_id, label, color) VALUES (?,?,?)', [req.user.id, label, color]);
        res.status(201).json({ category: { id: 'c' + r.insertId, label, color } });
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') return err(res, 409, 'هذا التصنيف موجود بالفعل.', 'duplicate');
        throw e;
      }
    } catch (e) { next(e); }
  });

  api.delete('/categories/:id', requireUser, async (req, res, next) => {
    try {
      const id = /^c\d+$/.test(req.params.id) ? Number(req.params.id.slice(1)) : null;
      if (!id) return err(res, 400, 'تصنيف غير صحيح.', 'bad_category');
      const [r] = await pool.query('DELETE FROM categories WHERE id = ? AND user_id = ?', [id, req.user.id]);
      if (!r.affectedRows) return err(res, 404, 'غير موجود.', 'not_found');
      await pool.query("UPDATE entries SET cat = 'other', updated_at = ? WHERE user_id = ? AND cat = ?", [now(), req.user.id, 'c' + id]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  async function userCats(uid) {
    const [cats] = await pool.query('SELECT id FROM categories WHERE user_id = ?', [uid]);
    return [...BUILTIN_CATS, ...cats.map((c) => 'c' + c.id)];
  }

  api.post('/entries', requireUser, async (req, res, next) => {
    try {
      const { value, error } = cleanEntry(req.body, { knownCats: await userCats(req.user.id) });
      if (error) return err(res, 400, error, 'bad_entry');
      const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM entries WHERE user_id = ?', [req.user.id]);
      if (n >= LIMITS.entries) return err(res, 400, 'وصلت إلى الحد الأقصى للإدخالات.', 'too_many');
      const t = now();
      const cols = { ...entryToCols(value), user_id: req.user.id, created_at: t, updated_at: t };
      const [r] = await pool.query('INSERT INTO entries SET ?', [cols]);
      const [rows] = await pool.query('SELECT * FROM entries WHERE id = ? AND user_id = ?', [r.insertId, req.user.id]);
      res.status(201).json({ entry: rowToEntry(rows[0]) });
    } catch (e) { next(e); }
  });

  api.patch('/entries/:id', requireUser, async (req, res, next) => {
    try {
      const id = entryId(req.params.id);
      if (!id) return err(res, 400, 'إدخال غير صحيح.', 'bad_entry');
      const { value, error } = cleanEntry(req.body, { partial: true, knownCats: await userCats(req.user.id) });
      if (error) return err(res, 400, error, 'bad_entry');
      const cols = entryToCols(value);
      if (Object.keys(cols).length) {
        const [r] = await pool.query('UPDATE entries SET ?, updated_at = ? WHERE id = ? AND user_id = ?', [cols, now(), id, req.user.id]);
        if (!r.affectedRows) return err(res, 404, 'غير موجود.', 'not_found');
      }
      const [rows] = await pool.query('SELECT * FROM entries WHERE id = ? AND user_id = ?', [id, req.user.id]);
      if (!rows.length) return err(res, 404, 'غير موجود.', 'not_found');
      res.json({ entry: rowToEntry(rows[0]) });
    } catch (e) { next(e); }
  });

  api.delete('/entries/:id', requireUser, async (req, res, next) => {
    try {
      const id = entryId(req.params.id);
      if (!id) return err(res, 400, 'إدخال غير صحيح.', 'bad_entry');
      const [r] = await pool.query('DELETE FROM entries WHERE id = ? AND user_id = ?', [id, req.user.id]);
      if (!r.affectedRows) return err(res, 404, 'غير موجود.', 'not_found');
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // Replace everything the user has with the contents of a backup (same shape as the old planner's file or our own export).
  api.post('/import', requireUser, async (req, res, next) => {
    const b = req.body || {};
    const src = b.settings || b.plan || {};
    const rawEntries = Array.isArray(b.items) ? b.items : Array.isArray(b.entries) ? b.entries : null;
    if (!rawEntries) return err(res, 400, 'هذا الملف ليس نسخة احتياطية صحيحة.', 'bad_import');
    if (rawEntries.length > LIMITS.entries) return err(res, 400, 'عدد الإدخالات في الملف كبير جدًا.', 'too_many');
    const settings = cleanSettingsPatch({
      startBalance: src.startBalance ?? 0, startMonth: src.startMonth ?? undefined, months: src.months ?? 12, buffer: src.buffer ?? 0,
    });
    if (settings.error) return err(res, 400, 'إعدادات الخطة في الملف غير صحيحة.', 'bad_import');
    const rawCats = (Array.isArray(b.cats) ? b.cats : Array.isArray(b.categories) ? b.categories : []).slice(0, LIMITS.categories);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const uid = req.user.id;
      await conn.query('DELETE FROM entries WHERE user_id = ?', [uid]);
      await conn.query('DELETE FROM categories WHERE user_id = ?', [uid]);
      const catMap = new Map();
      for (const c of rawCats) {
        const label = cleanText(c?.label ?? c?.name, 30);
        if (!label) continue;
        const color = Number.isInteger(c.color) && c.color >= 0 && c.color < 12 ? c.color : 0;
        try {
          const [r] = await conn.query('INSERT INTO categories (user_id, label, color) VALUES (?,?,?)', [uid, label, color]);
          catMap.set(String(c.id ?? c.key ?? label), 'c' + r.insertId);
        } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
      }
      const known = [...BUILTIN_CATS, ...catMap.values()];
      let skipped = 0; const t = now();
      for (const raw of rawEntries) {
        const mapped = { ...raw, cat: catMap.get(String(raw?.cat)) ?? raw?.cat };
        const { value } = cleanEntry(mapped, { lenient: true, knownCats: known });
        if (!value || !value.date || !validDate2(value.date)) { skipped++; continue; }
        await conn.query('INSERT INTO entries SET ?', [{ ...entryToCols(value), user_id: uid, created_at: t, updated_at: t }]);
      }
      const m = { ...planOut(null), ...settings.value };
      await conn.query(
        `INSERT INTO plans (user_id, start_balance, start_month, months, buffer, updated_at) VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE start_balance = VALUES(start_balance), start_month = VALUES(start_month), months = VALUES(months), buffer = VALUES(buffer), updated_at = VALUES(updated_at)`,
        [uid, m.startBalance, m.startMonth, m.months, m.buffer, t],
      );
      await conn.commit();
      res.json({ ...(await loadAll(uid)), skipped });
    } catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); }
  });

  // --- admin: aggregate numbers only. No names, phones, entry names or amounts ever leave this route.
  const requireAdmin = (req, res, next) => (req.user.role === 'admin' ? next() : err(res, 403, 'غير مسموح.', 'forbidden'));
  api.get('/admin/stats', requireUser, requireAdmin, async (req, res, next) => {
    try {
      const t = now(), day = 86400000;
      const ago = (n) => new Date(t.getTime() - n * day);
      const one = async (sql, p = []) => Object.values((await pool.query(sql, p))[0][0])[0];
      const [users, new7, new30, active7, active30, withEntries, entries, customCats] = await Promise.all([
        one('SELECT COUNT(*) FROM users'),
        one('SELECT COUNT(*) FROM users WHERE created_at >= ?', [ago(7)]),
        one('SELECT COUNT(*) FROM users WHERE created_at >= ?', [ago(30)]),
        one('SELECT COUNT(*) FROM users WHERE last_login_at >= ?', [ago(7)]),
        one('SELECT COUNT(*) FROM users WHERE last_login_at >= ?', [ago(30)]),
        one('SELECT COUNT(DISTINCT user_id) FROM entries'),
        one('SELECT COUNT(*) FROM entries'),
        one('SELECT COUNT(*) FROM categories'),
      ]);
      const [rows] = await pool.query('SELECT created_at FROM users WHERE created_at >= ?', [ago(29)]);
      const perDay = new Map();
      for (const r of rows) { const k = new Date(r.created_at).toISOString().slice(0, 10); perDay.set(k, (perDay.get(k) || 0) + 1); }
      const signups = [];
      for (let i = 29; i >= 0; i--) { const k = ago(i).toISOString().slice(0, 10); signups.push({ day: k, n: perDay.get(k) || 0 }); }
      res.json({
        generatedAt: t.toISOString(), users: Number(users), new7: Number(new7), new30: Number(new30), active7: Number(active7), active30: Number(active30),
        usersWithEntries: Number(withEntries), entries: Number(entries), customCategories: Number(customCats),
        avgEntriesPerActivePlan: Number(withEntries) ? Math.round((Number(entries) / Number(withEntries)) * 10) / 10 : 0,
        signups,
      });
    } catch (e) { next(e); }
  });

  api.use((req, res) => err(res, 404, 'غير موجود.', 'not_found'));
  api.use((e, req, res, _next) => {
    if (e.type === 'entity.parse.failed') return err(res, 400, 'بيانات غير صالحة.', 'bad_json');
    if (e.type === 'entity.too.large') return err(res, 413, 'الحجم كبير جدًا.', 'too_large');
    console.error(e);
    err(res, 500, 'حدث خطأ. حاول مرة أخرى.', 'server_error');
  });

  const root = express.Router();
  root.use('/api', api);
  if (existsSync(cfg.staticDir)) {
    root.use(express.static(cfg.staticDir, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (/(index\.html|sw\.js|manifest\.webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));
    root.get('*', (req, res) => res.sendFile('index.html', { root: cfg.staticDir }));
  }
  app.use(cfg.basePath || '/', root);
  return app;
}
