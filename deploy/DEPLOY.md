# نشر «خطة التدفق النقدي» على manassat.co/weddingCashflow

هذا الدليل للنشر على استضافة cPanel (Spider) بتطبيق Node.js ثانٍ إلى جانب موقعك الحالي. كل خطوة فيها «كيف تتأكد».
كلمات السر تكتبها أنت بنفسك في الأماكن المذكورة، ولا تُرسَل لي ولا تُحفظ في المستودع.

## 0. ما الذي سيحدث؟

1. ترفع الكود إلى مستودع GitHub خاص.
2. كل مرة تدفع (push) إلى الفرع `main` يشغّل GitHub: الاختبارات، ثم بناء الواجهة، ثم نسخ الملفات إلى الاستضافة عبر SSH، ثم تحديث قاعدة البيانات وإعادة تشغيل التطبيق. إن فشل أي اختبار لا يُنشر شيء.
3. التطبيق يقدّم الواجهة والـ API معًا من نفس العنوان، فلا مشكلة CORS ولا خدمة خارجية.

## 1. ما تحتاجه

- حساب GitHub ومستودع خاص جديد (مثلًا `wedding-cashflow`).
- دخول إلى cPanel، وخدمة **SSH Access** مفعّلة في باقتك (اسأل الدعم إن لم تظهر).
- Node.js 18 أو أحدث في **Setup Node.js App** (نختار 20 إن وُجد).
- الموقع يعمل على HTTPS (الكوكي «آمن» ولا يعمل بدونه).

## 2. قاعدة البيانات (من cPanel → MySQL Databases)

1. أنشئ قاعدة جديدة، مثلًا `USER_wct` (cPanel يضيف بادئة حسابك).
2. أنشئ مستخدمًا جديدًا، مثلًا `USER_wctuser`، **واكتب كلمة سر قوية بنفسك** (استعمل «Password Generator» من cPanel واحفظها في مدير كلمات السر).
3. أضف المستخدم إلى القاعدة بصلاحية **ALL PRIVILEGES**.
4. سجّل: اسم القاعدة، اسم المستخدم، كلمة السر.

## 3. ملف الإعدادات السرّي على الاستضافة

من cPanel → **Terminal** أو عبر SSH:

```bash
nano ~/wct.env
```

اكتب فيه (بقيمك أنت):

```
DB_HOST=localhost
DB_NAME=USER_wct
DB_USER=USER_wctuser
DB_PASSWORD=كلمة_السر_التي_اخترتها
```

ثم احمِ الملف: `chmod 600 ~/wct.env`.
هذا الملف خارج مجلد الموقع، ولا يدخل Git أبدًا. سكربتات النشر والنسخ الاحتياطي تقرأ منه.

## 4. إنشاء تطبيق Node.js في cPanel

cPanel → **Setup Node.js App** → **Create Application**:

| الحقل | القيمة |
|---|---|
| Node.js version | 20 (أو أحدث متاح) |
| Application mode | Production |
| Application root | `wct-app` (مجلد جديد في حسابك؛ ينشئه النشر الأول) |
| Application URL | النطاق `manassat.co` + المسار `weddingCashflow` |
| Application startup file | `src/index.js` |

ثم أضف المتغيرات (Environment variables) من نفس الصفحة:

| الاسم | القيمة |
|---|---|
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` |
| `DB_HOST` | `localhost` |
| `DB_NAME` | نفس اسم القاعدة |
| `DB_USER` | نفس المستخدم |
| `DB_PASSWORD` | اكتبها بنفسك في هذا الحقل |

> إن وُجد مجلد `public_html/weddingCashflow` قبل الإنشاء فيجب أن يكون فارغًا، لأن cPanel يضع فيه ملف `.htaccess` خاصًا بـ Passenger.
> ملاحظة مهمة: هذا هو التطبيق الثاني على نطاقك. إن كان `manassat.co` نفسه تطبيق Node أو WordPress فيجب أن يبقى يعمل كما هو. تأكد بعد الإنشاء من فتح الصفحة الرئيسية للموقع.

انسخ من الصفحة أمر تفعيل البيئة (سطر يبدأ بـ `source /home/USER/nodevenv/wct-app/20/bin/activate`). ستحتاجه في الخطوة التالية.

## 5. النشر عبر Git Version Control (لا يحتاج SSH خارجي)

اعتُمد هذا الأسلوب لأن SSH الخارجي مغلق على هذه الاستضافة (المنفذ 22 يرفض الاتصال). المستودع خاص، وGitHub يبني فرعًا جاهزًا اسمه `release`، وcPanel يسحبه من الداخل.

### 5.1 مفتاح قراءة للمستودع
1. في Terminal بـcPanel: `cat ~/.ssh/id_rsa.pub` وانسخ السطر (إن لم يوجد، ولّد مفتاحًا من SSH Access ← Generate a New Key).
2. في GitHub: المستودع ← Settings ← **Deploy keys** ← Add deploy key، والصق المفتاح، **واترك «Allow write access» غير مفعّل**.

### 5.2 دفع الكود
```bash
git init -b main && git add . && git commit -m "Initial release"
git remote add origin https://github.com/AlaaElsgier/wedding-cashflow.git
git push -u origin main
```
بعد الدفع افتح تبويب **Actions**: عند نجاح الاختبارات يظهر الفرع `release` في المستودع.

### 5.3 ربط cPanel
cPanel ← **Git Version Control** ← Create:
- Clone URL: `git@github.com:AlaaElsgier/wedding-cashflow.git`
- Repository Path: `/home/teclubsc/repositories/wedding-cashflow`
بعد الإنشاء: **Manage** ← غيّر الفرع إلى `release` (Checked-Out Branch) ← **Update from Remote**.

### 5.4 النشر (في كل تحديث)
Manage ← **Update from Remote** ثم تبويب Pull or Deploy ← **Deploy HEAD Commit**. السكربت `deploy/cpanel-deploy.sh` ينسخ الملفات إلى `~/wct-app` ويثبّت الاعتماديات ويحدّث القاعدة ويعيد تشغيل التطبيق.

## 6. أول تشغيل: التحقق

- افتح `https://manassat.co/weddingCashflow/` فتظهر الصفحة التعريفية.
- أنشئ حسابًا، وأضف بندًا، وأعد تحميل الصفحة: البيانات باقية.
- أوقف الإنترنت على الجوال وأعد التحميل: يفتح من النسخة المحفوظة.
- `https://manassat.co/weddingCashflow/api/me` بدون دخول يجب أن يرد `401`.
- الأسرار القديمة (`SSH_*` و`APP_DIR`...) في GitHub غير مستعملة الآن ويمكن حذفها.

## 7. حساب المسؤول

سجّل حسابك العادي من الموقع أولًا، ثم من Terminal:

```bash
cd ~/wct-app
source /home/USER/nodevenv/wct-app/20/bin/activate
set -a; . ~/wct.env; set +a
npm run make-admin -- 0912345678        # رقمك
```
بعدها يظهر رابط «الإدارة» في الأعلى. الصفحة تعرض أعدادًا فقط: عدد الحسابات والتسجيلات الجديدة والنشاط وعدد الإدخالات. لا أسماء ولا أرقام هواتف ولا أسماء بنود ولا مبالغ.
لسحب الصلاحية أضف `--revoke` في آخر الأمر.

## 8. النسخ الاحتياطي

### يوميًا وتلقائيًا
cPanel → **Cron Jobs** → إضافة:

```
15 3 * * *   /home/USER/wct-app/deploy/backup.sh >> /home/USER/wct-backups/backup.log 2>&1
```
ينتج ملفًا مضغوطًا كل ليلة في `~/wct-backups` ويحتفظ بآخر 30 يومًا، ويتأكد أن الملف سليم قبل اعتماده، ولا يترك ملفًا ناقصًا إن فشل.

### جرّب الآن
```bash
~/wct-app/deploy/backup.sh && ls -lh ~/wct-backups
```

### نسخة خارج الخادم (مهم)
النسخ على نفس الخادم لا تحميك إن ضاع الخادم. مرة كل أسبوع على الأقل نزّل أحدث ملف من «File Manager» إلى جهازك أو إلى Google Drive.

### الاستعادة
```bash
~/wct-app/deploy/restore.sh ~/wct-backups/wct-2026-12-02_031500.sql.gz
```
يطلب منك كتابة اسم القاعدة للتأكيد لأنه **يستبدل كل البيانات**. جرّبه أولًا على قاعدة تجريبية قبل أن تحتاجه فعلًا.

## 9. التحديثات بعد ذلك

كل تعديل تدفعه إلى `main` ينشر نفسه. لا تلمس الملفات في الاستضافة يدويًا (النشر التالي يستبدلها). الإعدادات السرّية تبقى في `~/wct.env` ومتغيرات cPanel.
المستخدمون الذين فتحوا التطبيق يحصلون على الإصدار الجديد عند فتحه مرة أخرى بالإنترنت.

## 10. مشاكل متوقعة

| العَرَض | السبب والحل |
|---|---|
| الصفحة تعطي 503 أو «Incomplete response» | افتح Setup Node.js App وانظر آخر سطور السجل؛ غالبًا متغير بيئة ناقص أو `npm install` لم يكتمل. اضغط Restart. |
| النشر يفشل عند rsync | تأكد من الترخيص (Authorize) للمفتاح العام ومن صحة `SSH_KNOWN_HOSTS` ورقم المنفذ. |
| يسجّل الدخول ثم يخرج فورًا | الكوكي «آمن» ويحتاج HTTPS؛ تأكد من `TRUST_PROXY=1` ومن أن الموقع على https. |
| «Access denied» لقاعدة البيانات | أضف المستخدم إلى القاعدة بكل الصلاحيات، وتأكد أن الاسم يحمل بادئة cPanel. |
| تغيّر الواجهة ولا تظهر عند المستخدم | يتحدث التطبيق عند الفتح التالي بالإنترنت؛ أغلق التطبيق وافتحه مجددًا. |
| الموقع الأصلي توقف بعد إنشاء التطبيق | أخبرني فورًا مع تفاصيل نوع الموقع الأصلي (WordPress، Node، ...). السبب غالبًا تعارض في إعدادات المسار. |
