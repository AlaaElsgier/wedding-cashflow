import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

await build({ entryPoints: ['src/lib/plan.ts'], bundle: true, format: 'esm', outfile: '/tmp/plan.mjs', logLevel: 'silent' });
const P = await import('/tmp/plan.mjs');
const data = JSON.parse(readFileSync(new URL('./real-backup.json', import.meta.url)));

test("user's real backup (25 Nov 2026), today = 1 Dec 2026: totals, month closes and lowest point match an independent calculation", () => {
  const c = P.compute(data.settings, data.items, '2026-12-01');
  assert.equal(c.tin, 361000);
  assert.equal(c.tout, 268000);
  assert.equal(c.end, 148000);
  assert.deepEqual(c.months.map((m) => m.close), [55000, 55000, 10500, 36500, 48000, 62500, 74000, 86500, 118000, 124000, 130000, 148000]);
  assert.equal(c.low.v, 9000);
  assert.equal(c.low.date, '2026-12-09');
  assert.equal(c.outside, 2, 'the 2026-01-10 and 0005-02-15 entries fall outside the plan');
  assert.equal(c.offCount, 1, 'the hidden maintenance entry');
  assert.equal(c.offOut, 30000);
  assert.equal(c.treasury, 55000, 'nothing is done yet');
  assert.equal(c.todayInPlan, true);
});

test('ticking an occurrence done moves the treasury and only that occurrence', () => {
  const items = structuredClone(data.items);
  const salary = items.find((i) => i.name === 'المرتب الشهري');
  salary.done = [0, 1];
  const c = P.compute(data.settings, items, '2026-12-01');
  assert.equal(c.treasury, 55000 + 17000);
  assert.equal(c.doneIn, 17000);
  assert.equal(c.tin, 361000, 'totals unchanged');
});

test('skip removes a single month of a series; hiding removes the whole entry from totals', () => {
  const items = structuredClone(data.items);
  const living = items.find((i) => i.name === 'مصاريف شهرية');
  living.skip = [3];
  assert.equal(P.compute(data.settings, items, '2026-12-01').tout, 268000 - 2000);
  living.on = false;
  const c = P.compute(data.settings, items, '2026-12-01');
  assert.equal(c.tout, 268000 - 12 * 2000);
  assert.equal(c.offCount, 2);
});

test('short months: a 31st recurs on the last day; a series moved by +1 month keeps its day of month', () => {
  const it = { id: 'x', name: 'x', amount: 10, type: 'out', date: '2026-01-31', cat: 'other', on: true, repeat: true, times: 3, skip: [], done: [], note: '', created: 0 };
  const c = P.compute({ startBalance: 0, startMonth: '2026-01', months: 3, buffer: 0 }, [it], '2026-01-01');
  assert.deepEqual(c.occ.map((o) => o.date), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.equal(P.shiftedDate(it, 1), '2026-02-28');
});

test('late items count on today in the balance line; plan in the future uses the plan start', () => {
  const items = [{ id: 'a', name: 'a', amount: 100, type: 'out', date: '2026-01-05', cat: 'other', on: true, repeat: false, times: null, skip: [], done: [], note: '', created: 0 }];
  const c = P.compute({ startBalance: 500, startMonth: '2026-01', months: 12, buffer: 0 }, items, '2026-06-10');
  assert.equal(c.occ[0].status, 'late');
  assert.equal(c.occ[0].eff, '2026-06-10');
  assert.equal(c.months[5].carried, 1);
  const future = P.compute({ startBalance: 500, startMonth: '2027-01', months: 3, buffer: 0 }, [], '2026-06-10');
  assert.equal(future.todayInPlan, false);
  assert.equal(future.pivot, '2027-01-01');
});

test('helpers: money formatting and Arabic-digit parsing', () => {
  assert.equal(P.money(-1234567), '−1,234,567');
  assert.equal(P.money(5000, true), '+5,000');
  assert.equal(P.parseAmount('١٢٬٥٠٠'), 12500);
  assert.ok(Number.isNaN(P.parseAmount('')));
  assert.ok(Number.isNaN(P.parseAmount('abc')));
  assert.equal(P.entriesText(2), 'إدخالان');
  assert.equal(P.monthLong(2026 * 12 + 9), 'أكتوبر 2026');
});

test('health: lowest upcoming balance against zero and the safety limit', () => {
  const c = P.compute(data.settings, data.items, '2026-12-01');
  assert.deepEqual(P.health(c, 0), { kind: 'ok', v: 9000, date: '2026-12-09', name: c.low.it.name });
  assert.equal(P.health(c, 9000).kind, 'ok', 'exactly at the limit is not a warning');
  const low = P.health(c, 20000);
  assert.equal(low.kind, 'low'); assert.equal(low.gap, 11000);
  const items = structuredClone(data.items);
  items.push({ id: 'x', name: 'عجز', amount: 20000, type: 'out', date: '2026-12-10', cat: 'other', on: true, repeat: false, times: null, skip: [], done: [], note: '', created: 0 });
  const cn = P.compute(data.settings, items, '2026-12-01');
  const n = P.health(cn, 0);
  assert.equal(n.kind, 'neg'); assert.ok(n.v < 0); assert.equal(n.v, cn.low.v); assert.equal(n.name, cn.low.it.name);
  const empty = P.compute({ startBalance: 500, startMonth: '2026-12', months: 3, buffer: 0 }, [], '2026-12-01');
  assert.deepEqual(P.health(empty, 0), { kind: 'ok', v: 500, date: null, name: null });
  assert.equal(P.health(P.compute({ startBalance: -5, startMonth: '2026-12', months: 3, buffer: 0 }, [], '2026-12-01'), 0).kind, 'neg', 'negative treasury with nothing pending');
});

test('late and today lists: only counted, undone occurrences; ticking removes them and raises the treasury', () => {
  const c = P.compute(data.settings, data.items, '2026-12-20');
  assert.ok(c.lateList.length > 0);
  for (const o of c.lateList) { assert.ok(o.date < '2026-12-20'); assert.equal(o.status, 'late'); assert.ok(!o.done && o.it.on); }
  assert.equal(c.lateIn, c.lateList.filter((o) => o.it.type === 'in').reduce((s, o) => s + o.it.amount, 0));
  assert.equal(c.lateOut, c.lateList.filter((o) => o.it.type === 'out').reduce((s, o) => s + o.it.amount, 0));
  const t = P.compute(data.settings, data.items, '2026-12-09');
  assert.ok(t.todayList.length > 0 && t.todayList.every((o) => o.date === '2026-12-09' && o.status === 'today'));
  const items = structuredClone(data.items);
  const first = c.lateList[0];
  items.find((i) => i.id === first.it.id).done.push(first.k);
  const c2 = P.compute(data.settings, items, '2026-12-20');
  assert.equal(c2.lateList.length, c.lateList.length - 1);
  assert.equal(c2.treasury, c.treasury + (first.it.type === 'in' ? 1 : -1) * first.it.amount);
  const hid = structuredClone(data.items); hid.find((i) => i.id === first.it.id).on = false;
  assert.ok(!P.compute(data.settings, hid, '2026-12-20').lateList.some((o) => o.it.id === first.it.id), 'hidden entries are never late');
});
