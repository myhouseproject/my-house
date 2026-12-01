// Object Explorer drawer (E01-F01-S06, Ctrl Shift E): 280 px, filter field, tree workspace → components for every open
// workspace (the current one live, the others read-only from their saved version). Items are draggable:
//   onto the connections canvas → the component is shown on the current canvas and selected;
//   onto a sheet (agent C's editor) → the sheet adds its view (drop payload COMPONENT_MIME, see INTERFACE_REQUESTS R2-F-05).
// Keyboard: ↑/↓ move, ←/→ collapse/expand a workspace, Enter opens, A adds to the current canvas (non-drag alternative).
import { useEffect, useMemo, useRef, useState } from 'react';
import { I, IconButton, SearchBox, cx } from '../ds';
import { useShell } from './context';
import { R } from './router';
import { TypeIcon } from './common';
import { ext } from './rt';

export const COMPONENT_MIME = 'application/x-myhouse-component';
export interface ComponentDrag { ws: string; id: string; type: string; name: string }

let openState = false;
const subs = new Set<() => void>();
export const explorer = { toggle() { openState = !openState; subs.forEach(f => f()); }, close() { openState = false; subs.forEach(f => f()); }, get: () => openState, subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; } };
/** Listeners for "add to canvas" from the keyboard (the canvas registers one while mounted). */
export const explorerTargets = { addToCanvas: null as null | ((d: ComponentDrag) => void) };

export function ObjectExplorer() {
  const { snap, prefsState, runtime, navigate, locale, typeName, isPhone } = useShell();
  const [open, setOpen] = useState(explorer.get());
  useEffect(() => explorer.subscribe(() => setOpen(explorer.get())), []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'E' || e.key === 'e')) { e.preventDefault(); explorer.toggle(); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);
  const rx = ext(runtime);
  const cur = snap.current;
  const others = prefsState.openWs.filter(w => w !== cur?.workspace.id);
  useEffect(() => { if (open) for (const w of others) void rx.reloadExternal?.(w); }, [open, others.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const groups = useMemo(() => {
    const list: { ws: string; name: string; readOnly: boolean; items: ComponentDrag[] }[] = [];
    if (cur) list.push({ ws: cur.workspace.id, name: cur.workspace.name, readOnly: false, items: Object.values(cur.components).filter(c => !c.component.lifecycle.deleted).map(c => ({ ws: cur.workspace.id, id: c.component.id, type: c.component.type.id, name: c.component.name })) });
    const ext2 = rx.externalComponents?.() ?? [];
    for (const w of others) {
      const xs = ext2.filter(e => e.workspace === w);
      list.push({ ws: w, name: xs[0]?.workspaceName ?? snap.workspaces.find(x => x.id === w)?.name ?? w, readOnly: true, items: xs.map(e => ({ ws: w, id: e.id, type: e.typeId, name: e.name })) });
    }
    const ql = q.trim().toLowerCase();
    return list.map(g => ({ ...g, items: g.items.filter(i => !ql || i.name.toLowerCase().includes(ql) || i.id.includes(ql) || typeName(i.type).toLowerCase().includes(ql)).sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [cur, others.join(','), q, snap, rx, typeName]); // eslint-disable-line react-hooks/exhaustive-deps
  const treeRef = useRef<HTMLUListElement>(null);
  if (!open || isPhone) return null;

  const openItem = (i: ComponentDrag) => { navigate(R.component(i.ws, i.id)); };
  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(treeRef.current?.querySelectorAll<HTMLElement>('[role=treeitem]') ?? [])].filter(x => x.offsetParent !== null);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const focus = (k: number) => { const el = items[Math.max(0, Math.min(items.length - 1, k))]; if (el) { items.forEach(x => x.tabIndex = -1); el.tabIndex = 0; el.focus(); } };
    if (e.key === 'ArrowDown') { e.preventDefault(); focus(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focus(i - 1); }
    else if (e.key === 'Escape') explorer.close();
  };
  return (
    <aside className="sh-explorer" aria-label={t('Eksplorator obiektów', 'Object explorer')}>
      <div className="sh-explorer__head">
        <strong>{t('Eksplorator', 'Explorer')}</strong>
        <span className="ds-grow" />
        <IconButton size="sm" icon={I.close} label={t('Zamknij (Ctrl Shift E)', 'Close (Ctrl Shift E)')} onClick={() => explorer.close()} />
      </div>
      <SearchBox value={q} onChange={setQ} label={t('Filtruj składniki', 'Filter components')} placeholder={t('Filtruj…', 'Filter…')} autoFocus />
      <ul className="sh-explorer__tree" role="tree" aria-label={t('Obszary robocze i składniki', 'Workspaces and components')} ref={treeRef} onKeyDown={onKey}>
        {groups.map((g, gi) => {
          const isOpen = !collapsed.has(g.ws) || !!q;
          return (
            <li key={g.ws} role="treeitem" aria-expanded={isOpen} tabIndex={gi === 0 ? 0 : -1} className="sh-explorer__ws"
              onKeyDown={e => { if (e.target !== e.currentTarget) return; if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setCollapsed(c => { const n = new Set(c); if (e.key === 'ArrowLeft') n.add(g.ws); else n.delete(g.ws); return n; }); } if (e.key === 'Enter') navigate(R.ws(g.ws)); }}>
              <button type="button" tabIndex={-1} className="sh-explorer__wsbtn" onClick={() => setCollapsed(c => { const n = new Set(c); if (n.has(g.ws)) n.delete(g.ws); else n.add(g.ws); return n; })}>
                <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {g.name} {g.readOnly && <span className="ds-muted">· {t('tylko do odczytu', 'read-only')}</span>} <span className="ds-muted">({g.items.length})</span>
              </button>
              {isOpen && (
                <ul role="group">
                  {g.items.map(i => (
                    <li key={i.id} role="treeitem" tabIndex={-1} className={cx('sh-explorer__item', g.readOnly && 'is-ghost')} draggable aria-keyshortcuts="Enter A"
                      onDragStart={e => { e.dataTransfer.setData(COMPONENT_MIME, JSON.stringify(i)); e.dataTransfer.setData('text/plain', `${i.ws}/${i.id}`); e.dataTransfer.effectAllowed = 'copyLink'; }}
                      onDoubleClick={() => openItem(i)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); openItem(i); } if ((e.key === 'a' || e.key === 'A') && explorerTargets.addToCanvas) { e.preventDefault(); explorerTargets.addToCanvas(i); } }}>
                      <TypeIcon typeId={i.type} size={16} /> <span className="sh-explorer__name">{i.name}</span>
                    </li>
                  ))}
                  {!g.items.length && <li className="ds-muted sh-explorer__item">{t('Brak', 'None')}</li>}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <p className="ds-hint sh-explorer__hint">{t('Przeciągnij na kanwę połączeń lub arkusz. Klawisz A dodaje na bieżącą kanwę.', 'Drag onto the connections canvas or a sheet. A adds to the current canvas.')}</p>
    </aside>
  );
}
