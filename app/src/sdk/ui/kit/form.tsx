// Kit form pieces (ux-v2 plan S1a; spec §5, §8, §13 3.3.1): Field / FieldRow / FieldList / FieldHeader, Checkbox,
// NumberField (unit suffix, typed dimensions – the successor of sdk/ui/ValueBox) and Disclosure ("More settings").
// Every control takes a visible label (or aria-label), hints and errors are linked with aria-describedby, and the
// control boundary uses --control-border (kit.css).
import {
  cloneElement, isValidElement, useEffect, useId, useRef, useState,
  type InputHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode,
} from 'react';
import { parseKitLength, parseKitNumber, type KitParseResult } from './parse';
import { cx, type FieldAria } from './components';
import { I, Icon } from './icons';
import { kitStrings } from './strings';

/** Props a Field hands to its control so label, hint and error are wired up. */
export interface FieldControlProps { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true; 'aria-required'?: true }

export interface FieldProps {
  label: ReactNode;
  /** One line under the control saying what to enter. */
  hint?: ReactNode;
  /** Text next to the field saying how to fix it ("Enter a width between 60 and 300 cm"). */
  error?: ReactNode;
  required?: boolean;
  hideLabel?: boolean;
  /** 'stack' (label above) or 'row' (label left, control right – inspector rows). */
  layout?: 'stack' | 'row';
  id?: string;
  className?: string;
  /** Announce the error when it appears (role="alert"): use for errors raised by a submit. */
  alertError?: boolean;
  /** The control: an element (receives id / aria-describedby / aria-invalid) or a render function. */
  children: ReactElement | ((p: FieldControlProps) => ReactNode);
}

/** Label + control + hint + error, wired for assistive tech. */
export function Field({ label, hint, error, required, hideLabel, layout = 'stack', id, className, alertError, children }: FieldProps) {
  const auto = useId(); const fid = id ?? auto;
  const describedBy = [hint ? `${fid}-hint` : '', error ? `${fid}-err` : ''].filter(Boolean).join(' ') || undefined;
  const control: FieldControlProps = { id: fid, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}), ...(required ? { 'aria-required': true as const } : {}) };
  const body = typeof children === 'function' ? children(control) : isValidElement(children) ? cloneElement(children as ReactElement<FieldControlProps>, control) : children;
  return (
    <div className={cx('ds-field', layout === 'row' && 'ds-field--row', !!error && 'has-error', className)}>
      <label htmlFor={fid} className={cx('ds-label', hideLabel && 'ds-sr')}>{label}{required && <span className="ds-field__req" aria-hidden="true"> *</span>}</label>
      <div className="ds-field__control">{body}</div>
      {hint && <div id={`${fid}-hint`} className="ds-hint">{hint}</div>}
      {error && <div id={`${fid}-err`} className="ds-error" role={alertError ? 'alert' : undefined}>{error}</div>}
    </div>
  );
}

/** Row layout of Field; with `value` instead of a control it is a read-only fact (inside a FieldList it renders a
 *  dt/dd pair, so lists of facts stay a description list). */
export function FieldRow(props: Omit<FieldProps, 'layout' | 'children'> & { children?: FieldProps['children']; value?: ReactNode; inList?: boolean }) {
  const { label, value, children, inList, className } = props;
  if (children === undefined) {
    if (inList) return <><dt className={className}>{label}</dt><dd>{value}</dd></>;
    return <div className={cx('ds-field', 'ds-field--row', 'ds-field--static', className)}><span className="ds-label">{label}</span><span className="ds-field__value">{value}</span></div>;
  }
  return <Field {...props} children={children} layout="row" />;
}

/** Description list of read-only facts: `rows` as [label, value]. No class by default so legacy containers
 *  (`.props dl`) keep their look; pass className="ds-flist" for the kit layout. */
export function FieldList({ rows, className }: { rows: [ReactNode, ReactNode][]; className?: string }) {
  return <dl className={className}>{rows.map(([k, v], i) => <FieldRow key={typeof k === 'string' ? k : i} label={k} value={v} inList />)}</dl>;
}

/** Heading of a group of fields: title, optional kind chip and trailing content (actions). `classic` keeps the
 *  editors' legacy classes (props-head / kind) until their migration. */
export function FieldHeader({ title, kind, children, classic }: { title: ReactNode; kind?: ReactNode; children?: ReactNode; classic?: boolean }) {
  if (classic) return <div className="props-head"><strong>{title}</strong>{kind && <span className="kind">{kind}</span>}{children}</div>;
  return <div className="ds-fhead"><strong className="ds-fhead__title">{title}</strong>{kind && <span className="ds-pill ds-pill--accent">{kind}</span>}<span className="ds-grow" />{children}</div>;
}

// ---------- Checkbox ----------
export function Checkbox({ label, checked, onChange, indeterminate, disabled, hint, id, className, ...aria }: {
  label: ReactNode; checked: boolean; onChange(v: boolean): void; indeterminate?: boolean; disabled?: boolean; hint?: ReactNode; id?: string; className?: string;
} & FieldAria) {
  const auto = useId(); const cid = id ?? auto;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  return (
    <div className={cx('ds-check', disabled && 'is-disabled', className)}>
      <input ref={ref} id={cid} type="checkbox" className="ds-check__box" checked={checked} disabled={disabled}
        aria-checked={indeterminate ? 'mixed' : undefined} aria-describedby={[aria['aria-describedby'], hint ? `${cid}-hint` : ''].filter(Boolean).join(' ') || undefined}
        aria-invalid={aria['aria-invalid']} aria-required={aria['aria-required']} onChange={e => onChange(e.target.checked)} />
      <label htmlFor={cid} className="ds-check__label">{label}</label>
      {hint && <div id={`${cid}-hint`} className="ds-hint ds-check__hint">{hint}</div>}
    </div>
  );
}

// ---------- NumberField ----------
export type LengthUnit = 'mm' | 'cm' | 'm';
const MM: Record<LengthUnit, number> = { mm: 1, cm: 10, m: 1000 };

export interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'size' | 'min' | 'max' | 'step' | 'children'> {
  label: ReactNode;
  /** Current value (mm for kind 'length'), or null when empty / mixed. */
  value: number | null;
  /** Called with a valid typed value (mm for kind 'length'). `relative` is true for '+52' / '-10' entries. */
  onCommit(value: number, info: { expression: string; relative: boolean }): void;
  /** 'length': dimension grammar (sums, units, decimal comma, relative entry); 'number': plain number. */
  kind?: 'length' | 'number';
  /** Display unit; lengths are shown and typed in it (a typed unit wins). For kind 'number' any suffix text (°, pcs). */
  unit?: LengthUnit | string;
  /** Inclusive range in the stored unit (mm for lengths). */
  min?: number; max?: number;
  /** Arrow Up/Down step in the stored unit (default: 1 display unit); Shift ×10. */
  step?: number;
  allowRelative?: boolean;
  locale?: 'pl' | 'en';
  hint?: ReactNode;
  /** External error (e.g. from a command); typed-value errors are produced by the field itself. */
  error?: ReactNode;
  hideLabel?: boolean;
  layout?: 'stack' | 'row';
  /** Shown when value is null (e.g. "— mixed —"). */
  emptyText?: string;
  /** Length grammar (default: the kit's – sums, units, decimal comma, relative entry). Pass the kernel parser for
   *  products and parentheses: `parse={(t, u) => parseLengthExpr(/[a-z]$/i.test(t) ? t : t + u)}`. */
  parse?: (text: string, unit: LengthUnit) => KitParseResult | { ok: false; error?: unknown };
}

const fmt = (v: number, locale: 'pl' | 'en', digits: number) => new Intl.NumberFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: digits, useGrouping: false }).format(v);

/** Numeric field with a unit suffix and typed dimensions: Enter or leaving the field commits, Esc restores,
 *  arrows step. Errors say how to fix the entry and are linked to the field. */
export function NumberField({ label, value, onCommit, kind = 'length', unit = kind === 'length' ? 'mm' : undefined, min, max, step, allowRelative = false,
  locale = 'en', hint, error, hideLabel, layout, emptyText, parse = parseKitLength, id, className, disabled, readOnly, ...rest }: NumberFieldProps) {
  const lenUnit = kind === 'length' ? (unit as LengthUnit) in MM ? unit as LengthUnit : 'mm' : undefined;
  const scale = lenUnit ? MM[lenUnit] : 1;
  const shown = value === null ? '' : fmt(value / scale, locale, lenUnit === 'm' ? 3 : lenUnit === 'cm' ? 1 : 1);
  const [text, setText] = useState(shown);
  const [own, setOwn] = useState('');
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(shown); }, [shown, editing]);
  const unitText = unit ?? '';
  const rangeText = () => {
    const f = (v: number) => fmt(v / scale, locale, 3), S = kitStrings();
    if (min !== undefined && max !== undefined) return S.between(f(min), f(max), unitText);
    return min !== undefined ? S.atLeast(f(min), unitText) : S.atMost(f(max!), unitText);
  };
  // Leaves edit mode only on success: on an error the typed text stays so the user can correct it.
  const commit = (): boolean => {
    const raw = text.trim();
    if (raw === shown || raw === '') { setEditing(false); setText(shown); setOwn(''); return true; }
    let mm: number, relative = false;
    if (kind === 'length') {
      const r = parse(raw, lenUnit ?? 'mm');
      if (!r.ok) { setOwn(kitStrings().cannotReadLength(raw)); return false; }
      mm = r.mm; relative = r.relative;
      if (relative && !allowRelative) { setOwn(kitStrings().absoluteOnly); return false; }
    } else {
      const n = parseKitNumber(raw);
      if (n === null) { setOwn(kitStrings().cannotReadNumber(raw)); return false; }
      mm = n;
    }
    const abs = relative && value !== null ? value + mm : mm;
    if ((min !== undefined && abs < min) || (max !== undefined && abs > max)) { setOwn(rangeText()); return false; }
    setOwn(''); setEditing(false);
    onCommit(mm, { expression: raw, relative });
    return true;
  };
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    else if (e.key === 'Escape') { if (text !== shown || own) { e.preventDefault(); e.stopPropagation(); setText(shown); setOwn(''); setEditing(false); } }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value !== null && !readOnly) {
      e.preventDefault();
      if (text.trim() !== shown) { commit(); return; } // typed text first; the next arrow steps from it
      const d = (step ?? scale) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
      const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value + d));
      if (next !== value) onCommit(next, { expression: String(next), relative: false });
    }
  };
  // Usability round 7: three testers typed into a number field and got the new value glued onto the old one
  // ("48004700"). A click into the field selects its whole value, like a spreadsheet cell; a second click places the caret.
  const justFocused = useRef(false);
  const auto = useId(); const fid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={own || error} hideLabel={hideLabel} layout={layout} id={fid} className={className} alertError={!!own}>
      {p => (
        <div className={cx('ds-input', 'ds-number', !!(own || error) && 'is-invalid')}>
          <input {...rest} {...p} aria-describedby={[p['aria-describedby'], unitText ? `${fid}-unit` : ''].filter(Boolean).join(' ') || undefined}
            type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={text} placeholder={value === null ? emptyText : undefined}
            disabled={disabled} readOnly={readOnly}
            onChange={e => { setEditing(true); setText(e.target.value); if (own) setOwn(''); }} onBlur={() => { if (editing) commit(); }} onKeyDown={onKey}
            onMouseDown={e => { justFocused.current = !readOnly && document.activeElement !== e.currentTarget; rest.onMouseDown?.(e); }}
            onFocus={e => { if (!readOnly) e.currentTarget.select(); rest.onFocus?.(e); }}
            onMouseUp={e => { if (justFocused.current) { justFocused.current = false; e.preventDefault(); e.currentTarget.select(); } rest.onMouseUp?.(e); }} />
          {unitText && <span id={`${fid}-unit`} className="ds-input__suffix">{unitText}</span>}
        </div>
      )}
    </Field>
  );
}

// ---------- Disclosure ----------
/** "More settings ▾": a button with aria-expanded/aria-controls revealing a region. `marked` shows a dot when the
 *  hidden part holds a changed value (spec §5 rule 2). Controlled (`open` + `onToggle`) or uncontrolled. */
export function Disclosure({ label = kitStrings().moreSettings, children, open: openIn, defaultOpen = false, onToggle, marked, id, className }: {
  label?: ReactNode; children: ReactNode; open?: boolean; defaultOpen?: boolean; onToggle?(open: boolean): void; marked?: boolean; id?: string; className?: string;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const open = openIn ?? own;
  const auto = useId(); const rid = id ?? auto;
  const toggle = () => { const v = !open; if (openIn === undefined) setOwn(v); onToggle?.(v); };
  return (
    <div className={cx('ds-disclosure', open && 'is-open', className)}>
      <button type="button" className="ds-disclosure__btn" aria-expanded={open} aria-controls={rid} onClick={toggle}>
        <Icon d={I.chevronRight} size={16} className="ds-disclosure__chev" />
        <span>{label}</span>
        {marked && <span className="ds-disclosure__dot" role="img" aria-label={kitStrings().hasChanges} />}
      </button>
      <div id={rid} className="ds-disclosure__body" hidden={!open}>{children}</div>
    </div>
  );
}
