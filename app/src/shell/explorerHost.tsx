// Object Explorer (E01-F01-S06) – shared store, drag payload type and the host (Ctrl Shift E) that loads the drawer
// on first open (shell bundle budget).
import { Suspense, lazy, useEffect, useState } from 'react';

/** Same type as H's workflow drag (shell/flows DRAG_MIME): value = component id ('ws/id' for another workspace). */
export const COMPONENT_MIME = 'application/x-myhouse-component';
/** Full drag record { ws, id, type, name } (sheets and the canvas read this when present). */
export const COMPONENT_JSON_MIME = 'application/x-myhouse-component+json';
export interface ComponentDrag { ws: string; id: string; type: string; name: string }

let openState = false;
const subs = new Set<() => void>();
export const explorer = { toggle() { openState = !openState; subs.forEach(f => f()); }, close() { openState = false; subs.forEach(f => f()); }, get: () => openState, subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; } };
/** "Add to canvas" from the keyboard (the canvas registers one while mounted). */
export const explorerTargets = { addToCanvas: null as null | ((d: ComponentDrag) => void) };

const ObjectExplorer = lazy(() => import('./ObjectExplorer').then(m => ({ default: m.ObjectExplorer })));

export function ObjectExplorerHost() {
  const [open, setOpen] = useState(explorer.get());
  useEffect(() => explorer.subscribe(() => setOpen(explorer.get())), []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'E' || e.key === 'e')) { e.preventDefault(); explorer.toggle(); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);
  return open ? <Suspense fallback={null}><ObjectExplorer /></Suspense> : null;
}
