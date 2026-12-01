// Small form fields of the model inspector: typed lengths (expression grammar, mm), angles, selects.
import { useEffect, useId, useState } from 'react';
import { parseLength } from '../../../sdk';

export function LengthField({ label, value, onChange, locale, min, max, unit = 'mm', disabled }: {
  label: string; value: number; onChange(v: number): void; locale: 'pl' | 'en'; min?: number; max?: number; unit?: string; disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [err, setErr] = useState(false);
  useEffect(() => { setText(String(value)); setErr(false); }, [value]);
  const commit = () => {
    const r = unit === 'mm' ? parseLength(text) : (Number.isFinite(Number(text.replace(',', '.'))) && text.trim() ? { value: Number(text.replace(',', '.')), relative: false } : null);
    const v = r ? (r.relative ? value + r.value : r.value) : NaN;
    if (!Number.isFinite(v) || (min !== undefined && v < min) || (max !== undefined && v > max)) { setErr(true); return; }
    setErr(false); if (v !== value) onChange(v); setText(String(v));
  };
  return (
    <div className="me-field">
      <label htmlFor={id}>{label}</label>
      <span className="me-field__box">
        <input id={id} value={text} inputMode="decimal" autoComplete="off" disabled={disabled} aria-invalid={err || undefined}
          onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
        <span className="me-field__unit">{unit}</span>
      </span>
      {err && <span className="me-field__err" role="alert">{locale === 'pl' ? `Wartość poza zakresem${min !== undefined ? ` ${min}–${max}` : ''}` : `Out of range${min !== undefined ? ` ${min}–${max}` : ''}`}</span>}
    </div>);
}

export function SelectField<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="me-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value as T)}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>);
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; title?: string }[]; onChange(v: T): void; label: string }) {
  return (
    <div className="seg2 me-seg" role="radiogroup" aria-label={label}>
      {options.map(o => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>);
}
