// Home (Main.dc.html, spec §3.3) and Projects. Home: "Continue working" (project, last part, stage n of m, Next step
// with one primary button, four facts), other projects, "All projects (n)", then "Start a new project" with four
// starting points and "Other options". Projects: a table of projects (name, kind, stage, state, changed).
// CreatePage / BrowsePage are gone: their routes redirect (Create → the project's "New part" sheet, Browse → Projects).
import { bindUndo } from '../undoBind';
import { useEffect, useRef, useState } from 'react';
import type { WorkspaceId } from '../../core/model';
import { Button, Dialog, EmptyState, I, Icon, Input, Menu, Skeleton, cx, detailsText } from '../../sdk/ui/kit';
import { notify } from '../notify/notify';
import { useShell } from '../context';
import { fmtRelative } from '../format';
import { R } from '../router';
import { planTemplate, type TemplateId } from '../templates';
import { handFiles } from '../../sdk/pendingFiles';
import { useBundleImport } from '../share/ImportChoice';
import { STAGE_SETS } from '../../flows/stages';
import { readStageCache, removeStageCache, toFixCount, type StageCacheEntry } from './projectModel';
import { FactValue, StageBars, currentStageText, ToFixValue, lastChanged, remarksText, stageLabelKey, useFactFormat, useNextStepView, useProjectSummary } from './project';
import { RP } from './routes';
import { translate, type StringKey } from '../i18n';
import { globalCommands } from '../commandRegistry';
import { formatS5Route } from './routes';

// Ctrl K "Custom workflows": the workflow views left the project page (stages replace them); stored workflows stay.
globalCommands.register({
  id: 'custom-workflows', label: translate('en', 'wf.command'), icon: I.list, when: ({ ws }) => !!ws,
  run: ({ ws, navigate }) => { if (ws) navigate(formatS5Route(RP.workflows(ws))!); },
});

/** Last opened time per project on this device (from the recent parts list). */
function useLastOpened(): (ws: WorkspaceId) => string | undefined {
  const { prefsState } = useShell();
  return ws => prefsState.recent.filter(r => r.ws === ws).map(r => r.at).sort().at(-1);
}

/** Project order for Home and Projects: open project first, then most recently opened on this device. */
function useProjectOrder(): WorkspaceId[] {
  const { snap, prefsState } = useShell();
  const last = useLastOpened();
  const ids = snap.workspaces.filter(w => w.kind !== 'library').map(w => w.id);
  const resume = snap.current?.workspace.id ?? prefsState.lastWs;
  return [...ids].sort((a, b) => Number(b === resume) - Number(a === resume) || (last(b) ?? '').localeCompare(last(a) ?? ''));
}

export function HomePage() {
  const { t, snap, runtime } = useShell();
  const order = useProjectOrder();
  const resumeId = order[0];
  // Home shows the project to continue: open it when nothing (or another project) is loaded
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !resumeId || snap.loading || snap.current?.workspace.id === resumeId) return;
    if (snap.current && snap.current.workspace.kind !== 'library') return;   // a project is open: continue that one
    asked.current = true;
    void runtime.openWorkspace(resumeId).catch(() => undefined);
  }, [resumeId, snap.current?.workspace.id, snap.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = order.filter(id => id !== resumeId);
  const total = order.length;
  return (
    <div className="sh-page pj-page pj-home">
      {resumeId ? (
        <section aria-labelledby="h-resume" className="pj-stack">
          <h1 id="h-resume" className="pj-h1">{t('home2.resume')}</h1>
          {snap.current?.workspace.id === resumeId ? <ResumeCard /> : <div className="pj-resume"><Skeleton rows={3} /><p className="pj-hint">{t('home2.loading')}</p></div>}
          {others.length > 0 && <ul className="pj-others">{others.slice(0, 3).map(id => <OtherProject key={id} id={id} />)}</ul>}
          <a className="pj-alllink" href="#/projects" data-testid="home-all-projects">{t('home2.allProjects', { n: total })}</a>
        </section>
      ) : null}
      <StartSection first={!resumeId} />
    </div>
  );
}

function ResumeCard() {
  const { t, locale, prefsState, navigate } = useShell();
  const summary = useProjectSummary();
  const view = useNextStepView(summary);
  const f = useFactFormat();
  if (!summary) return null;
  const ws = summary.state.workspace;
  const recent = prefsState.recent.find(r => r.ws === ws.id && summary.state.components[r.id] && !summary.state.components[r.id].component.lifecycle.deleted);
  const when = recent?.at ?? lastChanged(summary.live);
  const cur = summary.current;
  const facts = summary.facts;
  return (
    <div className="pj-resume" data-testid="home-resume">
      <div className="pj-resume__main">
        <div><h2 className="pj-h2">{ws.name}</h2>
          <p className="pj-sub">{recent ? t('home2.last', { part: summary.state.components[recent.id].component.name, when: fmtRelative(when, locale) }) : t('home2.lastNone', { when: fmtRelative(when, locale) })}</p></div>
        {cur && <div className="pj-resume__stage">
          <span>{currentStageText(t, { n: cur.index + 1, m: summary.stages.length, name: t(stageLabelKey(summary.starting, cur.stage.id)), state: cur.state, remarks: cur.remarks })}</span>
          <StageBars index={cur.index} total={summary.stages.length} states={summary.stages.map(s => s.state)} />
        </div>}
        {view && <p className="pj-resume__next"><strong>{t('next.label')}</strong> {view.text}</p>}
        <div className="pj-resume__actions">
          {recent ? <Button variant="primary" data-testid="home-open-part" onClick={() => navigate(R.component(ws.id, recent.id))}>{t('home2.open', { part: summary.state.components[recent.id].component.name })}</Button>
            : view?.primary ? <Button variant="primary" data-testid="home-open-part" onClick={view.primary.run}>{view.primary.label}</Button> : null}
          <a className="ds-btn ds-btn--secondary ds-btn--md" href={`#/w/${encodeURIComponent(ws.id)}`} data-testid="home-overview"><span className="ds-btn__label">{t('home2.overview')}</span></a>
        </div>
      </div>
      <dl className="pj-resume__facts">
        <div><dt>{t('fact.netArea')}</dt><dd><FactValue value={f.area(facts)} hint={f.hint(facts.missing.netArea)} /></dd></div>
        <div><dt>{t('fact.rooms')}</dt><dd><FactValue value={f.rooms(facts)} hint={f.hint(facts.missing.rooms)} /></dd></div>
        <div><dt>{t('fact.toFix')}</dt><dd><ToFixValue n={facts.toFix} /></dd></div>
        <div><dt>{t('fact.comments')}</dt><dd className="pj-dim">{t('fact.noComments')}</dd></div>
      </dl>
    </div>
  );
}

function stageText(t: ReturnType<typeof useShell>['t'], c: StageCacheEntry | undefined) {
  if (!c) return undefined;
  const set = STAGE_SETS[c.starting];
  const id = set.stages[c.index]?.id;
  const name = id ? t(stageLabelKey(c.starting, id)) : c.label;
  return { n: c.index + 1, m: c.total, name, text: currentStageText(t, { n: c.index + 1, m: c.total, name, state: c.state, remarks: c.remarks }) };
}

function OtherProject({ id }: { id: WorkspaceId }) {
  const { t, snap, locale } = useShell();
  const last = useLastOpened();
  const w = snap.workspaces.find(x => x.id === id)!;
  const st = stageText(t, readStageCache()[id]);
  const when = last(id);
  return (
    <li>
      <a href={`#/w/${encodeURIComponent(id)}`} className="pj-other">
        <span className="pj-other__name"><strong>{w.name}</strong><span className="pj-sub">{when ? t('home2.lastNone', { when: fmtRelative(when, locale) }) : (w.components === 1 ? t('plist.onePart') : t('plist.parts', { n: w.components }))}</span></span>
        <span className="pj-other__stage">{st ? <><span>{st.text}</span><StageBars index={st.n - 1} total={st.m} /></> : <span className="pj-dim">{t('home2.stageUnknown')}</span>}</span>
        <span className="pj-other__state">{w.attention > 0 ? <span className="pj-warn"><span aria-hidden="true">⚠ </span>{remarksText(t, w.attention)}</span> : <span className="pj-ok"><span aria-hidden="true">✓ </span>{t('home2.noRemarks')}</span>}</span>
      </a>
    </li>
  );
}

// ---------- Start a new project ----------
// Task flows (#750, owner 2026-12-14): an OPTIONAL row next to New workspace, like Fabric's predesigned task flows. A
// task flow only creates a few empty items and opens the workspace page; it never forces an order or a step. A plain
// New workspace is an empty sandbox (#749).
const CARDS: TemplateId[] = ['new-house', 'plot-house', 'existing-pdf', 'measure', 'blank-plot', 'installations'];
const CARD_ICON: Record<string, string> = { 'new-house': I.layout, 'plot-house': I.home, 'existing-pdf': I.upload, measure: I.capture, 'blank-plot': I.pin, installations: I.plug };

/** One creation pipeline for the start cards: a NEW project (unless the open one is still empty), the template's parts
 *  and dependencies plus the starting point in ONE changeset (one undo step), then the first part's editor opens. */
function useStart() {
  const { t, snap, runtime, registry, locale, navigate } = useShell();
  const [busy, setBusy] = useState<TemplateId | null>(null);
  const start = async (id: TemplateId, files?: File[]): Promise<{ ws: string; focus: string } | undefined> => {
    setBusy(id);
    try {
      const cur = snap.current;
      let ws = cur && cur.workspace.kind !== 'library' && !Object.values(cur.components).some(c => !c.component.lifecycle.deleted) ? cur.workspace.id : undefined;
      // usability round 7: four "One room" starts gave four workspaces all called "Renovation" – number repeats
      if (!ws) {
        const base = t(id === 'new-house' ? 'start.name.new-house' : id === 'one-room' ? 'start.name.renovation' : 'start.name.default');
        const taken = new Set(snap.workspaces.map(w => w.name));
        let name = base; for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
        ws = await runtime.createWorkspace({ name });
      }
      if (runtime.getSnapshot().current?.workspace.id !== ws) await runtime.openWorkspace(ws);
      const plan = planTemplate(id, runtime.getSnapshot().current!, registry, locale);
      runtime.transact(plan.label, plan.commands as never);
      // "I have a plan": its Documents item opens (the file chosen meanwhile goes there, which uploads it and uses it as
      // the underlay; a cancelled chooser leaves the empty Documents item open, #840). Every other task flow opens the
      // workspace page (#750).
      if (files?.length) handFiles(plan.focus, { files, use: 'underlay' });
      navigate(id === 'existing-pdf' ? R.component(ws, plan.focus) : R.ws(ws));
      notify({ kind: 'result', text: `${t('home2.created', { n: Object.keys(plan.created).length, k: plan.wired.length })} ${plan.next}`, undo: bindUndo(runtime, t) });
      return { ws, focus: plan.focus };
    } catch (e) { notify({ kind: 'error', text: t('home2.createFailed'), details: detailsText(e) }); return undefined; }
    finally { setBusy(null); }
  };
  return { start, busy };
}

function StartSection({ first }: { first: boolean }) {
  const { t, navigate, overlays } = useShell();
  const { start, busy } = useStart();
  const file = useRef<HTMLInputElement>(null);
  // #857: a file with several workspaces asks which; one workspace imported opens, several stay on Home
  const bundleImport = useBundleImport(ws => { if (ws.length === 1) navigate(R.ws(ws[0])); else if (ws.length) notify({ kind: 'result', text: t('wsp.imported', { list: ws.join(', ') }) }); },
    err => notify({ kind: 'error', text: t('home2.importFailed'), details: detailsText(err) }));
  /** "I have a plan" (#840): the click creates the project with its Documents item AND opens the file chooser (in the
   *  same click, which browsers require). The chooser's input lives outside this page, which closes when the item
   *  opens; the chosen file is handed to the Documents item. Cancelling leaves the empty Documents item open. */
  const havePlan = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.pdf,application/pdf,image/png,image/jpeg'; input.hidden = true; input.dataset.testid = 'home-plan-file';
    document.body.append(input);
    const made = start('existing-pdf');
    input.addEventListener('change', () => {
      const fs = [...(input.files ?? [])]; input.remove();
      if (fs.length) void made.then(r => { if (r) handFiles(r.focus, { files: fs, use: 'underlay' }); });
    }, { once: true });
    input.addEventListener('cancel', () => input.remove(), { once: true });
    input.click();
  };
  const [importing, setImporting] = useState(false);
  const H = first ? 'h1' : 'h2';
  return (
    <section aria-labelledby="h-new" className="pj-stack pj-start">
      <div className="pj-starthead"><div className="ds-grow"><H id="h-new" className={first ? 'pj-h1' : 'pj-h2'}>{t('home2.start')}</H><p className="pj-sub">{t('home2.startLead')}</p></div>
        <Button variant="primary" icon={I.create} data-testid="home-new-ws" onClick={() => overlays.setNewWorkspace(true)}>{t('plist.new')}</Button></div>
      <div className="pj-startgrid">
        {CARDS.map(id => (
          <button key={id} type="button" className="sh-startcard pj-startcard" data-template={id} disabled={!!busy} aria-busy={busy === id} onClick={() => (id === 'existing-pdf' ? havePlan() : void start(id))}>
            <Icon d={CARD_ICON[id]} size={28} />
            <strong className="pj-startcard__title">{t(`start.${id}.title` as StringKey)}</strong>
            <span className="pj-startcard__lead">{t(`start.${id}.lead` as StringKey)}</span>
            <span className="pj-startcard__cta">{t(`start.${id}.cta` as StringKey)}</span>
          </button>
        ))}
      </div>
      <p className="pj-otheropts"><span>{t('home2.other')}</span>
        <button type="button" className="sh-startcard pj-linkbtn" data-template="one-room" disabled={!!busy} onClick={() => void start('one-room')}>{t('start.one-room.title')}</button>
        {/* "Ready house layout from the catalog" appears only when a catalog layout exists (none yet) */}
        <button type="button" className="pj-linkbtn" disabled={importing} data-testid="home-open-file" onClick={() => file.current?.click()}>{importing ? t('home2.importing') : t('start.file.title')}</button>
        <input ref={file} type="file" accept=".json,.myhouse,application/json" hidden onChange={async e => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
          setImporting(true);
          await bundleImport.start(f);
          setImporting(false);
        }} />
        {bundleImport.dialog}
      </p>
    </section>
  );
}

// ---------- Projects ----------
export function ProjectsPage() {
  const { t, snap, locale, navigate, runtime, overlays } = useShell();
  const order = useProjectOrder();
  const last = useLastOpened();
  const cache = readStageCache();
  const [del, setDel] = useState<{ id: string; name: string; typed: string } | null>(null);
  const [ren, setRen] = useState<{ id: string; name: string } | null>(null);
  /** Rename: the open project directly; another project is opened only for the write and the previous project is
   *  restored afterwards (the runtime has no rename-without-open yet – requested in INTERFACE_REQUESTS). */
  const rename = async (id: string, name: string) => {
    const prev = runtime.getSnapshot().current?.workspace.id;
    try {
      if (prev !== id) await runtime.openWorkspace(id);
      runtime.updateWorkspace(id, { name });
      // another project: save the rename as a version (autosave only runs for the open project) before switching back
      if (prev !== id) await runtime.save(t('plist.renamed', { name }));
      notify({ kind: 'result', text: t('plist.renamed', { name }) });
    } catch (e) { notify({ kind: 'error', text: t('plist.renameFailed'), details: detailsText(e) }); }
    finally { if (prev && prev !== id) await runtime.openWorkspace(prev).catch(() => undefined); }
  };
  const remove = async (id: string, name: string) => {
    try { await runtime.deleteWorkspace(id); removeStageCache(id); notify({ kind: 'result', text: t('plist.deleted', { name }) }); }
    catch (e) { notify({ kind: 'error', text: t('plist.deleteFailed'), details: detailsText(e) }); }
  };
  return (
    <div className="sh-page pj-page">
      <header className="pj-head">
        <div className="ds-grow"><h1 className="pj-h1">{t('plist.title')}</h1></div>
        <div className="pj-head__actions">
          <Button variant="primary" icon={I.create} data-testid="projects-new" onClick={() => overlays.setNewWorkspace(true)}>{t('plist.new')}</Button>
        </div>
      </header>
      {!order.length ? <EmptyState icon={I.workspaces} text={t('plist.empty')} primary={<Button variant="primary" icon={I.create} onClick={() => overlays.setNewWorkspace(true)}>{t('plist.new')}</Button>} secondary={<Button onClick={() => navigate(R.home())}>{t('plist.goHome')}</Button>} /> : (
        <div className="pj-tablewrap">
          <table className="pj-table" data-testid="projects-table">
            <caption className="ds-sr">{t('plist.caption')}</caption>
            <thead><tr><th scope="col">{t('plist.name')}</th><th scope="col" className="pj-col-kind">{t('plist.kind')}</th><th scope="col">{t('plist.stage')}</th><th scope="col">{t('plist.state')}</th><th scope="col" className="pj-col-changed">{t('plist.changed')}</th><th scope="col"><span className="ds-sr">{t('parts.actions')}</span></th></tr></thead>
            <tbody>
              {order.map(id => {
                const w = snap.workspaces.find(x => x.id === id)!;
                const c = cache[id];
                const st = stageText(t, c);
                const isOpen = snap.current?.workspace.id === id;
                return (
                  <tr key={id}>
                    <th scope="row"><a className="pj-partlink" href={`#/w/${encodeURIComponent(id)}`} data-testid={`projects-row-${id}`}><span>{w.name}<span className="pj-folder"> · {(w.components === 1 ? t('plist.onePart') : t('plist.parts', { n: w.components }))}</span></span></a></th>
                    <td className="pj-dim pj-col-kind">{w.components === 0 ? t('proj.kind.empty') : c ? t(`proj.kind.${c.starting}` as StringKey) : t('plist.unknown')}</td>
                    <td>{st ? <span>{st.text}</span> : <span className="pj-dim" title={t('home2.stageUnknown')}>{t('plist.unknown')}</span>}</td>
                    <td>{(isOpen ? toFixCount(snap.problems) : w.attention) > 0 ? <span className="pj-warn"><span aria-hidden="true">⚠ </span>{t('plist.toFix', { n: isOpen ? toFixCount(snap.problems) : w.attention })}</span> : <span className="pj-ok"><span aria-hidden="true">✓ </span>{t('plist.ok')}</span>}</td>
                    <td className="pj-dim ds-num pj-col-changed">{fmtRelative(last(id) ?? (isOpen ? lastChanged(Object.values(snap.current!.components)) : undefined), locale)}</td>
                    <td className="pj-actions"><Menu size="sm" label={t('plist.more', { name: w.name })} items={[
                      { id: 'open', label: t('plist.open'), icon: I.open, onSelect: () => navigate(R.ws(id)) },
                      { id: 'rename', label: t('plist.rename'), icon: I.edit, onSelect: () => setRen({ id, name: w.name }) },
                      { id: 'sep', label: '', separator: true },
                      { id: 'delete', label: t('plist.delete'), icon: I.trash, danger: true, onSelect: () => setDel({ id, name: w.name, typed: '' }) },
                    ]} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={!!ren} onClose={() => setRen(null)} title={t('plist.rename')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setRen(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={!ren?.name.trim()} onClick={() => { const r = ren!; setRen(null); void rename(r.id, r.name.trim()); }}>{t('c.save')}</Button></>}>
        {ren && <Input label={t('ws.name')} value={ren.name} data-autofocus onChange={e => setRen({ ...ren, name: e.target.value })} />}
      </Dialog>
      <Dialog open={!!del} onClose={() => setDel(null)} title={del ? t('plist.deleteTitle', { name: del.name }) : ''} closeLabel={t('c.close')}
        footer={<><Button onClick={() => setDel(null)}>{t('c.cancel')}</Button><Button variant="danger" disabled={del?.typed !== del?.name} onClick={() => { const d = del!; setDel(null); void remove(d.id, d.name); }}>{t('c.delete')}</Button></>}>
        {del && <><p style={{ margin: 0 }}>{t('plist.deleteConfirm', { name: del.name })}</p>
          <Input label={t('ws.name')} hideLabel value={del.typed} onChange={e => setDel({ ...del, typed: e.target.value })} data-autofocus /></>}
      </Dialog>
    </div>
  );
}

// ---------- redirects of removed pages ----------
/** #/create?ws=&type= → the project page with the "New part" sheet open (type preselected). */
export function CreatePage() {
  const { route, navigate, overlays, activeWs } = useShell();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return; done.current = true;
    const ws = (route.page === 'create' && route.ws) || activeWs;
    const type = route.page === 'create' ? route.type : undefined;
    navigate(ws ? R.ws(ws) : R.home(), { replace: true });
    if (ws) overlays.openNew({ ws, type });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={cx('sh-page')}><Skeleton rows={3} /></div>;
}
