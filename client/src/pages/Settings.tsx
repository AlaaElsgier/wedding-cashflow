import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Field } from '../components/Field';
import { api, ApiError, type User } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePlan } from '../lib/store';
import { compute, todayString } from '../lib/plan';
import { buildWorkbook, downloadBlob } from '../lib/exporters';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'حدث خطأ. حاول مرة أخرى.');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="card-box wide"><h2 style={{ margin: 0, fontSize: 22 }}>{title}</h2>{children}</section>;
}

function Status({ ok, err }: { ok?: string | null; err?: string | null }) {
  if (err) return <p className="ferr box" role="alert">{err}</p>;
  if (ok) return <p className="fok box" role="status">{ok}</p>;
  return null;
}

function Profile() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user!.name);
  const [cur, setCur] = useState(user!.currency);
  const [ok, setOk] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault(); setOk(null); setErr(null);
    try { setUser((await api<{ user: User }>('PATCH', '/me', { name, currency: cur })).user); setOk('تم الحفظ.'); } catch (x) { setErr(msg(x)); }
  }
  return (
    <Section title="الملف الشخصي">
      <form onSubmit={save} className="stack" noValidate>
        <Field label="الاسم" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <Field label="رمز العملة" value={cur} onChange={(e) => setCur(e.target.value)} maxLength={8} hint="يظهر بجانب الأرقام. الافتراضي: د.ل" />
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>رقم الهاتف: <bdi dir="ltr">{user!.phone}</bdi> (لا يمكن تغييره)</p>
        <Status ok={ok} err={err} />
        <button className="btn" type="submit">حفظ</button>
      </form>
    </Section>
  );
}

function Password() {
  const [cur, setCur] = useState(''); const [nw, setNw] = useState(''); const [nw2, setNw2] = useState('');
  const [ok, setOk] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault(); setOk(null); setErr(null);
    if (nw.length < 8) return setErr('كلمة السر الجديدة يجب أن تكون 8 أحرف على الأقل.');
    if (nw !== nw2) return setErr('كلمتا السر الجديدتان غير متطابقتين.');
    try { await api('POST', '/me/password', { current: cur, next: nw }); setOk('تم تغيير كلمة السر. تم تسجيل خروجك من الأجهزة الأخرى.'); setCur(''); setNw(''); setNw2(''); } catch (x) { setErr(msg(x)); }
  }
  return (
    <Section title="كلمة السر">
      <form onSubmit={save} className="stack" noValidate>
        <Field label="كلمة السر الحالية" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        <Field label="كلمة السر الجديدة" type="password" value={nw} onChange={(e) => setNw(e.target.value)} autoComplete="new-password" hint="8 أحرف على الأقل. لا يوجد استرداد، فاحتفظ بها." />
        <Field label="أعد كتابة الجديدة" type="password" value={nw2} onChange={(e) => setNw2(e.target.value)} autoComplete="new-password" />
        <Status ok={ok} err={err} />
        <button className="btn" type="submit">تغيير كلمة السر</button>
      </form>
    </Section>
  );
}

function Import() {
  const [state, setState] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState(false);
  async function pick(file?: File) {
    if (!file) return;
    setState({});
    let data: unknown;
    try { data = JSON.parse(await file.text()); } catch { return setState({ err: 'هذا الملف ليس نسخة احتياطية صحيحة.' }); }
    if (!window.confirm('سيحل محتوى هذا الملف محل كل إدخالات خطتك الحالية وإعداداتها. هل تريد المتابعة؟')) return;
    setBusy(true);
    try {
      const r = await api<{ entries: unknown[]; skipped: number }>('POST', '/import', data);
      setState({ ok: `تم الاستيراد: ${r.entries.length} إدخال${r.skipped ? `، وتعذّر استيراد ${r.skipped}` : ''}.` });
    } catch (e) { setState({ err: msg(e) }); } finally { setBusy(false); }
  }
  return (
    <Section title="استيراد نسخة احتياطية">
      <p className="muted">يقبل ملف JSON من هذه المنصة أو من أداة الميزانية القديمة. الاستيراد يستبدل خطتك الحالية بالكامل.</p>
      <label className="btn outline" style={{ cursor: 'pointer' }}>{busy ? 'جاري الاستيراد…' : 'اختيار ملف النسخة (JSON)'}
        <input type="file" accept="application/json,.json" hidden disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      <Status ok={state.ok} err={state.err} />
    </Section>
  );
}

function Export() {
  const [err, setErr] = useState<string | null>(null);
  async function download() {
    setErr(null);
    try {
      const data = await api('GET', '/me/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `wedding-cashflow-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (x) { setErr(msg(x)); }
  }
  return (
    <Section title="نسخة من بياناتك">
      <p style={{ margin: 0 }}>نزّل كل بياناتك في ملف واحد. بما أنه لا يوجد استرداد لكلمة السر، نوصي بحفظ نسخة بعد كل تعديل مهم.</p>
      <Status err={err} />
      <button className="btn outline" onClick={download}>تنزيل النسخة (JSON)</button>
    </Section>
  );
}

function Reports() {
  const { ready, settings, entries, categories } = usePlan();
  const [err, setErr] = useState<string | null>(null);
  function excel() {
    setErr(null);
    try {
      const today = todayString();
      const bytes = buildWorkbook(compute(settings, entries, today), settings, categories, today);
      downloadBlob(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `wedding-cashflow-${today}.xlsx`);
    } catch { setErr('تعذّر إنشاء الملف. حدّث الصفحة وحاول مرة أخرى.'); }
  }
  return (
    <Section title="تقارير للقراءة والمشاركة">
      <p style={{ margin: 0 }}>ملف Excel فيه الملخص والأشهر والحركات والتصنيفات، وتقرير مطبوع بصيغة PDF فيه الرسوم والجداول. يُبنيان في جهازك مباشرة، والبنود المخفية لا تدخل في مجاميعهما.</p>
      <Status err={err} />
      <div className="row">
        <button className="btn outline" onClick={excel} disabled={!ready}>تنزيل Excel</button>
        <Link className="btn outline" to="/app/report">فتح تقرير PDF</Link>
      </div>
    </Section>
  );
}

function DeleteAccount() {
  const { setUser } = useAuth(); const nav = useNavigate();
  const [open, setOpen] = useState(false); const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null);
  async function del(e: FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api('DELETE', '/me', { password: pw }); setUser(null); nav('/', { replace: true }); } catch (x) { setErr(msg(x)); }
  }
  return (
    <Section title="حذف الحساب">
      <p style={{ margin: 0 }}>يحذف حسابك وكل بياناتك نهائيًا من الخادم، ولا يمكن التراجع. نزّل نسخة أولًا إن أردت الاحتفاظ بها.</p>
      {!open ? <button className="btn outline danger" onClick={() => setOpen(true)}>أريد حذف حسابي</button> : (
        <form onSubmit={del} className="stack" noValidate>
          <Field label="اكتب كلمة السر للتأكيد" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          <Status err={err} />
          <div className="row">
            <button className="btn danger" type="submit">احذف حسابي نهائيًا</button>
            <button className="btn outline" type="button" onClick={() => { setOpen(false); setPw(''); setErr(null); }}>تراجع</button>
          </div>
        </form>
      )}
    </Section>
  );
}

export default function Settings() {
  return (
    <main className="page wrap" id="main">
      <h1>الإعدادات</h1>
      <div className="stack" style={{ gap: 18 }}>
        <Profile /><Password /><Export /><Reports /><Import /><DeleteAccount />
      </div>
    </main>
  );
}
