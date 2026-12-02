// Usage: node src/make-admin.js 0912345678        (grants the admin role)
//        node src/make-admin.js 0912345678 --revoke
import { createPool } from './db.js';
import { normalizePhone } from './security.js';

const [, , rawPhone, flag] = process.argv;
const phone = normalizePhone(rawPhone);
if (!phone) { console.error('اكتب رقم هاتف صحيحًا، مثال: node src/make-admin.js 0912345678'); process.exit(1); }
const pool = createPool();
const [r] = await pool.query('UPDATE users SET role = ? WHERE phone = ?', [flag === '--revoke' ? 'user' : 'admin', phone]);
console.log(r.affectedRows ? (flag === '--revoke' ? 'تم سحب صلاحية المسؤول.' : 'تم منح صلاحية المسؤول.') : 'لا يوجد حساب بهذا الرقم. سجّل الحساب أولًا من الموقع.');
await pool.end();
process.exit(r.affectedRows ? 0 : 2);
