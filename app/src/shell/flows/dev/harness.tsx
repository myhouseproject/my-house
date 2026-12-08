// Dev / E2E harness for the workflow UI until the shell mounts it (agent F). Real local-first runtime (browser store),
// synthetic data only. Open with the Vite dev server: /src/shell/flows/dev/harness.html (not part of the build).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../sdk/ui/kit/tokens.css';
import '../../../sdk/ui/kit/kit.css';
import '../../css/base.css';
import '../../css/chrome.css';
import '../../css/pages.css';
import '../../css/editor.css';
import '../../css/phone.css';
import { Button, Menu, StatusPill, ToastProvider, useMediaQuery } from '../../../sdk/ui/kit';
import { ShellProvider, useShell } from '../../context';
import { TypeIcon } from '../../common';
import type { Runtime } from '../../../runtime';
import type { TypeRegistry } from '../../../sdk/plugin';
import { NewWorkspaceFlowDialog, WorkflowView, componentsOfTask, setComponentDrag, useTaskAssignItems, useWorkflows, type TaskSelection } from '..';

function Page() {
  const { snap, locale } = useShell();
  const [newWs, setNewWs] = useState(false);
  const [sel, setSel] = useState<TaskSelection | undefined>();
  const { wf } = useWorkflows();
  const assignItems = useTaskAssignItems();
  const live = Object.values(snap.current?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
  const rows = sel ? componentsOfTask(wf, sel.flow, sel.task, live) : live;
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1400, margin: '0 auto' }}>
      <header style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <h1 className="ds-h2" style={{ margin: 0, flex: 1 }} data-ws={snap.current?.workspace.id ?? ''}>{snap.current?.workspace.name ?? 'my-house'}</h1>
        <Button variant="primary" data-testid="new-ws" onClick={() => setNewWs(true)}>{locale === 'pl' ? 'Nowy obszar roboczy' : 'New workspace'}</Button>
      </header>
      {snap.current && <WorkflowView selected={sel} onSelect={setSel} onOpenComponent={() => undefined} />}
      {snap.current && (
        <ul className="ds-card" style={{ listStyle: 'none', margin: 0, padding: 8 }} aria-label="Składniki" data-testid="components">
          {rows.map(c => (
            <li key={c.component.id} draggable onDragStart={e => setComponentDrag(e, c.component.id)} data-component={c.component.id}
              style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 4px', borderBottom: '1px solid var(--line)' }}>
              <TypeIcon typeId={c.component.type.id} /><span style={{ flex: 1 }}>{c.component.name}</span>
              <span className="ds-hint">{c.component.connectors.length} ←</span>
              <StatusPill compact locale={locale} freshness={snap.statuses[c.component.id]?.freshness} />
              <Menu size="sm" label={`Więcej: ${c.component.name}`} items={assignItems(c.component.id).filter(i => !i.separator)} />
            </li>
          ))}
          {!rows.length && <li className="ds-hint">—</li>}
        </ul>
      )}
      <NewWorkspaceFlowDialog open={newWs} onClose={() => setNewWs(false)} />
    </div>
  );
}

function Boot() {
  const [app, setApp] = useState<{ runtime: Runtime; registry: TypeRegistry } | null>(null);
  const isPhone = useMediaQuery('(max-width: 767px)');
  useEffect(() => { void import('../../../boot').then(m => m.boot()).then(setApp); }, []);
  if (!app) return <p style={{ padding: 32 }}>…</p>;
  return <ToastProvider><ShellProvider runtime={app.runtime} registry={app.registry} isPhone={isPhone}><Page /></ShellProvider></ToastProvider>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><div className="ds-root"><Boot /></div></StrictMode>);
