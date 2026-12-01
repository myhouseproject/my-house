// Component editor host – data wiring for ONE part editor (ux-v2 plan S2). It loads the component (live or a past
// version ?at=), builds the EditorProps + EditorFrame the plugin receives, guards dispatches, tracks the impact of the
// user's own changes, and renders the v2 frame (./v2/EditorFrameV2): ribbon → canvas → one pane → status bar.
//
// Chrome comes from the editor's own declaration (frame.setChrome / useEditorChrome, sdk/chrome.ts) or – for editors
// not migrated yet – from the legacy adapter (frame.setRibbon / setStatus → ./v2/legacyAdapter.ts). Host-owned:
// Undo/Redo, Basic | Pro, the pane switcher, Check and Comments panes, the status bar's right side, part commands
// (rename, edit as text, dependencies, history … → Ctrl K, dialog-sized until S5 gives them a home).
// Routed edits (dispatchTo, E07-F01-S03), the tab lifecycle (E01-F01-S04) and split view (SplitHost) are wired here.
import { inEditorScope } from '../undoScope';
import '../../sdk/ui/editors.css';
import { Component as ReactComponent, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { ComponentId, Json, LoadedComponent, Problem, ProjectState, Urn } from '../../core/model';
import type { EditorProps, ResolvedInputs } from '../../sdk/plugin';
import type { EditorFrame, EditorLifecycle, FrameRibbonGroup, FrameRibbonTab, FrameStatusItem } from '../../sdk/frame';
import type { ChromeCommand, EditorChrome, PaneId } from '../../sdk/chrome';
import { msg, type Text } from '../../sdk/i18n';
import { fixCommand } from '../../sdk/problems';
import { Banner, Button, Dialog, EmptyState, I, IconButton, Input, Menu, Pill, Skeleton, cx, useMediaQuery, useToast } from '../../ds';
import { StateView } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { useVerbs } from '../common';
import { fmtDateTime } from '../format';
import { R, type EditorParams } from '../router';
import { IOPanel } from './IOPanel';
import { ChangesPanel } from './ChangesPanel';
import { checkRoute, ownerOfUrn, routeTargetId } from '../../commands/route';
import { lifecycles } from './lifecycle';
import { ext } from '../rt';
import type { LastImpact, PastView } from '../../runtime/runtime';
import { ExternalConsumers, ImpactSummaryView } from '../impactView';
import { activeCommands, chromeToActive, type ActiveCommand } from '../commandRegistry';
import { whyStore } from './whyHost';
import { normalizeEditorCommands, unfilteredSource, type EditorCommand } from './transact';
import { allTemplates, roomTemplateOptions, roomsOf, runTemplate } from '../typeTemplates';
import { pickAndImport } from '../import/importHost';
import { ModesStrip, isEmptyComponent } from './ModesStrip';
import { consumerCandidates, planCreateConsumer } from '../../flows/assign';
import { EditorFrameV2, type FramePane } from './v2/EditorFrameV2';
import { adaptLegacy } from './v2/legacyAdapter';
import { enforceLimits } from './v2/chromeLimits';
import { useEditorMode, useLastPane } from './v2/editorPrefs';
import { CheckPane, groupRemarks } from './v2/panes/CheckPane';
import { PartProps } from './v2/panes/PartProps';
import type { StatusReport } from './v2/StatusBar';
const YamlPanel = lazy(() => import('./YamlPanel').then(m => ({ default: m.YamlPanel })));
// R2 views loaded on demand (keep the shell bundle within budget)
const CompareView = lazy(() => import('./CompareView').then(m => ({ default: m.CompareView })));
const DetailsPage = lazy(() => import('./DetailsPage').then(m => ({ default: m.DetailsPage })));
// sdk/options is loaded with the options bar (only types wrapped by withOptions have the 'options.yaml' part)
const OptionsBar = lazy(() => import('./OptionsBar').then(m => ({ default: m.OptionsBar })));
const isOptionsPlugin = (p: { definition: { parts: Record<string, unknown> } } | undefined) => !!p?.definition.parts['options.yaml'];

const lazyCache = new Map<string, ComponentType<EditorProps>>();
function editorFor(typeId: string, load: () => Promise<{ default: ComponentType<EditorProps> }>) {
  let c = lazyCache.get(typeId);
  if (!c) { c = lazy(load); lazyCache.set(typeId, c); }
  return c;
}

class EditorBoundary extends ReactComponent<{ fallback: (e: Error) => ReactNode; children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() { return this.state.error ? this.props.fallback(this.state.error) : this.props.children; }
}

const IMPACT_THRESHOLD_DEFAULT = 500;   // zł (E06-F03-S02), workspace setting `impactThresholdPLN`
const REPORT_MS = 8000;
const PANE_IDS: PaneId[] = ['props', 'check', 'list', 'catalog', 'comments'];
type HostDialog = 'rename' | 'deps' | 'text' | 'history' | null;

/** E01-F01-S05: the right pane of a split editor area – its own view state, selection shared with the primary. */
export interface SecondaryPane { primaryId: ComponentId; primaryParams: EditorParams; onClose(): void }

/** Tool letter of a v2 chrome for a key press on the canvas (tools in tabs and their menus). Exported for tests. */
export function toolForKey(chrome: EditorChrome, key: string): ChromeCommand | undefined {
  const k = key.toLowerCase();
  const all = chrome.tabs.flatMap(t => t.commands.flatMap(c => [c, ...(c.items ?? [])]));
  return all.find(c => c.kind === 'tool' && c.shortcut?.toLowerCase() === k && !c.disabled);
}

export function EditorHost({ ws, id, params: routeParams, secondary }: { ws: string; id: ComponentId; params: EditorParams; secondary?: SecondaryPane }) {
  const s = useShell();
  const [localParams, setLocalParams] = useState<EditorParams>({});
  const params: EditorParams = secondary ? { ...localParams, sel: secondary.primaryParams.sel } : routeParams;
  const { t, snap, registry, runtime, navigate, locale, isPhone, prefs, prefsState, typeName } = s;
  const rx = ext(runtime);
  /** Editor (canvas/tool) changes carry authoring mode 'draw' (AUTHORING-MODES rule 2). */
  const drawn = <T,>(fn: () => T): T => (rx.withMode ? rx.withMode({ mode: 'draw' }, fn) : fn());
  const verbs = useVerbs();
  const toast = useToast();
  const key = `${ws}/${id}`;
  const current = snap.current?.workspace.id === ws ? snap.current.components[id] : undefined;
  const [past, setPast] = useState<PastView | null>(null);
  const [pastError, setPastError] = useState<string | null>(null);
  const lc: LoadedComponent | undefined = params.at ? past?.state.components[id] : current;
  const readOnly = !!params.at;
  const typeId = lc?.component.type.id ?? current?.component.type.id ?? '';
  // below 1024 px the pane overlays the canvas (never pinned) and starts closed
  const overlayPane = useMediaQuery('(max-width: 1023px)') && !isPhone;
  const paneState = prefsState.panes[typeId] ?? { width: 340, open: !isPhone };
  const [paneOpenLocal, setPaneOpenLocal] = useState(false);
  const paneOpen = isPhone || overlayPane ? paneOpenLocal : paneState.open;
  const setPaneOpen = (v: boolean) => (isPhone || overlayPane ? setPaneOpenLocal(v) : prefs.setPane(typeId, { open: v }));
  const [mode, setMode] = useEditorMode(prefs as never, prefsState as { mode?: 'basic' | 'pro' });
  const [focusMode, setFocusMode] = useState(false);
  const [ribbonTab, setRibbonTab] = useState('');
  const [editorTabs, setEditorTabs] = useState<{ tabs: FrameRibbonTab[]; home: FrameRibbonGroup[] }>({ tabs: [], home: [] });
  const [statusItems, setStatusItems] = useState<FrameStatusItem[]>([]);
  const [v2Chrome, setV2Chrome] = useState<EditorChrome | null>(null);
  const [report, setReport] = useState<StatusReport | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [dialog, setDialog] = useState<HostDialog>(null);
  const revealRef = useRef<((urns: Urn[]) => void) | null>(null);
  const [highlight, setHighlight] = useState<Urn[]>([]);
  const [impact, setImpact] = useState<LastImpact | null>(null);
  const [impactModal, setImpactModal] = useState<LastImpact | null>(null);
  const [showWhat, setShowWhat] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ---- past version (read-only engine) ----
  useEffect(() => {
    setPast(null); setPastError(null);
    if (!params.at || !rx.loadAt || snap.current?.workspace.id !== ws) return;
    let live = true;
    rx.loadAt(params.at).then(p => { if (live) setPast(p); }, e => { if (live) setPastError((e as Error).message); });
    return () => { live = false; };
  }, [params.at, ws, !!snap.current]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (current) prefs.touchRecent({ ws, id, name: current.component.name, type: current.component.type.id }); }, [ws, id, !!current]); // eslint-disable-line react-hooks/exhaustive-deps
  // tab lifecycle: cache the editor's view state when it unmounts (tab switch / navigation)
  useEffect(() => () => lifecycles.deactivate(key), [key]);
  // a new part starts from its own chrome
  useEffect(() => { setV2Chrome(null); setEditorTabs({ tabs: [], home: [] }); setStatusItems([]); setRibbonTab(''); setReport(null); }, [key]);
  useEffect(() => { if (!report) return; const h = setTimeout(() => setReport(r => (r?.id === report.id ? null : r)), REPORT_MS); return () => clearTimeout(h); }, [report]);

  // ---- impact after each own changeset (E06-F03-S02) ----
  const routedFrom = useRef(new Set<string>());
  const mountedTop = useRef(snap.undo.at(-1)?.id);       // only changesets made while this editor is open
  const topId = snap.undo.at(-1)?.id;
  const topMine = !!snap.undo.at(-1) && (snap.undo.at(-1)!.commands.some(c => c.target === key) || routedFrom.current.has(snap.undo.at(-1)!.id));
  useEffect(() => {
    if (!topId || !topMine || !rx.lastImpact || readOnly || topId === mountedTop.current) { setImpact(null); return; }
    let live = true;
    const h = setTimeout(() => {
      void rx.lastImpact!().then(li => {
        if (!live || !li || li.changeset.id !== topId) return;
        setImpact(li);
        const threshold = Number(snap.current?.workspace.settings.impactThresholdPLN ?? IMPACT_THRESHOLD_DEFAULT);
        if (li.pinnedDependents.length || li.lockedChanged.length || Math.abs(li.costDelta) > threshold) setImpactModal(li);
      }).catch(() => undefined);
    }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [topId]); // eslint-disable-line react-hooks/exhaustive-deps

  const setParams = (p: Partial<EditorParams>) => {
    if (!secondary) { navigate(R.component(ws, id, { ...params, ...p }), { replace: true }); return; }
    // secondary pane: selection is shared through the primary's URL; everything else stays local
    const { sel, ...rest } = p;
    if ('sel' in p) navigate(R.component(ws, secondary.primaryId, { ...secondary.primaryParams, sel }), { replace: true });
    if (Object.keys(rest).length) setLocalParams(lp => ({ ...lp, ...rest }));
  };
  const outputs = (params.at ? past?.result.outputs : snap.outputs) ?? {};
  const state: ProjectState | undefined = params.at ? past?.state : snap.current ?? undefined;
  const inputs = useMemo<ResolvedInputs>(() => {
    const out: ResolvedInputs = {};
    for (const k of lc?.component.connectors ?? []) {
      const src = String(k.source.component);
      const payload = outputs[src]?.[k.source.port];
      (out[k.target.port] ??= []).push({ connectorId: k.id, payload });
    }
    return out;
  }, [lc, outputs]);

  // ---- panes: the last pane per type; ?pane= from old links opens a pane or the matching dialog ----
  const hasList = !!v2Chrome?.panes.list, hasCatalog = !!v2Chrome?.panes.catalog;
  const available = PANE_IDS.filter(p => (p === 'list' ? hasList : p === 'catalog' ? hasCatalog : true));
  const [lastPane, setLastPane] = useLastPane(typeId, available);
  const openPane = (p: PaneId | null) => { if (p) { setLastPane(p); setPaneOpen(true); } else setPaneOpen(false); };
  const pane: PaneId | null = paneOpen ? lastPane : null;
  useEffect(() => {
    const rp = params.pane as string | undefined;
    if (!rp) return;
    if ((PANE_IDS as string[]).includes(rp)) openPane(rp as PaneId);
    else if (rp === 'io') setDialog('deps'); else if (rp === 'yaml') setDialog('text'); else if (rp === 'changes') setDialog('history');
  }, [params.pane]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- keyboard: F focus mode, Esc leaves it (F6, Ctrl ., Alt F10 live in the frame) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const paneEl = (e.target as HTMLElement | null)?.closest?.('[data-split-pane]');
      if (paneEl ? paneEl.getAttribute('data-split-pane') !== key : !!secondary) return;
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'f' || e.key === 'F') { if ((e.target as HTMLElement)?.closest?.('.mh-editor canvas, .mh-editor svg')) return; setFocusMode(f => !f); }
      if (e.key === 'Escape' && focusMode) setFocusMode(false);
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [focusMode, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl K entries of this editor, computed in render (after the early returns), published after commit
  const paletteRef = useRef<ActiveCommand[] | null>(null);
  useEffect(() => { if (paletteRef.current) activeCommands.set({ component: key, typeId, commands: paletteRef.current }); });
  useEffect(() => () => { if (activeCommands.get()?.component === key) activeCommands.set(null); }, [key]);

  const guard = useCallback((fn: () => void) => {
    try { fn(); setError(null); }
    catch (e) { const m = (e as Error).message; setError(m); }
  }, []);
  const doReport = useCallback((text: Text, opts?: { undo?: boolean }) => setReport({ text: msg(locale, text), undo: opts?.undo ? () => runtime.undo() : undefined, id: Date.now() + Math.random() }), [locale, runtime]);
  /** Legacy notify routing (spec §7): results → status bar, problems → the single transient message. When S1b's
   *  notify() service lands, this is the one place that switches to it. */
  const routeNotify = useCallback((message: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => {
    if (!tone || tone === 'neutral' || tone === 'success') doReport(message);
    else toast({ text: message, tone });
  }, [doReport, toast]);

  const frame: EditorFrame = useMemo(() => ({
    restored: lifecycles.restored(key),
    registerLifecycle: (l: EditorLifecycle) => lifecycles.register(key, l),
    setRibbon: (tabs: FrameRibbonTab[], home: FrameRibbonGroup[] = []) => setEditorTabs({ tabs, home }),
    setStatus: (items: FrameStatusItem[]) => setStatusItems(items),
    highlight,
    readOnly,
    focusMode,
    prefs: prefsState.display,
    beginInteraction: () => { setInteracting(true); rx.beginInteraction?.(id); },
    endInteraction: () => { setInteracting(false); rx.endInteraction?.(); },
    dispatchGrouped: (type: string, payload: Json, group: string, opts?: { label?: string }) => {
      if (readOnly) return;
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${id}`, payload, label: opts?.label }, { group: `${key}:${group}` })));
    },
    notify: routeNotify,
    // v2 (sdk/chrome.ts)
    setChrome: (c: EditorChrome | null) => setV2Chrome(c),
    mode,
    openPane: (p: PaneId | null) => openPane(p),
    report: doReport,
    onReveal: (h: (urns: Urn[]) => void) => { revealRef.current = h; return () => { if (revealRef.current === h) revealRef.current = null; }; },
  }), [key, highlight, readOnly, focusMode, prefsState.display, mode, routeNotify, doReport]); // eslint-disable-line react-hooks/exhaustive-deps

  if (snap.loading || (!current && snap.current?.workspace.id !== ws && !snap.error)) return <div className="sh-page"><Skeleton rows={6} /></div>;
  if (params.at && !past) {
    return <div className="sh-page">{pastError ? <Banner tone="danger" glyph="✕" action={<Button size="sm" onClick={() => setParams({ at: undefined })}>{t('past.back')}</Button>}>{t('past.loadError')} <details><summary>{t('err.details')}</summary>{pastError}</details></Banner> : <Skeleton rows={6} />}</div>;
  }
  if (!lc || (!readOnly && lc.component.lifecycle.deleted)) {
    return <div className="sh-page"><EmptyState icon={I.problems} text={params.at ? t('past.notThere') : t('ed.notFound')}
      primary={<Button variant="primary" onClick={() => navigate(params.at ? R.component(ws, id) : R.ws(ws))}>{params.at ? t('past.back') : t('wsp.components')}</Button>}
      secondary={lc?.component.lifecycle.deleted ? <Button onClick={() => navigate(R.wsTab(ws, 'recycle'))}>{t('wsp.recycle')}</Button> : undefined} /></div>;
  }
  const c = lc.component;
  const plugin = registry.get(c.type.id);
  const status = params.at ? past?.result.statuses[c.id] : snap.statuses[c.id];
  const planned = !plugin || plugin.manifest.maturity === 'planned' || !!c.lifecycle.planned;
  const m = plugin?.manifest;

  const props: EditorProps & { frame: EditorFrame } = {
    component: lc, status, inputs, outputs: outputs[c.id] ?? {}, locale,
    dispatch: (type: string, payload: Json, opts) => {
      if (readOnly) { routeNotify(t('past.readOnly'), 'warning'); return; }
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${c.id}`, payload, label: opts?.label, claim: opts?.claim })));
    },
    selection: (params.sel ?? []) as Urn[],
    select: (urns: Urn[]) => setParams({ sel: urns.length ? urns : undefined }),
    project: state!,
    blobUrl: path => runtime.blobUrl(path),
    // E07-F01-S03: routed edit to the owning (upstream) component – same bus, same undo stack
    dispatchTo: (component: string, type: string, payload: Json, opts) => {
      if (readOnly) { routeNotify(t('past.readOnly'), 'warning'); return; }
      const st = runtime.getSnapshot().current;
      if (!st) throw new Error('dispatchTo: no workspace is open');
      const r = checkRoute(st, c.id, component);
      if (!r.ok) throw new Error(r.reason);
      guard(() => { const csId = drawn(() => runtime.dispatch({ type, target: `${ws}/${r.target}`, payload, label: opts?.label, claim: opts?.claim })); routedFrom.current.add(csId); });
    },
    openComponent: (component: string, select?: Urn[]) => {
      const { workspace, id: target } = routeTargetId(component, ws);
      navigate(R.component(workspace, target, select?.length ? { sel: select } : {}));
    },
    frame,
    // R2 (frozen, optional): why-chain, read-only outputs, one-changeset command lists, unfiltered connector sources
    explain: (urn: string, field?: string) => whyStore.open({ urn: urn.includes('/') || !urn.includes('#') ? urn : `${ws}/${urn}`, ...(field ? { field } : {}) }),
    outputOf: (component: string, port: string) => outputs[component.split('/').pop()!]?.[port],
    sourcePayload: (connectorId: string) => unfilteredSource(c.connectors, outputs, connectorId),
    ...(readOnly ? {} : {
      transact: (label: string, cmds: EditorCommand[]) => {
        try { const id = runtime.transact(label, normalizeEditorCommands(ws, c.id, cmds)); setError(null); return id; }
        catch (e) { setError((e as Error).message); return ''; }
      },
    }),
    ...({ stageFile: (f: File) => runtime.stageFile(c.id, f), notify: (text: string) => routeNotify(text) }),
  };
  const Editor = !planned && plugin ? editorFor(c.type.id, plugin.ui.editor) : null;

  // ---- E02-F01-S03: a missing required source → one banner with "Choose one" ----
  const missing = (m?.ports.inputs ?? []).filter(p => (p.required || p.cardinality === '1' || p.cardinality === '1..n') && !c.connectors.some(k => k.target.port === p.name));
  const sourcesFor = (contract: string) => registry.list().filter(p => p.manifest.ports.outputs.some(o => o.contract.split('@')[0] === contract.split('@')[0])).map(p => s.L(p.manifest.name));

  // ---- "Use in a new part": types whose inputs accept one of this part's outputs ----
  const consumers = readOnly || planned ? [] : consumerCandidates(registry, c.type.id);
  const useInNew = (type: string) => guard(() => {
    const st = runtime.getSnapshot().current;
    if (!st) throw new Error(t('new.workspaceFirst'));
    const plan = planCreateConsumer(st, registry, { source: c.id, type, locale });
    runtime.transact(plan.label, plan.commands as never);
    doReport(t('ed2.created', { name: plan.name, source: c.name }), { undo: true });
    navigate(R.component(ws, plan.id));
  });

  // ---- host commands (Ctrl K): everything the old header and common tabs offered ----
  const roReason = readOnly ? { reason: t('ed2.readOnlyReason') } : false as const;
  const hc = (cid: string, label: string, icon: string, run: () => void, extra: Partial<ChromeCommand> = {}): ChromeCommand => ({ id: `part.${cid}`, label, icon, run, ...extra });
  const hostMore: ChromeCommand[] = [
    hc('rename', t('ed2.cmd.rename'), I.edit, () => setDialog('rename'), { disabled: roReason }),
    hc('details', t('ed2.cmd.details'), I.info, () => setParams({ details: params.details ? undefined : 'overview' }), { active: !!params.details }),
    hc('text', t('ed2.cmd.text'), I.list, () => setDialog('text'), { keywords: ['yaml', 'text', 'tekst'] }),
    hc('deps', t('ed2.cmd.deps'), I.link, () => setDialog('deps'), { keywords: ['inputs', 'outputs', 'sources', 'connect'] }),
    hc('history', t('ed2.cmd.history'), I.history, () => setDialog('history'), { keywords: ['changes', 'versions'] }),
    hc('compare', t('ed2.cmd.compare'), I.layout, () => setParams({ compare: params.compare ? undefined : 'draft|draft' }), { active: !!params.compare }),
    hc('diagram', t('ed2.cmd.diagram'), I.connections, () => navigate(R.connections(ws, c.id))),
    hc('focus', t('ed2.cmd.focus'), I.fit, () => setFocusMode(f => !f), { active: focusMode, shortcut: 'F' }),
    hc('import', t('ed2.cmd.import'), I.download, () => pickAndImport({ component: c.id }), { disabled: roReason }),
    ...(m?.ports.inputs.length ? [hc('new-source', t('ed2.cmd.newSource'), I.plug, () => {
      const open = m.ports.inputs.filter(p => !c.connectors.some(k => k.target.port === p.name));
      if (open.length === 1 || m.ports.inputs.length === 1) { const p = open[0] ?? m.ports.inputs[0]; s.overlays.openNew({ ws, consumer: { component: c.id, port: p.name, contract: p.contract } }); }
      else setDialog('deps');
    }, { disabled: roReason })] : []),
    ...(m?.ports.outputs.length ? [hc('new-consumer', t('ed2.cmd.newConsumer'), I.create, () => {
      if (m.ports.outputs.length > 1) { setDialog('deps'); return; }
      const o = m.ports.outputs[0]; s.overlays.openNew({ ws, source: { component: c.id, port: o.name, contract: o.contract } });
    }, { disabled: roReason })] : []),
    ...consumers.map(x => hc(`use-${x.type}`, t('ed2.cmd.useIn', { type: typeName(x.type) }), I.create, () => useInNew(x.type))),
    ...(impact ? [hc('show-what', t('ed2.cmd.showWhat'), I.info, () => setShowWhat(true))] : []),
    ...(rx.verifyDependsOn ? [hc('verify', t('ed2.cmd.verify'), I.check, () => { void rx.verifyDependsOn!().then(ms => { if (ms.length) toast({ text: ms.map(x => x.message).join('\n'), tone: 'warning' }); else doReport(t('ed2.cmd.checksOk')); }); })] : []),
    ...(!readOnly && current ? verbs.items(current, { exclude: ['open'] }).filter(v => !v.separator && v.onSelect).map(v => hc(`verb-${v.id}`, v.label, v.icon ?? I.more, () => v.onSelect!(), v.disabled ? { disabled: { reason: v.title ?? t('ed2.notNow') } } : {})) : []),
  ];
  // D-R2-05/12: type templates for the selected room ("Bathroom fit-out for R07") – create actions
  const templateCmds: ChromeCommand[] = (() => {
    const sel = (params.sel ?? []).map(u => u.split('#').pop()!);
    const entries = sel.length && !readOnly ? allTemplates(registry) : [];
    if (!entries.length || !state) return [];
    const room = roomsOf(state, snap.outputs, registry).find(r => sel.includes(r.id));
    if (!room) return [];
    return entries.map(e => ({
      id: 'tpl-' + e.template.id, label: t('ed2.templatesFor', { template: e.template.title[locale] || e.template.title.en, room: room.id }), icon: I.create,
      run: () => guard(() => { const focus = runTemplate(runtime, registry, e, roomTemplateOptions(state, registry, room, locale)); doReport(e.template.title[locale] || e.template.title.en, { undo: true }); navigate(R.component(ws, focus)); }),
    }));
  })();

  // owner banner: selected elements owned by another component (routed edits write there)
  const owners = [...new Set((params.sel ?? []).map(u => ownerOfUrn(u)).filter((x): x is string => !!x && x !== c.id))];
  const selection = (params.sel ?? []) as Urn[];
  const legacy = !v2Chrome;
  const baseChrome: EditorChrome = v2Chrome
    ? { ...v2Chrome, more: [...(v2Chrome.more ?? []), ...templateCmds, ...hostMore] }
    : adaptLegacy({
      tabs: editorTabs.tabs, home: editorTabs.home, status: statusItems, readOnly,
      labels: { tools: t('ed2.tab.tools'), insert: t('ed2.tab.insert'), check: t('ed2.tab.check'), moreTools: t('ed2.moreTools'), viewOptions: t('ed2.viewOptions'), notNow: t('ed2.notNow'), readOnly: t('ed2.readOnlyReason'), ready: t('ed2.status.ready') },
      props: { render: () => null },
      canvasSummary: t('ed2.canvasLegacy', { type: typeName(c.type.id), name: c.name }),
      more: hostMore, insertExtras: templateCmds,
    });
  const chrome = enforceLimits(baseChrome, t('ed2.moreTools'), t('ed2.viewOptions'));
  const activeTab = chrome.tabs.some(x => x.id === ribbonTab) ? ribbonTab : chrome.activeTab && chrome.tabs.some(x => x.id === chrome.activeTab) ? chrome.activeTab : chrome.tabs[0]?.id ?? '';

  // publish every command for Ctrl K (E01-F03-S01: every ribbon command is reachable from search) – after commit
  paletteRef.current = secondary ? null : chromeToActive(chrome, locale, { more: t('ed2.cmd.group'), object: t('ed2.more'), view: t('ed2.view'), check: t('ed2.pane.check') });

  // ---- panes ----
  const ctx = { mode, readOnly, locale };
  const remarks = groupRemarks(snap.problems, c.id);
  const elementName = (p: Problem) => (p.urn ? msg(locale, chrome.elementLabel?.(p.urn)) || p.urn.split('#')[1] : undefined);
  const showOnDrawing = (p: Problem) => { if (!p.urn) return; if (revealRef.current) revealRef.current([p.urn]); setParams({ sel: [p.urn] }); };
  const fix = (p: Problem) => {
    if (!p.fix || readOnly) return;
    guard(() => { runtime.dispatch(fixCommand(p.fix!) as never); doReport(t('ed2.check.fixed', { label: p.fix!.label }), { undo: true }); });
  };
  const propsSlot = v2Chrome?.panes.props;
  const panes: FramePane[] = [
    { id: 'props', label: t('ed2.pane.props'), title: t('ed2.pane.props'),
      subtitle: propsSlot?.subtitle !== undefined ? msg(locale, propsSlot.subtitle) : selection.length ? t('ed2.props.subSel') : t('ed2.props.sub'),
      render: () => (propsSlot ? propsSlot.render(ctx) : <PartProps lc={lc} owners={owners} readOnly={readOnly} mode={mode} selected={selection.length} />) },
    { id: 'check', label: remarks.fix.length ? t('ed2.pane.checkN', { n: remarks.fix.length }) : t('ed2.pane.check'), title: t('ed2.pane.check'),
      subtitle: remarks.fix.length || remarks.consider.length ? t('ed2.check.subCount', { fix: remarks.fix.length, consider: remarks.consider.length }) : t('ed2.check.sub'),
      render: () => (
        <CheckPane problems={snap.problems} component={c.id} locale={locale} mode={mode} readOnly={readOnly} actions={chrome.panes.check?.actions}
          elementName={elementName} onFix={fix} onShow={showOnDrawing}
          labels={{ none: t('ed2.check.none'), practice: t('ed2.check.practice'), rule: id => t('ed2.check.rule', { id }), verify: t('ed2.check.verify'), show: name => t('ed2.check.show', { name }), actions: t('ed2.pane.check') }} />
      ) },
    ...(v2Chrome?.panes.list ? [{ id: 'list' as const, label: t('ed2.pane.list'), title: t('ed2.pane.list'), subtitle: msg(locale, v2Chrome.panes.list.subtitle) || t('ed2.list.sub'), render: () => v2Chrome.panes.list!.render(ctx) }] : []),
    ...(v2Chrome?.panes.catalog ? [{ id: 'catalog' as const, label: t('ed2.pane.catalog'), title: t('ed2.pane.catalog'), subtitle: msg(locale, v2Chrome.panes.catalog.subtitle) || t('ed2.catalog.sub'), render: () => v2Chrome.panes.catalog!.render(ctx) }] : []),
    { id: 'comments', label: t('ed2.pane.comments'), title: t('ed2.pane.comments'), subtitle: t('ed2.comments.sub'),
      render: () => <StateView kind="empty" icon="M4 5h16v11H9l-5 4z" title={t('ed2.comments.none')} text={t('ed2.comments.text')}
        primary={{ label: t('ed2.comments.share'), icon: I.members, onClick: () => navigate(R.wsTab(ws, 'members')), testId: 'comments-share' }} /> },
  ];

  // ---- status bar ----
  const impactNode = impact && !readOnly ? (() => {
    const n = new Set(impact.summary.items.filter(i => i.component !== c.id).map(i => i.component)).size;
    return <>{n === 1 ? t('ed2.status.updatedOne') : n ? t('ed2.status.updated', { n }) : t('ed2.status.noneUpdated')}{(impact.summary.items.length > 0 || impact.summary.problemsAdded.length > 0) && <> · <button type="button" className="sh-link ev2-status__link" onClick={() => setShowWhat(true)}>{t('ed2.status.showChanges')}</button></>}</>;
  })() : null;
  const facts = (chrome.status.facts ?? []).filter(f => !f.pro || mode === 'pro').map(f => ({ id: f.id, text: msg(locale, f.text) }));

  const undoTop = snap.undo.at(-1), redoTop = snap.redo.at(-1);
  const undo = { run: () => runtime.undo(), reason: readOnly ? t('ed2.readOnlyReason') : !inEditorScope(undoTop, { ws, id: c.id }) ? t('ed2.nothingToUndo') : undefined };
  const redo = { run: () => runtime.redo(), reason: readOnly ? t('ed2.readOnlyReason') : !inEditorScope(redoTop, { ws, id: c.id }) ? t('ed2.nothingToRedo') : undefined };

  const onCanvasKeyDown = (e: ReactKeyboardEvent) => {
    if (legacy || readOnly || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) return;
    const tool = toolForKey(chrome, e.key);
    if (tool) { e.preventDefault(); tool.run?.(); }
  };

  const ribbonExtra = <>
    {legacy && prefsState.devMode && <span title={t('ed2.legacyHint')}><Pill tone="warning" glyph="⚑">{t('ed2.legacy')}</Pill></span>}
    {isOptionsPlugin(plugin) && !isPhone && (
      <Suspense fallback={null}><OptionsBar plugin={plugin!} lc={lc} variants={(outputs[c.id] ?? {}).variants as never} locale={locale} readOnly={readOnly}
        dispatch={(type, payload, label) => guard(() => runtime.dispatch({ type, target: `${ws}/${c.id}`, payload: payload as Json, label }))}
        onCompare={(a, b) => setParams({ compare: `${a}|${b}` })} /></Suspense>
    )}
  </>;

  const banners = <>
    {readOnly && (
      <div className="sh-pastbar" role="status">
        <Banner tone="warning" glyph="🕑" action={<>
          {rx.restoreFrom && current && <Button size="sm" variant="primary" icon={I.restore} onClick={() => { void rx.restoreFrom!(params.at!, c.id).then(() => { setParams({ at: undefined }); doReport(t('chg.restored'), { undo: true }); }, e => setError((e as Error).message)); }}>{t('past.restore')}</Button>}
          <Button size="sm" onClick={() => setParams({ at: undefined })}>{t('past.back')}</Button></>}>
          {t('past.banner', { at: past?.at ? fmtDateTime(past.at, locale) : params.at! })}
        </Banner>
      </div>
    )}
    {!readOnly && missing.length > 0 && !planned && (
      <div className="ev2-banner" role="note" data-testid="missing-source">
        <Banner tone="accent" glyph="⧉" action={<Button size="sm" variant="primary" icon={I.link} onClick={() => setDialog('deps')}>{t('ed2.choose')}</Button>}>
          {missing.map(p => t('ed2.missing', { what: s.L(p.label), sources: sourcesFor(p.contract).slice(0, 2).join(t('c.or')) || t('ed2.missingAny') })).join(' ')}
        </Banner>
      </div>
    )}
    {error && <div className="sh-edheaderr"><Banner tone="danger" glyph="✕" action={<IconButton size="sm" icon={I.close} label={t('c.close')} onClick={() => setError(null)} />}>{t('err.kept')} <details><summary>{t('err.details')}</summary>{error}</details></Banner></div>}
    {!readOnly && plugin && !planned && isEmptyComponent(plugin, lc, outputs[lc.component.id] ?? {}) && (
      <ModesStrip key={lc.component.id} plugin={plugin} lc={lc} onYaml={() => setDialog('text')} onForm={() => openPane('props')} />
    )}
  </>;

  const canvas = Editor ? (
    <EditorBoundary resetKey={c.type.id + (params.at ?? '')} fallback={e => <FallbackEditor kind="error" detail={e} onRetry={() => setParams({})} />}>
      <Suspense fallback={<StateView kind="loading" text={t('ed.loading')} skeleton={<Skeleton rows={3} height={88} />} />}>
        {params.details
          ? <DetailsPage lc={lc} tab={params.details} onTab={d => setParams({ details: d })} onOpenEditor={() => setParams({ details: undefined })} />
          : params.compare && plugin
          ? <CompareView plugin={plugin} lc={lc} inputs={inputs} draftOutputs={outputs[c.id] ?? {}} param={params.compare} onChange={v => setParams({ compare: v })} onClose={() => setParams({ compare: undefined })} />
          : <div className="mh-editor" data-readonly={readOnly || undefined}><Editor key={params.at ?? 'live'} {...props} /></div>}
      </Suspense>
    </EditorBoundary>
  ) : <FallbackEditor kind={plugin ? 'planned' : 'unknown'} onIO={() => setDialog('deps')} typeId={c.type.id} />;

  const phoneCmds = chrome.tabs.flatMap(x => x.commands.flatMap(k => (k.kind === 'menu' ? k.items ?? [] : [k])));

  return (
    <>
      <EditorFrameV2
        chrome={chrome} locale={locale} t={t} mode={mode} onMode={setMode} activeTab={activeTab} onTab={setRibbonTab}
        undo={undo} redo={redo} ribbonExtra={ribbonExtra} banners={banners}
        canvas={canvas} canvasLabel={`${t('ed2.canvas')}: ${c.name}`} canvasSummary={msg(locale, chrome.canvasSummary)} onCanvasKeyDown={onCanvasKeyDown}
        panes={panes} pane={pane} onPane={openPane} paneWidth={paneState.width} onPaneWidth={w => prefs.setPane(typeId, { width: w })}
        status={{ hint: msg(locale, chrome.status.hint), report, impact: impactNode, facts, units: t(`units.${prefsState.display.units}` as 'units.mm') }}
        interacting={interacting} focusMode={focusMode} readOnly={readOnly} isPhone={isPhone} overlayPane={overlayPane}
        secondary={secondary ? { title: c.name, onClose: secondary.onClose } : undefined} splitKey={key} legacy={legacy}
        phoneToolbar={!focusMode && !readOnly ? <PhoneToolbar commands={phoneCmds} locale={locale} onDetails={() => openPane(pane ? null : 'props')} /> : undefined}
      />
      <Dialog open={dialog === 'rename'} onClose={() => setDialog(null)} title={t('ed2.dlg.rename')} closeLabel={t('c.close')}>
        {dialog === 'rename' && <RenameForm name={c.name} labels={{ name: t('ed2.dlg.name'), save: t('ed2.dlg.save'), cancel: t('ed2.dlg.cancel') }}
          onCancel={() => setDialog(null)} onSave={v => { if (v && v !== c.name) guard(() => runtime.renameComponent(c.id, v)); setDialog(null); }} />}
      </Dialog>
      <Dialog open={dialog === 'deps'} onClose={() => setDialog(null)} width={720} title={t('ed2.cmd.deps')} closeLabel={t('c.close')}>
        {dialog === 'deps' && (readOnly ? <p className="ds-hint">{t('past.ioReadOnly')}</p> : <IOPanel id={c.id} onHighlight={setHighlight} />)}
      </Dialog>
      <Dialog open={dialog === 'text'} onClose={() => setDialog(null)} width={960} title={t('ed2.cmd.text')} closeLabel={t('c.close')}>
        {dialog === 'text' && plugin && <Suspense fallback={<Skeleton rows={4} />}><YamlPanel lc={lc} plugin={plugin} readOnly={readOnly} /></Suspense>}
      </Dialog>
      <Dialog open={dialog === 'history'} onClose={() => setDialog(null)} width={720} title={t('ed2.cmd.history')} closeLabel={t('c.close')}>
        {dialog === 'history' && <ChangesPanel id={c.id} onShowAt={v => { setDialog(null); setParams({ at: v }); }} />}
      </Dialog>
      <Dialog open={!!impactModal} onClose={() => setImpactModal(null)} width={720} title={t('imp.modalTitle')} closeLabel={t('c.close')}
        footer={<><Button onClick={() => { runtime.undo(); setImpactModal(null); }}>{t('imp.undo')}</Button><Button variant="primary" onClick={() => setImpactModal(null)}>{t('imp.keep')}</Button></>}>
        {impactModal && <>
          <ul className="sh-plainlist">
            {impactModal.pinnedDependents.length > 0 && <li>📌 {t('imp.pinned', { list: impactModal.pinnedDependents.map(x => snap.current?.components[x]?.component.name ?? x).join(', ') })}</li>}
            {impactModal.lockedChanged.length > 0 && <li>🔒 {t('imp.locked', { list: impactModal.lockedChanged.map(x => snap.current?.components[x]?.component.name ?? x).join(', ') })}</li>}
            {Math.abs(impactModal.costDelta) > 0 && <li>Σ {t('imp.cost', { d: impactModal.costDelta.toFixed(0) })}</li>}
          </ul>
          <ImpactSummaryView summary={impactModal.summary} />
        </>}
      </Dialog>
      <Dialog open={showWhat} onClose={() => setShowWhat(false)} width={720} title={t('imp.showWhat')} closeLabel={t('c.close')} footer={<Button onClick={() => setShowWhat(false)}>{t('c.close')}</Button>}>
        {impact ? <ImpactSummaryView summary={impact.summary} /> : <p className="ds-hint">{t('imp.none')}</p>}
        <ExternalConsumers component={c.id} />
      </Dialog>
    </>
  );
}

function RenameForm({ name, labels, onSave, onCancel }: { name: string; labels: { name: string; save: string; cancel: string }; onSave(v: string): void; onCancel(): void }) {
  const [v, setV] = useState(name);
  return (
    <form className="ev2-form" onSubmit={e => { e.preventDefault(); onSave(v.trim()); }}>
      <Input label={labels.name} value={v} onChange={e => setV(e.target.value)} autoFocus data-autofocus="" />
      <div className="ds-row ev2-form__actions"><Button type="button" onClick={onCancel}>{labels.cancel}</Button><Button type="submit" variant="primary">{labels.save}</Button></div>
    </form>
  );
}

function FallbackEditor({ kind, onIO, detail, typeId, onRetry }: { kind: 'planned' | 'unknown' | 'error'; onIO?(): void; detail?: unknown; typeId?: string; onRetry?(): void }) {
  const { t, registry, L } = useShell();
  const m = typeId ? registry.get(typeId)?.manifest : undefined;
  if (kind === 'error') return <div className="sh-page"><StateView kind="error" title={t('ed.loadError')} text={t('ed.loadErrorWhat')} details={detail} primary={onRetry ? { label: t('ed2.tryAgain'), onClick: onRetry } : undefined} /></div>;
  // E03-F03-S03: designed empty state per type from the manifest – one sentence, one primary action
  return (
    <div className="sh-page">
      <EmptyState icon={kind === 'planned' ? I.layout : I.problems}
        title={kind === 'planned' ? (m ? L(m.name) : t('c.planned')) : t('c.unknownType')}
        text={kind === 'planned' ? `${m ? L(m.description) + ' ' : ''}${t('ed.fallbackPlanned')}` : t('ed.fallbackUnknown')}
        primary={onIO && <Button variant="primary" icon={I.link} onClick={onIO}>{t('ed2.cmd.deps')}</Button>} />
    </div>
  );
}

/** Phone: inside editors the bottom bar is the editor toolbar – max 4 tools + More (E34-F01-S01; moves to S6p). */
function PhoneToolbar({ commands, locale, onDetails }: { commands: ChromeCommand[]; locale: 'pl' | 'en'; onDetails(): void }) {
  const { t, runtime, snap } = useShell();
  const base = [
    { id: 'undo', label: t('ed2.undo'), icon: I.undo, run: () => runtime.undo(), off: !snap.undo.length, active: undefined as boolean | undefined },
    ...commands.map(c => ({ id: c.id, label: msg(locale, c.label), icon: c.icon, run: () => c.run?.(), off: !!c.disabled, active: c.active })),
  ];
  const shown = base.slice(0, 4), more = [...base.slice(4), { id: 'details', label: t('ed2.pane.props'), icon: I.info, run: onDetails, off: false, active: undefined }];
  return (
    <nav className="sh-edtoolbar" aria-label={t('ed.toolbar')}>
      {shown.map(c => (
        <button key={c.id} type="button" className={cx('sh-edtoolbar__btn', c.active && 'is-active')} disabled={c.off} aria-pressed={c.active} onClick={c.run}>
          <span aria-hidden="true" className="sh-edtoolbar__icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={c.icon} /></svg></span>
          <span>{c.label}</span>
        </button>
      ))}
      <Menu label={t('c.more')} items={more.map(c => ({ id: c.id.slice(c.id.lastIndexOf('.') + 1), label: c.label, icon: c.icon, disabled: c.off, onSelect: c.run }))} />
    </nav>
  );
}
