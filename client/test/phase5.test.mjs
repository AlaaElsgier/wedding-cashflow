import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

await build({ entryPoints: { plan: 'src/lib/plan.ts', charts: 'src/lib/charts.ts', exporters: 'src/lib/exporters.ts', xlsx: 'src/lib/xlsx.ts' }, bundle: true, format: 'esm', outdir: '/tmp/p5', logLevel: 'silent' });
const P = await import('/tmp/p5/plan.js'), C = await import('/tmp/p5/charts.js'), E = await import('/tmp/p5/exporters.js'), X = await import('/tmp/p5/xlsx.js');
const data = JSON.parse(readFileSync(new URL('./real-backup.json', import.meta.url)));
const TODAYS = ['2026-12-01', '2026-12-20', '2026-03-05', '2025-01-01', '2028-06-01'];

for (const today of TODAYS) {
  test(`charts data agree with the plan maths (today ${today})`, () => {
    const c = P.compute(data.settings, data.items, today);
    const bars = C.monthBars(c);
    assert.equal(bars.reduce((s, b) => s + b.inn, 0), c.tin);
    assert.equal(bars.reduce((s, b) => s + b.out, 0), c.tout);
    const cats = C.catShares(c, []);
    assert.equal(cats.reduce((s, r) => s + r.out, 0), c.tout);
    assert.ok(Math.abs(cats.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
    assert.deepEqual(cats.map((r) => r.out), [...cats.map((r) => r.out)].sort((a, b) => b - a));
    const m = C.balanceModel(c, data.settings.buffer);
    const all = [...m.past, ...m.future];
    assert.ok(all.length > 0);
    assert.equal((m.future.length ? m.future : m.past).at(-1).v, c.end, 'the line ends at the plan end balance');
    assert.equal(m.past[0]?.v ?? m.future[0].v, data.settings.startBalance);
    for (const line of [m.past, m.future]) for (let i = 1; i < line.length; i++) assert.ok(line[i].day >= line[i - 1].day, 'time never goes backwards');
    if (m.past.length && m.future.length) { assert.equal(m.past.at(-1).day, m.future[0].day); assert.equal(m.past.at(-1).v, m.future[0].v); }
    assert.ok(m.min <= Math.min(0, ...all.map((p) => p.v)) && m.max >= Math.max(0, ...all.map((p) => p.v)));
    assert.equal(C.balanceAt(c, m.d1).v, c.end);
    assert.equal(C.balanceAt(c, m.d0 - 1).v, data.settings.startBalance);
  });
}

test('niceTicks gives round, increasing values inside the range', () => {
  for (const [a, b] of [[0, 148000], [-12000, 95000], [0, 7], [-5, 5]]) {
    const t = C.niceTicks(a, b);
    assert.ok(t.length >= 2 && t.length <= 9, `${a}..${b}: ${t}`);
    for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1]);
    assert.ok(t[0] >= a && t.at(-1) <= b);
  }
});

test('zip store: CRC matches the standard test vector and the archive has a central directory', () => {
  assert.equal(X.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = X.zipStore([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]);
  assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
  assert.equal(new DataView(z.buffer, z.length - 22).getUint32(0, true), 0x06054b50);
});

test('workbook is written for the real backup (checked afterwards by openpyxl / LibreOffice)', () => {
  const c = P.compute(data.settings, data.items, '2026-12-02');
  const bytes = E.buildWorkbook(c, data.settings, data.categories || [], '2026-12-02');
  writeFileSync('/tmp/p5.xlsx', bytes);
  writeFileSync('/tmp/p5-expected.json', JSON.stringify({ tin: c.tin, tout: c.tout, end: c.end, treasury: c.treasury, close: c.months.map((m) => m.close), occ: c.occ.length, low: c.low.v }));
  assert.ok(bytes.length > 2000);
});

test('XML escaping: names with & < > quotes and control characters survive', () => {
  const items = [{ id: 'x', name: 'a & b <c> "d" \u0001', amount: 5, type: 'out', date: '2026-12-05', cat: 'other', on: true, repeat: false, times: null, skip: [], done: [], note: 'ملاحظة', created: 1 }];
  const s = { startBalance: 100, startMonth: '2026-12', months: 2, buffer: 0 };
  const c = P.compute(s, items, '2026-12-02');
  writeFileSync('/tmp/p5-esc.xlsx', E.buildWorkbook(c, s, [], '2026-12-02'));
});
