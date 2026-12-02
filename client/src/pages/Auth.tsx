import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Field } from '../components/Field';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';

export default function Auth({ mode }: { mode: 'login' | 'signup' }) {
  const { user, login, signup } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const isSignup = mode === 'signup';

  if (user) return <Navigate to="/app" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (isSignup && !name.trim()) f.name = 'اكتب اسمك.';
    if (!phone.trim()) f.phone = 'اكتب رقم الهاتف.';
    if (!pw) f.pw = 'اكتب كلمة السر.';
    else if (isSignup && pw.length < 8) f.pw = 'كلمة السر يجب أن تكون 8 أحرف على الأقل.';
    if (isSignup && pw2 !== pw) f.pw2 = 'كلمتا السر غير متطابقتين.';
    setFe(f); setErr(null);
    if (Object.keys(f).length) return;
    setBusy(true);
    try {
      if (isSignup) await signup(name.trim(), phone, pw); else await login(phone, pw);
      nav('/app', { replace: true });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'حدث خطأ. حاول مرة أخرى.');
    } finally { setBusy(false); }
  }

  return (
    <main className="page wrap" id="main">
      <form className="card-box" onSubmit={submit} noValidate>
        <Logo />
        <h1 style={{ fontSize: 28, margin: 0 }}>{isSignup ? 'إنشاء حساب' : 'تسجيل الدخول'}</h1>
        {isSignup && <Field label="الاسم" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" error={fe.name} maxLength={80} />}
        <Field label="رقم الهاتف" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="0912345678" error={fe.phone} hint={isSignup ? 'رقم ليبي يبدأ بـ 09. يُستخدم لتسجيل الدخول فقط.' : undefined} />
        <Field label="كلمة السر" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={isSignup ? 'new-password' : 'current-password'} error={fe.pw} hint={isSignup ? '8 أحرف على الأقل.' : undefined} />
        {isSignup && <Field label="أعد كتابة كلمة السر" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" error={fe.pw2} />}
        {isSignup && (
          <p className="notice">لا يوجد استرداد لكلمة السر. إن نسيتها لا يمكننا إعادتها، لذا احتفظ بها، وصدّر نسخة من بياناتك من الإعدادات من وقت لآخر.</p>
        )}
        {err && <p className="ferr box" role="alert">{err}</p>}
        <button className="btn lg" type="submit" disabled={busy}>{busy ? 'لحظة…' : isSignup ? 'إنشاء الحساب' : 'دخول'}</button>
        <p style={{ margin: 0, fontSize: 15 }}>
          {isSignup ? <>لديك حساب؟ <Link to="/login">سجّل الدخول</Link></> : <>ليس لديك حساب؟ <Link to="/signup">أنشئ حسابًا</Link></>}
        </p>
        {isSignup && <p style={{ margin: 0, fontSize: 13.5 }} className="muted">بإنشاء الحساب فأنت توافق على <Link to="/terms">الشروط</Link> و<Link to="/privacy">سياسة الخصوصية</Link>.</p>}
      </form>
    </main>
  );
}
