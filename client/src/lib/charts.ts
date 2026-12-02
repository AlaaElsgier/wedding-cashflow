import { dayNum, type Calc, type Category, type Occ } from './plan';
import { allCats, catVar } from './cats';

/* Pure data for the three charts. Nothing here touches the DOM, so it is unit-tested against the plan maths. */

export type Pt = { day: number; v: number };

export type BalanceModel = {
  d0: number; d1: number; pivotDay: number; todayInPlan: boolean;
  /** Step line (balance holds until the next event, then jumps). Solid part ends the day before today, dashed starts at today. */
  past: Pt[]; future: Pt[];
  /** One entry per event, in time order: balance after it. */
  events: { day: number; v: number; occ: Occ }[];
  min: number; max: number; buffer: number;
};

export function balanceModel(c: Calc, buffer: number): BalanceModel {
  const d0 = c.steps[0].day, d1 = dayNum(c.endDate), pivotDay = dayNum(c.pivot);
  const events = c.flow.map((o, i) => ({ day: c.steps[i + 1].day, v: c.steps[i + 1].v, occ: o }));
  // polyline: hold the value until an event day, then jump once to that day's closing balance
  // (several events on one day, e.g. late items carried to today, must not draw a zig-zag of intermediate values)
  const poly: Pt[] = [{ day: d0, v: c.steps[0].v }];
  let held = c.steps[0].v;
  for (let i = 1; i < c.steps.length; i++) {
    const s = c.steps[i], last = i === c.steps.length - 1 || c.steps[i + 1].day !== s.day;
    if (!last) continue;
    poly.push({ day: s.day, v: held }, { day: s.day, v: s.v });
    held = s.v;
  }
  poly.push({ day: d1, v: held });
  // split at today: everything strictly before today is the solid part, from today on is dashed
  const before = c.steps.filter((s) => s.day < pivotDay);
  const vBefore = before.length ? before[before.length - 1].v : c.steps[0].v;
  const past: Pt[] = [], future: Pt[] = [];
  if (c.todayInPlan && pivotDay > d0) {
    for (const p of poly) if (p.day < pivotDay) past.push(p);
    past.push({ day: pivotDay, v: vBefore });
    future.push({ day: pivotDay, v: vBefore });
    for (const p of poly) if (p.day >= pivotDay) future.push(p);
  } else if (c.todayInPlan) { // today is the very first day: nothing is in the past
    future.push(...poly);
  } else if (c.pivot === c.endDate) { // the plan is over: all solid
    past.push(...poly);
  } else { // the plan has not started: all projected
    future.push(...poly);
  }
  const all = poly.map((p) => p.v);
  let min = Math.min(...all, 0), max = Math.max(...all, 0);
  if (buffer > 0) max = Math.max(max, buffer);
  if (min === max) max = min + 1;
  return { d0, d1, pivotDay, todayInPlan: c.todayInPlan, past, future, events, min, max, buffer };
}

/** Balance after the last event on or before `day` (the opening balance before the first one). */
export function balanceAt(c: Calc, day: number): { v: number; occ: Occ | null } {
  let v = c.steps[0].v, occ: Occ | null = null;
  for (let i = 1; i < c.steps.length; i++) { if (c.steps[i].day > day) break; v = c.steps[i].v; occ = c.flow[i - 1]; }
  return { v, occ };
}

export type MonthBar = { mi: number; inn: number; out: number };
/** Income and expense by the month they are scheduled in (hidden entries excluded). */
export const monthBars = (c: Calc): MonthBar[] => c.months.map((m) => {
  let inn = 0, out = 0;
  for (const o of m.occ) if (o.counted) { if (o.it.type === 'in') inn += o.it.amount; else out += o.it.amount; }
  return { mi: m.mi, inn, out };
});

export type CatShare = { id: string; label: string; color: string; out: number; share: number };
export function catShares(c: Calc, custom: Category[]): CatShare[] {
  const labels = new Map(allCats(custom).map((x) => [x.id, x.label]));
  const total = Object.values(c.cat).reduce((s, v) => s + v.out, 0);
  return Object.entries(c.cat)
    .filter(([, v]) => v.out > 0)
    .map(([id, v]) => ({ id, label: labels.get(id) ?? 'أخرى', color: catVar(id, custom), out: v.out, share: total ? v.out / total : 0 }))
    .sort((a, b) => b.out - a.out || a.label.localeCompare(b.label, 'ar'));
}

/** Round axis ticks between min and max (about `n` of them). */
export function niceTicks(min: number, max: number, n = 4): number[] {
  const span = max - min || 1, raw = span / n, pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow, step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  const out: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}
