// Powłoka edytora: pasek, lista elementów, rzut 2D (z polem wymiaru) + 3D, inspektor, panel dolny.
import { useEffect, useState } from 'react';
import { fromFiles, PROJECT_FILES } from './doc/yaml';
import { wallById } from './doc/derive';
import { store, useStore, type ViewMode } from './doc/store';
import { Plan, moveCommandFor } from './ui/Plan';
import { Scene3D } from './ui/Scene3D';
import { DimensionBox, Inspector, Outline } from './ui/Panels';
import { Bottom } from './ui/Bottom';

const PROJECT_URL = `${import.meta.env.BASE_URL}project/`;

export function App() {
  const doc = useStore(s => s.doc), error = useStore(s => s.error), view = useStore(s => s.view);
  const selected = useStore(s => s.selected), undo = useStore(s => s.undo), toast = useStore(s => s.toast), redoCount = useStore(s => s.redo.length);
  const [panel, setPanel] = useState<'outline' | 'props' | null>(null);

  useEffect(() => {
    Promise.all(PROJECT_FILES.map(f => fetch(PROJECT_URL + f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); })))
      .then(texts => store.load(fromFiles(Object.fromEntries(PROJECT_FILES.map((f, i) => [f, texts[i]])))))
      .catch(e => store.fail('Nie udało się wczytać projektu: ' + (e as Error).message));
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) store.redoLast(); else store.undoLast(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redoLast(); return; }
      if (typing) return;
      if (e.key === 'Escape') store.select(null);
      const s = store.get();
      if (!s.doc || !s.selected || !e.key.startsWith('Arrow')) return;
      // strzałki: przesunięcie prostopadle do ściany / wzdłuż ściany dla otworu, 10 mm (Shift: 1 mm)
      const step = e.shiftKey ? 1 : 10, w = wallById(s.doc, s.selected), o = s.doc.openings.find(x => x.id === s.selected);
      const axis = w ? (w.axis === 'x' ? 'y' : 'x') : o ? (o.axis ?? wallById(s.doc, o.host)!.axis) : null;
      const dir = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] }[e.key] as ['x' | 'y', number] | undefined;
      if (!axis || !dir || dir[0] !== axis) return;
      e.preventDefault();
      const cmd = moveCommandFor(s.doc, s.selected, dir[1] * step);
      if (cmd) store.request(cmd);
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, []);
  useEffect(() => { if (selected && matchMedia('(max-width: 760px)').matches) setPanel('props'); }, [selected]);
  useEffect(() => { if (toast) { const t = setTimeout(() => store.toast(null), 6000); return () => clearTimeout(t); } }, [toast]);

  if (error) return <div className="fatal">{error}</div>;
  if (!doc) return <div className="fatal">Wczytuję projekt…</div>;
  const views: [ViewMode, string][] = [['split', '2D+3D'], ['plan', '2D'], ['3d', '3D']];
  return (
    <div className={`app view-${view}`}>
      <header className="topbar">
        <strong className="brand">my-house</strong>
        <span className="project">{doc.project.name}</span>
        <nav className="seg">{views.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => store.setView(k)}>{l}</button>)}</nav>
        <button className="icon" title="Cofnij (Ctrl+Z)" onClick={() => store.undoLast()} disabled={!undo.length}>↶</button>
        <button className="icon" title="Ponów (Ctrl+Shift+Z)" onClick={() => store.redoLast()} disabled={!redoCount}>↷</button>
        {undo.length > 0 && <span className="draft" title="Zmiany są w szkicu w tej przeglądarce – zapisz je jako PR w Historii">● szkic: {undo.length}</span>}
        <span className="spacer" />
        <button className="mobile-only" onClick={() => setPanel(panel === 'outline' ? null : 'outline')} aria-label="Elementy">☰</button>
        <button className="mobile-only" onClick={() => setPanel(panel === 'props' ? null : 'props')} aria-label="Właściwości">ⓘ</button>
        <a className="legacy" href="../">Dotychczasowy portal</a>
      </header>
      <aside className={`left ${panel === 'outline' ? 'open' : ''}`}><Outline doc={doc} /></aside>
      <main className="views">
        {view !== '3d' && <section className="pane plan-pane"><Plan doc={doc} /><DimensionBox doc={doc} /></section>}
        {view !== 'plan' && <section className="pane"><Scene3D doc={doc} /></section>}
      </main>
      <aside className={`right ${panel === 'props' ? 'open' : ''}`}>
        <button className="close mobile-only" onClick={() => setPanel(null)}>✕</button>
        <Inspector doc={doc} />
      </aside>
      <Bottom doc={doc} />
      {toast && <div className="toast" onClick={() => store.toast(null)}>{toast}</div>}
    </div>);
}
