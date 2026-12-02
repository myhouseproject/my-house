// Kit components for my-house (docs/design/ux.md §7.2; moved from ds/components.tsx in ux-v2 plan S1a). Every
// interactive component has default / hover / pressed / focus-visible / selected / disabled / loading / error
// states in kit.css. Default labels are English and come from ./strings (overridable per prop).
// Calm-UI rules (E36-F02-S04): one primary action per area, no auto-playing motion, skeletons not spinners.
import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { FRESHNESS, MATURITY, type Freshness, type MaturityId, type Tone } from './tokens';
import { I, Icon } from './icons';
import { kitStrings } from './strings';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Next index for roving-tabindex widgets (tabs, radio groups, toolbars, menus): arrows wrap, Home/End jump.
 *  Returns -1 for keys the widget does not handle. */
export function rovingIndex(key: string, i: number, n: number, orientation: 'horizontal' | 'vertical' | 'both' = 'horizontal'): number {
  if (n <= 0) return -1;
  const next = (orientation !== 'vertical' && key === 'ArrowRight') || (orientation !== 'horizontal' && key === 'ArrowDown');
  const prev = (orientation !== 'vertical' && key === 'ArrowLeft') || (orientation !== 'horizontal' && key === 'ArrowUp');
  if (next) return (i + 1) % n;
  if (prev) return (i - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return -1;
}
type Loc = 'pl' | 'en';
/** Freshness pill under its v2 name (sdk/ui keeps `StatusPill` for the reading-status pill of editors). */
export { StatusPill as FreshnessPill };

// ---------- Button ----------
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg'; icon?: string; iconRight?: string; loading?: boolean;
}
export function Button({ variant = 'secondary', size = 'md', icon, iconRight, loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx('ds-btn', `ds-btn--${variant}`, `ds-btn--${size}`, loading && 'is-loading', className)}>
      {loading ? <Spinner /> : icon && <Icon d={icon} size={size === 'sm' ? 16 : 18} />}
      {children && <span className="ds-btn__label">{children}</span>}
      {iconRight && <Icon d={iconRight} size={16} />}
    </button>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="ds-spinner" style={{ width: size, height: size }} role="status" aria-label={kitStrings().loading} />;
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string; label: string; size?: 'sm' | 'md'; active?: boolean; badge?: number | string; tipSide?: 'top' | 'bottom' | 'right';
}
/** Ghost icon button; the label is mandatory (aria-label + tooltip). */
export function IconButton({ icon, label, size = 'md', active, badge, className, tipSide = 'bottom', ...rest }: IconButtonProps) {
  return (
    <Tooltip text={label} side={tipSide}>
      <button type="button" aria-label={label} aria-pressed={active === undefined ? undefined : active} {...rest}
        className={cx('ds-iconbtn', size === 'sm' && 'ds-iconbtn--sm', active && 'is-active', className)}>
        <Icon d={icon} size={size === 'sm' ? 16 : 20} />
        {badge !== undefined && badge !== 0 && <span className="ds-badge" aria-hidden="true">{badge}</span>}
      </button>
    </Tooltip>
  );
}

// ---------- Pills ----------
export function Pill({ tone = 'neutral', glyph, children, onRemove, removeLabel = kitStrings().remove, title, dashed }: {
  tone?: Tone; glyph?: ReactNode; children: ReactNode; onRemove?: () => void; removeLabel?: string; title?: string; dashed?: boolean;
}) {
  return (
    <span className={cx('ds-pill', `ds-pill--${tone}`, dashed && 'ds-pill--dashed')} title={title}>
      {glyph !== undefined && <span className="ds-pill__glyph" aria-hidden="true">{glyph}</span>}
      <span>{children}</span>
      {onRemove && <button type="button" className="ds-pill__x" aria-label={removeLabel} onClick={onRemove}><Icon d={I.close} size={12} /></button>}
    </span>
  );
}

/** Freshness status: glyph + label + tone – never colour only. */
export function StatusPill({ freshness, locale = 'en', compact }: { freshness: Freshness | undefined; locale?: Loc; compact?: boolean }) {
  if (!freshness) return <span className="ds-muted">—</span>;
  const f = FRESHNESS[freshness];
  return (
    <span className={cx('ds-pill', `ds-pill--${f.tone}`, f.dashed && 'ds-pill--dashed', compact && 'ds-pill--compact')} title={compact ? f.label[locale] : undefined}>
      <span className={cx('ds-pill__glyph', freshness === 'computing' && 'ds-spin-glyph')} aria-hidden="true">{f.glyph}</span>
      <span className={compact ? 'ds-sr' : undefined}>{f.label[locale]}</span>
    </span>
  );
}

export function MaturityBadge({ maturity, locale = 'en' }: { maturity: MaturityId; locale?: Loc }) {
  const m = MATURITY[maturity];
  return <Pill tone={m.tone} dashed={maturity === 'planned'}>{m.label[locale]}</Pill>;
}

export function Kbd({ children }: { children: ReactNode }) { return <kbd className="ds-kbd">{children}</kbd>; }

// ---------- Inputs ----------
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string; hint?: string; error?: string; suffix?: string; hideLabel?: boolean;
}
export function Input({ label, hint, error, suffix, hideLabel, id, className, ...rest }: InputProps) {
  const auto = useId(); const iid = id ?? auto;
  return (
    <div className={cx('ds-field', error && 'has-error', className)}>
      {label && <label htmlFor={iid} className={cx('ds-label', hideLabel && 'ds-sr')}>{label}</label>}
      <div className="ds-input">
        <input id={iid} aria-invalid={!!error || undefined} aria-describedby={error || hint ? iid + '-msg' : undefined} {...rest} />
        {suffix && <span className="ds-input__suffix">{suffix}</span>}
      </div>
      {(error || hint) && <div id={iid + '-msg'} className={error ? 'ds-error' : 'ds-hint'}>{error ?? hint}</div>}
    </div>
  );
}

/** Multi-line text (notes): keeps line breaks; same field frame as Input (ux-v2 S6b, additive). */
export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; hint?: string; error?: string; hideLabel?: boolean }
export function TextArea({ label, hint, error, hideLabel, id, className, rows = 3, ...rest }: TextAreaProps) {
  const auto = useId(); const tid = id ?? auto;
  return (
    <div className={cx('ds-field', error && 'has-error', className)}>
      {label && <label htmlFor={tid} className={cx('ds-label', hideLabel && 'ds-sr')}>{label}</label>}
      <div className="ds-input ds-textarea">
        <textarea id={tid} rows={rows} aria-invalid={!!error || undefined} aria-describedby={error || hint ? tid + '-msg' : undefined} {...rest} />
      </div>
      {(error || hint) && <div id={tid + '-msg'} className={error ? 'ds-error' : 'ds-hint'}>{error ?? hint}</div>}
    </div>
  );
}

export interface SelectOption { value: string; label: string; disabled?: boolean }
/** aria-* a wrapping kit Field passes to its control. */
export type FieldAria = { 'aria-describedby'?: string; 'aria-invalid'?: boolean; 'aria-required'?: boolean };

export function Select({ label, options, value, onChange, hideLabel, id, className, disabled, placeholder, ...aria }: {
  label?: string; options: SelectOption[]; value: string; onChange(v: string): void; hideLabel?: boolean; id?: string; className?: string; disabled?: boolean; placeholder?: string;
} & FieldAria) {
  const auto = useId(); const sid = id ?? auto;
  return (
    <div className={cx('ds-field', className)}>
      {label && <label htmlFor={sid} className={cx('ds-label', hideLabel && 'ds-sr')}>{label}</label>}
      <div className="ds-select">
        <select id={sid} value={value} disabled={disabled} {...aria} onChange={e => onChange(e.target.value)}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <Icon d={I.chevronDown} size={16} className="ds-select__chev" />
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, label, kbd, onFocus, onKeyDown, inputRef, autoFocus }: {
  value: string; onChange(v: string): void; placeholder?: string; label: string; kbd?: string; onFocus?: () => void;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement>) => void; inputRef?: React.Ref<HTMLInputElement>; autoFocus?: boolean;
}) {
  return (
    <div className="ds-search">
      <Icon d={I.search} size={16} />
      <input ref={inputRef} type="search" aria-label={label} placeholder={placeholder} value={value} autoFocus={autoFocus}
        onChange={e => onChange(e.target.value)} onFocus={onFocus} onKeyDown={onKeyDown} />
      {kbd && !value && <Kbd>{kbd}</Kbd>}
    </div>
  );
}

/** Single choice among 2–5 short options: a radiogroup with roving tabindex (only the checked option is a tab stop;
 *  arrow keys, Home and End move and select, WAI-ARIA radio group pattern). */
export function Segmented<T extends string>({ options, value, onChange, label, size = 'md', id, ...aria }: {
  options: { value: T; label: string; icon?: string; title?: string }[]; value: T; onChange(v: T): void; label: string; size?: 'sm' | 'md'; id?: string;
} & FieldAria) {
  const ref = useRef<HTMLDivElement>(null);
  const cur = Math.max(0, options.findIndex(o => o.value === value));
  const onKey = (e: ReactKeyboardEvent) => {
    const n = rovingIndex(e.key, cur, options.length, 'both');
    if (n < 0) return;
    e.preventDefault(); onChange(options[n].value);
    ref.current?.querySelectorAll<HTMLElement>('[role=radio]')[n]?.focus();
  };
  return (
    <div ref={ref} className={cx('ds-seg', size === 'sm' && 'ds-seg--sm')} role="radiogroup" id={id} aria-label={label} {...aria} onKeyDown={onKey}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} tabIndex={i === cur ? 0 : -1}
          className={cx(o.value === value && 'is-on')} onClick={() => onChange(o.value)}>
          {o.icon && <Icon d={o.icon} size={16} />}{o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Tooltip ----------
/** Visual tooltip on hover and keyboard focus. The wrapped control must carry its own accessible name
 *  (IconButton passes the same text as aria-label), so the bubble itself is hidden from assistive tech. */
export function Tooltip({ text, children, side = 'bottom' }: { text: string; children: ReactNode; side?: 'top' | 'bottom' | 'right' }) {
  return (
    <span className={cx('ds-tip', `ds-tip--${side}`)}>
      {children}
      <span className="ds-tip__bubble" aria-hidden="true">{text}</span>
    </span>
  );
}

// ---------- overlays ----------
function usePortal() {
  const [el] = useState(() => (typeof document !== 'undefined' ? document.createElement('div') : null));
  useLayoutEffect(() => { if (!el) return; el.className = 'ds-portal'; document.body.appendChild(el); return () => { el.remove(); }; }, [el]);
  return el;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function useFocusTrap(ref: React.RefObject<HTMLElement>, active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(`.ds-dialog__body :is(${FOCUSABLE})`);
    (first ?? el)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null);
      if (!items.length) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    el?.addEventListener('keydown', key);
    return () => { el?.removeEventListener('keydown', key); prev?.focus?.(); };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Dialog({ open, onClose, title, width = 480, children, footer, closeLabel = kitStrings().close, subtitle }: {
  open: boolean; onClose(): void; title: string; width?: 480 | 720 | 960; children: ReactNode; footer?: ReactNode; closeLabel?: string; subtitle?: ReactNode;
}) {
  const host = usePortal();
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  useFocusTrap(ref, open, onClose);
  if (!open || !host) return null;
  return createPortal(
    <div className="ds-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tid} tabIndex={-1} className="ds-dialog" style={{ width: `min(${width}px, calc(100vw - 24px))` }}>
        <header className="ds-dialog__head">
          <div><h2 id={tid}>{title}</h2>{subtitle && <div className="ds-dialog__sub">{subtitle}</div>}</div>
          <IconButton icon={I.close} label={closeLabel} onClick={onClose} />
        </header>
        <div className="ds-dialog__body">{children}</div>
        {footer && <footer className="ds-dialog__foot">{footer}</footer>}
      </div>
    </div>, host);
}

/** Side sheet (640 px right) or bottom sheet (phone). */
export function Sheet({ open, onClose, title, side = 'right', children, footer, closeLabel = kitStrings().close, width = 640 }: {
  open: boolean; onClose(): void; title: string; side?: 'right' | 'bottom'; children: ReactNode; footer?: ReactNode; closeLabel?: string; width?: number;
}) {
  const host = usePortal();
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  useFocusTrap(ref, open, onClose);
  if (!open || !host) return null;
  return createPortal(
    <div className="ds-overlay ds-overlay--sheet" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tid} tabIndex={-1} className={cx('ds-sheet', `ds-sheet--${side}`)}
        style={side === 'right' ? { width: `min(${width}px, 100vw)` } : undefined}>
        {side === 'bottom' && <div className="ds-sheet__grab" aria-hidden="true" />}
        <header className="ds-dialog__head"><h2 id={tid}>{title}</h2><IconButton icon={I.close} label={closeLabel} onClick={onClose} /></header>
        <div className="ds-dialog__body">{children}</div>
        {footer && <footer className="ds-dialog__foot">{footer}</footer>}
      </div>
    </div>, host);
}

// ---------- Menu (⋯) ----------
/** Keyboard of an open menu (WAI-ARIA menu button): Up/Down wrap, Home/End jump, Esc/Tab close and return focus
 *  to the trigger. `i` is the focused enabled item (-1 when none), `n` the number of enabled items. */
export function menuKey(key: string, i: number, n: number): { focus: number } | { close: true } | null {
  if (key === 'Escape' || key === 'Tab') return { close: true };
  if (n <= 0) return null;
  if (key === 'ArrowDown') return { focus: (i + 1) % n };
  if (key === 'ArrowUp') return { focus: i < 0 ? n - 1 : (i - 1 + n) % n };
  if (key === 'Home') return { focus: 0 };
  if (key === 'End') return { focus: n - 1 };
  return null;
}
export interface MenuItem { id: string; label: string; icon?: string; onSelect?: () => void; danger?: boolean; disabled?: boolean; separator?: boolean; hint?: string; /** Tooltip (also shown on disabled items). */ title?: string }
export function Menu({ items, label, icon = I.more, trigger, align = 'end', size = 'md' }: {
  items: MenuItem[]; label: string; icon?: string; trigger?: (p: { open: boolean; toggle(): void; ref: React.Ref<HTMLButtonElement> }) => ReactNode; align?: 'start' | 'end'; size?: 'sm' | 'md';
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const host = usePortal();
  const toggle = useCallback(() => setOpen(o => !o), []);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = 240, h = Math.min(items.length * 36 + 12, 420);
    let left = align === 'end' ? r.right - w : r.left; left = Math.max(8, Math.min(left, innerWidth - w - 8));
    let top = r.bottom + 4; if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 4);
    setPos({ top, left });
  }, [open, align, items.length]);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[role=menuitem]:not([disabled])')?.focus();
    const close = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', close); return () => removeEventListener('mousedown', close);
  }, [open]);
  const onKey = (e: ReactKeyboardEvent) => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])') ?? [])];
    const act = menuKey(e.key, els.indexOf(document.activeElement as HTMLElement), els.length);
    if (!act) return;
    if ('focus' in act) { e.preventDefault(); els[act.focus]?.focus(); }
    else { setOpen(false); btn.current?.focus(); }
  };
  return (
    <>
      {trigger ? trigger({ open, toggle, ref: btn }) : (
        <Tooltip text={label}>
          <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open}
            className={cx('ds-iconbtn', size === 'sm' && 'ds-iconbtn--sm')} onClick={e => { e.stopPropagation(); toggle(); }}>
            <Icon d={icon} size={size === 'sm' ? 16 : 20} />
          </button>
        </Tooltip>
      )}
      {open && host && pos && createPortal(
        <div ref={list} role="menu" aria-label={label} className="ds-menu" style={pos} onKeyDown={onKey} onClick={e => e.stopPropagation()}>
          {items.map(it => it.separator ? <div key={it.id} className="ds-menu__sep" role="separator" /> : (
            <button key={it.id} type="button" role="menuitem" data-testid={`menu-${it.id}`} disabled={it.disabled} title={it.title} className={cx('ds-menu__item', it.danger && 'is-danger')}
              onClick={() => { setOpen(false); it.onSelect?.(); }}>
              {it.icon ? <Icon d={it.icon} size={16} /> : <span style={{ width: 16 }} />}
              <span className="ds-grow">{it.label}</span>
              {it.hint && <span className="ds-menu__hint">{it.hint}</span>}
            </button>
          ))}
        </div>, host)}
    </>
  );
}

// ---------- Tabs ----------
export interface TabItem { id: string; label: string; icon?: string; count?: number; href?: string }
export function Tabs({ items, value, onChange, label, size = 'md' }: { items: TabItem[]; value: string; onChange(id: string): void; label: string; size?: 'sm' | 'md' }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: ReactKeyboardEvent) => {
    const i = items.findIndex(t => t.id === value);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % items.length; else if (e.key === 'ArrowLeft') n = (i - 1 + items.length) % items.length;
    else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = items.length - 1;
    if (n < 0) return;
    e.preventDefault(); onChange(items[n].id);
    requestAnimationFrame(() => ref.current?.querySelectorAll<HTMLElement>('[role=tab]')[n]?.focus());
  };
  return (
    <div ref={ref} role="tablist" aria-label={label} className={cx('ds-tabs', size === 'sm' && 'ds-tabs--sm')} onKeyDown={onKey}>
      {items.map(t => (
        <button key={t.id} type="button" role="tab" aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1}
          className={cx('ds-tab', t.id === value && 'is-active')} onClick={() => onChange(t.id)}>
          {t.icon && <Icon d={t.icon} size={16} />}<span>{t.label}</span>
          {t.count !== undefined && t.count > 0 && <span className="ds-tab__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Toast ----------
export interface ToastInput { text: string; tone?: 'neutral' | 'danger' | 'success' | 'warning'; action?: { label: string; onClick(): void } }
interface ToastEntry extends ToastInput { id: number }
/** Auto-dismiss: 5 s, 8 s when the toast carries an action (Cofnij …) or reports an error. */
export const toastDuration = (t: Pick<ToastInput, 'action' | 'tone'>) => (t.action || t.tone === 'danger' ? 8000 : 5000);
const ToastCtx = createContext<(t: ToastInput) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
/** `sink` (ux-v2 S1b): hand every toast to the host's notification service instead of showing it here. */
export function ToastProvider({ children, sink }: { children: ReactNode; sink?: (t: ToastInput) => void }) {
  const [items, setItems] = useState<ToastEntry[]>([]);
  const seq = useRef(0);
  const sinkRef = useRef(sink); sinkRef.current = sink;
  const push = useCallback((t: ToastInput) => {
    if (sinkRef.current) { sinkRef.current(t); return; }
    const id = ++seq.current;
    setItems(xs => [...xs, { ...t, id }].slice(-2));
    setTimeout(() => setItems(xs => xs.filter(x => x.id !== id)), toastDuration(t));
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="ds-toasts" role="status" aria-live="polite">
        {items.map(t => (
          <div key={t.id} className={cx('ds-toast', t.tone === 'danger' && 'ds-toast--danger', t.tone === 'warning' && 'ds-toast--warning')} role={t.tone === 'danger' ? 'alert' : undefined}>
            <span className="ds-grow">{t.text}</span>
            {t.action && <button type="button" className="ds-toast__action" onClick={() => { t.action!.onClick(); setItems(xs => xs.filter(x => x.id !== t.id)); }}>{t.action.label}</button>}
            <button type="button" className="ds-toast__x" aria-label={kitStrings().dismiss} onClick={() => setItems(xs => xs.filter(x => x.id !== t.id))}><Icon d={I.close} size={14} /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Empty state, banner, skeleton ----------
export function EmptyState({ text, title, primary, secondary, icon, compact }: {
  text: string; title?: string; primary?: ReactNode; secondary?: ReactNode; icon?: string; compact?: boolean;
}) {
  return (
    <div className={cx('ds-empty', compact && 'ds-empty--compact')}>
      {icon && <span className="ds-empty__icon"><Icon d={icon} size={28} /></span>}
      {title && <h3>{title}</h3>}
      <p>{text}</p>
      {(primary || secondary) && <div className="ds-row">{primary}{secondary}</div>}
    </div>
  );
}

export function Banner({ tone = 'neutral', children, action, glyph }: { tone?: Tone; children: ReactNode; action?: ReactNode; glyph?: string }) {
  return <div className={cx('ds-banner', `ds-banner--${tone}`)} role={tone === 'danger' ? 'alert' : 'status'}>{glyph && <span aria-hidden="true">{glyph}</span>}<div className="ds-grow">{children}</div>{action}</div>;
}

export function Skeleton({ rows = 4, height = 36 }: { rows?: number; height?: number }) {
  return <div className="ds-skeleton" aria-busy="true" aria-label={kitStrings().loading}>{Array.from({ length: rows }, (_, i) => <div key={i} style={{ height }} />)}</div>;
}

// ---------- Table ----------
export interface Column<T> { key: string; header: ReactNode; render(row: T): ReactNode; width?: number | string; align?: 'left' | 'right' | 'center'; className?: string }
export function Table<T>({ columns, rows, rowKey, onRowClick, selected, empty, dense, label, rowLabel }: {
  columns: Column<T>[]; rows: T[]; rowKey(row: T): string; onRowClick?(row: T): void; selected?: string | null; empty?: ReactNode; dense?: boolean; label: string; rowLabel?(row: T): string;
}) {
  return (
    <div className="ds-table-wrap">
      <table className={cx('ds-table', dense && 'ds-table--dense')} aria-label={label}>
        <thead><tr>{columns.map(c => <th key={c.key} scope="col" style={{ width: c.width, textAlign: c.align }}>{c.header}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => {
            const k = rowKey(r);
            return (
              <tr key={k} className={cx(onRowClick && 'is-clickable', selected === k && 'is-selected')} aria-selected={selected === undefined ? undefined : selected === k}
                tabIndex={onRowClick ? 0 : undefined} aria-label={rowLabel?.(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={onRowClick ? e => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(r); } : undefined}>
                {columns.map(c => <td key={c.key} style={{ textAlign: c.align }} className={c.className}>{c.render(r)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && empty}
    </div>
  );
}

// ---------- Ribbon (for editors) ----------
export interface RibbonCommand { id: string; label: string; icon: string; onClick?: () => void; size?: 'large' | 'small'; active?: boolean; disabled?: boolean; shortcut?: string }
export interface RibbonGroup { id: string; label: string; commands: RibbonCommand[] }
export function Ribbon({ tabs, activeTab, onTab, groups, label = kitStrings().ribbon, right, simplified: simplifiedIn, onSimplified, overflow }: {
  tabs?: TabItem[]; activeTab?: string; onTab?(id: string): void; groups: RibbonGroup[]; label?: string; right?: ReactNode;
  /** Controlled simplified (single-row) mode – Ctrl F1 in the editor frame. */
  simplified?: boolean; onSimplified?(v: boolean): void;
  /** R2 tablet: one row of icon buttons; commands that do not fit go to a "More" menu (E34-F01-S02). */
  overflow?: boolean;
}) {
  const [bodyRef, bodySize] = useElementSize<HTMLDivElement>();
  if (overflow) {
    const all = groups.flatMap(g => g.commands.map(c => ({ ...c, group: g.label })));
    const cap = Math.max(1, Math.floor(((bodySize.width || 800) - 56) / 44));
    const shown = all.length > cap ? all.slice(0, cap - 1) : all, rest = all.length > cap ? all.slice(cap - 1) : [];
    return (
      <div className="ds-ribbon is-simplified is-overflow">
        {tabs && <div className="ds-ribbon__tabs"><Tabs items={tabs} value={activeTab ?? tabs[0].id} onChange={id => onTab?.(id)} label={label} size="sm" /><span className="ds-grow" />{right}</div>}
        <div className="ds-ribbon__body" role="toolbar" aria-label={label} ref={bodyRef}>
          {shown.map((c, i) => (
            <button key={c.id + i} type="button" data-testid={`rcmd-${c.id}`} className={cx('ds-rcmd', 'ds-rcmd--icon', c.active && 'is-active')} disabled={c.disabled} aria-pressed={c.active === undefined ? undefined : c.active}
              aria-label={c.label} title={c.shortcut ? `${c.label} (${c.shortcut})` : c.label} onClick={c.onClick}><Icon d={c.icon} size={20} /></button>
          ))}
          {rest.length > 0 && <Menu label={kitStrings().moreCount(rest.length)} items={rest.map((c, i) => ({ id: c.id + i, label: `${c.label}${c.group ? ` · ${c.group}` : ''}`, icon: c.icon, disabled: c.disabled, onSelect: c.onClick }))} />}
        </div>
      </div>
    );
  }
  return <RibbonFull {...{ tabs, activeTab, onTab, groups, label, right, simplified: simplifiedIn, onSimplified }} />;
}

function RibbonFull({ tabs, activeTab, onTab, groups, label = kitStrings().ribbon, right, simplified: simplifiedIn, onSimplified }: {
  tabs?: TabItem[]; activeTab?: string; onTab?(id: string): void; groups: RibbonGroup[]; label?: string; right?: ReactNode;
  simplified?: boolean; onSimplified?(v: boolean): void;
}) {
  const [own, setOwn] = useState(false);
  const simplified = simplifiedIn ?? own;
  const setSimplified = (f: (v: boolean) => boolean) => { const v = f(simplified); if (onSimplified) onSimplified(v); else setOwn(v); };
  return (
    <div className={cx('ds-ribbon', simplified && 'is-simplified')}>
      {tabs && (
        <div className="ds-ribbon__tabs">
          <Tabs items={tabs} value={activeTab ?? tabs[0].id} onChange={id => onTab?.(id)} label={label} size="sm" />
          <span className="ds-grow" />{right}
          <IconButton size="sm" icon={simplified ? I.chevronDown : I.chevronDown} label={simplified ? kitStrings().expandRibbon : kitStrings().collapseRibbon} onClick={() => setSimplified(s => !s)} style={{ transform: simplified ? undefined : 'rotate(180deg)' }} />
        </div>
      )}
      <div className="ds-ribbon__body" role="toolbar" aria-label={label}>
        {groups.map(g => (
          <div key={g.id} className="ds-ribbon__group" role="group" aria-label={g.label}>
            <div className="ds-ribbon__cmds">
              {g.commands.map(c => (
                <button key={c.id} type="button" data-testid={`rcmd-${c.id}`} className={cx('ds-rcmd', `ds-rcmd--${simplified ? 'small' : c.size ?? 'large'}`, c.active && 'is-active')}
                  disabled={c.disabled} aria-pressed={c.active === undefined ? undefined : c.active} onClick={c.onClick}
                  title={c.shortcut ? `${c.label} (${c.shortcut})` : c.label}>
                  <Icon d={c.icon} size={(simplified ? 'small' : c.size ?? 'large') === 'large' ? 24 : 16} /><span>{c.label}</span>
                </button>
              ))}
            </div>
            {!simplified && <div className="ds-ribbon__label">{g.label}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Pane ----------
export function Pane({ title, actions, children, collapsed, onToggle, width, className, side = 'right', collapseLabel = kitStrings().collapsePane, expandLabel = kitStrings().expandPane }: {
  title: string; actions?: ReactNode; children: ReactNode; collapsed?: boolean; onToggle?(): void; width?: number; className?: string; side?: 'left' | 'right'; collapseLabel?: string; expandLabel?: string;
}) {
  if (collapsed) {
    return (
      <aside className={cx('ds-pane', 'is-collapsed', `ds-pane--${side}`, className)} aria-label={title}>
        <button type="button" className="ds-pane__strip" onClick={onToggle} aria-label={`${expandLabel}: ${title}`}><span>{title}</span></button>
      </aside>
    );
  }
  return (
    <aside className={cx('ds-pane', `ds-pane--${side}`, className)} style={width ? { width } : undefined} aria-label={title}>
      <header className="ds-pane__head">
        <h2>{title}</h2><span className="ds-grow" />{actions}
        {onToggle && <IconButton size="sm" icon={side === 'right' ? I.chevronRight : I.chevronLeft} label={collapseLabel} onClick={onToggle} />}
      </header>
      <div className="ds-pane__body">{children}</div>
    </aside>
  );
}

// ---------- Card ----------
export function Card({ children, className, onClick, selected, as = 'div', label }: { children: ReactNode; className?: string; onClick?(): void; selected?: boolean; as?: 'div' | 'button' | 'section'; label?: string }) {
  const Tag = as as 'div';
  return <Tag className={cx('ds-card', onClick && 'is-clickable', selected && 'is-selected', className)} onClick={onClick} aria-label={label} {...(as === 'button' ? { type: 'button' } : {})}>{children}</Tag>;
}

/** Measure an element's size (canvas, responsive panes). */
export function useElementSize<T extends HTMLElement>(): [React.RefObject<T>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const ro = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el); setSize({ width: el.clientWidth, height: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function useMediaQuery(q: string) {
  const get = () => (typeof matchMedia !== 'undefined' ? matchMedia(q).matches : false);
  const [m, setM] = useState(get);
  useEffect(() => { const mq = matchMedia(q); const on = () => setM(mq.matches); mq.addEventListener('change', on); on(); return () => mq.removeEventListener('change', on); }, [q]);
  return m;
}

export const useStable = <T,>(v: T) => useMemo(() => v, [JSON.stringify(v)]); // eslint-disable-line react-hooks/exhaustive-deps
export { cx };
