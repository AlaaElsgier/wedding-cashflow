import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePlan, type EntryInput } from '../lib/store';
import { ApiError } from '../lib/api';
import { allCats, catVar, CAT_COLORS } from '../lib/cats';
import { dateInMonth, inputMoney, miOf, monthLong, parseAmount, todayString, type Entry } from '../lib/plan';

export type EditorTarget = { id: string | null; mi: number | null; defaultMI?: number };

export function EntryEditor({ target, onClose, startMI, endMI }: { target: EditorTarget; onClose: () => void; startMI: number; endMI: number }) {
  const { entries, categories, addEntry, patchEntry, removeEntry, say, addCategory } = usePlan();
  const it = target.id ? entries.find((e) => e.id === target.id) : undefined;
  const dlg = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const initialDate = (() => {
    if (it) return it.date;
    const today = todayString(), curMI = miOf(today);
    if (target.defaultMI !== undefined) return target.defaultMI === curMI ? today : dateInMonth(target.defaultMI, 1);
    return curMI < startMI || curMI > endMI ? dateInMonth(startMI, 1) : today;
  })();
  const [type, setType] = useState<'in' | 'out'>(it?.type ?? 'out');
  const [name, setName] = useState(it?.name ?? '');
  const [amount, setAmount] = useState(it ? inputMoney(it.amount) : '');
  const [date, setDate] = useState(initialDate);
  const [cat, setCat] = useState(it?.cat ?? 'other');
  const [on, setOn] = useState(it?.on ?? true);
  const [repeat, setRepeat] = useState(it?.repeat ?? false);
  const [times, setTimes] = useState(it?.times ? String(it.times) : '');
  const [note, setNote] = useState(it?.note ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [del, setDel] = useState<null | 'one' | 'all'>(null);

  useEffect(() => {
    const d = dlg.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    if (!it) nameRef.current?.focus();
    return () => { window.setTimeout(() => { if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true }); }, 0); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cats = allCats(categories);
  const typeLabel = type === 'in' ? 'دخل' : 'مصروف';

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const n = name.trim();
    const amt = Math.round(parseAmount(amount));
    if (!n) return setErr('اكتب اسمًا لهذا الإدخال.');
    if (!Number.isFinite(amt) || amt <= 0) return setErr('أدخل مبلغًا أكبر من صفر.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || +date.slice(0, 4) < 2000 || +date.slice(0, 4) > 2100) return setErr('اختر تاريخًا صحيحًا (السنة بين 2000 و2100).');
    let t: number | null = null;
    if (repeat && times.trim() !== '') {
      t = Number(times.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)));
      if (!Number.isInteger(t) || t < 1 || t > 120) return setErr('عدد الأشهر يجب أن يكون من 1 إلى 120، أو اتركه فارغًا.');
    }
    setErr('');
    const fields = { name: n, amount: amt, type, date, cat, on, repeat, times: repeat ? t : null, note: note.trim() };
    if (it) {
      const patch: Partial<EntryInput> = { ...fields };
      if (it.repeat && !repeat) { patch.skip = []; patch.done = it.done.includes(0) ? [0] : []; }
      patchEntry(it.id, patch);
      onClose();
    } else {
      setBusy(true);
      try { await addEntry({ ...fields, skip: [], done: [] }); onClose(); } finally { setBusy(false); }
    }
  }

  async function createCat() {
    const label = (newCat ?? '').trim();
    if (!label) return setNewCat(null);
    try {
      const c = await addCategory(label, categories.length % CAT_COLORS);
      setCat(c.id); setNewCat(null); setErr('');
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'تعذّر إضافة التصنيف.'); }
  }

  function confirmDelete() {
    if (!it) return;
    if (del === 'one' && target.mi !== null) {
      const k = target.mi - miOf(it.date), prevSkip = it.skip.slice(), prevDone = it.done.slice(), mi = target.mi;
      if (k >= 0 && !prevSkip.includes(k)) patchEntry(it.id, { skip: [...prevSkip, k].sort((a, b) => a - b), done: prevDone.filter((x) => x !== k) });
      onClose();
      say(`حُذف «${it.name}» من ${monthLong(mi)}.`, () => patchEntry(it.id, { skip: prevSkip, done: prevDone }));
    } else {
      const snap: Entry = { ...it };
      removeEntry(it.id);
      onClose();
      say(`حُذف «${it.name}».`, () => { const { id: _i, created: _c, ...rest } = snap; addEntry(rest); });
    }
  }

  const oneMonth = !!it && it.repeat && target.mi !== null;
  return (
    <dialog ref={dlg} className="dlg" aria-labelledby="ef-title" onClose={onClose} onCancel={() => setDel(null)}>
      <form className="ef" onSubmit={submit} noValidate>
        <div className="ef-head">
          <h2 id="ef-title">{it ? 'تعديل الإدخال' : 'إدخال جديد'}</h2>
          <button type="button" className="x" onClick={() => dlg.current?.close()} aria-label="إغلاق">×</button>
        </div>

        <fieldset className="seg" aria-label="نوع الإدخال">
          <label className={type === 'in' ? 'on in' : ''}><input type="radio" name="type" checked={type === 'in'} onChange={() => setType('in')} />دخل</label>
          <label className={type === 'out' ? 'on out' : ''}><input type="radio" name="type" checked={type === 'out'} onChange={() => setType('out')} />مصروف</label>
        </fieldset>

        <label className="fl">الاسم
          <input ref={nameRef} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={type === 'in' ? 'مثال: المرتب' : 'مثال: قسط الأرض'} autoComplete="off" />
        </label>
        <div className="two">
          <label className="fl">المبلغ <small>(د.ل)</small>
            <input className="num" inputMode="numeric" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)}
              onBlur={() => { const n = parseAmount(amount); if (Number.isFinite(n)) setAmount(inputMoney(Math.round(n))); }} placeholder="0" autoComplete="off" />
          </label>
          <label className="fl">{repeat ? 'تاريخ أول شهر' : 'التاريخ'}
            <input type="date" lang="en" dir="ltr" value={date} min="2000-01-01" max="2100-12-31" onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        <div className="fl" role="group" aria-label="التصنيف">التصنيف
          <div className="chips">
            {cats.map((c) => (
              <label key={c.id} className={'chip' + (cat === c.id ? ' on' : '')}>
                <input type="radio" name="cat" checked={cat === c.id} onChange={() => setCat(c.id)} />
                <i className="dot" style={{ background: catVar(c.id, categories) }} />{c.label}
              </label>
            ))}
            {newCat === null
              ? <button type="button" className="chip add" onClick={() => setNewCat('')}>+ تصنيف جديد</button>
              : <span className="newcat">
                  <input autoFocus value={newCat} maxLength={30} onChange={(e) => setNewCat(e.target.value)} placeholder="اسم التصنيف" aria-label="اسم التصنيف الجديد"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); createCat(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNewCat(null); } }} />
                  <button type="button" className="btn sm" onClick={createCat}>إضافة</button>
                </span>}
          </div>
        </div>

        <label className="ckrow"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /><span>يتكرر كل شهر</span></label>
        {repeat && (
          <div className="series">
            <label className="fl">عدد الأشهر <small>(اختياري، يُترك فارغًا ليستمر حتى نهاية الخطة)</small>
              <input className="num" inputMode="numeric" dir="ltr" value={times} onChange={(e) => setTimes(e.target.value)} placeholder="مثال: 9" autoComplete="off" />
            </label>
            {it && <p className="hint">أي تعديل هنا يسري على كل أشهر هذه السلسلة.</p>}
          </div>
        )}
        <label className="ckrow"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /><span>محسوب في الرصيد <small>(أزل العلامة لإخفائه دون حذفه)</small></span></label>
        <label className="fl">ملاحظة <small>(اختياري)</small>
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {it && it.done.length > 0 && <p className="hint">{it.repeat ? `${it.done.length} من أشهر هذا الإدخال مسجّلة «تم». ` : 'هذا الإدخال مسجّل «تم». '}تغيير المبلغ يغيّر الخزينة أيضًا.</p>}
        {it && it.repeat && it.skip.length > 0 && (
          <p className="hint">محذوف من: {it.skip.map((k) => monthLong(miOf(it.date) + k)).join('، ')}.{' '}
            <button type="button" className="linkbtn" onClick={() => { patchEntry(it.id, { skip: [] }); say(`رجع «${it.name}» لكل الأشهر.`); onClose(); }}>إرجاعه لكل الأشهر</button></p>
        )}

        <p className="ferr" role="alert">{err}</p>
        <div className="ef-actions">
          <button className="btn" type="submit" disabled={busy}>{it ? 'حفظ التعديل' : `إضافة ${typeLabel}`}</button>
          <button className="btn outline" type="button" onClick={() => dlg.current?.close()}>إلغاء</button>
        </div>

        {it && (
          <div className="delzone">
            {del === null ? (
              <div className="delrow">
                {oneMonth && <button type="button" className="btn danger-outline" onClick={() => setDel('one')}>حذف من {monthLong(target.mi!)} فقط</button>}
                <button type="button" className="btn danger-outline" onClick={() => setDel('all')}>{it.repeat ? 'حذف من كل الأشهر' : 'حذف هذا الإدخال'}</button>
              </div>
            ) : (
              <div className="delconfirm" role="alertdialog" aria-label="تأكيد الحذف">
                <span>{del === 'one' ? `حذف «${it.name}» من ${monthLong(target.mi!)} فقط؟ باقي الأشهر تبقى كما هي.` : it.repeat ? `حذف «${it.name}» من كل الأشهر؟` : `حذف «${it.name}»؟`}</span>
                <button type="button" className="btn sm danger-solid" onClick={confirmDelete} autoFocus>نعم، احذف</button>
                <button type="button" className="btn sm outline" onClick={() => setDel(null)}>إلغاء</button>
              </div>
            )}
          </div>
        )}
      </form>
    </dialog>
  );
}
