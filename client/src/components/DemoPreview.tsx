import { useMemo, useState } from 'react';
import { fmt } from '../lib/format';

/* A small interactive example. All figures are made-up illustration values, and the card says so. */
type Item = { id: string; group: string; name: string; amount: number; type: 'in' | 'out'; month: number; rec?: boolean };

const OPENING = 8000;
const SAFETY = 2000;
const MONTHS = ['يناير', 'فبراير', 'مارس'];

const ITEMS: Item[] = [
  ...[0, 1, 2].flatMap((m): Item[] => [
    { id: `sal-${m}`, group: 'sal', name: 'الراتب', amount: 4500, type: 'in', month: m, rec: true },
    { id: `rent-${m}`, group: 'rent', name: 'إيجار البيت', amount: 1200, type: 'out', month: m, rec: true },
  ]),
  { id: 'hall', group: 'hall', name: 'عربون القاعة', amount: 3000, type: 'out', month: 1 },
  { id: 'gold', group: 'gold', name: 'ذهب الشبكة', amount: 13000, type: 'out', month: 2 },
];

const INITIAL_DONE = new Set(['sal-0', 'rent-0', 'sal-1', 'rent-1']);

function Tick() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}
function Eye({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function DemoPreview() {
  const [done, setDone] = useState<Set<string>>(() => new Set(INITIAL_DONE));
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };

  const { vault, ends } = useMemo(() => {
    const visible = ITEMS.filter((i) => !hidden.has(i.group));
    const vaultNow = visible
      .filter((i) => done.has(i.id))
      .reduce((s, i) => s + (i.type === 'in' ? i.amount : -i.amount), OPENING);
    let run = OPENING;
    const e = MONTHS.map((_, m) => {
      run += visible.filter((i) => i.month === m).reduce((s, i) => s + (i.type === 'in' ? i.amount : -i.amount), 0);
      return run;
    });
    return { vault: vaultNow, ends: e };
  }, [done, hidden]);

  return (
    <div className="demo" role="group" aria-label="مثال تفاعلي على الخطة">
      <div className="demo-tag">
        <b>معاينة تفاعلية</b>
        <span>أرقام افتراضية للتوضيح فقط</span>
      </div>

      <div className="vault" aria-live="polite">
        <span className="l">الخزينة الآن</span>
        <span className="a">
          {fmt(vault)}
          <small>د.ل</small>
        </span>
        <span className="h">الرصيد الافتتاحي + الدخل الذي تم − المصروف الذي تم</span>
      </div>

      <div className="months">
        {MONTHS.map((mn, m) => {
          const items = ITEMS.filter((i) => i.month === m);
          const low = ends[m] < SAFETY;
          return (
            <section className="month" key={mn} aria-label={mn}>
              <h3>{mn}</h3>
              {items.map((i) => {
                const isDone = done.has(i.id);
                const isOff = hidden.has(i.group);
                return (
                  <div className={`tile${i.rec ? ' rec' : ''}${isOff ? ' off' : ''}`} key={i.id}>
                    <span className="nm">{i.name}</span>
                    <div className="row">
                      <span className={`amt ${i.type}`}>
                        {i.type === 'in' ? '+' : '-'}
                        {fmt(i.amount)}
                      </span>
                      <span className="tools">
                        <button
                          type="button"
                          className="chk"
                          aria-pressed={isDone}
                          aria-label={`${isDone ? 'إلغاء «تم» لـ' : 'تم: '}${i.name} في ${mn}`}
                          onClick={() => setDone((d) => toggle(d, i.id))}
                        >
                          <Tick />
                        </button>
                        <button
                          type="button"
                          className="eye"
                          aria-pressed={isOff}
                          aria-label={`${isOff ? 'إظهار' : 'إخفاء'} ${i.name}`}
                          onClick={() => setHidden((h) => toggle(h, i.group))}
                        >
                          <Eye off={isOff} />
                        </button>
                      </span>
                    </div>
                    <span className={`st${isDone && !isOff ? ' done' : ''}`} style={{ gridColumn: '1 / -1' }}>
                      {isOff ? 'مخفي — خارج الحساب' : isDone ? 'تم' : i.rec ? 'متكرر شهريًا · قادم' : 'قادم'}
                    </span>
                  </div>
                );
              })}
              <div className="mfoot">
                <span>
                  آخر الشهر{low && <strong style={{ color: 'var(--out)' }}> · تحت حد الأمان</strong>}
                </span>
                <span className={`num${ends[m] < 0 ? ' neg' : ''}`}>{fmt(ends[m])}</span>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
