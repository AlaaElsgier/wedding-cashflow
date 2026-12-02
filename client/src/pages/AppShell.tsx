import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from '../lib/auth';
import { PlanProvider, usePlan } from '../lib/store';
import { pendingCount } from '../lib/offline';

function SyncBar() {
  const { offline, pending, ready } = usePlan();
  if (!ready || (!offline && !pending)) return <div className="syncbar-slot" role="status" aria-live="polite" />;
  return (
    <div className={'syncbar' + (offline ? ' off' : '')} role="status" aria-live="polite">
      {offline
        ? <>لا يمكن الوصول إلى الخادم الآن. تعمل من النسخة المحفوظة في جهازك{pending ? <>، و<b className="num">{pending}</b> من تعديلاتك بانتظار الإرسال</> : null}. سيُرسل ما تعدّله تلقائيًا عند عودة الاتصال.</>
        : <>جارٍ إرسال <b className="num">{pending}</b> من التعديلات…</>}
    </div>
  );
}

export function Protected() {
  const { user, loading, logout } = useAuth();
  if (loading) return <main className="page wrap" id="main"><p className="muted" role="status">لحظة…</p></main>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <>
      <a className="skip" href="#main">تخطَّ إلى المحتوى</a>
      <header className="header">
        <div className="wrap">
          <Logo small />
          <nav aria-label="التنقل الرئيسي">
            <NavLink to="/app" end>اللوحة</NavLink>
            <NavLink to="/app/settings">الإعدادات</NavLink>
            {user.role === 'admin' && <NavLink to="/app/admin">الإدارة</NavLink>}
            <button className="btn outline sm" onClick={() => { const n = pendingCount(user.id); if (n && !window.confirm(`لديك ${n} من التعديلات لم تُرسل إلى الخادم بعد، وستضيع إن خرجت الآن. هل تريد الخروج؟`)) return; logout(); }}>خروج</button>
          </nav>
        </div>
      </header>
      <PlanProvider><SyncBar /><Outlet /></PlanProvider>
    </>
  );
}
