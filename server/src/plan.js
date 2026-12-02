// Validation + (de)serialisation for plan settings, categories and entries. Pure functions, no DB.
export const BUILTIN_CATS = ['wedding', 'house', 'living', 'income', 'other'];
export const LIMITS = { entries: 3000, categories: 20, months: 60 };

const isInt = (n) => Number.isInteger(n);
const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
}
function daysIn(y, m) {
  if (m === 2) return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

const intList = (v) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => isInt(n) && n >= 0 && n < 600))].sort((a, b) => a - b).slice(0, 600) : []);

/** Settings patch. Returns { value } (only the fields given) or { error }. */
export function cleanSettingsPatch(b = {}) {
  const out = {};
  if (b.startBalance !== undefined) {
    const n = Math.round(Number(b.startBalance));
    if (!Number.isFinite(n) || Math.abs(n) > 1e12) return { error: 'الرصيد الافتتاحي غير صحيح.' };
    out.startBalance = n;
  }
  if (b.startMonth !== undefined) {
    if (typeof b.startMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.startMonth) || Number(b.startMonth.slice(0, 4)) < 1900) return { error: 'شهر البداية غير صحيح.' };
    out.startMonth = b.startMonth;
  }
  if (b.months !== undefined) {
    const n = Number(b.months);
    if (!isInt(n) || n < 1 || n > LIMITS.months) return { error: 'مدة الخطة غير صحيحة.' };
    out.months = n;
  }
  if (b.buffer !== undefined) {
    const n = Math.round(Number(b.buffer));
    if (!Number.isFinite(n) || n < 0 || n > 1e12) return { error: 'الحد الأدنى غير صحيح.' };
    out.buffer = n;
  }
  return { value: out };
}

/**
 * Entry fields from a request body. `partial` = PATCH (only fields present are validated/returned).
 * `lenient` = import mode: tolerate sloppy old data (negative amounts become positive, unknown categories -> other, long names cut).
 */
export function cleanEntry(b = {}, { partial = false, lenient = false, knownCats = BUILTIN_CATS } = {}) {
  const out = {};
  const has = (k) => b[k] !== undefined;
  if (!partial || has('name')) {
    const name = cleanText(b.name, 120) || (lenient ? 'بدون اسم' : '');
    if (!name) return { error: 'اكتب اسمًا لهذا الإدخال.' };
    out.name = name;
  }
  if (!partial || has('amount')) {
    let n = Number(b.amount);
    if (lenient) n = Math.abs(n);
    n = Math.round(n * 1000) / 1000;
    if (!Number.isFinite(n) || n < 0 || n > 1e12 || (!lenient && n === 0)) return { error: 'أدخل مبلغًا أكبر من صفر.' };
    out.amount = n;
  }
  if (!partial || has('type')) {
    if (b.type !== 'in' && b.type !== 'out') return { error: 'اختر دخل أو مصروف.' };
    out.type = b.type;
  }
  if (!partial || has('date')) {
    if (!validDate(b.date)) return { error: 'اختر تاريخًا صحيحًا.' };
    const yr = Number(b.date.slice(0, 4));
    if (!lenient && (yr < 2000 || yr > 2100)) return { error: 'السنة يجب أن تكون بين 2000 و2100.' };
    out.date = b.date;
  }
  if (!partial || has('cat')) {
    out.cat = knownCats.includes(b.cat) ? b.cat : 'other';
    if (!lenient && b.cat !== undefined && !knownCats.includes(b.cat)) return { error: 'تصنيف غير معروف.' };
  }
  if (!partial || has('on')) out.on = b.on !== false;
  if (!partial || has('repeat')) out.repeat = !!b.repeat;
  if (!partial || has('times')) {
    const t = b.times === null || b.times === undefined || b.times === '' ? null : Number(b.times);
    if (t !== null && !(isInt(t) && t >= 1 && t <= 120)) {
      if (!lenient) return { error: 'عدد الأشهر يجب أن يكون من 1 إلى 120، أو اتركه فارغًا.' };
      out.times = null;
    } else out.times = t;
  }
  if (!partial || has('skip')) out.skip = intList(b.skip);
  if (!partial || has('done')) out.done = intList(b.done);
  if (!partial || has('note')) out.note = cleanText(b.note, 500);
  if (out.repeat === false) out.times = null;
  return { value: out };
}

export const rowToEntry = (r) => ({
  id: String(r.id), name: r.name, amount: Number(r.amount), type: r.type, date: r.date, cat: r.cat,
  on: !!r.is_on, repeat: !!r.is_repeat, times: r.times === null ? null : Number(r.times),
  skip: JSON.parse(r.skip || '[]'), done: JSON.parse(r.done || '[]'), note: r.note, created: new Date(r.created_at).getTime(),
});

export const entryToCols = (e) => {
  const m = { name: e.name, amount: e.amount, type: e.type, date: e.date, cat: e.cat, is_on: e.on === undefined ? undefined : +e.on, is_repeat: e.repeat === undefined ? undefined : +e.repeat, times: e.times, skip: e.skip === undefined ? undefined : JSON.stringify(e.skip), done: e.done === undefined ? undefined : JSON.stringify(e.done), note: e.note };
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined));
};
