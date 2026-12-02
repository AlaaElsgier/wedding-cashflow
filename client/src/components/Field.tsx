import { useId, useState, type InputHTMLAttributes } from 'react';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null };

export function Field({ label, hint, error, type, ...rest }: Props) {
  const id = useId();
  const [show, setShow] = useState(false);
  const isPw = type === 'password';
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="inputwrap">
        <input id={id} type={isPw && show ? 'text' : type} aria-invalid={error ? true : undefined} aria-describedby={`${id}-d`} {...rest} />
        {isPw && (
          <button type="button" className="showpw" onClick={() => setShow((s) => !s)} aria-pressed={show}>
            {show ? 'إخفاء' : 'إظهار'}
          </button>
        )}
      </div>
      <div id={`${id}-d`} className={error ? 'ferr' : 'fhint'} role={error ? 'alert' : undefined}>{error || hint}</div>
    </div>
  );
}
