// File import entry points (authoring mode "File"): `importStore.open({ file, target })` from any shell surface, a
// window-level drop handler (files dropped on an editor import INTO that component; on the canvas / Home they start a
// new component – unless the surface handled the drop itself), and the lazily loaded ImportDialog.
import { Suspense, lazy, useEffect, useSyncExternalStore } from 'react';
import { useShell } from '../context';
import type { ImportRequest } from './ImportDialog';

let current: ImportRequest | null = null;
const subs = new Set<() => void>();
export const importStore = {
  open(r: ImportRequest) { current = r; subs.forEach(f => f()); },
  close() { current = null; subs.forEach(f => f()); },
  get: () => current,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};

/** Ask for a file (hidden input) then open the import dialog for it. */
export function pickAndImport(target?: ImportRequest['target']) {
  const input = document.createElement('input');
  input.type = 'file';
  input.onchange = () => { const f = input.files?.[0]; if (f) importStore.open({ file: f, ...(target ? { target } : {}) }); };
  input.click();
}

const ImportDialog = lazy(() => import('./ImportDialog').then(m => ({ default: m.ImportDialog })));

export function ImportHost() {
  const req = useSyncExternalStore(importStore.subscribe, importStore.get);
  const { route, snap } = useShell();
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.files.length || !snap.current) return;
      e.preventDefault();
      const target = route.page === 'component' && route.ws === snap.current.workspace.id ? { component: route.id } : undefined;
      importStore.open({ file: e.dataTransfer.files[0], ...(target ? { target } : {}) });
    };
    addEventListener('dragover', over); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, [route, snap.current]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!req) return null;
  return <Suspense fallback={null}><ImportDialog req={req} onClose={() => importStore.close()} /></Suspense>;
}
