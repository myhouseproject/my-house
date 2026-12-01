// Workspace page: header with tabs Składniki | Połączenia | Warianty | Zmiany | Członkowie | Ustawienia
// (+ Kosz), components list with filters, folders and ⋯ verbs, changes/history/bundle, recycle bin.
// No forced order anywhere – there is no stages strip (ux.md principle 2).
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { Folder, LoadedComponent, StageId } from '../../core/model';
import {
  Banner, Button, CATEGORIES, Dialog, EmptyState, FRESHNESS, FRESHNESS_ORDER, I, Icon, Input, Menu, Pill, SearchBox, Select, Skeleton, StatusPill, Table, Tabs,
  useToast, type Column,
} from '../../ds';
import { useShell } from '../context';
import { InputDots, TypeIcon, WsChip, folderNameError, folderPath, useVerbs } from '../common';
import { fmtRelative } from '../format';
import { R, type ListFilters, type Route, type WorkspaceTab } from '../router';
import { downloadBundle } from '../overlays';
import { statusReason } from '../statusReason';
// the connections canvas loads on demand (shell bundle budget, E38-F02-S01)
const ConnectionsCanvas = lazy(() => import('../canvas/Canvas').then(m => ({ default: m.ConnectionsCanvas })));
import { FlowStrip } from './FlowStrip';
import { WorkflowView, componentsOfTask, setComponentDrag, useTaskAssignItems, useWorkflows } from '../flows';
import { UpdateAllDialog } from '../updateAll';
import { ChangesPanel } from '../editor/ChangesPanel';
import { ext, unsavedOf } from '../rt';

export function WorkspacePage({ route }: { route: Extract<Route, { page: 'workspace' }> }) {
  const { t, snap, navigate, overlays, isPhone, runtime } = useShell();
  const ws = snap.current?.workspace;
  const summary = snap.workspaces.find(w => w.id === route.ws);
  // E36-F02-S05: the ONLY full-page error – the workspace cannot load. Says what happened, why, what to do; code in details.
  if (snap.error && !snap.loading && (!ws || ws.id !== route.ws)) {
    const exists = snap.workspaces.some(w => w.id === route.ws);
    const rx = ext(runtime);
    return (
      <div className="sh-page">
        <EmptyState icon={I.problems} title={exists ? t('err.wsLoad') : undefined} text={exists ? t('err.wsLoadWhat') : t('ws.notFound')}
          primary={exists && rx.openSaved ? <Button variant="primary" icon={I.history} onClick={() => void rx.openSaved!(route.ws)}>{t('err.openSaved')}</Button> : <Button variant="primary" onClick={() => navigate(R.home())}>{t('nav.home')}</Button>}
          secondary={exists ? <Button onClick={() => void runtime.openWorkspace(route.ws)}>{t('err.reload')}</Button> : undefined} />
        <details className="sh-errdetails"><summary>{t('err.details')}</summary><code>{snap.error}</code></details>
      </div>
    );
  }
  if (!ws || ws.id !== route.ws || snap.loading) return <div className="sh-page"><Skeleton rows={6} /></div>;
  const deleted = Object.values(snap.current!.components).filter(c => c.component.lifecycle.deleted).length;
  const tabs: { id: WorkspaceTab; label: string; icon: string; count?: number }[] = [
    { id: 'components', label: t('wsp.components'), icon: I.list },
    { id: 'connections', label: t('wsp.connections'), icon: I.connections },
    { id: 'variants', label: t('wsp.variants'), icon: I.variants },
    { id: 'changes', label: t('wsp.changes'), icon: I.history, count: unsavedOf(snap).length || undefined },
    { id: 'members', label: t('wsp.members'), icon: I.members },
    { id: 'settings', label: t('wsp.settings'), icon: I.settings },
    { id: 'recycle', label: t('wsp.recycle'), icon: I.trash, count: deleted },
  ];
  return (
    <div className={'sh-wspage' + (route.tab === 'connections' ? ' is-canvas' : '')}>
      <header className="sh-wshead">
        <div className="sh-wshead__row">
          <WsChip name={ws.name} index={snap.workspaces.findIndex(w => w.id === ws.id)} size={32} />
          <div className="ds-grow"><h1 className="ds-h2">{ws.name}</h1>{!isPhone && ws.description && <p className="sh-wshead__desc">{ws.description}</p>}</div>
          {summary && summary.attention > 0 && !isPhone && <Pill tone="warning" glyph="⚠">{t('ws.attention', { n: summary.attention })}</Pill>}
          {!isPhone && <Button icon={I.upload} onClick={() => overlays.openNew({ ws: ws.id, type: 'myhouse.documents' })}>{t('wsp.upload')}</Button>}
          <Button variant="primary" icon={I.create} aria-label={t('wsp.newComponent')} onClick={() => overlays.openNew({ ws: ws.id, folder: route.tab === 'components' ? route.filters.folder : undefined })}>{isPhone ? undefined : t('wsp.newComponent')}</Button>
        </div>
        <Tabs label={t('wsp.tabs')} value={route.tab} onChange={id => navigate(R.wsTab(ws.id, id as WorkspaceTab))} items={tabs} />
      </header>
      {route.tab === 'components' && <ComponentsList filters={route.filters} />}
      {route.tab === 'connections' && <Suspense fallback={<div className="sh-page"><Skeleton rows={5} height={60} /></div>}><ConnectionsCanvas focus={route.focus} canvas={route.canvas} mode={route.mode ?? (isPhone ? 'lineage' : 'wire')} /></Suspense>}
      {route.tab === 'variants' && <div className="sh-page"><EmptyState icon={I.variants} title={t('wsp.variants')} text={t('var.lead')} /></div>}
      {route.tab === 'changes' && <ChangesTab />}
      {route.tab === 'members' && <MembersTab />}
      {route.tab === 'settings' && <SettingsTab />}
      {route.tab === 'recycle' && <RecycleBin />}
    </div>
  );
}

// ---------- components list ----------
type Row = { kind: 'folder'; folder: Folder; count: number } | { kind: 'comp'; lc: LoadedComponent };

function ComponentsList({ filters }: { filters: ListFilters }) {
  const { t, snap, navigate, registry, L, locale, typeName, runtime, overlays, isPhone } = useShell();
  const verbs = useVerbs();
  const toast = useToast();
  const ws = snap.current!.workspace;
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [q, setQ] = useState(filters.q ?? '');
  useEffect(() => { setQ(filters.q ?? ''); }, [filters.q]);
  const setF = (patch: Partial<ListFilters>) => navigate(R.ws(ws.id, { ...filters, ...patch }), { replace: true });
  const live = Object.values(snap.current!.components).filter(c => !c.component.lifecycle.deleted);
  const flowSet = filters.flow ? new Set([filters.flow, ...live.filter(c => c.component.connectors.some(k => String(k.source.component) === filters.flow)).map(c => c.component.id),
    ...(snap.current!.components[filters.flow]?.component.connectors.map(k => String(k.source.component)) ?? [])]) : null;
  // H-01: workflow task filter (?task=flow:task) – the WorkflowView above the list selects it
  const wfa = useWorkflows();
  const taskSel = filters.task?.includes(':') ? { flow: filters.task.slice(0, filters.task.indexOf(':')), task: filters.task.slice(filters.task.indexOf(':') + 1) } : undefined;
  const taskSet = taskSel ? new Set(componentsOfTask(wfa.wf, taskSel.flow, taskSel.task, live).map(c => c.component.id)) : null;
  const assignItems = useTaskAssignItems();
  const filtering = !!(filters.q || filters.cat || filters.type || filters.status || filters.flow || filters.task);
  const [updateAll, setUpdateAll] = useState(false);
  useEffect(() => { const on = () => setUpdateAll(true); addEventListener('myhouse:update-all', on); return () => removeEventListener('myhouse:update-all', on); }, []);
  const statusMatch = (f: string | undefined) => !filters.status || f === filters.status || (filters.status === 'stale' && f === 'pinned-behind');
  const matches = live.filter(lc => {
    const m = registry.get(lc.component.type.id)?.manifest;
    return (!filters.q || lc.component.name.toLowerCase().includes(filters.q.toLowerCase()) || lc.component.id.includes(filters.q.toLowerCase()))
      && (!filters.cat || m?.category === filters.cat) && (!filters.type || lc.component.type.id === filters.type) && statusMatch(snap.statuses[lc.component.id]?.freshness) && (!taskSet || taskSet.has(lc.component.id))
      && (!flowSet || flowSet.has(lc.component.id));
  });
  const folder = filters.folder;
  const countIn = (fid: string): number => live.filter(c => c.component.folder === fid).length + ws.folders.filter(f => f.parent === fid).reduce((s, f) => s + countIn(f.id), 0);
  const rows: Row[] = filtering
    ? matches.map(lc => ({ kind: 'comp', lc }))
    : [
      ...ws.folders.filter(f => (f.parent ?? undefined) === folder).map<Row>(f => ({ kind: 'folder', folder: f, count: countIn(f.id) })),
      ...matches.filter(lc => (lc.component.folder ?? undefined) === folder).sort((a, b) => a.component.name.localeCompare(b.component.name, locale)).map<Row>(lc => ({ kind: 'comp', lc })),
    ];
  const connections = live.reduce((s, c) => s + c.component.connectors.length, 0);
  const stale = Object.values(snap.statuses).filter(s => s.freshness === 'stale' || s.freshness === 'pinned-behind').length;

  const cols: Column<Row>[] = [
    { key: 'icon', header: '', width: 44, render: r => r.kind === 'folder' ? <span className="sh-ticon"><Icon d={I.folder} size={18} /></span> : <TypeIcon typeId={r.lc.component.type.id} /> },
    { key: 'name', header: t('c.name'), render: r => r.kind === 'folder' ? <span className="sh-strong">{r.folder.name} <span className="ds-muted">({r.count})</span></span>
      : <span className="sh-namecell" draggable onDragStart={e => setComponentDrag(e, r.lc.component.id)}><a className="sh-strong sh-rowlink" href={`#/w/${encodeURIComponent(ws.id)}/c/${encodeURIComponent(r.lc.component.id)}`} onClick={e => e.stopPropagation()}>{r.lc.component.name}</a>
        {filtering && r.lc.component.folder && <span className="ds-muted sh-small">{folderPath(ws.folders, r.lc.component.folder)}</span>}</span> },
    { key: 'type', header: t('c.type'), render: r => r.kind === 'comp' ? <span className="sh-dim">{typeName(r.lc.component.type.id)}</span> : null },
    { key: 'inputs', header: t('c.inputs'), render: r => r.kind === 'comp' ? <InputDots lc={r.lc} /> : null },
    { key: 'status', header: t('c.status'), render: r => {
      if (r.kind !== 'comp') return null;
      const st = snap.statuses[r.lc.component.id], f = st?.freshness;
      const why = f && f !== 'fresh' ? statusReason(r.lc.component.id, snap.problems, snap.current, st, locale) : undefined;
      if (!why || !f) return <StatusPill locale={locale} freshness={f} />;
      // the chip names the reason (tooltip + accessible name) and opens the problems of the component that has them
      const label = `${FRESHNESS[f].label[locale]}: ${why.message}`;
      return <button type="button" className="sh-statusbtn" title={label} aria-label={label} data-status-reason={why.component}
        onClick={e => { e.stopPropagation(); if (overlays.openProblemsFor) overlays.openProblemsFor(why.component); else overlays.setProblems(true); }}>
        <StatusPill locale={locale} freshness={f} /></button>;
    } },
    { key: 'mod', header: t('c.modified'), render: r => r.kind === 'comp' ? <span className="ds-num sh-dim">{fmtRelative(r.lc.component.lifecycle.modified.at, locale)}</span> : null },
    { key: 'more', header: <span className="ds-sr">{t('c.more')}</span>, width: 48, render: r => r.kind === 'comp' ? <Menu size="sm" label={`${t('c.more')}: ${r.lc.component.name}`} items={[...verbs.items(r.lc), ...assignItems(r.lc.component.id)]} />
      : <Menu size="sm" label={`${t('c.more')}: ${r.folder.name}`} items={[{ id: 'del', label: t('wsp.deleteFolder'), icon: I.trash, danger: true, onSelect: () => {
        if (r.count > 0 || ws.folders.some(f => f.parent === r.folder.id)) { toast({ text: t('wsp.folderNotEmpty'), tone: 'danger' }); return; }
        runtime.updateWorkspace(ws.id, { folders: ws.folders.filter(f => f.id !== r.folder.id) });
      } }]} /> },
  ];
  const shownCols = isPhone ? cols.filter(c => ['icon', 'name', 'status', 'more'].includes(c.key)) : cols;
  const crumbs: Folder[] = []; { let f = ws.folders.find(x => x.id === folder); let g = 0; while (f && g++ < 12) { crumbs.unshift(f); f = ws.folders.find(x => x.id === f!.parent); } }
  const siblingNames = ws.folders.filter(f => (f.parent ?? undefined) === folder).map(f => f.name);
  const addFolder = () => {
    if (newFolder === null || folderNameError(newFolder, siblingNames)) return;
    const base = newFolder.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'folder';
    let id = base, i = 2; while (ws.folders.some(f => f.id === id)) id = `${base}-${i++}`;
    runtime.updateWorkspace(ws.id, { folders: [...ws.folders, { id, name: newFolder.trim(), parent: folder }] });
    setNewFolder(null);
  };

  // an empty workspace with a workflow shows the workflow (its tasks are the way to start); without one, the empty state
  if (!live.length && !ws.folders.length && !wfa.wf.flows.length) {
    return <div className="sh-page"><EmptyState icon={I.workspaces} text={t('wsp.empty')} primary={<Button variant="primary" icon={I.create} onClick={() => overlays.openNew({ ws: ws.id })}>{t('wsp.newComponent')}</Button>}
      secondary={<Button onClick={() => navigate(R.create(ws.id))}>{t('nav.create')}</Button>} /></div>;
  }
  return (
    <div className="sh-page sh-page--wide">
      <WorkflowView selected={taskSel} onSelect={sel => setF({ task: sel ? `${sel.flow}:${sel.task}` : undefined })} onOpenComponent={id => navigate(R.component(ws.id, id))} />
      {!isPhone && <FlowStrip selected={filters.flow} onSelect={id => setF({ flow: id })} />}
      {filters.flow && <p className="ds-hint sh-flowfilter">{t('wsp.flowFilter', { name: snap.current!.components[filters.flow]?.component.name ?? filters.flow })} <button type="button" className="sh-link" onClick={() => setF({ flow: undefined })}>{t('wsp.flowClear')}</button></p>}
      <div className="sh-filters">
        <div style={{ width: 240 }}><SearchBox label={t('c.filter')} placeholder={t('c.filter')} value={q} onChange={v => { setQ(v); setF({ q: v || undefined }); }} /></div>
        <Select label={t('c.category')} hideLabel value={filters.cat ?? ''} onChange={v => setF({ cat: v || undefined })} placeholder={t('c.allCategories')} options={CATEGORIES.filter(c => registry.list().some(p => p.manifest.category === c.id)).map(c => ({ value: c.id, label: c.label[locale] }))} />
        <Select label={t('c.type')} hideLabel value={filters.type ?? ''} onChange={v => setF({ type: v || undefined })} placeholder={t('c.allTypes')} options={registry.list().map(p => ({ value: p.manifest.id, label: L(p.manifest.name) }))} />
        <Select label={t('c.status')} hideLabel value={filters.status ?? ''} onChange={v => setF({ status: v || undefined })} placeholder={t('c.allStatuses')} options={FRESHNESS_ORDER.map(f => ({ value: f, label: `${FRESHNESS[f].glyph} ${FRESHNESS[f].label[locale]}` }))} />
        {filtering && <Button variant="ghost" size="sm" onClick={() => { setQ(''); navigate(R.ws(ws.id, { folder }), { replace: true }); }}>{t('c.clearFilters')}</Button>}
        <span className="ds-grow" />
        <Button size="sm" icon={I.folder} onClick={() => setNewFolder('')}>{t('wsp.newFolder')}</Button>
      </div>
      {!filtering && folder && (
        <nav className="sh-folderpath" aria-label={t('c.folder')}>
          <a href={`#/w/${encodeURIComponent(ws.id)}`}>{ws.name}</a>
          {crumbs.map(f => <span key={f.id}><span aria-hidden="true"> › </span>{f.id === folder ? <strong aria-current="page">{f.name}</strong> : <a href={`#/w/${encodeURIComponent(ws.id)}?folder=${encodeURIComponent(f.id)}`}>{f.name}</a>}</span>)}
          <Button size="sm" variant="ghost" icon={I.chevronLeft} onClick={() => setF({ folder: crumbs[crumbs.length - 2]?.id })}>{t('wsp.up')}</Button>
        </nav>
      )}
      <div className="ds-card sh-tablecard">
        <Table<Row> label={t('wsp.components')} columns={shownCols} rows={rows} rowKey={r => r.kind === 'folder' ? 'f:' + r.folder.id : r.lc.component.id}
          rowLabel={r => r.kind === 'folder' ? r.folder.name : r.lc.component.name}
          onRowClick={r => r.kind === 'folder' ? setF({ folder: r.folder.id }) : navigate(R.component(ws.id, r.lc.component.id))}
          empty={<EmptyState compact text={t('wsp.noMatch')} />} />
      </div>
      <div className="sh-listfoot">
        <span className="ds-num">{t('wsp.footer', { c: live.length, k: connections, u: stale })}</span>
        {stale > 0 && <Button size="sm" variant="ghost" onClick={() => setF({ status: 'stale' })}>⚠ {FRESHNESS.stale.label[locale]}</Button>}
        <span className="ds-grow" />
        <Button size="sm" icon={I.refresh} disabled={!stale} onClick={() => setUpdateAll(true)}>{t('wsp.updateAll')}</Button>
      </div>
      <UpdateAllDialog open={updateAll} onClose={() => setUpdateAll(false)} />
      <Dialog open={newFolder !== null} onClose={() => setNewFolder(null)} title={t('wsp.newFolder')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setNewFolder(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={newFolder === null || folderNameError(newFolder, siblingNames)} onClick={addFolder}>{t('c.create')}</Button></>}>
        <form onSubmit={e => { e.preventDefault(); addFolder(); }}>
          <Input label={t('wsp.folderName')} value={newFolder ?? ''} data-autofocus onChange={e => setNewFolder(e.target.value)}
            error={newFolder && folderNameError(newFolder, siblingNames) ? t('wsp.folderInvalid') : undefined} />
        </form>
      </Dialog>
    </div>
  );
}

// ---------- changes ----------
function ChangesTab() {
  const { t, snap, runtime, overlays } = useShell();
  const [hist, setHist] = useState<{ id: string; message: string; at: string }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const rx = ext(runtime);
  const toast = useToast();
  const versionsKey = snap.dirty ? 'd' : 'c';
  useEffect(() => { let on = true; void runtime.history(50).then(h => { if (on) setHist(h); }); return () => { on = false; }; }, [versionsKey, snap.current?.workspace.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="sh-page">
      <section className="ds-card sh-section">
        <div className="sh-section__head"><h2 className="ds-h3 ds-grow">{t('wsp.changes')}</h2>
          <Button icon={I.star} onClick={() => overlays.setSave(true)}>{t('ver.name')}</Button></div>
        <p className="ds-hint" style={{ margin: 0 }}>{t('ver.lead')}</p>
        {snap.redo.length > 0 && <p className="ds-hint">{t('chg.redoable')}: {snap.redo.length}</p>}
      </section>
      <section className="ds-card sh-section">
        {hist === null ? <Skeleton rows={2} /> : <ChangesPanel />}
      </section>
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('chg.bundle')}</h2>
        <p className="ds-hint" style={{ margin: 0 }}>{t('chg.bundleLead')}</p>
        <div className="ds-row">
          <Button icon={I.download} onClick={() => void downloadBundle(runtime).then(() => toast({ text: t('wsp.exported') }))}>{t('wsp.export')}</Button>
          <Button icon={I.upload} onClick={() => fileRef.current?.click()}>{t('wsp.import')}</Button>
          {rx.exportWorkspaceZip && <Button icon={I.download} onClick={() => void rx.exportWorkspaceZip!().then(b => { saveBlob(b, `${snap.current!.workspace.id}.zip`); toast({ text: t('wsp.zipDone') }); }, e => toast({ text: (e as Error).message, tone: 'danger' }))}>{t('wsp.exportZip')}</Button>}
          {rx.importWorkspaceZip && <Button icon={I.upload} onClick={() => zipRef.current?.click()}>{t('wsp.importZip')}</Button>}
          <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            try { const id = await rx.importWorkspaceZip!(f); toast({ text: t('wsp.imported', { list: id }), tone: 'success' }); }
            catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
          }} />
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            try { const r = await runtime.importBundle(f); toast({ text: t('wsp.imported', { list: r.workspaces.join(', ') }), tone: 'success' }); }
            catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
          }} />
        </div>
      </section>
    </div>
  );
}

function MembersTab() {
  const { t, snap } = useShell();
  const roles = snap.current!.workspace.roles;
  return (
    <div className="sh-page">
      <Banner tone="accent" glyph="i">{t('mem.lead')}</Banner>
      <div className="ds-card sh-tablecard">
        <Table label={t('wsp.members')} rows={roles} rowKey={r => r.user} columns={[
          { key: 'u', header: t('c.name'), render: r => <span className="sh-strong">{r.user}</span> },
          { key: 'r', header: t('wsp.members'), render: r => <Pill tone="accent">{t(`mem.role.${r.role}` as 'mem.role.owner')}</Pill> },
        ]} />
      </div>
    </div>
  );
}

function SettingsTab() {
  const { t, snap, runtime, navigate } = useShell();
  const ws = snap.current!.workspace;
  const [name, setName] = useState(ws.name);
  const [desc, setDesc] = useState(ws.description ?? '');
  const [confirm, setConfirm] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => { setName(ws.name); setDesc(ws.description ?? ''); }, [ws.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const stages: StageId[] = ['concept', 'permit', 'construction', 'as_built'];
  return (
    <div className="sh-page">
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('wsp.general')}</h2>
        <form className="sh-form" onSubmit={e => { e.preventDefault(); runtime.updateWorkspace(ws.id, { name: name.trim() || ws.name, description: desc }); toast({ text: t('v.renamed') }); }}>
          <Input label={t('ws.name')} value={name} onChange={e => setName(e.target.value)} />
          <Input label={t('ws.description')} value={desc} onChange={e => setDesc(e.target.value)} />
          <Select label={t('wsp.stage')} value={ws.stage} onChange={v => runtime.updateWorkspace(ws.id, { stage: v as StageId })} options={stages.map(s => ({ value: s, label: t(`stage.${s}` as 'stage.concept') }))} />
          <Input label={t('wsp.impactThreshold')} hint={t('wsp.impactThresholdHint')} type="number" min={0} step={50} defaultValue={String(ws.settings.impactThresholdPLN ?? 500)}
            onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v !== Number(ws.settings.impactThresholdPLN ?? 500)) runtime.dispatch({ type: 'core.updateWorkspace', target: `${ws.id}/`, payload: { patch: { settings: { ...ws.settings, impactThresholdPLN: v } } } }); }} />
          <div><Button type="submit" variant="primary">{t('c.save')}</Button></div>
        </form>
      </section>
      <section className="ds-card sh-section">
        <h2 className="ds-h3">{t('wsp.folders')}</h2>
        {!ws.folders.length ? <p className="ds-hint">—</p> : <ul className="sh-plainlist">{ws.folders.map(f => <li key={f.id}><Icon d={I.folder} size={16} /> {folderPath(ws.folders, f.id)}</li>)}</ul>}
      </section>
      <section className="ds-card sh-section sh-danger">
        <h2 className="ds-h3">{t('wsp.danger')}</h2>
        <div><Button variant="danger" icon={I.trash} onClick={() => setConfirm('')}>{t('wsp.delete')}</Button></div>
      </section>
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} title={t('wsp.delete')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setConfirm(null)}>{t('c.cancel')}</Button><Button variant="danger" disabled={confirm !== ws.name} onClick={async () => { setConfirm(null); await runtime.deleteWorkspace(ws.id); navigate(R.home()); }}>{t('c.delete')}</Button></>}>
        <p style={{ margin: 0 }}>{t('wsp.deleteConfirm', { name: ws.name })}</p>
        <Input label={t('ws.name')} hideLabel value={confirm ?? ''} onChange={e => setConfirm(e.target.value)} data-autofocus />
      </Dialog>
    </div>
  );
}

function RecycleBin() {
  const { t, snap, runtime, locale, typeName } = useShell();
  const [purge, setPurge] = useState<{ id: string; name: string; typed: string } | null>(null);
  const toast = useToast();
  const items = Object.values(snap.current!.components).filter(c => c.component.lifecycle.deleted);
  const days = (iso: string) => Math.max(0, 30 - Math.floor((Date.now() - Date.parse(iso)) / 86400000));
  return (
    <div className="sh-page">
      <p className="sh-lead" style={{ margin: 0 }}>{t('bin.lead')}</p>
      <div className="ds-card sh-tablecard">
        <Table<LoadedComponent> label={t('wsp.recycle')} rows={items} rowKey={r => r.component.id} empty={<EmptyState compact icon={I.trash} text={t('bin.empty')} />} columns={[
          { key: 'i', header: '', width: 44, render: r => <TypeIcon typeId={r.component.type.id} /> },
          { key: 'n', header: t('c.name'), render: r => <span className="sh-strong">{r.component.name}</span> },
          { key: 't', header: t('c.type'), render: r => <span className="sh-dim">{typeName(r.component.type.id)}</span> },
          { key: 'd', header: t('bin.deleted'), render: r => <span className="ds-num sh-dim">{fmtRelative(r.component.lifecycle.deleted!.at, locale)} · {t('bin.daysLeft', { n: days(r.component.lifecycle.deleted!.at) })}</span> },
          { key: 'a', header: <span className="ds-sr">{t('c.more')}</span>, align: 'right', render: r => <span className="ds-row" style={{ justifyContent: 'flex-end' }}>
            <Button size="sm" icon={I.restore} onClick={() => { runtime.restoreComponent(r.component.id); toast({ text: t('bin.restored', { name: r.component.name }), action: { label: t('c.undo'), onClick: () => runtime.undo() } }); }}>{t('bin.restore')}</Button>
            <Button size="sm" variant="danger" onClick={() => setPurge({ id: r.component.id, name: r.component.name, typed: '' })}>{t('bin.purge')}</Button></span> },
        ]} />
      </div>
      <Dialog open={!!purge} onClose={() => setPurge(null)} title={t('bin.purgeTitle')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setPurge(null)}>{t('c.cancel')}</Button><Button variant="danger" disabled={purge?.typed !== purge?.name} onClick={() => { runtime.purgeComponent(purge!.id); toast({ text: t('bin.purged', { name: purge!.name }) }); setPurge(null); }}>{t('bin.purge').replace('…', '')}</Button></>}>
        {purge && <><p style={{ margin: 0 }}>{t('bin.purgeBody', { name: purge.name })}</p>
          <Input label={t('c.name')} hideLabel value={purge.typed} placeholder={purge.name} onChange={e => setPurge({ ...purge, typed: e.target.value })} data-autofocus /></>}
      </Dialog>
    </div>
  );
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
