// Wspólne elementy interfejsu: ikony, statusy aktualności, nawigacja, adresy plików, menu, okna.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Doc, Item } from '../doc/schema';
import { store } from '../doc/store';
import { downstream, freshness, inputsHash, versions, type Freshness, type Manifest } from '../doc/workspace';
import { REPOSITORY } from '../config';
import { blobs } from './blobs';
import { TYPES } from './catalog';

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
export const I = {
  home: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  create: 'M12 5v14M5 12h14',
  browse: 'M3 6h7l2 2h9v11H3z',
  projects: 'M4 5h16v4H4zM4 11h16v4H4zM4 17h10v2H4z',
  library: 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  links: 'M3 9h5v6H3zM16 4h5v6h-5zM16 14h5v6h-5zM8 12h4m0 0V7h4m-4 5v5h4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  close: 'M6 6l12 12M18 6 6 18',
  folder: 'M3 6h7l2 2h9v11H3z',
  changes: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
};

export const FRESH: Record<Freshness, { label: string; cls: string }> = {
  fresh: { label: 'Aktualne', cls: 'ok' }, stale: { label: 'Wymaga aktualizacji', cls: 'warn' },
  to_verify: { label: 'Do weryfikacji', cls: 'warn' }, planned: { label: 'W przygotowaniu', cls: 'plan' }, never: { label: 'Wymaga aktualizacji', cls: 'warn' },
};
export function Pill({ f }: { f: Freshness }) {
  return <span className={'pill ' + FRESH[f].cls}><span className="pdot" aria-hidden="true" />{FRESH[f].label}</span>;
}
export function TypeIcon({ item, size = 18 }: { item: Pick<Item, 'type'>; size?: number }) {
  return <span className={'ticon t-' + TYPES[item.type].stage}><Icon d={TYPES[item.type].icon} size={size} /></span>;
}

export const go = (hash: string) => { location.hash = hash; };
export const rawUrl = (path: string) => `https://raw.githubusercontent.com/${REPOSITORY.owner}/${REPOSITORY.name}/${REPOSITORY.base}/${path.split('/').map(encodeURIComponent).join('/')}`;
/** Adres pliku: lokalna kopia (przesłana, jeszcze nie w repozytorium) albo plik z repozytorium. */
export const fileUrl = (path: string) => blobs.url(path) ?? rawUrl(path);
export function useBlobs() { return useSyncExternalStore(blobs.subscribe, blobs.version); }

export const today = () => new Date().toISOString().slice(0, 10);
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Aktualizacja: element (jeśli wymaga) + wszystko, co od niego zależy i jest nieaktualne. */
export function refreshFrom(doc: Doc, manifest: Manifest, id: string | null, scope?: string) {
  const f = freshness(doc, manifest), v = versions(doc, manifest), on = today();
  const ids = id ? [id, ...downstream(doc, id)] : doc.items.filter(i => !scope || i.workspace === scope).map(i => i.id);
  const stamps: Record<string, { inputs: string; on: string }> = {};
  for (const x of ids) {
    const item = doc.items.find(i => i.id === x)!;
    if ((f.get(x) === 'stale' || f.get(x) === 'never') && (item.inputs ?? []).length) stamps[x] = { inputs: inputsHash(item, v), on };
  }
  if (Object.keys(stamps).length) store.execute({ type: 'refresh', stamps, label: `Zaktualizuj ${Object.keys(stamps).length} ${Object.keys(stamps).length === 1 ? 'element' : 'elementy'}` });
}

export const needsUpdate = (f: Freshness | undefined) => f === 'stale' || f === 'never';

/** Menu rozwijane (⋯) zamykane kliknięciem poza nim i klawiszem Escape. */
export function Menu({ label, items, icon = I.more, className = 'icon-btn' }: { label: string; icon?: string; className?: string; items: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', close); addEventListener('keydown', close);
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', close); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref} onClick={e => e.stopPropagation()}>
      <button className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon d={icon} /></button>
      {open && <div className="menu" role="menu">{items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : ''} disabled={i.disabled} onClick={() => { setOpen(false); i.onClick(); }}>{i.label}</button>)}</div>}
    </div>);
}

/** Okno dialogowe (bez window.confirm/alert). */
export function Dialog({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="dialog-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'dialog' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <header className="dialog-head"><h2>{title}</h2><button className="icon-btn" aria-label="Zamknij" onClick={onClose}><Icon d={I.close} /></button></header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>);
}

/** Proste pytanie potwierdzające w oknie aplikacji. */
export function useConfirm() {
  const [ask, setAsk] = useState<{ title: string; text: string; ok: string; run: () => void } | null>(null);
  const node = ask && (
    <Dialog title={ask.title} onClose={() => setAsk(null)} footer={<><button className="btn" onClick={() => setAsk(null)}>Anuluj</button><button className="btn danger" onClick={() => { ask.run(); setAsk(null); }}>{ask.ok}</button></>}>
      <p>{ask.text}</p>
    </Dialog>);
  return [node, (title: string, text: string, ok: string, run: () => void) => setAsk({ title, text, ok, run })] as const;
}

export function relDate(iso?: string) {
  if (!iso) return '—';
  const d = Math.round((Date.parse(today()) - Date.parse(iso)) / 864e5);
  return d <= 0 ? 'dziś' : d === 1 ? 'wczoraj' : d < 7 ? `${d} dni temu` : iso;
}
