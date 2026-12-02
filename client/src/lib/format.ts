/** Money is always a whole number of dinars, shown with Latin digits and thousands separators. */
export function fmt(n: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + Math.abs(Math.round(n)).toLocaleString('en-US');
}
