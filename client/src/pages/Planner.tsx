import '../planner.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../lib/auth';
import { usePlan } from '../lib/store';
import { catLabel, catVar } from '../lib/cats';
import { setupDrag } from '../lib/drag';
import {
  compute, dayLabel, dayLabelY, dayNum, daysText, entriesText, health, inputMoney, miToYm, money, monthLong, monthName, monthsBy, monthsCount, parseAmount,
  shiftedDate, todayString, ymToMi, type Calc, type Entry, type MonthCalc, type Occ,
} from '../lib/plan';
import { ChartsPanel } from '../components/Charts';
import { EntryEditor, type EditorTarget } from '../components/EntryEditor';

const Num = ({ n, sign, cls }: { n: number; sign?: boolean; cls?: string }) => <span className={'num' + (cls ? ' ' + cls : '')}>{money(n, sign)}</span>;

const GRIP = <svg viewBox="0 0 8 14" aria-hidden="true"><circle cx="2" cy="2" r="1.3" /><circle cx="6" cy="2" r="1.3" /><circle cx="2" cy="7" r="1.3" /><circle cx="6" cy="7" r="1.3" /><circle cx="2" cy="12" r="1.3" /><circle cx="6" cy="12" r="1.3" /></svg>;
const CHECK = <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.4 5.8 10 11 4.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const EYE_ON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const EYE_OFF = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.4 4.5-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>;
const CHEV = <svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function statusWords(o: Occ) {
  return o.status === 'done' ? '، تم' : o.status === 'late' ? '، متأخر' : o.status === 'today' ? '، مستحق اليوم' : o.status === 'off' ? '، مخفي وغير محسوب' : '';
}

export function Planner() {
  const { user } = useAuth();
  const P = usePlan();
  const [view, setViewState] = useState<'board' | 'charts'>(() => { try { return localStorage.getItem('wct_view') === 'charts' ? 'charts' : 'board'; } catch { return 'board'; } });
  const setView = (v: 'board' | 'charts') => { setViewState(v); try { localStorage.setItem('wct_view', v); } catch { /* private mode */ } };
  const { ready, loadError, settings, entries, categories, patchEntry, say } = P;

  const [today, setToday] = useState(todayString());
  useEffect(() => {
    const t = () => setToday((p) => { const n = todayString(); return n === p ? p : n; });
    document.addEventListener('visibilitychange', t); window.addEventListener('focus', t);
    return () => { document.removeEventListener('visibilitychange', t); window.removeEventListener('focus', t); };
  }, []);
  const calc = useMemo(() => compute(settings, entries, today), [settings, entries, today]);

  const foldKey = `wct-folded-${user?.id}`;
  const [folded, setFolded] = useState<Set<string>>(() => { try { const a = JSON.parse(localStorage.getItem(foldKey) || '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); } catch { return new Set(); } });
  const saveFolded = (s: Set<string>) => { setFolded(s); try { localStorage.setItem(foldKey, JSON.stringify([...s])); } catch { /* storage may be unavailable */ } };
  const toggleFold = (ym: string) => { const s = new Set(folded); if (s.has(ym)) s.delete(ym); else s.add(ym); saveFolded(s); };
  const foldAll = (on: boolean) => saveFolded(on ? new Set(calc.months.map((m) => miToYm(m.mi))) : new Set());

  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [focusCat, setFocusCat] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const pendingFocus = useRef<{ id: string; mi: number } | null>(null);

  const moveSeries = useCallback((id: string, fromMI: number, toMI: number) => {
    const it = entries.find((e) => e.id === id);
    const delta = toMI - fromMI;
    if (!it || !delta) return;
    const before = it.date;
    patchEntry(id, { date: shiftedDate(it, delta) });
    const msg = it.repeat
      ? `تم تحريك سلسلة «${it.name}» ${monthsBy(Math.abs(delta))} ${delta > 0 ? 'للأمام' : 'للخلف'}.`
      : `نُقل «${it.name}» إلى ${monthLong(toMI)}.`;
    say(msg, () => patchEntry(id, { date: before }));
    setLive(msg);
  }, [entries, patchEntry, say]);
  const moveRef = useRef(moveSeries); moveRef.current = moveSeries;
  useEffect(() => setupDrag((id, from, to) => moveRef.current(id, from, to)), []);

  useEffect(() => {
    const f = pendingFocus.current; if (!f) return;
    const el = document.querySelector<HTMLElement>(`.card[data-id="${CSS.escape(f.id)}"][data-mi="${f.mi}"]`);
    if (el) { el.focus({ preventScroll: false }); pendingFocus.current = null; }
  });

  const keyMove = (e: React.KeyboardEvent, o: Occ) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditor({ id: o.it.id, mi: o.mi }); return; }
    if (!e.altKey) return;
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowRight' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const to = o.mi + dir;
    if (to < calc.startMI || to > calc.endMI) { setLive(dir > 0 ? 'لا يوجد شهر بعد هذا في الخطة.' : 'لا يوجد شهر قبل هذا في الخطة.'); return; }
    pendingFocus.current = { id: o.it.id, mi: to };
    moveSeries(o.it.id, o.mi, to);
  };

  const toggleOn = (it: Entry) => {
    const was = it.on;
    patchEntry(it.id, { on: !was });
    say(was ? `أُخفي «${it.name}» ولم يعد محسوبًا.` : `عاد «${it.name}» إلى الحساب.`, () => patchEntry(it.id, { on: was }));
  };
  const toggleDone = (o: Occ) => {
    const it = o.it, prev = it.done.slice(), was = prev.includes(o.k);
    const next = was ? prev.filter((x) => x !== o.k) : [...prev, o.k].sort((a, b) => a - b);
    patchEntry(it.id, { done: next });
    const sign = it.type === 'in' ? 1 : -1;
    say(was ? `أُلغي «${it.name}» من الخزينة.` : `سُجّل «${it.name}» في الخزينة (${money(sign * it.amount, true)}).`, () => patchEntry(it.id, { done: prev }));
  };

  if (loadError) return <main className="page wrap" id="main"><p className="notice err" role="alert">{loadError} <button className="linkbtn" onClick={P.reload}>إعادة المحاولة</button></p></main>;
  if (!ready) return <main className="page wrap" id="main"><p className="muted" role="status">جاري تحميل خطتك…</p></main>;

  const card = (o: Occ, rec: boolean) => {
    const it = o.it, sign = it.type === 'in' ? 1 : -1;
    const dim = focusCat && focusCat !== it.cat;
    const cls = ['card', rec ? 'rec' : '', o.status === 'off' ? 'off' : o.done ? 'done' : o.status === 'late' ? 'late' : '', dim ? 'dim' : ''].filter(Boolean).join(' ');
    const aria = `${it.name}، ${it.type === 'in' ? 'دخل' : 'مصروف'}${rec ? ' شهري' : ''} ${money(it.amount)} دينار يوم ${dayLabel(o.date)}${statusWords(o)}. اضغط Enter للتعديل، وAlt مع الأسهم لنقله شهرًا.`;
    const badge = o.status === 'done' ? <span className="badge done">✓ تم</span> : o.status === 'late' ? <span className="badge late">متأخر</span> : o.status === 'today' ? <span className="badge today">اليوم</span> : null;
    const eye = (
      <button className={'eye' + (rec ? ' sm' : '')} type="button" onClick={() => toggleOn(it)} aria-pressed={!it.on}
        aria-label={`${it.on ? 'إخفاء' : 'إظهار'} ${it.name}`} title={it.on ? 'إخفاء البند وعدم حسابه' : 'إظهار البند وحسابه من جديد'}>{it.on ? EYE_ON : EYE_OFF}</button>
    );
    const tick = (
      <button className={'tick' + (rec ? ' sm' : '')} type="button" onClick={() => toggleDone(o)} aria-pressed={o.done}
        aria-label={`${o.done ? 'إلغاء «تم» عن' : 'تسجيل «تم» على'} ${it.name} في ${monthLong(o.mi)}`}
        title={o.done ? 'تم، ومحسوب في الخزينة. اضغط للإلغاء' : 'اضغط عندما يتم فعلًا ليدخل الخزينة'}>{CHECK}</button>
    );
    const key = `${it.id}:${o.k}`;
    if (rec) {
      const meta = o.done ? '✓ تم' : o.status === 'late' ? 'متأخر' : o.status === 'today' ? 'اليوم' : it.times ? `${o.k + 1} من ${it.times}` : 'كل شهر';
      return (
        <article key={key} className={cls} tabIndex={0} data-id={it.id} data-mi={o.mi} aria-label={aria} onKeyDown={(e) => keyMove(e, o)} onClick={(e) => { if (!(e.target as Element).closest('button')) setEditor({ id: it.id, mi: o.mi }); }}>
          <div className="rtop"><span className="grip" title="اسحب إلى شهر آخر">{GRIP}</span><span className="rname" dir="auto" title={it.name}>{it.name}</span>{eye}</div>
          <div className="rbot">{tick}<span className={'camt num ' + it.type}>{money(sign * it.amount, true)}</span><span className={'rmeta ' + (['done', 'late', 'today'].includes(o.status) ? o.status : '')}>{meta}</span></div>
        </article>
      );
    }
    return (
      <article key={key} className={cls} tabIndex={0} data-id={it.id} data-mi={o.mi} aria-label={aria} onKeyDown={(e) => keyMove(e, o)} onClick={(e) => { if (!(e.target as Element).closest('button')) setEditor({ id: it.id, mi: o.mi }); }}>
        <span className="grip" title="اسحب إلى شهر آخر">{GRIP}</span>
        {tick}
        <div className="cbody">
          <div className="crow1"><span className="cname" dir="auto">{it.name}</span><span className={'camt num ' + it.type}>{money(sign * it.amount, true)}</span></div>
          <div className="crow2"><span>{dayLabel(o.date)}</span><span className="cat"><i className="dot" style={{ background: catVar(it.cat, categories) }} />{catLabel(it.cat, categories)}</span>{badge}{o.status === 'off' && <span>مخفي</span>}</div>
        </div>
        {eye}
      </article>
    );
  };

  const closeLabel = (m: MonthCalc) => (m.mi < calc.pivotMI ? 'الرصيد الفعلي آخر الشهر' : 'المتوقع آخر الشهر');
  const buf = settings.buffer;
  const monthEl = (m: MonthCalc) => {
    const ym = miToYm(m.mi), isFolded = folded.has(ym);
    const isLow = calc.lowMI === m.mi && calc.low.v < Math.max(0, buf);
    const isCur = calc.todayInPlan && m.mi === calc.pivotMI;
    const recs = m.occ.filter((o) => o.it.repeat), ones = m.occ.filter((o) => !o.it.repeat);
    const recNet = recs.filter((o) => o.it.on).reduce((s, o) => s + (o.it.type === 'in' ? 1 : -1) * o.it.amount, 0);
    return (
      <section key={m.mi} className={'month' + (isFolded ? ' collapsed' : '') + (isLow ? ' lowm' : '') + (isCur ? ' curm' : '')} data-mi={m.mi} aria-label={monthLong(m.mi)}>
        <div className="mh">
          <button className="mtoggle" type="button" onClick={() => toggleFold(ym)} aria-expanded={!isFolded} aria-controls={'mb-' + ym} title={isFolded ? 'فتح الشهر' : 'طيّ الشهر وعرض ملخصه'}>
            {CHEV}<span className="mname">{monthName(m.mi)}<span>{Math.floor(m.mi / 12)}</span></span>
          </button>
          {!isFolded && <div className="mclose"><small>{closeLabel(m)}</small><Num n={m.close} cls={m.close < 0 ? 'neg' : ''} /></div>}
        </div>
        <div className="mtags">
          {!isFolded && m.inn > 0 && <Num n={m.inn} sign cls="pos" />}
          {!isFolded && m.out > 0 && <Num n={-m.out} cls="neg" />}
          {isCur && <span className="badge cur">الشهر الحالي</span>}
          {m.counted > 0 && <span className="mprog" title="بنود تمت من بنود هذا الشهر">✓ <span className="num" dir="ltr">{m.doneN}/{m.counted}</span></span>}
          {m.counted > 0 && m.doneN === m.counted && <span className="badge done">مكتمل</span>}
          {!isFolded && m.lateN > 0 && <span className="badge late">{m.lateN} متأخر</span>}
          {m.carried > 0 && <span className="badge today" title="بنود فات موعدها في أشهر سابقة ولم تتم، محسوبة هنا كمتوقعة">+ {m.carried} متأخر من قبل</span>}
          {isLow && <span className="lowtag">أدنى نقطة</span>}
        </div>
        {isFolded ? (
          <div className="msum" id={'mb-' + ym} onClick={() => toggleFold(ym)} title="اضغط لفتح الشهر">
            <div className="srow"><span>إجمالي الدخل</span><Num n={m.inn} sign cls={m.inn ? 'pos' : ''} /></div>
            <div className="srow"><span>إجمالي المصروف</span><Num n={-m.out} cls={m.out ? 'neg' : ''} /></div>
            {m.counted > 0 && <div className="srow"><span>تم من بنود الشهر</span><span className="num" dir="ltr">{m.doneN}/{m.counted}</span></div>}
            <div className="srow total"><span>{closeLabel(m)}</span><Num n={m.close} cls={m.close < 0 ? 'neg' : ''} /></div>
          </div>
        ) : (
          <div className="mbody" id={'mb-' + ym}>
            {recs.length > 0 && (
              <div className="recwrap"><div className="rhead"><span>↻ يتكرر كل شهر</span><span>الصافي <Num n={recNet} sign /></span></div><div className="recs">{recs.map((o) => card(o, true))}</div></div>
            )}
            {ones.length > 0 && <div className="cards">{ones.map((o) => card(o, false))}</div>}
            <button className="add" type="button" onClick={() => setEditor({ id: null, mi: null, defaultMI: m.mi })}>+ إضافة إلى {monthName(m.mi)}</button>
          </div>
        )}
      </section>
    );
  };

  const catChips = [...Object.entries(calc.cat)].filter(([, v]) => v.ids.size > 0).map(([id, v]) => ({ id, net: v.inn - v.out, n: v.ids.size }));
  const outsideItems = calc.outsideIds.map((id) => entries.find((e) => e.id === id)).filter(Boolean) as Entry[];

  return (
    <main className="page wrap planner" id="main">
      <div className="ptitle"><h1>خطتك</h1>
        <div className="pbtns">
          <button className="btn" type="button" onClick={() => setEditor({ id: null, mi: null })}>+ إدخال جديد</button>
          <button className="btn outline" type="button" onClick={() => foldAll(true)}>طيّ كل الأشهر</button>
          <button className="btn outline" type="button" onClick={() => foldAll(false)}>فتح كل الأشهر</button>
        </div>
      </div>

      <SettingsBar />
      <Vault calc={calc} today={today} />
      {entries.length > 0 && <HealthBanner calc={calc} />}
      {(calc.todayList.length > 0 || calc.lateList.length > 0) && (
        <Attention calc={calc} today={today} onTick={toggleDone} onOpen={(o) => setEditor({ id: o.it.id, mi: o.mi })} />
      )}

      <div className="viewtabs" role="tablist" aria-label="طريقة العرض">
        <button type="button" role="tab" id="tab-board" aria-selected={view === 'board'} aria-controls="panel-main" className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>الأشهر</button>
        <button type="button" role="tab" id="tab-charts" aria-selected={view === 'charts'} aria-controls="panel-main" className={view === 'charts' ? 'on' : ''} onClick={() => setView('charts')}>الرسوم</button>
      </div>

      {entries.length === 0 && (
        <div className="empty"><b>ابدأ بأول إدخال.</b> اضغط «+ إدخال جديد» أو زر الإضافة تحت أي شهر. اكتب رصيدك الافتتاحي وشهر البداية في الأعلى أولًا إن أحببت.</div>
      )}

      {view === 'charts' && <div id="panel-main" role="tabpanel" aria-labelledby="tab-charts"><ChartsPanel calc={calc} buffer={settings.buffer} custom={categories} hasData={entries.length > 0} /></div>}

      {view === 'board' && catChips.length > 0 && (
        <div className="catbar" role="group" aria-label="حسب التصنيف">
          <span className="h">حسب التصنيف</span>
          {catChips.map((c) => (
            <button key={c.id} type="button" className={'chip' + (focusCat === c.id ? ' on' : '')} aria-pressed={focusCat === c.id} onClick={() => setFocusCat(focusCat === c.id ? null : c.id)}>
              <i className="dot" style={{ background: catVar(c.id, categories) }} />{catLabel(c.id, categories)} <span className="num cn">{money(c.net, true)}</span>
            </button>
          ))}
          {focusCat && <button type="button" className="btn sm outline" onClick={() => setFocusCat(null)}>عرض الكل</button>}
        </div>
      )}

      {view === 'board' && outsideItems.length > 0 && (
        <details className="outside">
          <summary>{entriesText(outsideItems.length)} خارج فترة الخطة ولا تدخل في الحساب</summary>
          <ul>{outsideItems.map((e) => (
            <li key={e.id}><button type="button" className="linkbtn" onClick={() => setEditor({ id: e.id, mi: null })}>{e.name}</button> <span className="muted num" dir="ltr">{e.date}</span></li>
          ))}</ul>
          <p className="hint">افتح أي إدخال وصحّح تاريخه ليظهر في الشهر الصحيح.</p>
        </details>
      )}

      {view === 'board' && <div className="board" id="panel-main" role="tabpanel" aria-labelledby="tab-board" aria-label="أشهر الخطة">{calc.months.map(monthEl)}</div>}
      <p className="sr-only" aria-live="polite" role="status">{live}</p>

      <Totals calc={calc} />
      <Toast />
      {editor && <EntryEditor key={editor.id ?? 'new' + (editor.defaultMI ?? '')} target={editor} onClose={() => setEditor(null)} startMI={calc.startMI} endMI={calc.endMI} />}
    </main>
  );
}

function SettingsBar() {
  const { settings, saveSettings } = usePlan();
  const [bal, setBal] = useState(inputMoney(settings.startBalance));
  const [buf, setBuf] = useState(inputMoney(settings.buffer));
  useEffect(() => setBal(inputMoney(settings.startBalance)), [settings.startBalance]);
  useEffect(() => setBuf(inputMoney(settings.buffer)), [settings.buffer]);
  const curMI = new Date().getFullYear() * 12 + new Date().getMonth();
  const startMI = ymToMi(settings.startMonth);
  const monthOpts = useMemo(() => { const s = new Set<number>(); for (let m = curMI - 24; m <= curMI + 24; m++) s.add(m); s.add(startMI); return [...s].sort((a, b) => a - b); }, [curMI, startMI]);
  const lens = [...new Set([3, 6, 9, 12, 18, 24, 36, 48, 60, settings.months])].sort((a, b) => a - b);
  const commit = (v: string, key: 'startBalance' | 'buffer', cur: number, reset: (s: string) => void) => {
    const n = Math.round(parseAmount(v));
    if (!Number.isFinite(n) || (key === 'buffer' && n < 0)) { reset(inputMoney(cur)); return; }
    reset(inputMoney(n));
    if (n !== cur) saveSettings({ [key]: n });
  };
  return (
    <section className="sbar" aria-label="إعدادات الخطة">
      <label className="fl">الرصيد الافتتاحي <small>(د.ل)</small>
        <input className="num" inputMode="numeric" dir="ltr" value={bal} onChange={(e) => setBal(e.target.value)} onBlur={() => commit(bal, 'startBalance', settings.startBalance, setBal)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      </label>
      <label className="fl">بداية الخطة
        <select value={settings.startMonth} onChange={(e) => saveSettings({ startMonth: e.target.value })}>{monthOpts.map((m) => <option key={m} value={miToYm(m)}>{monthLong(m)}</option>)}</select>
      </label>
      <label className="fl">المدة
        <select value={settings.months} onChange={(e) => saveSettings({ months: Number(e.target.value) })}>{lens.map((n) => <option key={n} value={n}>{monthsCount(n)}</option>)}</select>
      </label>
      <label className="fl">الحد الأدنى للأمان <small>(د.ل)</small>
        <input className="num" inputMode="numeric" dir="ltr" value={buf} onChange={(e) => setBuf(e.target.value)} onBlur={() => commit(buf, 'buffer', settings.buffer, setBuf)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      </label>
    </section>
  );
}

function Totals({ calc }: { calc: Calc }) {
  const { settings } = usePlan();
  const buf = settings.buffer;
  const warn = calc.low.v >= 0 && buf > 0 && calc.low.v < buf;
  return (
    <section className="totals" aria-label="ملخص الخطة">
      <div className="stat"><span className="lbl">إجمالي الدخل</span><span className="val"><Num n={calc.tin} sign cls="pos" /></span></div>
      <div className="stat"><span className="lbl">إجمالي المصروف</span><span className="val"><Num n={-calc.tout} cls="neg" /></span></div>
      <div className="stat"><span className="lbl">الرصيد النهائي</span><span className="val"><Num n={calc.end} cls={calc.end < 0 ? 'neg' : ''} /></span><span className="sub">نهاية {monthLong(calc.endMI)}</span></div>
      <div className="stat"><span className="lbl">أدنى رصيد قادم</span><span className={'val' + (warn ? ' warn' : '')}><Num n={calc.low.v} cls={calc.low.v < 0 ? 'neg' : ''} /></span><span className="sub">{calc.low.it ? dayLabel(calc.low.date) : 'مبلغ الخزينة الآن'}</span></div>
    </section>
  );
}

function Toast() {
  const { toast } = usePlan();
  const [hidden, setHidden] = useState<number | null>(null);
  if (!toast || hidden === toast.n) return <div className="toast" role="status" hidden />;
  return (
    <div className="toast" role="status">
      <span>{toast.msg}</span>
      {toast.undo && <button type="button" onClick={() => { setHidden(toast.n); toast.undo!(); }}>تراجع</button>}
    </div>
  );
}

function Vault({ calc, today }: { calc: Calc; today: string }) {
  const { settings } = usePlan();
  return (
    <section className="tvault" aria-label="الخزينة الآن">
      <div className="vmain">
        <span className="vlbl">الخزينة الآن</span>
        <span className={'vnum' + (calc.treasury < 0 ? ' neg' : '')}><Num n={calc.treasury} cls={calc.treasury < 0 ? 'neg' : ''} /></span>
        <span className="vsub">{calc.todayInPlan ? `حتى ${dayLabelY(today)}` : 'اليوم خارج فترة الخطة'} · من البنود المسجّلة «تم» فقط</span>
      </div>
      <dl className="veq">
        <div><dt>الرصيد الافتتاحي</dt><dd><Num n={settings.startBalance} cls={settings.startBalance < 0 ? 'neg' : ''} /></dd></div>
        <div><dt>+ دخل تم</dt><dd><Num n={calc.doneIn} cls="pos" /></dd></div>
        <div><dt>− مصروف تم</dt><dd><Num n={calc.doneOut} cls="neg" /></dd></div>
      </dl>
    </section>
  );
}

function HealthBanner({ calc }: { calc: Calc }) {
  const { settings } = usePlan();
  const h = health(calc, settings.buffer);
  const by = h.name ? ` بعد «${h.name}»` : '';
  let text: React.ReactNode;
  if (h.kind === 'neg') text = h.name
    ? <>تحذير: يهبط رصيدك إلى <Num n={h.v} cls="neg" /> يوم {dayLabel(h.date)}{by}. أي مبلغ تحتاجه قبل هذا التاريخ غير متوفر في الخطة.</>
    : <>تحذير: الخزينة الآن سالبة (<Num n={h.v} cls="neg" />).</>;
  else if (h.kind === 'low') text = h.name
    ? <>أدنى رصيد قادم <Num n={h.v} /> يوم {dayLabel(h.date)}{by}، أقل من حدّ الأمان بمقدار <Num n={h.gap} />.</>
    : <>الخزينة الآن <Num n={h.v} /> أقل من حدّ الأمان بمقدار <Num n={h.gap} />.</>;
  else text = h.date
    ? <>أدنى رصيد قادم <Num n={h.v} /> يوم {dayLabel(h.date)}{by}، دون عجز{settings.buffer > 0 ? ' وفوق حدّ الأمان' : ''}.</>
    : <>لا يوجد ما ينقص رصيدك عن الخزينة الآن (<Num n={h.v} />) في بقية الخطة.</>;
  return (
    <p className={'health ' + h.kind} role="note"><span className="hico" aria-hidden="true">{h.kind === 'ok' ? '✓' : '!'}</span><span>{text}</span></p>
  );
}

function Attention({ calc, today, onTick, onOpen }: { calc: Calc; today: string; onTick: (o: Occ) => void; onOpen: (o: Occ) => void }) {
  const list = [...calc.todayList, ...calc.lateList];
  const lateN = calc.lateList.length, todayN = calc.todayList.length;
  const title = [todayN ? `${entriesText(todayN)} مستحقة اليوم` : '', lateN ? `${entriesText(lateN)} متأخرة` : ''].filter(Boolean).join(' و');
  return (
    <details className="attn" open={list.length <= 8}>
      <summary><span>تحتاج انتباهك</span><span className="acount">{title}</span></summary>
      <ul>
        {list.map((o) => {
          const it = o.it, sign = it.type === 'in' ? 1 : -1, late = o.status === 'late';
          const days = dayNum(today) - dayNum(o.date);
          return (
            <li key={it.id + ':' + o.k}>
              <button className="tick" type="button" onClick={() => onTick(o)} aria-pressed={false}
                aria-label={`تسجيل «تم» على ${it.name} في ${monthLong(o.mi)}`} title="اضغط عندما يتم فعلًا ليدخل الخزينة">{CHECK}</button>
              <button type="button" className="arow" onClick={() => onOpen(o)} aria-label={`تعديل ${it.name}`}>
                <span className="arow1"><span className="cname" dir="auto">{it.name}</span><span className={'camt num ' + it.type}>{money(sign * it.amount, true)}</span></span>
                <span className="arow2"><span>{dayLabel(o.date)}</span>{late ? <span className="badge late">متأخر {daysText(days)}</span> : <span className="badge today">اليوم</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {lateN > 0 && (
        <p className="hint">المتأخر يُحسب في الخطة كأنه سيحدث اليوم: دخل <Num n={calc.lateIn} /> ومصروف <Num n={calc.lateOut} />. اضغط ✓ حين يتم فعلًا ليدخل الخزينة.</p>
      )}
    </details>
  );
}
