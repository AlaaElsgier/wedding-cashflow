import { buildXlsx, type Cell, type Sheet } from './xlsx';
import { catLabel, allCats } from './cats';
import { health, monthLong, dayLabelY, type Calc, type Category, type Settings, type Status } from './plan';

export const STATUS_LABEL: Record<Status, string> = { done: 'تم', late: 'متأخر', today: 'اليوم', due: 'قادم', off: 'مخفي' };

const bold = (text: string) => ({ text, style: 'bold' as const });
const head = (text: string) => ({ text, style: 'head' as const });

/** The planner's numbers as a workbook. Hidden entries are listed but never counted, exactly like the board. */
export function buildWorkbook(c: Calc, s: Settings, custom: Category[], today: string): Uint8Array {
  const h = health(c, s.buffer);
  const summary: Cell[][] = [
    [{ text: 'خطة التدفق النقدي', style: 'title' }],
    [],
    [bold('تاريخ التصدير'), { date: today }],
    [bold('بداية الخطة'), monthLong(c.startMI)],
    [bold('نهاية الخطة'), monthLong(c.endMI)],
    [bold('الرصيد الافتتاحي'), s.startBalance],
    [bold('إجمالي الدخل في الخطة'), c.tin],
    [bold('إجمالي المصروف في الخطة'), c.tout],
    [bold('الرصيد في نهاية الخطة'), { n: c.end, style: 'boldmoney' }],
    [bold('الخزينة الآن (المنجز فقط)'), { n: c.treasury, style: 'boldmoney' }],
    [bold('حد الأمان'), s.buffer],
    [bold('أدنى رصيد قادم'), h.v],
    [bold('تاريخ أدنى رصيد'), h.kind === 'ok' && !h.date ? '—' : h.date ? dayLabelY(h.date) : '—'],
    [bold('البند عند أدنى رصيد'), h.name ?? '—'],
    [bold('عدد البنود المحسوبة'), c.activeCount],
    [bold('عدد البنود المخفية'), c.offCount],
    [bold('بنود خارج مدة الخطة'), c.outside],
  ];
  const months: Cell[][] = [[head('الشهر'), head('الدخل'), head('المصروف'), head('الصافي'), head('الرصيد عند الإقفال'), head('عدد الحركات'), head('المنجز'), head('المتأخر')]];
  for (const m of c.months) months.push([monthLong(m.mi), m.inn, m.out, m.inn - m.out, m.close, m.counted, m.doneN, m.lateN]);
  months.push([bold('المجموع'), { n: c.tin, style: 'boldmoney' }, { n: c.tout, style: 'boldmoney' }, { n: c.tin - c.tout, style: 'boldmoney' }, { n: c.end, style: 'boldmoney' }, null, null, null]);

  const moves: Cell[][] = [[head('التاريخ'), head('الشهر'), head('البند'), head('النوع'), head('التصنيف'), head('المبلغ'), head('الحالة'), head('الرصيد بعد الحركة'), head('ملاحظة')]];
  for (const o of c.occ) moves.push([
    { date: o.date }, monthLong(o.mi), o.it.name, o.it.type === 'in' ? 'دخل' : 'مصروف', catLabel(o.it.cat, custom), o.it.amount,
    STATUS_LABEL[o.status], o.counted && o.after !== undefined ? o.after : null, o.it.note || null,
  ]);

  const cats: Cell[][] = [[head('التصنيف'), head('الدخل'), head('المصروف'), head('الصافي')]];
  const order = allCats(custom).map((x) => x.id);
  for (const id of Object.keys(c.cat)) if (!order.includes(id)) order.push(id);
  for (const id of order) { const b = c.cat[id]; if (b && (b.inn || b.out)) cats.push([catLabel(id, custom), b.inn, b.out, b.inn - b.out]); }

  const sheets: Sheet[] = [
    { name: 'الملخص', widths: [30, 22], rows: summary },
    { name: 'الأشهر', widths: [16, 14, 14, 14, 20, 14, 10, 10], rows: months, freezeHeader: true },
    { name: 'الحركات', widths: [12, 16, 30, 10, 14, 14, 10, 18, 30], rows: moves, freezeHeader: true },
    { name: 'البنود', widths: [20, 14, 14, 14], rows: cats, freezeHeader: true },
  ];
  return buildXlsx(sheets);
}

export function downloadBlob(data: Uint8Array | string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
