// Floating value box (E15-F02-S04, ux.md §6.3): appears beside the cursor during any gesture (SketchUp
// Measurements box). Fields per tool step (length, angle, …), Tab cycles fields, Enter applies, Esc closes.
// Accepts the length grammar (units, arithmetic, Polish comma). On a phone it docks to the bottom with a
// numeric keypad (44 px keys) instead of the system keyboard.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ToolAction, ValueField } from './tools';
import { L } from './i18n';

export interface FloatingValueBoxProps {
  fields: ValueField[];
  /** Screen position (px, relative to the canvas wrapper) to sit next to. */
  at: [number, number] | null;
  locale: 'pl' | 'en';
  /** Characters typed on the canvas that opened the box (go into the first field). */
  seed?: string;
  phone?: boolean;
  resetKey?: unknown;
  /** Field focused when the box opens (default 0; a seed always goes into field 0). */
  initialField?: number;
  onSubmit(values: Record<string, string>): string | null;
  onClose(): void;
  bounds?: { width: number; height: number };
  /** Called with the typed (not yet applied) values on every change – live preview. */
  onChange?(values: Record<string, string>): void;
  /** Enter with every field empty; default closes the box. */
  onEmptySubmit?(): void;
  /** One-key actions shown as buttons; their `key` (e.g. 'End') runs them from the fields too. */
  actions?: ToolAction[];
  onAction?(id: string): string | null;
}

export function FloatingValueBox({ fields, at, locale, seed, phone, resetKey, initialField, onSubmit, onClose, bounds, onChange, onEmptySubmit, actions, onAction }: FloatingValueBoxProps) {
  const t = L(locale);
  // seed is applied synchronously on mount (fast typing must not lose characters); the caller remounts per gesture
  const [vals, setVals] = useState<Record<string, string>>(() => (seed && fields[0] ? { [fields[0].id]: seed } : {}));
  const [active, setActive] = useState(() => (seed ? 0 : Math.min(Math.max(0, initialField ?? 0), Math.max(0, fields.length - 1))));
  const [err, setErr] = useState('');
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const ids = fields.map(f => f.id).join('|');
  const prev = useRef({ resetKey, ids });
  useEffect(() => {
    if (prev.current.resetKey === resetKey && prev.current.ids === ids) return;
    prev.current = { resetKey, ids };
    setVals({}); setActive(0); setErr('');
  }, [resetKey, ids]);
  const changeRef = useRef(onChange); changeRef.current = onChange;
  useEffect(() => { changeRef.current?.(vals); }, [vals]);
  useEffect(() => () => changeRef.current?.({}), []);
  useLayoutEffect(() => {
    if (phone) return;
    const el = refs.current[active];
    if (el) { el.focus(); const n = el.value.length; el.setSelectionRange?.(n, n); }
  }, [active, resetKey, ids, phone]);

  if (!fields.length) return null;
  const submit = () => {
    const filled = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim() !== ''));
    if (!Object.keys(filled).length) { if (onEmptySubmit) onEmptySubmit(); else onClose(); return; }
    const e = onSubmit(filled);
    if (e) setErr(e); else { setErr(''); setVals({}); setActive(0); }
  };
  const run = (id: string) => { const r = onAction?.(id) ?? null; if (r) setErr(r); else if (actions?.find(a => a.id === id)?.toggle) setErr(''); else { setErr(''); setVals({}); setActive(0); } };
  const key = (e: React.KeyboardEvent) => {
    const act = actions?.find(a => a.key && a.key === e.key);
    if (act) { e.preventDefault(); e.stopPropagation(); run(act.id); return; }
    if (e.key === 'Tab') { e.preventDefault(); setActive(i => (i + (e.shiftKey ? fields.length - 1 : 1)) % fields.length); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    e.stopPropagation();
  };
  const type = (s: string) => {
    const f = fields[active]; if (!f) return;
    setVals(v => {
      const cur = v[f.id] ?? '';
      if (s === '⌫') return { ...v, [f.id]: cur.slice(0, -1) };
      return { ...v, [f.id]: cur + s };
    });
  };

  const W = 236, H = 40 + fields.length * 40;
  const style: React.CSSProperties = phone || !at ? {} : {
    position: 'absolute',
    left: Math.max(4, Math.min(at[0] + 18, (bounds?.width ?? 9999) - W - 4)),
    top: Math.max(4, Math.min(at[1] + 18, (bounds?.height ?? 9999) - H - 4)),
  };
  return (
    <div className={'mh-valuebox' + (phone ? ' phone' : '')} style={style} role="dialog" aria-label={t('Wartość', 'Value')} onPointerDown={e => e.stopPropagation()}>
      {fields.map((f, i) => (
        <label key={f.id} className={i === active ? 'on' : ''} onClick={() => setActive(i)}>
          <span>{f.label[locale]}</span>
          <input ref={el => { refs.current[i] = el; }} value={vals[f.id] ?? ''} placeholder={f.live ?? ''} readOnly={phone} inputMode={phone ? 'none' : f.kind === 'text' ? 'text' : 'decimal'}
            autoComplete="off" spellCheck={false} aria-label={f.label[locale]}
            onFocus={() => setActive(i)} onChange={e => setVals(v => ({ ...v, [f.id]: e.target.value }))} onKeyDown={key} />
        </label>))}
      {!!actions?.length && <div className="vb-actions">{actions.map(a => <button key={a.id} type="button" className="btn sm" onClick={() => run(a.id)}>{a.label[locale]}{a.key ? ` (${a.key})` : ''}</button>)}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      {!phone && <div className="vb-hint">{fields.length > 1 ? t('Tab – następne pole · ⏎ zastosuj · Esc', 'Tab – next field · ⏎ apply · Esc') : t('⏎ zastosuj · Esc', '⏎ apply · Esc')}</div>}
      {phone && (
        <div className="keypad" role="group" aria-label={t('Klawiatura numeryczna', 'Numeric keypad')}>
          {(fields[active]?.kind === 'text' ? [] : ['7', '8', '9', '+', '4', '5', '6', '-', '1', '2', '3', 'cm', ',', '0', '⌫', 'm']).map(k => (
            <button key={k} type="button" onClick={() => type(k)} aria-label={k === '⌫' ? t('Usuń znak', 'Backspace') : k}>{k}</button>))}
          {fields[active]?.kind === 'text' && <input className="kp-text" value={vals[fields[active].id] ?? ''} onChange={e => setVals(v => ({ ...v, [fields[active].id]: e.target.value }))} aria-label={fields[active].label[locale]} />}
          {fields.length > 1 && <button type="button" className="wide" onClick={() => setActive(i => (i + 1) % fields.length)}>Tab ⇥</button>}
          <button type="button" className="ghost wide" onClick={onClose}>{t('Anuluj', 'Cancel')}</button>
          <button type="button" className="primary wide" onClick={submit}>{t('Zastosuj', 'Apply')} ⏎</button>
        </div>)}
    </div>);
}
