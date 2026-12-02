import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  type Calc, type Category, dayLabelY, monthLong, monthName, money,
} from '../lib/plan';
import { balanceAt, balanceModel, catShares, monthBars, niceTicks } from '../lib/charts';

/* Three hand-drawn SVG charts (no chart library). Time runs right-to-left like the rest of the page. */

const M = { t: 14, r: 58, b: 28, l: 10 };

function useWidth(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(Math.max(260, Math.floor(el.clientWidth)));
    set();
    const ro = new ResizeObserver(set); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type Tip = { x: number; y: number; body: ReactNode; live: string };

/** Keeps a tooltip inside its wrapper and hides it on outside tap / leaving the chart. */
function Tooltip({ tip, width, height }: { tip: Tip | null; width: number; height: number }) {
  if (!tip) return null;
  const w = 188, left = Math.min(Math.max(tip.x - w / 2, 4), width - w - 4);
  const below = tip.y < height / 2;
  return (
    <div className="ctip" style={{ left, top: below ? tip.y + 14 : undefined, bottom: below ? undefined : height - tip.y + 14, width: w }} aria-hidden="true">
      {tip.body}
    </div>
  );
}

function useDismiss(setTip: (t: Tip | null) => void, wrap: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const h = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setTip(null); };
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [setTip, wrap]);
}

/* ---------- 1. running balance ---------- */
export function BalanceChart({ calc, buffer }: { calc: Calc; buffer: number }) {
  const [ref, W] = useWidth();
  const H = 250;
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<number | null>(null); // day
  useDismiss((t) => { setTip(t); if (!t) setHover(null); }, ref);
  const m = useMemo(() => balanceModel(calc, buffer), [calc, buffer]);
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const x = (d: number) => W - M.r - ((d - m.d0) / Math.max(1, m.d1 - m.d0)) * pw;
  const pad = (m.max - m.min) * 0.08;
  const lo = m.min - (m.min < 0 ? pad : 0), hi = m.max + pad;
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * ph;
  const path = (pts: { day: number; v: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const ticks = niceTicks(lo, hi, 4);
  const startMI = calc.startMI, n = calc.months.length;
  const maxLabels = Math.max(3, Math.floor(pw / 62)), every = Math.max(1, Math.ceil(n / maxLabels));
  const labels = calc.months.filter((_, i) => i % every === 0);
  const dayOfMonthStart = (mi: number) => Math.floor(Date.UTC(Math.floor(mi / 12), mi % 12, 1) / 864e5);

  const show = (day: number, px: number) => {
    day = Math.min(m.d1, Math.max(m.d0, day));
    const { v, occ } = balanceAt(calc, day);
    const date = new Date(day * 864e5), ds = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
    const ev = occ ? `بعد «${occ.it.name}» (${money(occ.it.type === 'in' ? occ.it.amount : -occ.it.amount, true)})` : 'الرصيد الافتتاحي';
    setHover(day);
    setTip({
      x: px, y: y(v),
      body: <><strong>{dayLabelY(ds)}</strong><span>الرصيد <b className={'num' + (v < 0 ? ' neg' : '')}>{money(v)}</b></span><small>{ev}</small></>,
      live: `${dayLabelY(ds)}: الرصيد ${money(v)}، ${ev}`,
    });
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left;
    show(m.d0 + ((W - M.r - px) / pw) * (m.d1 - m.d0), px);
  };
  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Escape') { setTip(null); setHover(null); return; }
    const days = [m.d0, ...m.events.map((v) => v.day)];
    const cur = hover ?? (m.todayInPlan ? m.pivotDay : m.d0);
    // RTL chart: ArrowLeft moves forward in time
    const next = e.key === 'ArrowLeft' ? days.find((d) => d > cur) : [...days].reverse().find((d) => d < cur);
    if (next !== undefined) show(next, x(next));
  };
  const hv = hover !== null ? balanceAt(calc, hover).v : null;
  const lowV = calc.low.it ? calc.low.v : null;
  const sum = `رسم خطي لرصيدك من ${monthLong(startMI)} إلى ${monthLong(calc.endMI)}. أدنى رصيد قادم ${money(calc.low.v)}، والرصيد النهائي ${money(calc.end)}. الأرقام نفسها في الجدول تحت الرسم.`;

  return (
    <div className="chartwrap" ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={sum} tabIndex={0} className="chart" style={{ direction: 'ltr' }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType === 'mouse') { setTip(null); setHover(null); } }} onKeyDown={onKey}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'caxis0' : 'cgrid'} />
            <text x={W - M.r + 6} y={y(t) + 4} className="cy num">{money(t)}</text>
          </g>
        ))}
        {m.buffer > 0 && (
          <g>
            <line x1={M.l} x2={W - M.r} y1={y(m.buffer)} y2={y(m.buffer)} className="cbuf" />
            <text x={M.l + 2} y={y(m.buffer) - 4} className="cbuflab">حدّ الأمان {money(m.buffer)}</text>
          </g>
        )}
        {labels.map((mm) => {
          const px = x(dayOfMonthStart(mm.mi));
          return <text key={mm.mi} x={px - 3} y={H - 8} textAnchor="end" className="cx">{monthName(mm.mi)}{mm.mi % 12 === 0 || mm.mi === startMI ? ` ${String(Math.floor(mm.mi / 12)).slice(2)}` : ''}</text>;
        })}
        {m.todayInPlan && <g><line x1={x(m.pivotDay)} x2={x(m.pivotDay)} y1={M.t} y2={H - M.b} className="ctoday" /><text x={x(m.pivotDay) - 4} y={M.t + 10} textAnchor="end" className="cx">اليوم</text></g>}
        {m.past.length > 1 && <path d={path(m.past)} className="cline csolid" fill="none" />}
        {m.future.length > 1 && <path d={path(m.future)} className="cline cdashed" fill="none" />}
        {lowV !== null && <circle cx={x(Math.floor(new Date(calc.low.date + 'T00:00:00Z').getTime() / 864e5))} cy={y(calc.low.v)} r="5" className={'clow' + (calc.low.v < 0 ? ' neg' : '')} />}
        {hover !== null && hv !== null && <g><line x1={x(hover)} x2={x(hover)} y1={M.t} y2={H - M.b} className="cguide" /><circle cx={x(hover)} cy={y(hv)} r="4.5" className="chdot" /></g>}
      </svg>
      <Tooltip tip={tip} width={W} height={H} />
      <span className="sr-only" aria-live="polite">{tip?.live ?? ''}</span>
    </div>
  );
}

/* ---------- 2. income vs expense per month ---------- */
export function FlowChart({ calc }: { calc: Calc }) {
  const [ref, W] = useWidth();
  const H = 230;
  const [tip, setTip] = useState<Tip | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  useDismiss((t) => { setTip(t); if (!t) setSel(null); }, ref);
  const bars = useMemo(() => monthBars(calc), [calc]);
  const pw = W - M.l - M.r, ph = H - M.t - M.b, n = bars.length;
  const max = Math.max(1, ...bars.flatMap((b) => [b.inn, b.out]));
  const ticks = niceTicks(0, max, 4), top = Math.max(max, ticks[ticks.length - 1] ?? max);
  const y = (v: number) => M.t + (1 - v / top) * ph;
  const band = pw / n, bw = Math.max(2, Math.min(18, band * 0.36));
  const cx = (i: number) => W - M.r - band * (i + 0.5);
  const every = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(pw / 56))));
  const show = (i: number) => {
    const b = bars[i], net = b.inn - b.out;
    setSel(i);
    setTip({
      x: cx(i), y: Math.min(y(b.inn), y(b.out)),
      body: <><strong>{monthLong(b.mi)}</strong><span>دخل <b className="num pos">{money(b.inn)}</b></span><span>مصروف <b className="num neg">{money(b.out)}</b></span><small>الصافي <span className={'num' + (net < 0 ? ' neg' : '')}>{money(net, true)}</span></small></>,
      live: `${monthLong(b.mi)}: دخل ${money(b.inn)}، مصروف ${money(b.out)}، الصافي ${money(net)}`,
    });
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    show(Math.min(n - 1, Math.max(0, Math.floor((W - M.r - px) / band))));
  };
  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Escape') { setTip(null); setSel(null); return; }
    const cur = sel ?? (calc.todayInPlan ? calc.pivotMI - calc.startMI : 0);
    show(Math.min(n - 1, Math.max(0, cur + (e.key === 'ArrowLeft' ? 1 : -1))));
  };
  const sum = `أعمدة الدخل والمصروف لكل شهر من ${monthLong(calc.startMI)} إلى ${monthLong(calc.endMI)}. إجمالي الدخل ${money(calc.tin)} وإجمالي المصروف ${money(calc.tout)}. الأرقام في الجدول تحت الرسم.`;
  return (
    <div className="chartwrap" ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={sum} tabIndex={0} className="chart" style={{ direction: 'ltr' }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType === 'mouse') { setTip(null); setSel(null); } }} onKeyDown={onKey}>
        {ticks.map((t) => (
          <g key={t}><line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'caxis0' : 'cgrid'} /><text x={W - M.r + 6} y={y(t) + 4} className="cy num">{money(t)}</text></g>
        ))}
        {sel !== null && <rect x={cx(sel) - band / 2} y={M.t} width={band} height={ph} className="cselband" />}
        {bars.map((b, i) => (
          <g key={b.mi}>
            <rect x={cx(i) - bw - 0.5} y={y(b.inn)} width={bw} height={Math.max(0, y(0) - y(b.inn))} rx="2" className="cbar cin" />
            <rect x={cx(i) + 0.5} y={y(b.out)} width={bw} height={Math.max(0, y(0) - y(b.out))} rx="2" className="cbar cout" />
            {i % every === 0 && <text x={cx(i)} y={H - 8} textAnchor="middle" className="cx">{monthName(b.mi)}</text>}
          </g>
        ))}
      </svg>
      <Tooltip tip={tip} width={W} height={H} />
      <span className="sr-only" aria-live="polite">{tip?.live ?? ''}</span>
    </div>
  );
}

/* ---------- 3. spending by category ---------- */
export function CategoryChart({ calc, custom }: { calc: Calc; custom: Category[] }) {
  const rows = useMemo(() => catShares(calc, custom), [calc, custom]);
  if (!rows.length) return <p className="chartempty">لا مصروفات محسوبة بعد.</p>;
  const max = rows[0].out;
  return (
    <ul className="catbars" aria-label="المصروف حسب التصنيف">
      {rows.map((r) => (
        <li key={r.id} title={`${r.label}: ${money(r.out)} (${Math.round(r.share * 100)}٪)`}>
          <span className="cbname"><i style={{ background: r.color }} aria-hidden="true" />{r.label}</span>
          <span className="cbtrack" aria-hidden="true"><span style={{ width: `${Math.max(2, (r.out / max) * 100)}%`, background: r.color }} /></span>
          <span className="cbval"><b className="num">{money(r.out)}</b> <small className="num">{Math.round(r.share * 100)}%</small></span>
        </li>
      ))}
    </ul>
  );
}

/* ---------- panel ---------- */
export function ChartsPanel({ calc, buffer, custom, hasData }: { calc: Calc; buffer: number; custom: Category[]; hasData: boolean }) {
  if (!hasData) return <p className="chartempty big">أضف بعض الإدخالات لتظهر الرسوم.</p>;
  const bars = monthBars(calc);
  return (
    <div className="charts">
      <section className="chartcard" aria-labelledby="ch1">
        <h2 id="ch1">رصيدك عبر الأشهر</h2>
        <p className="clegend"><span><i className="lg lgsolid" aria-hidden="true" /> ما مضى</span><span><i className="lg lgdashed" aria-hidden="true" /> المتوقع من اليوم</span>{buffer > 0 && <span><i className="lg lgbuf" aria-hidden="true" /> حدّ الأمان</span>}</p>
        <BalanceChart calc={calc} buffer={buffer} />
        <details className="ctbl"><summary>عرض الأرقام كجدول</summary>
          <table><thead><tr><th>الشهر</th><th>الرصيد في آخره</th></tr></thead>
            <tbody>{calc.months.map((m) => <tr key={m.mi}><td>{monthLong(m.mi)}</td><td className={'num' + (m.close < 0 ? ' neg' : '')}>{money(m.close)}</td></tr>)}</tbody></table>
        </details>
      </section>
      <section className="chartcard" aria-labelledby="ch2">
        <h2 id="ch2">الدخل والمصروف كل شهر</h2>
        <p className="clegend"><span><i className="lg lgin" aria-hidden="true" /> دخل</span><span><i className="lg lgout" aria-hidden="true" /> مصروف</span></p>
        <FlowChart calc={calc} />
        <details className="ctbl"><summary>عرض الأرقام كجدول</summary>
          <table><thead><tr><th>الشهر</th><th>دخل</th><th>مصروف</th><th>الصافي</th></tr></thead>
            <tbody>{bars.map((b) => <tr key={b.mi}><td>{monthLong(b.mi)}</td><td className="num pos">{money(b.inn)}</td><td className="num neg">{money(b.out)}</td><td className={'num' + (b.inn - b.out < 0 ? ' neg' : '')}>{money(b.inn - b.out, true)}</td></tr>)}</tbody></table>
        </details>
      </section>
      <section className="chartcard" aria-labelledby="ch3">
        <h2 id="ch3">المصروف حسب التصنيف</h2>
        <CategoryChart calc={calc} custom={custom} />
      </section>
      <p className="hint">المخفي بالعين لا يدخل في أي رسم. في خط الرصيد يُحسب المتأخر الذي لم يُعلَّم «تم» من اليوم الحالي، أما في الأعمدة فيبقى في شهر استحقاقه.</p>
    </div>
  );
}
