// Powłoka aplikacji: pasek narzędzi, drzewo elementów, rzut 2D + widok 3D, właściwości.
import { useEffect, useState } from 'react';
import { HouseDocument } from './model/schema';
import { store, useStore, type ViewMode } from './model/store';
import { Plan2D } from './views/Plan2D';
import { View3D } from './views/View3D';
import { Outline, Properties } from './panels/Panels';

const DOC_URL = `${import.meta.env.BASE_URL}data/house.document.json`;

export function App() {
  const doc = useStore(s => s.doc), error = useStore(s => s.error), view = useStore(s => s.view);
  const selected = useStore(s => s.selected);
  const [panel, setPanel] = useState<'outline' | 'props' | null>(null); // panele na telefonie

  useEffect(() => {
    fetch(DOC_URL).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(json => {
        const parsed = HouseDocument.safeParse(json);
        if (parsed.success) store.load(parsed.data);
        else store.fail('Dokument nie przeszedł walidacji: ' + parsed.error.issues.slice(0, 3).map(i => i.message).join('; '));
      })
      .catch(e => store.fail('Nie udało się wczytać projektu: ' + e.message));
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') store.select(null);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redoLast() : store.undoLast(); }
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, []);
  useEffect(() => { if (selected && matchMedia('(max-width: 760px)').matches) setPanel('props'); }, [selected]);

  if (error) return <div className="fatal">{error}</div>;
  if (!doc) return <div className="fatal">Wczytuję projekt…</div>;
  const views: [ViewMode, string][] = [['split', '2D+3D'], ['plan', '2D'], ['3d', '3D']];
  return (
    <div className={`app view-${view}`}>
      <header className="topbar">
        <strong className="brand">my-house</strong>
        <span className="project">{doc.project.name}</span>
        <nav className="seg">{views.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => store.setView(k)}>{l}</button>)}</nav>
        <span className="spacer" />
        <button className="mobile-only" onClick={() => setPanel(panel === 'outline' ? null : 'outline')} aria-label="Elementy">☰</button>
        <button className="mobile-only" onClick={() => setPanel(panel === 'props' ? null : 'props')} aria-label="Właściwości">ⓘ</button>
        <a className="legacy" href="../">Dotychczasowy portal</a>
      </header>
      <aside className={`left ${panel === 'outline' ? 'open' : ''}`}><Outline doc={doc} /></aside>
      <main className="views">
        {view !== '3d' && <section className="pane"><Plan2D doc={doc} /></section>}
        {view !== 'plan' && <section className="pane"><View3D doc={doc} /></section>}
      </main>
      <aside className={`right ${panel === 'props' ? 'open' : ''}`}>
        <button className="close mobile-only" onClick={() => setPanel(null)}>✕</button>
        <Properties doc={doc} />
      </aside>
    </div>);
}
