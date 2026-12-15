// Kit collections (ux-v2 spec §4, §6, §13; plan S1a): Toolbar (roving tabindex, labelled commands), ListRows (List
// pane: grouped rows with counts, the keyboard path into the canvas), CatalogGrid (Catalog pane) and PageStrip
// (sheet / page thumbnails). Each is one tab stop; arrow keys move, Home/End jump.
import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Button, SearchBox, cx, rovingIndex } from './components';
import { Icon } from './icons';
import { kitStrings } from './strings';

/** Focus the n-th element matching `sel` inside `root` (after a roving move). */
const focusNth = (root: HTMLElement | null, sel: string, n: number) => root?.querySelectorAll<HTMLElement>(sel)[n]?.focus();

// ---------- Toolbar ----------
export interface ToolbarItem {
  id: string;
  label: string;
  icon?: string;
  onClick?(): void;
  /** Tools and toggles: rendered with aria-pressed. */
  active?: boolean;
  /** A reason is mandatory when disabled (shown as tooltip and accessible description). */
  disabled?: false | { reason: string };
  /** Single-letter tool shortcut, exposed via aria-keyshortcuts and shown next to the label. */
  shortcut?: string;
  /** Thin separator before this item. */
  groupStart?: boolean;
  /** Defaults to `rcmd-<id>` (e2e flows select ribbon commands by it). */
  testId?: string;
}

/** role="toolbar" with roving tabindex: one tab stop, arrows move focus (they never activate), Home/End jump.
 *  Disabled items stay focusable (aria-disabled) so their reason can be read. */
export function Toolbar({ label, items, orientation = 'horizontal', showLabels = true, className, size = 'md' }: {
  label: string; items: ToolbarItem[]; orientation?: 'horizontal' | 'vertical'; showLabels?: boolean; className?: string; size?: 'sm' | 'md';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [focus, setFocus] = useState(0);
  const cur = Math.min(focus, Math.max(0, items.length - 1));
  const onKey = (e: ReactKeyboardEvent) => {
    const n = rovingIndex(e.key, cur, items.length, orientation);
    if (n < 0) return;
    e.preventDefault(); setFocus(n); focusNth(ref.current, '[data-tb-item]', n);
  };
  return (
    <div ref={ref} role="toolbar" aria-label={label} aria-orientation={orientation} className={cx('ds-toolbar', `ds-toolbar--${orientation}`, size === 'sm' && 'ds-toolbar--sm', className)} onKeyDown={onKey}>
      {items.flatMap((it, i) => {
        const off = !!it.disabled;
        const reason = it.disabled ? it.disabled.reason : undefined;
        const btn = (
          <button key={it.id} type="button" data-tb-item="" data-testid={it.testId ?? `rcmd-${it.id}`} tabIndex={i === cur ? 0 : -1}
            className={cx('ds-tbtn', it.active && 'is-active', off && 'is-disabled', !showLabels && 'ds-tbtn--icon')}
            aria-pressed={it.active === undefined ? undefined : it.active} aria-disabled={off || undefined}
            aria-keyshortcuts={it.shortcut} aria-label={showLabels ? undefined : it.label} aria-describedby={reason ? `${uid}-${it.id}-why` : undefined}
            title={reason ?? (it.shortcut ? `${it.label} (${it.shortcut})` : showLabels ? undefined : it.label)}
            onFocus={() => setFocus(i)} onClick={() => { if (!off) it.onClick?.(); }}>
            {it.icon && <Icon d={it.icon} size={18} />}
            {showLabels && <span className="ds-tbtn__label">{it.label}</span>}
            {showLabels && it.shortcut && <kbd className="ds-tbtn__key" aria-hidden="true">{it.shortcut}</kbd>}
            {reason && <span id={`${uid}-${it.id}-why`} hidden>{reason}</span>}
          </button>
        );
        return it.groupStart && i > 0 ? [<span key={it.id + ':sep'} role="separator" aria-orientation={orientation === 'horizontal' ? 'vertical' : 'horizontal'} className="ds-toolbar__sep" />, btn] : [btn];
      })}
    </div>
  );
}

// ---------- ListRows ----------
export interface ListRow { id: string; label: string; value?: ReactNode; icon?: string; testId?: string }
export interface ListGroup { id: string; label: string; rows: ListRow[] }

/** List pane: everything in the part grouped by kind with counts ("Rooms (7)"), one key value per row. A listbox
 *  with roving focus: arrows move, Enter/Space select (selecting reveals the element on the canvas). */
export function ListRows({ groups, selected, onSelect, onDelete, label, empty, className }: {
  groups: ListGroup[]; selected?: string | null; onSelect(id: string): void; label: string; empty?: ReactNode; className?: string;
  /** Delete / Backspace on a row (#890): delete that element, as Delete does on the drawing */
  onDelete?(id: string): void;
}) {
  const uid = useId();
  const ref = useRef<HTMLDivElement>(null);
  const flat = groups.flatMap(g => g.rows);
  const selIdx = flat.findIndex(r => r.id === selected);
  const [focus, setFocus] = useState(-1);
  const cur = focus >= 0 && focus < flat.length ? focus : Math.max(0, selIdx);
  if (!flat.length) return <>{empty ?? null}</>;
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(flat[cur].id); return; }
    if (onDelete && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); onDelete(flat[cur].id); return; }
    const n = rovingIndex(e.key, cur, flat.length, 'vertical');
    if (n < 0) return;
    e.preventDefault(); setFocus(n); focusNth(ref.current, '[role=option]', n);
  };
  let k = -1;
  return (
    <div ref={ref} role="listbox" aria-label={label} className={cx('ds-listrows', className)} onKeyDown={onKey}>
      {groups.filter(g => g.rows.length).map(g => (
        <div key={g.id} role="group" aria-labelledby={`${uid}-lr-${g.id}`} className="ds-listrows__group">
          <div id={`${uid}-lr-${g.id}`} role="presentation" className="ds-listrows__head">{g.label} ({g.rows.length})</div>
          {g.rows.map(r => {
            const i = ++k;
            return (
              <div key={r.id} role="option" aria-selected={r.id === selected} tabIndex={i === cur ? 0 : -1} data-testid={r.testId}
                className={cx('ds-listrows__row', r.id === selected && 'is-selected')} onFocus={() => setFocus(i)} onClick={() => { setFocus(i); onSelect(r.id); }}>
                {r.icon && <Icon d={r.icon} size={16} />}
                <span className="ds-grow ds-listrows__label">{r.label}</span>
                {r.value !== undefined && <span className="ds-listrows__value ds-num">{r.value}</span>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ---------- CatalogGrid ----------
export interface CatalogItem { id: string; title: string; subtitle?: string; thumb?: ReactNode; testId?: string }

/** Catalog pane: search, category chips, product cards. "Click a product, then a place on the drawing." */
export function CatalogGrid({ items, selected, onPick, label, query, onQuery, chips, chip, onChip, hint, className }: {
  items: CatalogItem[]; selected?: string | null; onPick(id: string): void; label: string;
  query?: string; onQuery?(q: string): void;
  chips?: { value: string; label: string }[]; chip?: string; onChip?(v: string): void;
  hint?: string; className?: string;
}) {
  const S = kitStrings();
  const ref = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);
  const cur = Math.min(focus, Math.max(0, items.length - 1));
  const onKey = (e: ReactKeyboardEvent) => {
    const n = rovingIndex(e.key, cur, items.length, 'both');
    if (n < 0) return;
    e.preventDefault(); setFocus(n); focusNth(ref.current, '.ds-catalog__card', n);
  };
  return (
    <div className={cx('ds-catalog', className)}>
      {onQuery && <SearchBox label={`${S.search}: ${label}`} placeholder={`${S.search}…`} value={query ?? ''} onChange={onQuery} />}
      {chips && chips.length > 0 && (
        <div className="ds-row ds-catalog__chips" role="group" aria-label={label}>
          {chips.map(c => <button key={c.value} type="button" className={cx('ds-chip', chip === c.value && 'is-on')} aria-pressed={chip === c.value} onClick={() => onChip?.(c.value)}>{c.label}</button>)}
        </div>
      )}
      {hint && <p className="ds-hint ds-catalog__hint">{hint}</p>}
      {items.length ? (
        <div ref={ref} role="group" aria-label={label} className="ds-catalog__grid" onKeyDown={onKey}>
          {items.map((it, i) => (
            <button key={it.id} type="button" className={cx('ds-catalog__card', selected === it.id && 'is-selected')} aria-pressed={selected === it.id}
              tabIndex={i === cur ? 0 : -1} data-testid={it.testId} onFocus={() => setFocus(i)} onClick={() => onPick(it.id)}>
              {it.thumb && <span className="ds-catalog__thumb" aria-hidden="true">{it.thumb}</span>}
              <span className="ds-catalog__title">{it.title}</span>
              {it.subtitle && <span className="ds-catalog__sub">{it.subtitle}</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="ds-state ds-state--empty ds-state--compact">
          <p className="ds-state__text">{S.noMatches(query ?? '')}</p>
          {onQuery && query && <Button size="sm" onClick={() => onQuery('')}>{S.clearSearch}</Button>}
        </div>
      )}
    </div>
  );
}

// ---------- PageStrip ----------
export interface StripPage { id: string; label: string; thumb?: ReactNode }

/** Thumbnails of sheets / pages next to the canvas. A listbox: arrows move and select, the current page is
 *  aria-selected. */
export function PageStrip({ pages, value, onChange, label = kitStrings().pages, orientation = 'vertical', className }: {
  pages: StripPage[]; value: string; onChange(id: string): void; label?: string; orientation?: 'horizontal' | 'vertical'; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cur = Math.max(0, pages.findIndex(p => p.id === value));
  const onKey = (e: ReactKeyboardEvent) => {
    const n = rovingIndex(e.key, cur, pages.length, orientation);
    if (n < 0) return;
    e.preventDefault(); onChange(pages[n].id); focusNth(ref.current, '[role=option]', n);
  };
  return (
    <div ref={ref} role="listbox" aria-label={label} aria-orientation={orientation} className={cx('ds-pagestrip', `ds-pagestrip--${orientation}`, className)} onKeyDown={onKey}>
      {pages.map((p, i) => (
        <div key={p.id} role="option" aria-selected={p.id === value} tabIndex={i === cur ? 0 : -1} className={cx('ds-pagestrip__page', p.id === value && 'is-selected')} onClick={() => onChange(p.id)}>
          <span className="ds-pagestrip__thumb" aria-hidden="true">{p.thumb ?? i + 1}</span>
          <span className="ds-pagestrip__label">{p.label}</span>
        </div>
      ))}
    </div>
  );
}
