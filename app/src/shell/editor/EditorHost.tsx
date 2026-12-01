// Component editor host – ONE editor template for every type (E03-F03-S01, ux.md §4.9):
//   header (icon, editable name, variant, status, version) · ribbon (Home / Insert / Analyze / View + type tabs the
//   editor contributes through frame.setRibbon) · canvas (the plugin editor) · right pane (Properties | Inputs &
//   outputs | Changes; resizable, collapsible, remembered per type) · status bar (editor items · impact zone · save).
// Ctrl F1 simplified ribbon, F focus mode, Ctrl . pane. ?at=<version> opens a past version read-only (E08-F02-S02).
// Missing required inputs show a dashed placeholder with one primary action; the editor stays usable (E03-F03-S03).
// Routed edits (dispatchTo, E07-F01-S03) and the tab lifecycle (E01-F01-S04) are wired here.
import { inEditorScope } from '../undoScope';
import '../../sdk/ui/editors.css';
import { Component as ReactComponent, Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { ComponentId, Json, LoadedComponent, ProjectState, Urn } from '../../core/model';
import type { EditorProps, ResolvedInputs } from '../../sdk/plugin';
import type { EditorFrame, EditorLifecycle, FrameRibbonGroup, FrameRibbonTab, FrameStatusItem } from '../../sdk/frame';
import { Banner, Button, Dialog, EmptyState, I, Icon, IconButton, Menu, Pane, Pill, Ribbon, Skeleton, StatusPill, Tabs, cx, useMediaQuery, useToast, type RibbonGroup } from '../../ds';
import { useShell } from '../context';
import { TypeIcon, folderPath, useVerbs } from '../common';
import { fmtDateTime, fmtRelative } from '../format';
import { R, type EditorParams, type EditorPane } from '../router';
import { IOPanel } from './IOPanel';
import { ChangesPanel } from './ChangesPanel';
import { checkRoute, ownerOfUrn, routeTargetId } from '../../commands/route';
import { lifecycles } from './lifecycle';
import { ext } from '../rt';
import type { LastImpact, PastView } from '../../runtime/runtime';
import { ExternalConsumers, ImpactSummaryView } from '../impactView';
import { activeCommands } from '../commandRegistry';
import { whyStore } from './whyHost';
import { normalizeEditorCommands, unfilteredSource, type EditorCommand } from './transact';
import { allTemplates, roomTemplateOptions, roomsOf, runTemplate } from '../typeTemplates';
import { pickAndImport } from '../import/importHost';
import { ModesStrip, isEmptyComponent } from './ModesStrip';
import { consumerCandidates, planCreateConsumer } from '../../flows/assign';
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

/** E01-F01-S05: the right pane of a split editor area – its own view state, selection shared with the primary. */
export interface SecondaryPane { primaryId: ComponentId; primaryParams: EditorParams; onClose(): void }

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
  const [editingName, setEditingName] = useState(false);
  const typeId = lc?.component.type.id ?? current?.component.type.id ?? '';
  // E34-F01-S02 tablet (768–1279 px): simplified single-row ribbon with overflow; below 1024 px panes overlay the
  // canvas (never pinned) and start closed, so the canvas keeps the full width for pencil work.
  const isTablet = useMediaQuery('(min-width: 768px) and (max-width: 1279px)') && !isPhone;
  const overlayPane = useMediaQuery('(max-width: 1023px)') && !isPhone;
  const paneState = prefsState.panes[typeId] ?? { width: 340, open: !isPhone };
  const [paneOpenPhone, setPaneOpenPhone] = useState(false);
  const paneOpen = isPhone || overlayPane ? paneOpenPhone : paneState.open;
  const setPaneOpen = (v: boolean) => (isPhone || overlayPane ? setPaneOpenPhone(v) : prefs.setPane(typeId, { open: v }));
  const pane: EditorPane = params.pane ?? 'props';
  const [focusMode, setFocusMode] = useState(false);
  const [ribbonTab, setRibbonTab] = useState('home');
  const [editorTabs, setEditorTabs] = useState<{ tabs: FrameRibbonTab[]; home: FrameRibbonGroup[] }>({ tabs: [], home: [] });
  const [statusItems, setStatusItems] = useState<FrameStatusItem[]>([]);
  const [highlight, setHighlight] = useState<Urn[]>([]);
  const [impact, setImpact] = useState<LastImpact | null>(null);
  const [impactModal, setImpactModal] = useState<LastImpact | null>(null);
  const [showWhat, setShowWhat] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detent, setDetent] = useState<0 | 1 | 2>(1);   // phone bottom sheet: peek / half / full

  // ---- past version (read-only engine) ----
  useEffect(() => {
    setPast(null); setPastError(null);
    if (!params.at || !rx.loadAt || snap.current?.workspace.id !== ws) return;
    let live = true;
    rx.loadAt(params.at).then(p => { if (live) setPast(p); }, e => { if (live) setPastError((e as Error).message); });
    return () => { live = false; };
  }, [params.at, ws, !!snap.current]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (current) prefs.touchRecent({ ws, id, name: current.component.name, type: current.component.type.id }); }, [ws, id, !!current]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.pane && isPhone) setPaneOpenPhone(true); }, [params.pane, isPhone]);
  // tab lifecycle: cache the editor's view state when it unmounts (tab switch / navigation)
  useEffect(() => () => lifecycles.deactivate(key), [key]);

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

  // publish the editor's commands for the '>' palette (E01-F02-S02)
  useEffect(() => {
    activeCommands.set({ component: key, typeId, commands: [...editorTabs.home.map(g => ({ g, tab: '' })), ...editorTabs.tabs.flatMap(x => x.groups.map(g => ({ g, tab: x.label })))]
      .flatMap(({ g, tab }) => g.commands.map(c => ({ ...c, group: [tab, g.label].filter(Boolean).join(' › '), disabled: c.disabled || readOnly }))) });
    return () => { if (activeCommands.get()?.component === key) activeCommands.set(null); };
  }, [editorTabs, key, readOnly, typeId]);

  // ---- keyboard: F focus mode, Ctrl F1 ribbon, Ctrl . pane ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // split area: only the pane holding focus reacts to the editor shortcuts
      const paneEl = (e.target as HTMLElement | null)?.closest?.('[data-split-pane]');
      if (paneEl ? paneEl.getAttribute('data-split-pane') !== key : !!secondary) return;
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');
      if (e.key === 'F1' && e.ctrlKey) { e.preventDefault(); prefs.setRibbonSimple(!prefs.get().ribbonSimple); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); setPaneOpen(!paneOpen); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'f' || e.key === 'F') { if ((e.target as HTMLElement)?.closest?.('.mh-editor canvas, .mh-editor svg')) return; setFocusMode(f => !f); }
      if (e.key === 'Escape' && focusMode) setFocusMode(false);
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [paneOpen, focusMode, typeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const guard = useCallback((fn: () => void) => {
    try { fn(); setError(null); }
    catch (e) { const m = (e as Error).message; setError(m); toast({ text: `${t('err.action')} ${m}`, tone: 'danger' }); }
  }, [t, toast]);

  const frame: EditorFrame = useMemo(() => ({
    restored: lifecycles.restored(key),
    registerLifecycle: (l: EditorLifecycle) => lifecycles.register(key, l),
    setRibbon: (tabs: FrameRibbonTab[], home: FrameRibbonGroup[] = []) => setEditorTabs({ tabs, home }),
    setStatus: (items: FrameStatusItem[]) => setStatusItems(items),
    highlight,
    readOnly,
    focusMode,
    prefs: prefsState.display,
    beginInteraction: () => rx.beginInteraction?.(id),
    endInteraction: () => rx.endInteraction?.(),
    dispatchGrouped: (type: string, payload: Json, group: string, opts?: { label?: string }) => {
      if (readOnly) return;
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${id}`, payload, label: opts?.label }, { group: `${key}:${group}` })));
    },
    notify: (message: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => toast({ text: message, tone: tone === 'neutral' ? undefined : tone }),
  }), [key, highlight, readOnly, focusMode, prefsState.display]); // eslint-disable-line react-hooks/exhaustive-deps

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
      if (readOnly) { toast({ text: t('past.readOnly'), tone: 'warning' }); return; }
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${c.id}`, payload, label: opts?.label, claim: opts?.claim })));
    },
    selection: (params.sel ?? []) as Urn[],
    select: (urns: Urn[]) => setParams({ sel: urns.length ? urns : undefined }),
    project: state!,
    blobUrl: path => runtime.blobUrl(path),
    // E07-F01-S03: routed edit to the owning (upstream) component – same bus, same undo stack
    dispatchTo: (component: string, type: string, payload: Json, opts) => {
      if (readOnly) { toast({ text: t('past.readOnly'), tone: 'warning' }); return; }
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
        catch (e) { const m = (e as Error).message; setError(m); toast({ text: `${t('err.action')} ${m}`, tone: 'danger' }); return ''; }
      },
    }),
    ...({ stageFile: (f: File) => runtime.stageFile(c.id, f), notify: (msg: string) => toast({ text: msg }) }),
  };
  const Editor = !planned && plugin ? editorFor(c.type.id, plugin.ui.editor) : null;

  // ---- E03-F03-S03: missing required inputs → dashed placeholder with one primary action ----
  const missing = (m?.ports.inputs ?? []).filter(p => (p.required || p.cardinality === '1' || p.cardinality === '1..n') && !c.connectors.some(k => k.target.port === p.name));
  const sourcesFor = (contract: string) => registry.list().filter(p => p.manifest.ports.outputs.some(o => o.contract.split('@')[0] === contract.split('@')[0])).map(p => s.L(p.manifest.name));

  // ---- "Użyj w nowym składniku": types whose inputs accept one of this component's outputs (port contracts) ----
  const useInLabel = locale === 'pl' ? 'Użyj w nowym składniku' : 'Use in a new component';
  const consumers = readOnly || planned ? [] : consumerCandidates(registry, c.type.id);
  const useInNew = (type: string) => guard(() => {
    const st = runtime.getSnapshot().current;
    if (!st) throw new Error(t('new.workspaceFirst'));
    const plan = planCreateConsumer(st, registry, { source: c.id, type, locale });
    runtime.transact(plan.label, plan.commands as never);
    const where = plan.assigned[0] ? (locale === 'pl' ? ` · przypisano do zadania „${plan.assigned[0].taskName.pl}”` : ` · assigned to task “${plan.assigned[0].taskName.en}”`) : '';
    toast({ text: (locale === 'pl' ? `Utworzono „${plan.name}” połączony z „${c.name}”` : `Created “${plan.name}” connected to “${c.name}”`) + where, tone: 'success', action: { label: t('c.undo'), onClick: () => runtime.undo() } });
    navigate(R.component(ws, plan.id));
  });
  const consumerItems = consumers.map(x => ({ id: 'use-' + x.type, label: typeName(x.type), onSelect: () => useInNew(x.type) }));

  // ---- ribbon ----
  const openIO = () => { setParams({ pane: 'io' }); setPaneOpen(true); };
  const common: Record<string, RibbonGroup[]> = {
    home: [
      { id: 'edit', label: t('rb.edit'), commands: [
        { id: 'undo', label: t('cmd.undo'), icon: I.undo, onClick: () => runtime.undo(), disabled: readOnly || !inEditorScope(snap.undo.at(-1), { ws, id: c.id }), shortcut: 'Ctrl Z' },
        { id: 'redo', label: t('cmd.redo'), icon: I.redo, size: 'small', onClick: () => runtime.redo(), disabled: readOnly || !inEditorScope(snap.redo.at(-1), { ws, id: c.id }), shortcut: 'Ctrl Shift Z' },
        { id: 'name', label: t('ver.name'), icon: I.star, size: 'small', onClick: () => s.overlays.setSave(true), disabled: readOnly, shortcut: 'Ctrl S' },
      ] },
      ...editorTabs.home.map(g => ({ ...g, commands: g.commands.map(x => ({ ...x, disabled: x.disabled || readOnly })) })),
    ],
    insert: [
      { id: 'wire', label: t('rb.wiring'), commands: [
        { id: 'connect', label: t('ed.connect'), icon: I.link, onClick: openIO, disabled: readOnly },
        { id: 'source', label: t('ed.createSource'), icon: I.plug, size: 'small', disabled: readOnly || !m?.ports.inputs.length, onClick: () => {
          // the one unconnected input goes straight to the dialog; with several, the connections panel lists a
          // "Utwórz źródło" per input (the first input is often already connected – e.g. surfaces of Wykończenia)
          const open = m!.ports.inputs.filter(p => !c.connectors.some(k => k.target.port === p.name));
          if (open.length === 1 || m!.ports.inputs.length === 1) { const p = open[0] ?? m!.ports.inputs[0]; s.overlays.openNew({ ws, consumer: { component: c.id, port: p.name, contract: p.contract } }); }
          else openIO();
        } },
        { id: 'import', label: locale === 'pl' ? 'Importuj plik…' : 'Import file…', icon: I.download, size: 'small' as const, disabled: readOnly, onClick: () => pickAndImport({ component: c.id }) },
        { id: 'consumer', label: t('rb.newConsumer'), icon: I.create, size: 'small', disabled: readOnly || !m?.ports.outputs.length, onClick: () => { if (m!.ports.outputs.length > 1) { openIO(); return; } const o = m!.ports.outputs[0]; s.overlays.openNew({ ws, source: { component: c.id, port: o.name, contract: o.contract } }); } },
      ] },
    ],
    // D-R2-05/12: type templates for the selected room ("Łazienka – wykończenie dla R07")
    ...(() => {
      const sel = (params.sel ?? []).map(u => u.split('#').pop()!);
      const entries = sel.length && !readOnly ? allTemplates(registry) : [];
      if (!entries.length || !state) return {} as Record<string, RibbonGroup[]>;
      const room = roomsOf(state, snap.outputs, registry).find(r => sel.includes(r.id));
      if (!room) return {} as Record<string, RibbonGroup[]>;
      return { insert2: [{ id: 'templates', label: locale === 'pl' ? 'Szablony' : 'Templates', commands: entries.map(e => ({
        id: 'tpl-' + e.template.id, label: `${e.template.title[locale]} ${locale === 'pl' ? 'dla' : 'for'} ${room.id}`, icon: I.create, size: 'small' as const,
        onClick: () => guard(() => { const focus = runTemplate(runtime, registry, e, roomTemplateOptions(state, registry, room, locale)); toast({ text: e.template.title[locale] || e.template.title.en, action: { label: t('c.undo'), onClick: () => runtime.undo() } }); navigate(R.component(ws, focus)); }),
      })) }] as RibbonGroup[] } as Record<string, RibbonGroup[]>;
    })(),
    analyze: [
      { id: 'impact', label: t('rb.impact'), commands: [
        { id: 'what', label: t('imp.showWhat'), icon: I.info, onClick: () => setShowWhat(true), disabled: !impact },
        { id: 'compare', label: locale === 'pl' ? 'Porównaj' : 'Compare', icon: I.layout, size: 'small' as const, onClick: () => setParams({ compare: params.compare ? undefined : 'draft|draft' }), active: !!params.compare },
        { id: 'problems', label: t('cmd.problems'), icon: I.problems, size: 'small', onClick: () => s.overlays.setProblems(true) },
        { id: 'canvas', label: t('io.showInCanvas'), icon: I.connections, size: 'small', onClick: () => navigate(R.connections(ws, c.id)) },
        ...(rx.verifyDependsOn ? [{ id: 'verify', label: t('rb.verifyDeps'), icon: I.check, size: 'small' as const, onClick: () => { void rx.verifyDependsOn!().then(ms => toast({ text: ms.length ? ms.map(x => x.message).join('\n') : t('rb.verifyOk'), tone: ms.length ? 'warning' : 'success' })); } }] : []),
      ] },
    ],
    view: [
      { id: 'layout', label: t('rb.layout'), commands: [
        { id: 'focus', label: t('rb.focus'), icon: I.fit, onClick: () => setFocusMode(f => !f), active: focusMode, shortcut: 'F' },
        { id: 'pane', label: t('ed.pane'), icon: I.layout, size: 'small', onClick: () => setPaneOpen(!paneOpen), active: paneOpen, shortcut: 'Ctrl .' },
        { id: 'simple', label: t('rb.simple'), icon: I.chevronDown, size: 'small', onClick: () => prefs.setRibbonSimple(!prefsState.ribbonSimple), active: prefsState.ribbonSimple, shortcut: 'Ctrl F1' },
        { id: 'hist', label: t('ed.changes'), icon: I.history, size: 'small', onClick: () => { setParams({ pane: 'changes' }); setPaneOpen(true); } },
      ] },
    ],
  };
  if (common.insert2) { common.insert = [...common.insert, ...common.insert2]; delete common.insert2; }
  // E-7: editor tabs whose id equals a common tab are merged into it (editor groups first); others become extra tabs.
  const lock = (g: RibbonGroup): RibbonGroup => ({ ...g, commands: g.commands.map(x => ({ ...x, disabled: x.disabled || readOnly })) });
  for (const et of editorTabs.tabs) if (common[et.id] && et.id !== 'home') common[et.id] = [...et.groups.map(lock), ...common[et.id]];
  const ribbonTabs = [
    { id: 'home', label: t('rb.home') }, { id: 'insert', label: t('rb.insert') }, { id: 'analyze', label: t('rb.analyze') }, { id: 'view', label: t('rb.view') },
    ...editorTabs.tabs.filter(x => !common[x.id] || x.id === 'home').map(x => ({ id: `x:${x.id}`, label: x.label })),
  ];
  const groups: RibbonGroup[] = ribbonTab.startsWith('x:')
    ? (editorTabs.tabs.find(x => `x:${x.id}` === ribbonTab)?.groups ?? []).map(g => ({ ...g, commands: g.commands.map(x => ({ ...x, disabled: x.disabled || readOnly })) }))
    : common[ribbonTab] ?? common.home;

  // owner banner: selected elements owned by another component (routed edits write there)
  const owners = [...new Set((params.sel ?? []).map(u => ownerOfUrn(u)).filter((x): x is string => !!x && x !== c.id))];

  const startResize = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = paneState.width;
    const move = (ev: PointerEvent) => prefs.setPane(typeId, { width: Math.max(260, Math.min(640, w0 + (x0 - ev.clientX))) });
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };

  return (
    <div className={cx('sh-editor', focusMode && 'is-focus', readOnly && 'is-readonly')}>
      {!focusMode && (
        <header className="sh-edhead">
          <TypeIcon typeId={c.type.id} tinted size={20} />
          <div className="sh-edhead__title">
            {editingName && !readOnly ? (
              <input className="sh-edhead__input" defaultValue={c.name} autoFocus aria-label={t('c.name')}
                onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.name) guard(() => runtime.renameComponent(c.id, v)); setEditingName(false); }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingName(false); }} />
            ) : <h1 className="sh-edhead__name" onDoubleClick={() => setEditingName(true)} title={t('c.rename')}>{c.name}</h1>}
            {!isPhone && <span className="sh-edhead__type">{typeName(c.type.id)}</span>}
          </div>
          {/* phone: options live in the bottom bar – the header has no room and squeezed the radiogroup to 32 px */}
          {isOptionsPlugin(plugin) && !isPhone ? (
            <Suspense fallback={null}><OptionsBar plugin={plugin!} lc={lc} variants={(outputs[c.id] ?? {}).variants as never} locale={locale} readOnly={readOnly}
              dispatch={(type, payload, label) => guard(() => runtime.dispatch({ type, target: `${ws}/${c.id}`, payload: payload as Json, label }))}
              onCompare={(a, b) => setParams({ compare: `${a}|${b}` })} /></Suspense>
          ) : !isPhone && <Pill glyph="◇" title={t('ed.variantHint')}>{t('ed.variantBase')}</Pill>}
          <StatusPill freshness={status?.freshness} locale={locale} />
          {!isPhone && <button type="button" className="sh-edhead__ver ds-num" onClick={() => { setParams({ pane: 'changes' }); setPaneOpen(true); }}>v{c.type.version} · {readOnly ? t('past.version', { v: params.at!, at: past?.at ? fmtDateTime(past.at, locale) : '' }) : t('ed.editingAt', { t: fmtRelative(c.lifecycle.modified.at, locale) })}</button>}
          <span className="ds-grow" />
          {!isPhone && !readOnly && <IconButton icon={I.edit} label={t('c.rename')} onClick={() => setEditingName(true)} />}
          {secondary && <IconButton icon={I.close} label={locale === 'pl' ? 'Zamknij podział' : 'Close split'} onClick={secondary.onClose} />}
          <IconButton icon={I.info} label={locale === 'pl' ? 'Szczegóły składnika' : 'Component details'} active={!!params.details} onClick={() => setParams({ details: params.details ? undefined : 'overview' })} />
          <IconButton icon={I.connections} label={t('ed.openCanvas')} onClick={() => navigate(R.connections(ws, c.id))} />
          <IconButton icon={paneOpen ? I.chevronRight : I.chevronLeft} label={t('ed.pane')} active={paneOpen} onClick={() => setPaneOpen(!paneOpen)} aria-keyshortcuts="Control+." />
          {consumerItems.length > 0 && current && (
            <Menu label={useInLabel} icon={I.create} items={consumerItems} trigger={({ toggle, ref, open: o }) => (
              <button ref={ref} type="button" className="ds-btn ds-btn--secondary ds-btn--sm" aria-haspopup="menu" aria-expanded={o} aria-label={useInLabel} title={useInLabel} data-use-in-new onClick={toggle}>
                <Icon d={I.create} size={16} />{!isPhone && <span className="ds-btn__label">{useInLabel}</span>}
              </button>)} />
          )}
          {!readOnly && current && <Menu label={t('c.more')} items={[
            ...verbs.items(current, { exclude: ['open'] }),
            ...(consumerItems.length ? [{ id: 'use-sep', label: '', separator: true }, ...consumerItems.map(x => ({ ...x, label: `${useInLabel}: ${x.label}` }))] : []),
          ]} />}
        </header>
      )}
      {!focusMode && !isPhone && (
        <Ribbon label={t('rb.label')} tabs={ribbonTabs} activeTab={ribbonTab} onTab={setRibbonTab} groups={groups}
          simplified={prefsState.ribbonSimple || isTablet} overflow={isTablet} onSimplified={v => prefs.setRibbonSimple(v)} />
      )}
      {readOnly && (
        <div className="sh-pastbar" role="status">
          <Banner tone="warning" glyph="🕑" action={<>
            {rx.restoreFrom && current && <Button size="sm" variant="primary" icon={I.restore} onClick={() => { void rx.restoreFrom!(params.at!, c.id).then(() => { setParams({ at: undefined }); toast({ text: t('chg.restored'), action: { label: t('c.undo'), onClick: () => runtime.undo() } }); }, e => toast({ text: (e as Error).message, tone: 'danger' })); }}>{t('past.restore')}</Button>}
            <Button size="sm" onClick={() => setParams({ at: undefined })}>{t('past.back')}</Button></>}>
            {t('past.banner', { at: past?.at ? fmtDateTime(past.at, locale) : params.at! })}
          </Banner>
        </div>
      )}
      {!readOnly && missing.length > 0 && !planned && (
        <div className="sh-missing" role="note">
          <span className="sh-missing__text">
            {missing.map(p => t('ed.missingInput', { port: s.L(p.label), sources: sourcesFor(p.contract).slice(0, 2).join(t('c.or')) || t('ed.anySource') })).join(' · ')}
          </span>
          <Button size="sm" variant="primary" icon={I.link} onClick={openIO}>{t('ed.connect')}</Button>
        </div>
      )}
      {error && !readOnly && <div className="sh-edheaderr"><Banner tone="danger" glyph="✕" action={<IconButton size="sm" icon={I.close} label={t('c.close')} onClick={() => setError(null)} />}>{t('err.kept')} <details><summary>{t('err.details')}</summary>{error}</details></Banner></div>}
      {!readOnly && plugin && !planned && isEmptyComponent(plugin, lc, outputs[lc.component.id] ?? {}) && (
        <ModesStrip key={lc.component.id} plugin={plugin} lc={lc} onYaml={() => { setParams({ pane: 'yaml' }); setPaneOpen(true); }} onForm={() => { setParams({ pane: 'props' }); setPaneOpen(true); }} />
      )}
      <div className="sh-edbody">
        <main className="sh-edmain" aria-label={c.name}>
          {Editor ? (
            <EditorBoundary resetKey={c.type.id + (params.at ?? '')} fallback={e => <FallbackEditor kind="error" detail={e.message} />}>
              <Suspense fallback={<div className="sh-page"><Skeleton rows={3} height={88} /><p className="ds-hint">{t('ed.loading')}</p></div>}>
                {params.details
                  ? <DetailsPage lc={lc} tab={params.details} onTab={d => setParams({ details: d })} onOpenEditor={() => setParams({ details: undefined })} />
                  : params.compare && plugin
                  ? <CompareView plugin={plugin} lc={lc} inputs={inputs} draftOutputs={outputs[c.id] ?? {}} param={params.compare} onChange={v => setParams({ compare: v })} onClose={() => setParams({ compare: undefined })} />
                  : <div className="mh-editor" data-readonly={readOnly || undefined}><Editor key={params.at ?? 'live'} {...props} /></div>}
              </Suspense>
            </EditorBoundary>
          ) : <FallbackEditor kind={plugin ? 'planned' : 'unknown'} onIO={openIO} typeId={c.type.id} />}
        </main>
        {paneOpen && !focusMode && overlayPane && <button type="button" className="sh-edpane__scrim" aria-label={t('c.close')} onClick={() => setPaneOpen(false)} />}
        {paneOpen && !focusMode && (
          <div className={cx('sh-edpane', isPhone && 'is-sheet', isPhone && `is-detent-${detent}`, overlayPane && 'is-overlay')} style={isPhone ? undefined : { width: overlayPane ? Math.min(paneState.width, 380) : paneState.width }}>
            {!isPhone && <div className="sh-edpane__resize" role="separator" aria-orientation="vertical" aria-label={t('ed.resize')} aria-valuenow={paneState.width} aria-valuemin={260} aria-valuemax={640} tabIndex={0}
              onPointerDown={startResize}
              onKeyDown={e => { if (e.key === 'ArrowLeft') prefs.setPane(typeId, { width: Math.min(640, paneState.width + 20) }); if (e.key === 'ArrowRight') prefs.setPane(typeId, { width: Math.max(260, paneState.width - 20) }); }} />}
            {isPhone && <button type="button" className="sh-sheetgrab" aria-label={t('ed.sheetHeight')} onClick={() => setDetent(d => ((d + 1) % 3) as 0 | 1 | 2)}><span className="ds-sheet__grab" aria-hidden="true" /></button>}
            <Pane title={t('ed.pane')} width={isPhone ? undefined : paneState.width} actions={<IconButton size="sm" icon={I.close} label={t('c.close')} onClick={() => setPaneOpen(false)} />}>
              <div className="sh-edpane__tabs">
                <Tabs size="sm" label={t('ed.pane')} value={pane} onChange={p => setParams({ pane: p as EditorPane })}
                  items={[{ id: 'props', label: t('ed.props') }, { id: 'io', label: t('ed.io'), count: missing.length || undefined }, { id: 'yaml', label: 'YAML' }, { id: 'changes', label: t('ed.changes') }]} />
              </div>
              {pane === 'props' && <PropsPanel lc={lc} owners={owners} readOnly={readOnly} />}
              {pane === 'io' && !readOnly && <IOPanel id={c.id} onHighlight={setHighlight} />}
              {pane === 'io' && readOnly && <p className="ds-hint" style={{ padding: 16 }}>{t('past.ioReadOnly')}</p>}
              {pane === 'changes' && <ChangesPanel id={c.id} onShowAt={v => setParams({ at: v })} />}
              {pane === 'yaml' && plugin && <Suspense fallback={<Skeleton rows={4} />}><YamlPanel lc={lc} plugin={plugin} readOnly={readOnly} /></Suspense>}
            </Pane>
          </div>
        )}
      </div>
      {isPhone && !focusMode && !readOnly && <PhoneToolbar groups={[...editorTabs.home, ...editorTabs.tabs.flatMap(x => x.groups)]} onIO={openIO} />}
      {!isPhone && (
        <footer className="sh-statusbar" aria-label={t('sb.label')}>
          <span className="sh-statusbar__items">{statusItems.map(x => <span key={x.id} className={cx('sh-sbitem', x.tone && `is-${x.tone}`)}>{x.text}</span>)}</span>
          <span className="ds-grow" />
          <span className="sh-statusbar__impact" role="status" aria-live="polite">
            {impact && !readOnly && (() => {
              const n = new Set(impact.summary.items.filter(i => i.component !== c.id).map(i => i.component)).size;
              return <>{n ? t('imp.updated', { n }) : t('imp.none')} · <button type="button" className="sh-link" onClick={() => runtime.undo()}>{t('c.undo')}</button>{(impact.summary.items.length > 0 || impact.summary.problemsAdded.length > 0) && <> · <button type="button" className="sh-link" onClick={() => setShowWhat(true)}>{t('imp.showWhat')}</button></>}</>;
            })()}
          </span>
          <span className="sh-sbitem">{t(`units.${prefsState.display.units}` as 'units.mm')}</span>
        </footer>
      )}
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
    </div>
  );
}

function FallbackEditor({ kind, onIO, detail, typeId }: { kind: 'planned' | 'unknown' | 'error'; onIO?(): void; detail?: string; typeId?: string }) {
  const { t, registry, L } = useShell();
  const m = typeId ? registry.get(typeId)?.manifest : undefined;
  // E03-F03-S03: designed empty state per type from the manifest – one sentence, one primary action
  return (
    <div className="sh-page">
      <EmptyState icon={kind === 'planned' ? I.layout : I.problems}
        title={kind === 'planned' ? (m ? L(m.name) : t('c.planned')) : kind === 'error' ? t('ed.loadError') : t('c.unknownType')}
        text={kind === 'planned' ? `${m ? L(m.description) + ' ' : ''}${t('ed.fallbackPlanned')}` : kind === 'error' ? t('ed.loadErrorWhat') : t('ed.fallbackUnknown')}
        primary={onIO && <Button variant="primary" icon={I.link} onClick={onIO}>{t('ed.io')}</Button>} />
      {detail && <details className="sh-errdetails"><summary>{t('err.details')}</summary><code>{detail}</code></details>}
    </div>
  );
}

function PropsPanel({ lc, owners, readOnly }: { lc: LoadedComponent; owners: string[]; readOnly: boolean }) {
  const { t, snap, locale, typeName, registry, L, navigate } = useShell();
  const c = lc.component;
  const m = registry.get(c.type.id)?.manifest;
  const ws = c.workspace;
  const rows: [string, ReactNode][] = [
    [t('c.name'), c.name],
    [t('c.type'), typeName(c.type.id)],
    [t('c.id'), <code key="id">{c.id}</code>],
    [t('c.version'), c.type.version],
    [t('c.folder'), c.folder ? folderPath(snap.current?.workspace.folders ?? [], c.folder) : t('c.noFolder')],
    [t('c.created'), fmtDateTime(c.lifecycle.created.at, locale)],
    [t('c.modified'), fmtDateTime(c.lifecycle.modified.at, locale)],
  ];
  return (
    <div className="sh-props">
      {owners.map(o => {
        const oc = snap.current?.components[o]?.component;
        return (
          <Banner key={o} tone="accent" glyph="↗" action={<Button size="sm" onClick={() => navigate(R.component(ws, o))}>{t('c.open')}</Button>}>
            {t('ed.ownedBy', { type: oc ? typeName(oc.type.id) : o, name: oc?.name ?? o })}
          </Banner>
        );
      })}
      {readOnly && <Banner tone="warning" glyph="🕑">{t('past.readOnly')}</Banner>}
      {m && <p className="ds-hint" style={{ margin: 0 }}>{L(m.description)}</p>}
      <dl className="sh-kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
      {c.description && <p style={{ margin: 0 }}>{c.description}</p>}
      <h3 className="ds-caps">{t('ed.parts')}</h3>
      <ul className="sh-plainlist">{c.parts.map(p => <li key={p.path}><code>{p.path}</code></li>)}{!c.parts.length && <li className="ds-muted">—</li>}</ul>
      {c.lifecycle.locked && <Banner tone="warning" glyph="🔒">{c.lifecycle.locked.reason}</Banner>}
    </div>
  );
}

/** Phone: inside editors the bottom nav becomes the editor toolbar – max 5 tools + More (E34-F01-S01). */
function PhoneToolbar({ groups, onIO }: { groups: FrameRibbonGroup[]; onIO(): void }) {
  const { t, runtime, snap } = useShell();
  const cmds = groups.flatMap(g => g.commands);
  const base = [
    { id: 'undo', label: t('cmd.undo'), icon: I.undo, onClick: () => runtime.undo(), disabled: !snap.undo.length },
    ...cmds,
  ];
  const shown = base.slice(0, 4), more = [...base.slice(4), { id: 'io', label: t('ed.io'), icon: I.link, onClick: onIO }];
  return (
    <nav className="sh-edtoolbar" aria-label={t('ed.toolbar')}>
      {shown.map(c => (
        <button key={c.id} type="button" className={cx('sh-edtoolbar__btn', 'active' in c && c.active && 'is-active')} disabled={c.disabled} aria-pressed={'active' in c ? c.active : undefined} onClick={c.onClick}>
          <span aria-hidden="true" className="sh-edtoolbar__icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={c.icon} /></svg></span>
          <span>{c.label}</span>
        </button>
      ))}
      <Menu label={t('c.more')} items={more.map(c => ({ id: c.id, label: c.label, icon: c.icon, disabled: c.disabled, onSelect: c.onClick }))} />
    </nav>
  );
}
