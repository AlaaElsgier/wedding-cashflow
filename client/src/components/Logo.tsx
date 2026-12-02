import { Link } from 'react-router-dom';
import markUrl from '../assets/mark.png';

/** Brand mark: two interlocking rings with a diamond (transparent PNG, works on light and dark). */
export function RingMark({ size = 40 }: { size?: number }) {
  return <img src={markUrl} alt="" width={Math.round(size * 1.14)} height={size} decoding="async" />;
}

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className={small ? 'logo sm' : 'logo'} aria-label="Wedding Cashflow Tracker — الصفحة الرئيسية">
      <RingMark size={small ? 34 : 44} />
      <span className="wm">
        <b>Wedding</b>
        <small>CASHFLOW TRACKER</small>
      </span>
    </Link>
  );
}
