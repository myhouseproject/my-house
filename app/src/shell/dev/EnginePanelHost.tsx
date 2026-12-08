// Engine dev panel host (E38-F03-S04): developer mode toggle (Ctrl Shift D) and the floating button; the panel itself
// is loaded on demand (shell bundle budget).
import { Suspense, lazy, useEffect, useState } from 'react';
import { I, IconButton } from '../../sdk/ui/kit';
import { useShell } from '../context';

const EnginePanel = lazy(() => import('./EnginePanel').then(m => ({ default: m.EnginePanel })));

export function EnginePanelHost() {
  const { prefsState } = useShell();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!prefsState.devMode) return;
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) { e.preventDefault(); setOpen(o => !o); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, [prefsState.devMode]);
  if (!prefsState.devMode) return null;
  return <>
    <div className="sh-devfab"><IconButton icon={I.info} label="Silnik obliczeń (Ctrl Shift D)" onClick={() => setOpen(true)} aria-keyshortcuts="Control+Shift+D" /></div>
    {open && <Suspense fallback={null}><EnginePanel onClose={() => setOpen(false)} /></Suspense>}
  </>;
}
