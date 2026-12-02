import '../planner.css';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dayLabel, money } from '../lib/plan';

type Stats = {
  generatedAt: string; users: number; new7: number; new30: number; active7: number; active30: number;
  usersWithEntries: number; entries: number; customCategories: number; avgEntriesPerActivePlan: number;
  signups: { day: string; n: number }[];
};

/** Aggregate numbers only. The server never sends names, phone numbers, entry names or amounts to this page. */
export function Admin() {
  const { user } = useAuth();
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (user?.role !== 'admin') { setErr('هذه الصفحة للمسؤول فقط.'); return; }
    api<Stats>('GET', '/admin/stats').then(setS).catch((e) => setErr(e instanceof ApiError ? e.message : 'تعذّر تحميل الإحصاءات.'));
  }, [user?.role]);
  if (err) return <main className="page wrap adm" id="main"><p className="ferr box" role="alert">{err}</p></main>;
  if (!s) return <main className="page wrap adm" id="main"><p className="muted" role="status">لحظة…</p></main>;
  const max = Math.max(1, ...s.signups.map((d) => d.n));
  const W = 600, H = 150, bw = W / s.signups.length;
  const cards: [string, number | string][] = [
    ['الحسابات', s.users], ['جديدة آخر 7 أيام', s.new7], ['جديدة آخر 30 يومًا', s.new30], ['دخلت آخر 7 أيام', s.active7],
    ['دخلت آخر 30 يومًا', s.active30], ['حسابات فيها إدخالات', s.usersWithEntries], ['إجمالي الإدخالات', s.entries], ['معدل الإدخالات لكل خطة', s.avgEntriesPerActivePlan],
  ];
  return (
    <main className="page wrap adm" id="main">
      <h1>الإدارة</h1>
      <p className="lead">أرقام مجمّعة فقط. لا أسماء ولا أرقام هواتف ولا أسماء بنود ولا مبالغ تصل إلى هذه الصفحة. آخر تحديث: {dayLabel(s.generatedAt.slice(0, 10))}.</p>
      <div className="adm-grid">{cards.map(([k, v]) => <div key={k}><span>{k}</span><b className="num">{typeof v === 'number' ? money(v) : v}</b></div>)}</div>
      <section className="chartcard" aria-labelledby="adm-h">
        <h2 id="adm-h">التسجيلات الجديدة آخر 30 يومًا</h2>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`رسم أعمدة للتسجيلات اليومية، المجموع ${s.new30}`} style={{ width: '100%', height: 'auto', direction: 'ltr' }}>
          <line x1="0" x2={W} y1={H - 20} y2={H - 20} className="caxis0" />
          {s.signups.map((d, i) => { const h = (d.n / max) * (H - 40); return <rect key={d.day} x={W - (i + 1) * bw + 2} y={H - 20 - h} width={bw - 4} height={Math.max(d.n ? 2 : 0, h)} rx="2" className="cbar cin"><title>{`${dayLabel(d.day)}: ${d.n}`}</title></rect>; })}
        </svg>
        <details className="ctbl"><summary>عرض الأرقام كجدول</summary>
          <table><thead><tr><th>اليوم</th><th>تسجيلات</th></tr></thead>
            <tbody>{[...s.signups].reverse().map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{d.n}</td></tr>)}</tbody></table>
        </details>
      </section>
    </main>
  );
}
