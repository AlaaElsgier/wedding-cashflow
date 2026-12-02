/**
 * The planner's maths. Ported from the original planner so numbers match exactly.
 * Pure functions only (no DOM, no network) so it can be unit-tested against real backups.
 *
 * Month index  mi = year*12 + (month-1).  An entry is one row; a repeating entry shows up once per month.
 * Each occurrence is: off (hidden) | done | late (date passed, not done) | today | due.
 * Treasury = opening balance + done income - done expenses.
 * The balance line puts every occurrence on its "effective date": done ones on their own date (or today if ticked early),
 * not-done ones on their date, or on today when they are already late. Past months therefore close at what really happened.
 */

export type EntryType = 'in' | 'out';
export type Entry = {
  id: string; name: string; amount: number; type: EntryType; date: string; cat: string;
  on: boolean; repeat: boolean; times: number | null; skip: number[]; done: number[]; note: string; created: number;
};
export type Settings = { startBalance: number; startMonth: string; months: number; buffer: number };
export type Category = { id: string; label: string; color: number };
export type Status = 'off' | 'done' | 'late' | 'today' | 'due';
export type Occ = { it: Entry; k: number; mi: number; date: string; done: boolean; status: Status; eff: string; counted: boolean; after?: number };
export type MonthCalc = { mi: number; inn: number; out: number; close: number; occ: Occ[]; counted: number; doneN: number; lateN: number; carried: number };

export const BUILTIN_CATS = [
  { id: 'wedding', label: 'العرس' },
  { id: 'house', label: 'البيت' },
  { id: 'living', label: 'المعيشة' },
  { id: 'income', label: 'الدخل' },
  { id: 'other', label: 'أخرى' },
] as const;
export const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/* ---------- Arabic counting words ---------- */
export const entriesText = (n: number) => (n === 1 ? 'إدخال واحد' : n === 2 ? 'إدخالان' : n >= 3 && n <= 10 ? `${n} إدخالات` : `${n} إدخالًا`);
export const monthsCount = (n: number) => (n === 1 ? 'شهر واحد' : n === 2 ? 'شهران' : n >= 3 && n <= 10 ? `${n} أشهر` : `${n} شهرًا`);
export const daysText = (n: number) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يومًا`);
export const monthsBy = (n: number) => (n === 1 ? 'شهرًا واحدًا' : n === 2 ? 'شهرين' : n >= 3 && n <= 10 ? `${n} أشهر` : `${n} شهرًا`);

/* ---------- dates (plain strings, UTC math) ---------- */
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
export const parseDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
export const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const miOf = (s: string) => { const { y, m } = parseDate(s); return y * 12 + m - 1; };
export const miToYm = (mi: number) => `${String(Math.floor(mi / 12)).padStart(4, '0')}-${pad((mi % 12) + 1)}`;
export const ymToMi = (ym: string) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1; };
export const dateInMonth = (mi: number, day: number) => { const y = Math.floor(mi / 12), m = (mi % 12) + 1; return ymd(y, m, Math.min(day, dim(y, m))); };
export const dayNum = (s: string) => { const { y, m, d } = parseDate(s); return Date.UTC(y, m - 1, d) / 864e5; };
export const monthName = (mi: number) => MONTH_NAMES[mi % 12];
export const monthLong = (mi: number) => `${MONTH_NAMES[mi % 12]} ${Math.floor(mi / 12)}`;
export const dayLabel = (s: string) => { const { m, d } = parseDate(s); return `${d} ${MONTH_NAMES[m - 1]}`; };
export const dayLabelY = (s: string) => { const { y, m, d } = parseDate(s); return `${d} ${MONTH_NAMES[m - 1]} ${y}`; };
export const todayString = (now = new Date()) => ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());

/** Whole dinars, Latin digits, thousands separators, real minus sign. */
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export function money(n: number, sign = false): string {
  const r = Math.round(n), s = nf.format(Math.abs(r));
  if (r < 0) return '−' + s;
  if (sign && r > 0) return '+' + s;
  return s;
}
/** Accepts Arabic-Indic digits, separators and spaces. NaN when empty or not a number. */
export function parseAmount(v: string): number {
  const t = String(v).trim().replace(/[,\s٬]/g, '').replace(/−/g, '-').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.');
  if (t === '' || t === '-') return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
export const inputMoney = (n: number) => (n < 0 ? '-' : '') + nf.format(Math.abs(Math.round(n)));

export type Calc = ReturnType<typeof compute>;

export function compute(s: Settings, items: Entry[], todayStr: string) {
  const startMI = ymToMi(s.startMonth), endMI = startMI + s.months - 1;
  const startDate = miToYm(startMI) + '-01', endDate = dateInMonth(endMI, 31);
  const pivot = todayStr < startDate ? startDate : todayStr > endDate ? endDate : todayStr;
  const pivotMI = miOf(pivot), todayInPlan = todayStr >= startDate && todayStr <= endDate;
  const months: MonthCalc[] = [];
  for (let mi = startMI; mi <= endMI; mi++) months.push({ mi, inn: 0, out: 0, close: 0, occ: [], counted: 0, doneN: 0, lateN: 0, carried: 0 });
  const occ: Occ[] = [];
  const outsideIds: string[] = [];
  for (const it of items) {
    const base = miOf(it.date), day = parseDate(it.date).d;
    const n = it.repeat ? it.times || Infinity : 1;
    let any = false;
    for (let k = 0; k < n; k++) {
      const mi = base + k;
      if (mi > endMI) break;
      if (mi < startMI) continue;
      any = true;
      if (it.repeat && it.skip.length && it.skip.includes(k)) continue; // removed from this month only
      const date = dateInMonth(mi, day);
      const done = it.done.includes(k);
      const status: Status = !it.on ? 'off' : done ? 'done' : date < todayStr ? 'late' : date === todayStr ? 'today' : 'due';
      const eff = done ? (date < pivot ? date : pivot) : date < pivot ? pivot : date;
      occ.push({ it, k, mi, date, done, status, eff, counted: it.on });
    }
    if (!any) outsideIds.push(it.id);
  }
  occ.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.it.type !== b.it.type ? (a.it.type === 'in' ? -1 : 1) : a.it.name.localeCompare(b.it.name, 'ar')));

  let tin = 0, tout = 0, offIn = 0, offOut = 0, doneIn = 0, doneOut = 0, lateIn = 0, lateOut = 0;
  const offIds = new Set<string>(), activeIds = new Set<string>();
  const lateList: Occ[] = [], todayList: Occ[] = [];
  const cat: Record<string, { inn: number; out: number; ids: Set<string> }> = {};
  const bucket = (id: string) => (cat[id] ||= { inn: 0, out: 0, ids: new Set() });
  for (const o of occ) {
    const m = months[o.mi - startMI], a = o.it.amount, isIn = o.it.type === 'in';
    m.occ.push(o);
    bucket(o.it.cat).ids.add(o.it.id);
    if (!o.counted) { if (isIn) offIn += a; else offOut += a; offIds.add(o.it.id); continue; }
    activeIds.add(o.it.id);
    m.counted++;
    if (isIn) { tin += a; bucket(o.it.cat).inn += a; } else { tout += a; bucket(o.it.cat).out += a; }
    if (o.done) { m.doneN++; if (isIn) doneIn += a; else doneOut += a; }
    else if (o.status === 'late') { m.lateN++; lateList.push(o); if (isIn) lateIn += a; else lateOut += a; }
    else if (o.status === 'today') todayList.push(o);
  }
  const treasury = s.startBalance + doneIn - doneOut;

  const flow = occ.filter((o) => o.counted).sort((a, b) =>
    a.eff < b.eff ? -1 : a.eff > b.eff ? 1
    : a.done !== b.done ? (a.done ? -1 : 1)
    : a.it.type !== b.it.type ? (a.it.type === 'in' ? -1 : 1)
    : a.date < b.date ? -1 : a.date > b.date ? 1 : a.it.name.localeCompare(b.it.name, 'ar'));
  let bal = s.startBalance;
  const steps = [{ day: dayNum(startDate), v: bal }];
  let low: { v: number; date: string; it: Entry | null } = { v: treasury, date: pivot, it: null };
  for (const o of flow) {
    const a = o.it.amount, em = months[miOf(o.eff) - startMI];
    if (o.it.type === 'in') { bal += a; em.inn += a; } else { bal -= a; em.out += a; }
    if (!o.done && o.mi < miOf(o.eff)) em.carried++;
    o.after = bal;
    steps.push({ day: dayNum(o.eff), v: bal });
    if (!o.done && bal < low.v) low = { v: bal, date: o.eff, it: o.it };
  }
  let run = s.startBalance;
  for (const m of months) { run += m.inn - m.out; m.close = run; }
  return {
    startMI, endMI, months, occ, flow, low, lowMI: low.it ? miOf(low.date) : null, tin, tout, end: bal,
    offIn, offOut, offCount: offIds.size, activeCount: activeIds.size, cat, steps, outside: outsideIds.length, outsideIds, startDate, endDate,
    pivot, pivotMI, todayInPlan, treasury, doneIn, doneOut, lateIn, lateOut, lateList, todayList,
  };
}

/** New date for an entry after moving one of its occurrences `delta` months (the whole series moves together). */
export const shiftedDate = (it: Entry, delta: number) => dateInMonth(miOf(it.date) + delta, parseDate(it.date).d);

// Summary of how healthy the plan is: the lowest upcoming balance against zero and the safety limit.
export type Health =
  | { kind: 'neg'; v: number; date: string; name: string | null }
  | { kind: 'low'; v: number; date: string; name: string | null; gap: number }
  | { kind: 'ok'; v: number; date: string | null; name: string | null };
export function health(c: Calc, buffer: number): Health {
  const { v, date, it } = c.low, name = it ? it.name : null;
  if (v < 0) return { kind: 'neg', v, date, name };
  if (buffer > 0 && v < buffer) return { kind: 'low', v, date, name, gap: buffer - v };
  return { kind: 'ok', v, date: it ? date : null, name };
}
