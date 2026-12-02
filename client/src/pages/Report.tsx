import '../planner.css';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { usePlan } from '../lib/store';
import { catLabel } from '../lib/cats';
import { compute, dayLabel, dayLabelY, health, money, monthLong, todayString } from '../lib/plan';
import { STATUS_LABEL } from '../lib/exporters';
import { BalanceChart, CategoryChart, FlowChart } from '../components/Charts';

/** A printable A4 report. "Save as PDF" is the browser's own print dialog: nothing is uploaded anywhere. */
export function Report() {
  const { user } = useAuth();
  const { ready, loadError, settings, entries, categories } = usePlan();
  const today = todayString();
  const calc = useMemo(() => compute(settings, entries, today), [settings, entries, today]);
  if (loadError) return <main className="page wrap" id="main"><p className="ferr box" role="alert">{loadError}</p></main>;
  if (!ready) return <main className="page wrap" id="main"><p className="muted" role="status">لحظة…</p></main>;
  const h = health(calc, settings.buffer);
  const cur = user?.currency || 'د.ل';
  const hasData = entries.length > 0;
  const catRows = Object.entries(calc.cat).filter(([, b]) => b.inn || b.out);

  return (
    <main className="rpt" id="main">
      <div className="rtool">
        <Link className="btn outline sm" to="/app">رجوع إلى اللوحة</Link>
        <button className="btn sm" type="button" onClick={() => window.print()}>طباعة أو حفظ PDF</button>
        <p className="hint">في نافذة الطباعة اختر «حفظ بصيغة PDF». التقرير يُبنى في جهازك ولا يُرفع إلى أي مكان.</p>
      </div>

      <header className="rhead">
        <h1>خطة التدفق النقدي</h1>
        <p>{user?.name} · {dayLabelY(today)} · الفترة: {monthLong(calc.startMI)} إلى {monthLong(calc.endMI)} · المبالغ بـ <bdi>{cur}</bdi></p>
      </header>

      <section className="rsum" aria-label="الملخص">
        <div><span>الرصيد الافتتاحي</span><b className="num">{money(settings.startBalance)}</b></div>
        <div><span>إجمالي الدخل</span><b className="num pos">{money(calc.tin)}</b></div>
        <div><span>إجمالي المصروف</span><b className="num neg">{money(calc.tout)}</b></div>
        <div><span>الرصيد في نهاية الخطة</span><b className={'num' + (calc.end < 0 ? ' neg' : '')}>{money(calc.end)}</b></div>
        <div><span>الخزينة الآن</span><b className={'num' + (calc.treasury < 0 ? ' neg' : '')}>{money(calc.treasury)}</b></div>
        <div><span>أدنى رصيد قادم</span><b className={'num' + (h.v < 0 ? ' neg' : '')}>{money(h.v)}</b>{h.kind !== 'ok' || h.date ? <small>{h.date ? dayLabelY(h.date) : ''}{h.name ? ` · ${h.name}` : ''}</small> : null}</div>
      </section>
      {h.kind === 'neg' && <p className="rnote neg">يهبط الرصيد تحت الصفر بمقدار <span className="num">{money(-h.v)}</span> في هذه الخطة.</p>}
      {h.kind === 'low' && <p className="rnote">يقترب الرصيد من حد الأمان (<span className="num">{money(settings.buffer)}</span>) بنقص <span className="num">{money(h.gap)}</span>.</p>}

      {!hasData ? <p className="chartempty big">لا توجد إدخالات بعد.</p> : (
        <>
          <section className="rsec"><h2>رصيدك عبر الأشهر</h2><BalanceChart calc={calc} buffer={settings.buffer} /></section>
          <section className="rsec"><h2>الدخل والمصروف كل شهر</h2><FlowChart calc={calc} /></section>
          <section className="rsec"><h2>المصروف حسب التصنيف</h2><CategoryChart calc={calc} custom={categories} /></section>

          <section className="rsec"><h2>الأشهر</h2>
            <table className="rtbl">
              <thead><tr><th>الشهر</th><th>دخل</th><th>مصروف</th><th>الصافي</th><th>الرصيد عند الإقفال</th></tr></thead>
              <tbody>
                {calc.months.map((m) => <tr key={m.mi}><td>{monthLong(m.mi)}</td><td className="num pos">{money(m.inn)}</td><td className="num neg">{money(m.out)}</td><td className="num">{money(m.inn - m.out, true)}</td><td className={'num' + (m.close < 0 ? ' neg' : '')}>{money(m.close)}</td></tr>)}
              </tbody>
              <tfoot><tr><th>المجموع</th><td className="num pos">{money(calc.tin)}</td><td className="num neg">{money(calc.tout)}</td><td className="num">{money(calc.tin - calc.tout, true)}</td><td className="num">{money(calc.end)}</td></tr></tfoot>
            </table>
          </section>

          {catRows.length > 0 && (
            <section className="rsec"><h2>التصنيفات</h2>
              <table className="rtbl">
                <thead><tr><th>التصنيف</th><th>دخل</th><th>مصروف</th></tr></thead>
                <tbody>{catRows.map(([id, b]) => <tr key={id}><td>{catLabel(id, categories)}</td><td className="num pos">{b.inn ? money(b.inn) : '—'}</td><td className="num neg">{b.out ? money(b.out) : '—'}</td></tr>)}</tbody>
              </table>
            </section>
          )}

          <section className="rsec"><h2>الحركات</h2>
            <table className="rtbl rmoves">
              <thead><tr><th>التاريخ</th><th>البند</th><th>التصنيف</th><th>المبلغ</th><th>الحالة</th><th>الرصيد بعدها</th></tr></thead>
              <tbody>
                {calc.occ.map((o) => (
                  <tr key={`${o.it.id}-${o.k}`} className={o.status === 'off' ? 'roff' : undefined}>
                    <td>{dayLabel(o.date)}{o.date.slice(0, 4) !== String(Math.floor(calc.startMI / 12)) ? <small> {o.date.slice(0, 4)}</small> : null}</td>
                    <td>{o.it.name}</td>
                    <td>{catLabel(o.it.cat, categories)}</td>
                    <td className={'num ' + (o.it.type === 'in' ? 'pos' : 'neg')}>{o.it.type === 'in' ? '+' : '−'}{money(o.it.amount)}</td>
                    <td>{STATUS_LABEL[o.status]}</td>
                    <td className="num">{o.counted && o.after !== undefined ? money(o.after) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      <footer className="rfoot">أداة تخطيط شخصي وليست استشارة مالية. البنود المخفية مذكورة بلا أثر على المجاميع.</footer>
    </main>
  );
}
