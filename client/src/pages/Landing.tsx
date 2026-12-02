import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { DemoPreview } from '../components/DemoPreview';

const icon = {
  calendar: <path d="M4 7h16M7 3v4M17 3v4M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z" />,
  vault: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M12 9v1M12 14v1M9 12h1M14 12h1" /></>,
  alert: <><path d="M12 4l9 16H3L12 4z" /><path d="M12 10v4M12 17v.5" /></>,
  repeat: <><path d="M4 12a7 7 0 0112-5l2 2M20 12a7 7 0 01-12 5l-2-2" /><path d="M18 4v5h-5M6 20v-5h5" /></>,
  drag: <><path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4" /></>,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>,
};
function Ico({ k }: { k: keyof typeof icon }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{icon[k]}</svg>;
}

const FEATURES: { k: keyof typeof icon; t: string; d: string }[] = [
  { k: 'calendar', t: 'اثنا عشر شهرًا في نظرة', d: 'من يناير إلى ديسمبر. كل شهر عمود فيه بنوده، وأسفله الدخل والمصروف والرصيد في آخره.' },
  { k: 'vault', t: 'الخزينة الآن', d: 'كم يجب أن يكون في خزينتك فعلًا اليوم؟ علّم البند بـ «تم» فيتحدّث المبلغ، ويظهر المتأخر منفصلًا.' },
  { k: 'alert', t: 'أخطر نقطة عجز', d: 'يحسب الرصيد يومًا بيوم، ويخبرك أين وأي بند يهبط بك، وينبّهك إذا نزلت تحت حد الأمان الذي تضعه.' },
  { k: 'repeat', t: 'بنود تتكرر شهريًا', d: 'الراتب والإيجار ومصاريف البيت تُكتب مرة واحدة وتظهر في كل شهر، ويمكنك حذف شهر واحد أو كل الأشهر.' },
  { k: 'drag', t: 'انقل البند بالسحب', d: 'اسحب أي بند إلى شهر آخر فيتغيّر تاريخه. على الهاتف بالضغط المطوّل، وبلوحة المفاتيح عبر Alt والأسهم.' },
  { k: 'eye', t: 'جرّب «ماذا لو؟»', d: 'أخفِ بندًا بأيقونة العين فيبقى مكانه ولا يدخل في أي حساب، وأظهره متى شئت.' },
  { k: 'chart', t: 'رسوم تشرح الصورة', d: 'خط الرصيد عبر السنة، والدخل مقابل المصروف شهريًا، وتوزيع المصروف حسب التصنيف.' },
  { k: 'phone', t: 'يعمل كتطبيق على هاتفك', d: 'ثبّته على أندرويد أو آيفون من المتصفح. يفتح بسرعة ويعرض آخر بياناتك حتى دون إنترنت.' },
];

const FAQ: { q: string; a: string }[] = [
  { q: 'هل هذه نصيحة مالية؟', a: 'لا. الأداة للتخطيط والحساب فقط، وما تراه فيها هو ما أدخلتَه أنت. القرارات المالية مسؤوليتك.' },
  { q: 'هل بياناتي خاصة؟', a: 'نعم. كل مستخدم يرى بياناته فقط، ويُفرض ذلك من جهة الخادم. لا نشارك بياناتك مع أي طرف ثالث ولا نستخدم أدوات تتبع إعلانية.' },
  { q: 'بماذا أسجّل الدخول؟', a: 'برقم هاتفك وكلمة مرور، بلا بريد إلكتروني. لا نرسل لرقمك أي رسائل.' },
  { q: 'ماذا لو نسيت كلمة المرور؟', a: 'لا توجد استعادة لكلمة المرور حاليًا. احتفظ بكلمتك، وصدّر نسخة احتياطية من بياناتك من الإعدادات من وقت لآخر.' },
  { q: 'أي عملة تدعمها؟', a: 'الدينار الليبي، وتُحسب المبالغ بالدينار الصحيح الأقرب.' },
  { q: 'هل يمكن لشخصين مشاركة الخطة نفسها؟', a: 'ليس الآن. لكل حساب خططه الخاصة.' },
];

export default function Landing() {
  return (
    <>
      <a className="skip" href="#main">تخطَّ إلى المحتوى</a>
      <header className="header">
        <div className="wrap">
          <Logo />
          <nav aria-label="التنقل الرئيسي">
            <span className="links">
              <a href="#how">كيف تعمل</a>
              <a href="#features">المزايا</a>
              <a href="#faq">أسئلة شائعة</a>
            </span>
            <Link to="/login" className="btn outline sm">تسجيل الدخول</Link>
            <Link to="/signup" className="btn sm">إنشاء حساب</Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="hero">
          <div className="wrap">
            <div>
              <span className="eyebrow">خطة التدفق النقدي للزواج والبيت</span>
              <h1>اعرف كم سيبقى معك كل شهر، قبل أن تحتاج إليه.</h1>
              <p className="lead">
                ضع دخلك ومصاريفك المتوقعة على أشهر السنة، وشاهد أين تقع أخطر نقطة عجز، وكم يجب أن يكون في خزينتك الآن فعلًا. لزواج، أو بيت، أو أي هدف مالي كبير.
              </p>
              <div className="cta">
                <Link to="/signup" className="btn lg">إنشاء حساب</Link>
                <Link to="/login" className="btn outline lg">تسجيل الدخول</Link>
              </div>
              <p className="fine">بالدينار الليبي · بلا بريد إلكتروني · بياناتك لك وحدك</p>
            </div>
            <DemoPreview />
          </div>
        </section>

        <section className="section alt" id="how">
          <div className="wrap">
            <h2>ثلاث خطوات وتصبح الصورة واضحة</h2>
            <div className="steps">
              <div className="step"><h3>ضع رصيدك</h3><p>اكتب ما معك في أول يناير، والحد الأدنى الذي لا تريد النزول تحته.</p></div>
              <div className="step"><h3>وزّع بنودك على الأشهر</h3><p>راتبك، وإيجارك، وتكاليف الزواج أو البيت. وانقل أي بند بالسحب متى تغيّرت الخطة.</p></div>
              <div className="step"><h3>تابع الخزينة</h3><p>كلما تم بند علّمه بـ «تم»، فترى كم يجب أن يكون معك الآن وماذا ينتظرك.</p></div>
            </div>
          </div>
        </section>

        <section className="section" id="features">
          <div className="wrap">
            <h2>كل ما يلزمك لخطة سنة كاملة</h2>
            <p className="sub">أدوات قليلة ومرتّبة، مبنية لمن يجهّز لشيء كبير ويريد أن ينام مطمئنًا.</p>
            <div className="features">
              {FEATURES.map((f) => (
                <article className="feat" key={f.t}>
                  <Ico k={f.k} />
                  <h3>{f.t}</h3>
                  <p>{f.d}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section alt" id="faq">
          <div className="wrap">
            <h2>أسئلة شائعة</h2>
            <div className="faq">
              {FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="final">
          <div className="wrap">
            <h2>ابدأ خطتك اليوم</h2>
            <p>دقائق قليلة تكفي لترى سنتك كلها أمامك.</p>
            <div className="cta">
              <Link to="/signup" className="btn lg">إنشاء حساب</Link>
              <Link to="/login" className="btn outline lg">تسجيل الدخول</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap">
          <div>
            <Logo small />
            <p style={{ marginTop: 10 }}>أداة للتخطيط وليست نصيحة مالية. إحدى منصات شركة <a href="https://manassat.co">منصات</a>.</p>
          </div>
          <div className="fl">
            <Link to="/privacy">سياسة الخصوصية</Link>
            <Link to="/terms">شروط الاستخدام</Link>
          </div>
        </div>
      </footer>
    </>
  );
}
