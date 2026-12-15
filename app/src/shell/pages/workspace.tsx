// Project page (Project.dc.html, spec §3.3): header (name, kind, changed; Export, New part, more), facts row (Stage,
// Net area, Rooms, Estimated cost, To fix), stage strip, Next step, and the tabs Parts (n) · Dependencies · Variants ·
// History. Parts are grouped Building / Surroundings / Numbers and documents (sources under a collapsed "Files and
// measurements"). Stages are guidance: a stage chip filters the Parts table and never disables a part. People and
// project settings open from the header menu (Share / Settings in the shell); the recycle bin lives under History.
// Custom workflows are kept (stored instances untouched) and reachable through Ctrl K only (#/w/{ws}/workflows).
import { bindUndo } from '../undoBind';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { LoadedComponent, StageId } from '../../core/model';
import { Banner, Button, Dialog, EmptyState, I, Icon, Input, Menu, Pill, Select, Skeleton, Table, cx, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { TypeIcon, folderPath, useVerbs } from '../common';
import { fmtRelative } from '../format';
import { R, type Route } from '../router';
import { downloadBundle, shellActions } from '../overlays';
import { ChangesPanel } from '../editor/ChangesPanel';
import { useBundleImport } from '../share/ImportChoice';
import { notify } from '../notify/notify';
import { ext } from '../rt';
import { PART_GROUPS, isSourcePart, partGroup } from '../parts';
import { railMembers } from '../chrome';
import { FactValue, NewPartMenu, NextStepBanner, PartStatePill, StageStrip, ToFixValue, lastChanged, useFactFormat, useKindLabel, useNextStepView, useProjectSummary, type ProjectSummary } from './project';
import type { StringKey } from '../i18n';

const DependenciesTab = lazy(() => import('./Dependencies').then(m => ({ default: m.DependenciesTab })));
const WorkflowView = lazy(() => import('../flows').then(m => ({ default: m.WorkflowView })));

const StagesTab = lazy(() => import('../stages/StagesPage').then(m => ({ default: m.StagesTab })));

type ProjectTab = 'components' | 'deps' | 'stages' | 'variants' | 'history';

export function WorkspacePage({ route }: { route: Extract<Route, { page: 'workspace' }> }) {
  const { t, snap, navigate, runtime } = useShell();
  const ws = snap.current?.workspace;
  const summary = useProjectSummary();
  // the only full-page error: the project cannot load. What happened, why, what to do; the code sits in Details.
  if (snap.error && !snap.loading && (!ws || ws.id !== route.ws)) {
    const exists = snap.workspaces.some(w => w.id === route.ws);
    const rx = ext(runtime);
    return (
      <div className="sh-page pj-page">
        <EmptyState icon={I.problems} title={exists ? t('err.wsLoad') : undefined} text={exists ? t('err.wsLoadWhat') : t('proj.notFound')}
          primary={exists && rx.openSaved ? <Button variant="primary" icon={I.history} onClick={() => void rx.openSaved!(route.ws)}>{t('err.openSaved')}</Button> : <Button variant="primary" onClick={() => navigate(R.home())}>{t('nav.home')}</Button>}
          secondary={exists ? <Button onClick={() => void runtime.openWorkspace(route.ws)}>{t('err.reload')}</Button> : undefined} />
        <details className="sh-errdetails"><summary>{t('err.details')}</summary><code>{snap.error}</code></details>
      </div>
    );
  }
  if (!ws || ws.id !== route.ws || snap.loading || !summary) return <div className="sh-page pj-page"><Skeleton rows={6} /></div>;
  const tab: ProjectTab | 'members' | 'settings' | 'workflows' = route.tab === 'components' || route.tab === 'deps' || route.tab === 'stages' || route.tab === 'variants' || route.tab === 'history' ? route.tab
    : route.tab === 'members' || route.tab === 'settings' || route.tab === 'workflows' ? route.tab : 'components';
  const tabbed = tab === 'components' || tab === 'deps' || tab === 'stages' || tab === 'variants' || tab === 'history';
  return (
    <div className="sh-page pj-page">
      <ProjectHeader summary={summary} />
      {tab === 'components' && <ProjectOverview summary={summary} />}
      {tabbed ? <ProjectTabs summary={summary} tab={tab} /> : <a className="pj-back" href={`#/w/${encodeURIComponent(ws.id)}`}><Icon d={I.chevronLeft} size={16} /> {t('proj.back')}</a>}
      {tab === 'components' && <PartsTab summary={summary} />}
      {tab === 'deps' && route.tab === 'deps' && <Suspense fallback={<Skeleton rows={5} height={60} />}><DependenciesTab summary={summary} view={route.view} sel={route.sel} mode={route.mode} canvas={route.canvas} /></Suspense>}
      {tab === 'stages' && <Suspense fallback={<Skeleton rows={5} height={60} />}><StagesTab summary={summary} /></Suspense>}
      {tab === 'variants' && <EmptyState icon={I.variants} title={t('proj.tab.variants')} text={t('var.lead2')} />}
      {tab === 'history' && <HistoryTab />}
      {tab === 'members' && <MembersTab />}
      {tab === 'settings' && <SettingsTab />}
      {tab === 'workflows' && <CustomWorkflows />}
    </div>
  );
}

function ProjectHeader({ summary }: { summary: ProjectSummary }) {
  const { t, locale, navigate, runtime } = useShell();
  const ws = summary.state.workspace;
  const when = lastChanged(summary.live);
  const kind = ws.kind === 'library' ? t('proj.kind.library') : !summary.live.length ? t('proj.kind.empty') : t(`proj.kind.${summary.starting}` as StringKey);
  return (
    <header className="pj-head">
      <div className="ds-grow pj-head__title">
        <h1 className="pj-h1">{ws.name}</h1>
        <p className="pj-sub">{when ? t('proj.changed', { kind, when: fmtRelative(when, locale) }) : kind}</p>
      </div>
      <div className="pj-head__actions">
        <Button icon={I.download} data-testid="proj-export" onClick={() => void downloadBundle(runtime).then(() => notify({ kind: 'result', text: t('proj.exported') }))}>{t('proj.export')}</Button>
        <NewPartMenu ws={ws.id} />
        <Menu label={t('proj.more')} items={[
          { id: 'proj-settings', label: t('proj.settings'), icon: I.settings, onSelect: () => navigate(R.wsTab(ws.id, 'settings')) },
          // people and roles: the top bar's Share dialog (S1b); the old members view is the fallback without it
          { id: 'proj-people', label: t('proj.people'), icon: I.members, onSelect: () => { if (shellActions.share) shellActions.share(); else navigate(R.wsTab(ws.id, 'members')); } },
        ]} />
      </div>
    </header>
  );
}

function ProjectOverview({ summary }: { summary: ProjectSummary }) {
  const { t } = useShell();
  const f = useFactFormat();
  const view = useNextStepView(summary);
  const facts = summary.facts;
  return <>
    <dl className="pj-facts" aria-label={t('fact.facts')}>
      <div><dt>{t('fact.stage')}</dt><dd>{t(`designStage.${summary.state.workspace.stage}` as StringKey)}</dd></div>
      <div><dt>{t('fact.netArea')}</dt><dd data-testid="fact-area"><FactValue value={f.area(facts)} hint={f.hint(facts.missing.netArea)} /></dd></div>
      <div><dt>{t('fact.rooms')}</dt><dd data-testid="fact-rooms"><FactValue value={f.rooms(facts)} hint={f.hint(facts.missing.rooms)} /></dd></div>
      <div><dt>{t('fact.cost')}</dt><dd data-testid="fact-cost"><FactValue value={f.cost(facts)} hint={f.hint(facts.missing.cost)} /></dd></div>
      <div><dt>{t('fact.toFix')}</dt><dd><ToFixValue n={facts.toFix} /></dd></div>
    </dl>
    <section className="pj-stagebox" aria-label={t('stages.label')}>
      <StageStripRouted summary={summary} />
      {view && <NextStepBanner view={view} />}
    </section>
  </>;
}

// the stage filter is page state shared by the strip and the Parts table (a tiny event bus keeps both in sync)
let stageFilter: string | undefined;
const stageSubs = new Set<(v: string | undefined) => void>();
function useStageFilter(): [string | undefined, (v: string | undefined) => void] {
  const [v, setV] = useState(stageFilter);
  useEffect(() => { stageSubs.add(setV); return () => { stageSubs.delete(setV); }; }, []);
  return [v, (nv: string | undefined) => { stageFilter = nv; stageSubs.forEach(f => f(nv)); }];
}
function StageStripRouted({ summary }: { summary: ProjectSummary }) {
  const [filter, setFilter] = useStageFilter();
  useEffect(() => () => { stageFilter = undefined; }, [summary.state.workspace.id]);
  return <StageStrip summary={summary} filter={filter} onFilter={setFilter} />;
}

function ProjectTabs({ summary, tab }: { summary: ProjectSummary; tab: ProjectTab }) {
  const { t } = useShell();
  const ws = summary.state.workspace.id;
  const items: { id: ProjectTab; label: string; href: string }[] = [
    { id: 'components', label: t('proj.tab.parts', { n: summary.live.length - new Set([...railMembers(summary.state as never).values()].flat()).size }), href: `#/w/${encodeURIComponent(ws)}` },
    { id: 'deps', label: t('proj.tab.deps'), href: `#/w/${encodeURIComponent(ws)}/deps` },
    { id: 'stages', label: t('proj.tab.stages'), href: `#/w/${encodeURIComponent(ws)}/stages` },
    { id: 'variants', label: t('proj.tab.variants'), href: `#/w/${encodeURIComponent(ws)}/variants` },
    { id: 'history', label: t('proj.tab.history'), href: `#/w/${encodeURIComponent(ws)}/history` },
  ];
  return (
    <nav className="pj-tabs" aria-label={t('proj.tabs')}>
      {items.map(i => <a key={i.id} href={i.href} data-testid={`proj-tab-${i.id}`} aria-current={tab === i.id ? 'page' : undefined} className={cx('pj-tab', tab === i.id && 'is-on')}>{i.label}</a>)}
    </nav>
  );
}

// ---------- Parts ----------
/** "Bathroom · Tiles" under "Bathroom" reads "Tiles". */
const layerName = (name: string, owner: string) => (name.startsWith(`${owner} · `) ? name.slice(owner.length + 3) : name);

function PartsTab({ summary }: { summary: ProjectSummary }) {
  const { t, locale, overlays } = useShell();
  const verbs = useVerbs();
  const kind = useKindLabel();
  const [filter, setFilter] = useStageFilter();
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const ws = summary.state.workspace;
  const stage = filter ? summary.stages.find(s => s.stage.id === filter) : undefined;
  // one room = one item: layers of a room item (its walls, 3D view, tiles, fixtures…) are listed under it, not as rows
  const layers = railMembers(summary.state as never), layerIds = new Set([...layers.values()].flat());
  const inStage = summary.live.filter(lc => !stage || stage.stage.types.includes(lc.component.type.id));
  // a layer whose room item is filtered out (stage filter) stays a row of its own, so nothing goes missing
  const ownerShown = (id: string) => [...layers.entries()].some(([o, ms]) => ms.includes(id) && inStage.some(x => x.component.id === o));
  const shown = inStage.filter(lc => !layerIds.has(lc.component.id) || !ownerShown(lc.component.id));
  if (!summary.live.length) {
    return <EmptyState icon={I.workspaces} text={t('proj.empty')} primary={<Button variant="primary" icon={I.create} onClick={() => overlays.openNew({ ws: ws.id })}>{t('newpart.button')}</Button>} />;
  }
  // Building / Surroundings / Numbers and documents (shell/parts.ts); files and measurements under a collapsed row
  const byName = (a: LoadedComponent, b: LoadedComponent) => a.component.name.localeCompare(b.component.name, locale);
  const groups: { g: string; rows: LoadedComponent[] }[] = [
    ...PART_GROUPS.map(g => ({ g, rows: shown.filter(lc => !isSourcePart(lc.component.type.id) && partGroup(lc.component.type.id) === g).sort(byName) })),
    { g: 'sources', rows: shown.filter(lc => isSourcePart(lc.component.type.id)).sort(byName) },
  ].filter(x => x.rows.length);
  const openSources = sourcesOpen || !!stage;   // a stage filter shows its sources too
  const row = (lc: LoadedComponent) => {
    const c = lc.component;
    return (
      <tr key={c.id}>
        <th scope="row"><a className="pj-partlink" href={`#/w/${encodeURIComponent(ws.id)}/c/${encodeURIComponent(c.id)}`}><TypeIcon typeId={c.type.id} size={18} /><span>{c.name}{c.folder && <span className="pj-folder"> · {folderPath(ws.folders, c.folder)}</span>}</span></a>
          {!!layers.get(c.id)?.length && <div className="pj-layers sh-dim" data-testid={`layers-${c.id}`}>{t('parts.layers')}{' '}
            {layers.get(c.id)!.map((m, i) => { const mc = summary.state.components[m]?.component; return mc ? <span key={m}>{i ? ', ' : ''}<a href={`#/w/${encodeURIComponent(ws.id)}/c/${encodeURIComponent(m)}`}>{layerName(mc.name, c.name)}</a></span> : null; })}</div>}</th>
        <td className="pj-dim pj-col-kind">{kind(c.type.id)}</td>
        <td><PartStatePill state={summary.partStates[c.id]} /></td>
        <td className="pj-dim ds-num pj-col-changed">{fmtRelative(c.lifecycle.modified?.at, locale)}</td>
        <td className="pj-actions"><Menu size="sm" label={t('parts.more', { name: c.name })} items={verbs.items(lc)} /></td>
      </tr>
    );
  };
  return (
    <section aria-labelledby="h-parts" className="pj-parts">
      <h2 id="h-parts" className="ds-sr">{t('parts.caption', { name: ws.name })}</h2>
      {/* the live region is always present; only its text changes (a region inserted with its text is not announced) */}
      <p className="pj-filter" role="status">{stage ? t('stages.filter', { n: stage.index + 1, name: t(`stage.${summary.starting}.${stage.stage.id}` as StringKey) }) : ''}</p>
      {stage && <p className="pj-filter"><button type="button" className="sh-link" onClick={() => setFilter(undefined)}>{t('stages.filterClear')}</button></p>}
      <div className="pj-tablewrap">
        <table className="pj-table" data-testid="parts-table">
          <caption className="ds-sr">{t('parts.caption', { name: ws.name })}</caption>
          <thead><tr><th scope="col">{t('parts.name')}</th><th scope="col" className="pj-col-kind">{t('parts.kind')}</th><th scope="col">{t('parts.state')}</th><th scope="col" className="pj-col-changed">{t('parts.changed')}</th><th scope="col"><span className="ds-sr">{t('parts.actions')}</span></th></tr></thead>
          {groups.map(({ g, rows }) => (
            <tbody key={g}>
              <tr className="pj-grouprow"><th colSpan={5} scope="colgroup">
                {g === 'sources'
                  ? <button type="button" className="pj-disclosure" aria-expanded={openSources} onClick={() => setSourcesOpen(o => !o)}><Icon d={openSources ? I.chevronDown : I.chevronRight} size={14} /> {t('parts.group.sources', { n: rows.length })}</button>
                  : t(`parts.group.${g}` as StringKey)}
              </th></tr>
              {(g !== 'sources' || openSources) && rows.map(row)}
            </tbody>
          ))}
          {!groups.length && <tbody><tr><td colSpan={5} className="pj-dim">{t('parts.noneInStage')}</td></tr></tbody>}
        </table>
      </div>
      <p className="pj-foot">{t('parts.foot')} <a href={`#/w/${encodeURIComponent(ws.id)}/deps`}>{t('parts.seeDeps')}</a></p>
    </section>
  );
}

function HistoryTab() {
  const { t } = useShell();
  return <div className="pj-stack">
    <ChangesTab />
    <h2 className="pj-h2">{t('hist.bin')}</h2>
    <RecycleBin />
  </div>;
}

function CustomWorkflows() {
  const { t, snap, navigate } = useShell();
  const ws = snap.current!.workspace.id;
  return (
    <section className="pj-stack" aria-labelledby="h-wf">
      <h2 id="h-wf" className="pj-h2">{t('wf.title')}</h2>
      <p className="pj-lead">{t('wf.lead')}</p>
      <Suspense fallback={<Skeleton rows={3} />}><WorkflowView onOpenComponent={id => navigate(R.component(ws, id))} /></Suspense>
    </section>
  );
}


// ---------- changes ----------
function ChangesTab() {
  const { t, snap, runtime, overlays, navigate } = useShell();
  const [hist, setHist] = useState<{ id: string; message: string; at: string }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bundleImport = useBundleImport(ws => toast({ text: t('wsp.imported', { list: ws.join(', ') }), tone: 'success' }), err => toast({ text: (err as Error).message, tone: 'danger' }));
  const zipRef = useRef<HTMLInputElement>(null);
  const rx = ext(runtime);
  const toast = useToast();
  const versionsKey = snap.dirty ? 'd' : 'c';
  useEffect(() => { let on = true; void runtime.history(50).then(h => { if (on) setHist(h); }); return () => { on = false; }; }, [versionsKey, snap.current?.workspace.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pj-stack">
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
        {/* #937: this section exports the open workspace only; the full backup lives in Settings › Data */}
        <h2 className="ds-h3" data-testid="chg-bundle-h">{t('chg.bundle')}</h2>
        <p className="ds-hint" style={{ margin: 0 }}>{t('chg.bundleLead')}</p>
        <p className="ds-hint" style={{ margin: 0 }} data-testid="chg-backup-all">{t('chg.backupAll')} <Button size="sm" variant="ghost" onClick={() => navigate(R.settings())}>{t('chg.backupAllGo')}</Button></p>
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
            await bundleImport.start(f);
          }} />
          {bundleImport.dialog}
        </div>
      </section>
    </div>
  );
}

function MembersTab() {
  const { t, snap } = useShell();
  const roles = snap.current!.workspace.roles;
  return (
    <div className="pj-stack">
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
    <div className="pj-stack">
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
    <div className="pj-stack">
      <p className="sh-lead" style={{ margin: 0 }}>{t('bin.lead')}</p>
      <div className="ds-card sh-tablecard">
        <Table<LoadedComponent> label={t('wsp.recycle')} rows={items} rowKey={r => r.component.id} empty={<EmptyState compact icon={I.trash} text={t('bin.empty')} />} columns={[
          { key: 'i', header: '', width: 44, render: r => <TypeIcon typeId={r.component.type.id} /> },
          { key: 'n', header: t('c.name'), render: r => <span className="sh-strong">{r.component.name}</span> },
          { key: 't', header: t('c.type'), render: r => <span className="sh-dim">{typeName(r.component.type.id)}</span> },
          { key: 'd', header: t('bin.deleted'), render: r => <span className="ds-num sh-dim">{fmtRelative(r.component.lifecycle.deleted!.at, locale)} · {t('bin.daysLeft', { n: days(r.component.lifecycle.deleted!.at) })}</span> },
          { key: 'a', header: <span className="ds-sr">{t('c.more')}</span>, align: 'right', render: r => <span className="ds-row" style={{ justifyContent: 'flex-end' }}>
            <Button size="sm" icon={I.restore} onClick={() => { runtime.restoreComponent(r.component.id); toast({ text: t('bin.restored', { name: r.component.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); }}>{t('bin.restore')}</Button>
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
