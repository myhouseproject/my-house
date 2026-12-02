// Small overlay primitives for editors: bottom sheet (phone inspector), context menu (right click / long-press),
// shortcut sheet ('?'), and a phone-size hook.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ACTIONS, SCHEMES, type SchemeId } from './keyboard';
import { L } from './i18n';
import { ProvenanceLegend } from './ProvenanceGlyph';

/** ux-v2 S6p (additive): true inside the phone part viewer (shell/phone/PartViewer). The host shows the part view-only
 *  with no tools and its own bottom sheet, so editors render their framed layout there (useIsPhone() → false). */
export const PhoneViewerContext = createContext(false);

export function useIsPhone(maxWidth = 767): boolean {
  const inViewer = useContext(PhoneViewerContext);
  const q = `(max-width: ${maxWidth}px)`;
  const [m, setM] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(q), on = () => setM(mq.matches);
    on(); mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [q]);
  return m && !inViewer;
}

/** Bottom sheet with a peek height; drag handle toggles expanded (tap alternative to dragging). */
export function BottomSheet({ open, title, onClose, children, locale = 'en' }: { open: boolean; title: string; onClose(): void; children: ReactNode; locale?: 'pl' | 'en' }) {
  const t = L(locale);
  const [full, setFull] = useState(false);
  if (!open) return null;
  return (
    <section className={'mh-sheet' + (full ? ' full' : '')} aria-label={title}>
      <header>
        <button type="button" className="grab" onClick={() => setFull(f => !f)} aria-label={full ? t('Zwiń', 'Collapse') : t('Rozwiń', 'Expand')} aria-expanded={full}><span /></button>
        <strong>{title}</strong>
        <button type="button" className="close" onClick={onClose} aria-label={t('Zamknij', 'Close')}>✕</button>
      </header>
      <div className="body">{children}</div>
    </section>);
}

export interface ContextItem { id: string; label: string; hint?: string; danger?: boolean; disabled?: boolean; onSelect(): void }
/** Context menu at viewport (client) coordinates, kept inside the window. */
export function ContextMenu({ at, items, onClose, label }: { at: [number, number]; items: ContextItem[]; onClose(): void; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || typeof window === 'undefined') return;
    setPos([Math.max(4, Math.min(at[0], window.innerWidth - r.width - 4)), Math.max(4, Math.min(at[1], window.innerHeight - r.height - 4))]);
  }, [at]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <>
      <div className="mh-ctx-backdrop" onPointerDown={onClose} />
      <ul ref={ref} className="mh-ctx" role="menu" aria-label={label} style={{ left: pos[0], top: pos[1] }}>
        {items.map((it, i) => (
          <li key={it.id} role="none">
            <button role="menuitem" type="button" data-testid={`menu-${it.id}`} autoFocus={i === 0} disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => { onClose(); it.onSelect(); }}>
              <span>{it.label}</span>{it.hint && <kbd>{it.hint}</kbd>}
            </button>
          </li>))}
      </ul>
    </>);
}

export function ShortcutSheet({ scheme, onScheme, onClose, locale = 'en' }: { scheme: SchemeId; onScheme(s: SchemeId): void; onClose(): void; locale?: 'pl' | 'en' }) {
  const t = L(locale);
  const groups: Record<string, string> = { tools: t('Narzędzia', 'Tools'), edit: t('Edycja', 'Edit'), view: t('Widok', 'View'), snap: t('Przyciąganie', 'Snapping') };
  return (
    <div className="mh-modal" role="dialog" aria-modal="true" aria-label={t('Skróty klawiszowe', 'Keyboard shortcuts')} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="card">
        <header><strong>{t('Skróty klawiszowe', 'Keyboard shortcuts')}</strong>
          <select value={scheme} onChange={e => onScheme(e.target.value as SchemeId)} aria-label={t('Schemat', 'Scheme')}>
            {SCHEMES.map(s => <option key={s.id} value={s.id}>{s.label[locale]}</option>)}
          </select>
          <button type="button" className="close" onClick={onClose} autoFocus aria-label={t('Zamknij', 'Close')}>✕</button>
        </header>
        <div className="cols">
          {Object.entries(groups).map(([g, name]) => (
            <section key={g}><h3>{name}</h3>
              <dl>{ACTIONS.filter(a => a.group === g).map(a => [<dt key={a.id + 'k'}>{a.keys[scheme].map(k => <kbd key={k}>{k}</kbd>)}</dt>, <dd key={a.id}>{a.label[locale]}</dd>])}</dl>
            </section>))}
          <section><h3>{t('Wpisywanie wymiarów', 'Typing dimensions')}</h3>
            <p className="hint">{t('Podczas gestu wpisz liczbę: 2680 ⏎, 268cm, 2,68 m, 75+100+90cm, +52,6 (względnie). Tab – kąt.', 'During a gesture type a number: 2680 ⏎, 268cm, 2.68 m, 75+100+90cm, +52.6 (relative). Tab – angle.')}</p>
            <h3>{t('Pochodzenie wartości', 'Value provenance')}</h3>
            <ProvenanceLegend locale={locale} />
          </section>
        </div>
      </div>
    </div>);
}
