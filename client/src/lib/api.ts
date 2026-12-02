export type User = { id: number; name: string; phone: string; currency: string; role: 'user' | 'admin'; createdAt: string };

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

const PREVIEW = Boolean(import.meta.env.VITE_PREVIEW);

// ---- Preview-only fake backend (lives in memory; only used for the shared design preview) ----
const mock = (() => {
  const users: Record<string, { u: User; pw: string }> = {};
  let me: string | null = null;
  const db = { plan: { startBalance: 0, startMonth: null as string | null, months: 12, buffer: 0 }, categories: [] as any[], entries: [] as any[] };
  let nextId = 1;
  const BUILTIN = ['wedding', 'house', 'living', 'income', 'other'];
  const asInt = (v: any) => Math.round(Number(v));
  const validDate = (s: any) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const [y, m, d] = s.split('-').map(Number); return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  const entryFrom = (b: any, old?: any, lenient = false) => {
    const e = { ...(old || { id: String(nextId++), on: true, repeat: false, times: null, skip: [], done: [], note: '', created: Date.now(), cat: 'other' }), ...b };
    if (!String(e.name || '').trim()) throw new ApiError(400, 'اكتب اسمًا لهذا الإدخال.');
    if (!(Number(e.amount) > 0)) throw new ApiError(400, 'أدخل مبلغًا أكبر من صفر.');
    if (e.type !== 'in' && e.type !== 'out') throw new ApiError(400, 'اختر دخل أو مصروف.');
    if (!validDate(e.date) || (!lenient && (Number(e.date.slice(0, 4)) < 2000 || Number(e.date.slice(0, 4)) > 2100))) throw new ApiError(400, 'اختر تاريخًا صحيحًا.');
    if (![...BUILTIN, ...db.categories.map((c) => c.id)].includes(e.cat)) throw new ApiError(400, 'تصنيف غير معروف.');
    e.name = String(e.name).trim().slice(0, 120); e.amount = Number(e.amount); if (!e.repeat) e.times = null;
    return e;
  };
  const norm = (p: string) => { const s = p.replace(/[\s+\-]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))); return /^09[1-6]\d{7}$/.test(s) ? '218' + s.slice(1) : /^2189[1-6]\d{7}$/.test(s) ? s : null; };
  const wait = () => new Promise((r) => setTimeout(r, 250));
  return async (method: string, path: string, body: any): Promise<any> => {
    await wait();
    const cur = () => { if (!me) throw new ApiError(401, 'سجّل الدخول أولًا.', 'unauthenticated'); return users[me]; };
    if (path === '/auth/signup') {
      const phone = norm(body.phone || ''); if (!body.name?.trim()) throw new ApiError(400, 'اكتب اسمك.'); if (!phone) throw new ApiError(400, 'رقم الهاتف غير صحيح. مثال: 0912345678');
      if ((body.password || '').length < 8) throw new ApiError(400, 'كلمة السر يجب أن تكون 8 أحرف على الأقل.'); if (users[phone]) throw new ApiError(409, 'هذا الرقم مسجّل مسبقًا. جرّب تسجيل الدخول.');
      users[phone] = { u: { id: Object.keys(users).length + 1, name: body.name.trim(), phone, currency: 'د.ل', role: 'user', createdAt: new Date().toISOString() }, pw: body.password }; me = phone; return { user: users[phone].u };
    }
    if (path === '/auth/login') { const phone = norm(body.phone || ''); const r = phone && users[phone]; if (!r || r.pw !== body.password) throw new ApiError(401, 'الرقم أو كلمة السر غير صحيحة.'); me = phone!; return { user: r.u }; }
    if (path === '/auth/logout') { me = null; return { ok: true }; }
    if (path === '/me' && method === 'GET') return { user: cur().u };
    if (path === '/me' && method === 'PATCH') { const r = cur(); if (body.name !== undefined) r.u = { ...r.u, name: body.name }; if (body.currency !== undefined) r.u = { ...r.u, currency: body.currency }; return { user: r.u }; }
    if (path === '/me/password') { const r = cur(); if (r.pw !== body.current) throw new ApiError(403, 'كلمة السر الحالية غير صحيحة.'); if ((body.next || '').length < 8) throw new ApiError(400, 'كلمة السر الجديدة يجب أن تكون 8 أحرف على الأقل.'); r.pw = body.next; return { ok: true }; }
    if (path === '/me/export') { const r = cur(); return { app: 'wedding-cashflow-tracker', version: 2, user: { name: r.u.name, currency: r.u.currency }, ...structuredClone(db) }; }
    if (path === '/plan' && method === 'GET') { cur(); return structuredClone(db); }
    if (path === '/plan' && method === 'PATCH') {
      cur();
      if (body.startBalance !== undefined) db.plan.startBalance = asInt(body.startBalance);
      if (body.startMonth !== undefined) { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.startMonth)) throw new ApiError(400, 'شهر البداية غير صحيح.'); db.plan.startMonth = body.startMonth; }
      if (body.months !== undefined) { if (!Number.isInteger(body.months) || body.months < 1 || body.months > 60) throw new ApiError(400, 'مدة الخطة غير صحيحة.'); db.plan.months = body.months; }
      if (body.buffer !== undefined) { if (!(asInt(body.buffer) >= 0)) throw new ApiError(400, 'الحد الأدنى غير صحيح.'); db.plan.buffer = asInt(body.buffer); }
      return { plan: { ...db.plan } };
    }
    if (path === '/entries' && method === 'POST') { cur(); const e = entryFrom(body); db.entries.push(e); return { entry: { ...e } }; }
    if (path.startsWith('/entries/')) {
      cur(); const id = path.slice(9); const i = db.entries.findIndex((e) => e.id === id);
      if (i < 0) throw new ApiError(404, 'غير موجود.');
      if (method === 'DELETE') { db.entries.splice(i, 1); return { ok: true }; }
      db.entries[i] = entryFrom(body, db.entries[i]); return { entry: { ...db.entries[i] } };
    }
    if (path === '/categories' && method === 'POST') {
      cur(); const label = String(body.label || '').trim().slice(0, 30); if (!label) throw new ApiError(400, 'اكتب اسم التصنيف.');
      if (db.categories.some((c) => c.label === label)) throw new ApiError(409, 'هذا التصنيف موجود بالفعل.');
      const c = { id: 'c' + nextId++, label, color: Number.isInteger(body.color) ? body.color : 0 }; db.categories.push(c); return { category: c };
    }
    if (path.startsWith('/categories/') && method === 'DELETE') { cur(); const id = path.slice(12); db.categories = db.categories.filter((c) => c.id !== id); db.entries.forEach((e) => { if (e.cat === id) e.cat = 'other'; }); return { ok: true }; }
    if (path === '/import' && method === 'POST') {
      cur(); const raw = Array.isArray(body.items) ? body.items : Array.isArray(body.entries) ? body.entries : null;
      if (!raw) throw new ApiError(400, 'هذا الملف ليس نسخة احتياطية صحيحة.');
      const st = body.settings || body.plan || {};
      db.plan = { startBalance: asInt(st.startBalance ?? 0) || 0, startMonth: st.startMonth ?? null, months: st.months ?? 12, buffer: asInt(st.buffer ?? 0) || 0 };
      const map = new Map<string, string>(); db.categories = [];
      for (const c of (body.cats || body.categories || [])) { const id = 'c' + nextId++; db.categories.push({ id, label: String(c.label || c.name), color: c.color ?? 0 }); map.set(String(c.id), id); }
      db.entries = []; let skipped = 0;
      for (const r of raw) { try { const cat = map.get(String(r.cat)) ?? r.cat; const e = entryFrom({ ...r, cat: [...BUILTIN, ...map.values()].includes(cat) ? cat : 'other', amount: Math.abs(Number(r.amount)), date: validDate(r.date) ? r.date : 'x' }, undefined, true); db.entries.push(e); } catch { skipped++; } }
      return { ...structuredClone(db), skipped };
    }
    if (path === '/me' && method === 'DELETE') { const r = cur(); if (r.pw !== body.password) throw new ApiError(403, 'كلمة السر غير صحيحة.'); delete users[me!]; me = null; return { ok: true }; }
    throw new ApiError(404, 'غير موجود.');
  };
})();

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  if (PREVIEW) return mock(method, path, body ?? {});
  let res: Response;
  try {
    res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.', 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'حدث خطأ. حاول مرة أخرى.', data.code);
  return data as T;
}
