// Component editor host – data wiring for ONE part editor (ux-v2 plan S2). It loads the component (live or a past
// version ?at=), builds the EditorProps + EditorFrame the plugin receives, guards dispatches, tracks the impact of the
// user's own changes, and renders the v2 frame (./v2/EditorFrameV2): ribbon → canvas → one pane → status bar.
//
// Chrome comes from the editor's own declaration (frame.setChrome / useEditorChrome, sdk/chrome.ts); a part without
// one (planned or unknown type, an editor before its first commit) shows the host's part commands only. Host-owned:
// Undo/Redo, Basic | Pro, the pane switcher, Check and Comments panes, the status bar's right side, part commands
// (rename, edit as text, dependencies, history … → Ctrl K, dialog-sized until S5 gives them a home).
// Routed edits (dispatchTo, E07-F01-S03), the tab lifecycle (E01-F01-S04) and split view (SplitHost) are wired here.
import { check as checkStep, doneMessage, issueOf, scopedStep } from '../undoScope';
import { notifier, notify } from '../notify/notify';
import { PartBanner } from '../notify/PartBanner';
import { ownCopyCommand, sharedOf } from '../share/mark';
import { lockedName as lockedNameOf, lockedTo, houseHasRooms, planIsEmpty, roomSettingsOf, unlockCommand } from '../rooms/plan';
import { decidePart } from './v2/partDecision';
import { builderFor, markStartedBlank, startedBlank } from '../firstOpen';
import '../../sdk/ui/editors.css';
import { Component as ReactComponent, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { ComponentId, Json, LoadedComponent, Problem, ProjectState, Urn } from '../../core/model';
import type { EditorProps, ResolvedInputs, TypeRegistry } from '../../sdk/plugin';
import type { RuntimeSnapshot } from '../../core/runtime';
import type { EditorFrame, EditorLifecycle } from '../../sdk/frame';
import type { ObjectAnchor } from '../../sdk/chrome';
import type { ChromeCommand, EditorChrome, PaneId } from '../../sdk/chrome';
import { msg, type Text } from '../../sdk/i18n';
import { fixCommand } from '../../sdk/problems';
import { Banner, Button, Dialog, EmptyState, I, IconButton, Input, Skeleton, StateView, useMediaQuery } from '../../sdk/ui/kit';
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
import { layoutRibbon } from './v2/ribbonLayout';
import { enforceLimits, withMoreTools } from './v2/chromeLimits';
import { useLastPane } from './v2/editorPrefs';
import { createChromeSlot, type ChromeSlot } from './v2/chromeSlot';
import { createToolKeys, toolKeyTarget } from './v2/toolKeys';
import { SelectionRemarks } from './v2/panes/SelectionRemarks';
import { CheckPane, groupRemarks } from './v2/panes/CheckPane';
import { PartProps } from './v2/panes/PartProps';
import { useEditMode } from './useEditMode';
import { ViewModeSwitch } from './ViewModeSwitch';
import { hasViewModes } from '../viewModes';
import { editMode } from '../editMode';
import type { StatusReport } from './v2/StatusBar';
// S6p: the phone part viewer loads with the phone shell chunk
const PartViewer = lazy(() => import('../phone/PartViewer'));
const YamlPanel = lazy(() => import('./YamlPanel').then(m => ({ default: m.YamlPanel })));
// R2 views loaded on demand (keep the shell bundle within budget)
const CompareView = lazy(() => import('./CompareView').then(m => ({ default: m.CompareView })));
const RoomStart = lazy(() => import('../rooms/RoomStart').then(m => ({ default: m.RoomStart })));
const DetailsPage = lazy(() => import('./DetailsPage').then(m => ({ default: m.DetailsPage })));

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
type HostDialog = 'rename' | 'deps' | 'text' | 'history' | 'room' | null;
const EMPTY_SEL: Urn[] = [];

/** The open pane's content: re-renders when the editor re-renders with the same visible chrome (chromeSlot tick). */
function SlotPane({ slot, render }: { slot: ChromeSlot; render(): ReactNode }) {
  useSyncExternalStore(slot.subscribeTick, slot.tick, slot.tick);
  return <>{render()}</>;
}

/** A new item (created in the last two minutes, first opening) or nothing in it yet (a room on its own floor with nothing drawn):
 *  it opens in Edit, like a new report in Power BI (./useEditMode). */
function isEmptyItem(lc: LoadedComponent, plugin: ReturnType<TypeRegistry['get']>, snap: RuntimeSnapshot): boolean {
  // created in the last two minutes (the New item gallery, a template, Use in a new item …), on its first opening
  const created = Date.parse(lc.component.lifecycle.created?.at ?? '');
  if (Number.isFinite(created) && Date.now() - created < 120_000 && !editMode.opened.has(`${snap.current?.workspace.id}/${lc.component.id}`)) return true;
  const roomPlan = roomSettingsOf(lc.component.settings)?.plan;
  if (roomPlan && snap.current && planIsEmpty(snap.current, roomPlan)) return true;
  if (!plugin || plugin.manifest.maturity === 'planned' || lc.component.lifecycle.planned) return false;
  return isEmptyComponent(plugin, lc, (snap.outputs[lc.component.id] ?? {}) as Record<string, unknown>);
}

/** View mode keeps an item's Export (reading, not editing: #707 "Export is on the floor plan ribbon"); its other
 *  trailing commands are edits and come back with Edit. */
const viewExports = (tr: ChromeCommand[] | undefined) => { const out = tr?.filter(c => /(^|\.)export$/.test(c.id)); return out?.length ? out : undefined; };

/** E01-F01-S05: the right pane of a split editor area – its own view state, selection shared with the primary. */

export interface SecondaryPane { primaryId: ComponentId; primaryParams: EditorParams; onClose(): void; /** #823 view modes */ viewMode?: 'split' | '3d' | 'dollhouse'; viewLevel?: string }

export function EditorHost({ ws, id, params: routeParams, secondary }: { ws: string; id: ComponentId; params: EditorParams; secondary?: SecondaryPane }) {
  const s = useShell();
  const [localParams, setLocalParams] = useState<EditorParams>({});
  const params: EditorParams = secondary ? { ...localParams, sel: secondary.primaryParams.sel } : routeParams;
  const { t, snap, registry, runtime, navigate, locale, isPhone, prefs, prefsState, typeName } = s;
  const rx = ext(runtime);
  /** Editor (canvas/tool) changes carry authoring mode 'draw' (AUTHORING-MODES rule 2). */
  /** Changes made from this editor carry `meta.origin` = this part: routed edits (a façade's dispatchTo / transact, a
   *  fix of a member's remark) are this part's own for per-part undo (runtime/partUndo.ts). */
  const own = <T,>(fn: () => T): T => (rx.withOrigin ? rx.withOrigin(id, fn) : fn());
  const drawn = <T,>(fn: () => T): T => own(() => (rx.withMode ? rx.withMode({ mode: 'draw' }, fn) : fn()));
  const verbs = useVerbs();
  const key = `${ws}/${id}`;
  const current = snap.current?.workspace.id === ws ? snap.current.components[id] : undefined;
  const [past, setPast] = useState<PastView | null>(null);
  const [pastError, setPastError] = useState<string | null>(null);
  const lc: LoadedComponent | undefined = params.at ? past?.state.components[id] : current;
  // S6p: the phone views parts read-only (spec §11) – frame.readOnly is forced there, so editors need no phone code
  const pastView = !!params.at;
  // feature 7: a room built from an inspiration stays locked (its tool and its own floor plan) until unlocked
  const lockTool = current && (lockedTo(current.component.settings) ? current
    : Object.values(snap.current?.components ?? {}).find(o => !o.component.lifecycle.deleted && roomSettingsOf(o.component.settings)?.plan === id && lockedTo(o.component.settings)));
  const lockedName = lockTool ? lockedTo(lockTool.component.settings) : undefined;
  // feature 9: a view-only shared copy opens read-only until "Make it my own"
  const shared = snap.current?.workspace.id === ws ? sharedOf(snap.current.workspace.settings as Record<string, unknown> | undefined) : undefined;
  const lockedRO = pastView || isPhone || !!lockedName || !!shared?.readOnly;
  // View / Edit mode (./useEditMode): an item opens in View; changes only in Edit
  const startsEmpty = !!current && !pastView && isEmptyItem(current, registry.get(current.component.type.id), snap);
  const modes = useEditMode({ ws, id, name: current?.component.name ?? id, enabled: !secondary && !lockedRO, startsEmpty,
    report: text => notify({ kind: 'result', text }) });
  // a split's second pane follows the primary item's mode
  const viewMode = !lockedRO && !(modes.editing || (!!secondary && editMode.isEditing(ws, secondary.primaryId)));
  const readOnly = lockedRO || viewMode;
  const typeId = lc?.component.type.id ?? current?.component.type.id ?? '';
  // below 1024 px the pane overlays the canvas (never pinned) and starts closed
  const overlayPane = useMediaQuery('(max-width: 1023px)') && !isPhone;
  const paneState = prefsState.panes[typeId] ?? { open: !isPhone };
  // the user's own width (resized with the splitter); the old fixed default 340 counts as "not resized"
  const paneWidth = paneState.width && paneState.width !== 340 ? paneState.width : undefined;
  const [paneOpenLocal, setPaneOpenLocal] = useState(false);
  const paneOpen = isPhone || overlayPane ? paneOpenLocal : paneState.open;
  const setPaneOpen = (v: boolean) => (isPhone || overlayPane ? setPaneOpenLocal(v) : prefs.setPane(typeId, { open: v }));
  const mode = prefsState.mode;
  const setMode = prefs.setMode;
  const [focusMode, setFocusMode] = useState(false);
  // the user's tab, remembered against the editor's activeTab at click time: a new activeTab from the editor wins
  const [ribbonTab, setRibbonTab] = useState<{ id: string; forActive: string | undefined }>({ id: '', forActive: undefined });
  // what the editor published (tagged with the part key – switching parts of one type never loses the new chrome)
  const slot = useMemo(() => createChromeSlot(), []);
  slot.use(key, true);
  const shape = useSyncExternalStore(slot.subscribeShape, slot.shape, slot.shape);
  const v2Chrome: EditorChrome | null = shape.chrome;
  const anchors = useMemo(() => ({ subscribe: slot.subscribeAnchor, get: slot.anchor }), [slot]);
  const toolKeys = useMemo(() => createToolKeys(), []);
  const notices = useSyncExternalStore(notifier.subscribe, notifier.get, notifier.get);
  /** The last report with Undo: its notifier seq and the changeset it undoes (Undo hides once that is not the top). */
  const lastReport = useRef<{ seq: number; cs?: string } | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [dialog, setDialog] = useState<HostDialog>(null);
  const [blankTick, setBlankTick] = useState(0);   // #751: re-render after "Start blank"
  const revealRef = useRef<((urns: Urn[]) => void) | null>(null);
  const [highlight, setHighlight] = useState<Urn[]>([]);
  const [impact, setImpact] = useState<LastImpact | null>(null);
  const [showWhat, setShowWhat] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** An editor's own failure message (frame.notify 'danger'): the status bar of THIS part, never a page banner that
   *  pushes the layout and follows the user to other pages. Remarks belong to the Check pane. */
  const [alert, setAlert] = useState<{ text: string; seq: number } | null>(null);
  useEffect(() => { if (!alert) return; const h = setTimeout(() => setAlert(a => (a?.seq === alert.seq ? null : a)), REPORT_MS); return () => clearTimeout(h); }, [alert]);
  useEffect(() => { setAlert(null); }, [key]);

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
  // the editor status bar owns the notifier's status slot while it is mounted (desktop)
  useEffect(() => (isPhone ? undefined : notifier.claimStatus()), [isPhone]);
  useEffect(() => { const st = notices.status; if (!st) return; const h = setTimeout(() => notifier.clearStatus(st.seq), REPORT_MS); return () => clearTimeout(h); }, [notices.status]);

  // ---- impact after each own changeset (E06-F03-S02) ----
  const mountedTop = useRef(snap.undo.at(-1)?.id);       // only changesets made while this editor is open
  const topId = snap.undo.at(-1)?.id;
  const topMine = !!topId && (rx.ownsChangeset ? rx.ownsChangeset(topId, id) : snap.undo.at(-1)!.commands.some(c => c.target === key));
  useEffect(() => {
    if (!topId || !topMine || !rx.lastImpact || readOnly || topId === mountedTop.current) { setImpact(null); return; }
    let live = true;
    const h = setTimeout(() => {
      void rx.lastImpact!().then(li => {
        if (!live || !li || li.changeset.id !== topId) return;
        setImpact(li);
        const threshold = Number(snap.current?.workspace.settings.impactThresholdPLN ?? IMPACT_THRESHOLD_DEFAULT);
        if (li.orphaned?.length || li.pinnedDependents.length || li.lockedChanged.length || Math.abs(li.costDelta) > threshold) raiseImpactDecision.current(li);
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
  useEffect(() => { if (params.pane) openPane(params.pane); }, [params.pane]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.dialog) setDialog(params.dialog); }, [params.dialog]);
  /** "Join the house" across workspaces: offered only when another workspace really has a house room (read lazily). */
  const [otherHouse, setOtherHouse] = useState(false);
  const otherWs = snap.workspaces.filter(w => w.id !== ws && w.kind === 'house').map(w => w.id).join(',');
  const ownPlan = roomSettingsOf(lc?.component.settings)?.plan;
  useEffect(() => {
    setOtherHouse(false);
    if (!ownPlan || !otherWs) return;
    let live = true;
    void import('../rooms/bring').then(m => m.anyHouseRooms(runtime, registry, otherWs.split(','))).then(v => { if (live) setOtherHouse(v); }, () => undefined);
    return () => { live = false; };
  }, [ws, id, ownPlan, otherWs]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- keyboard: F focus mode, Esc leaves it (F6, Ctrl ., Alt F10 live in the frame) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const paneEl = (e.target as HTMLElement | null)?.closest?.('[data-split-pane]');
      if (paneEl ? paneEl.getAttribute('data-split-pane') !== key : !!secondary) return;
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      // S3: a key the editor already used (the second key of the 'Z F' Zoom-to-fit sequence, an Esc that cancelled a
      // tool) neither toggles nor leaves focus mode
      if (e.defaultPrevented) return;
      if (e.key === 'f' || e.key === 'F') { if ((e.target as HTMLElement)?.closest?.('.mh-editor canvas, .mh-editor svg')) return; setFocusMode(f => !f); }
      if (e.key === 'Escape' && focusMode) setFocusMode(false);
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [focusMode, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl K entries of this editor, computed in render (after the early returns), published after commit
  const paletteRef = useRef<ActiveCommand[] | null>(null);
  useEffect(() => { if (paletteRef.current) activeCommands.set({ component: key, typeId, commands: paletteRef.current }); });
  useEffect(() => () => { if (activeCommands.get()?.component === key) activeCommands.set(null); }, [key]);

  // ---- stable callbacks: everything the editor and the frame call goes through `live` (latest render's values), so
  // their identities never change and editors' effects / memos are not re-run by the host's re-renders ----
  // #845: a blocked edit says why, once per attempt (a held key or a drag repeats within the second): View mode names
  // the way out and offers Edit; a past version or the phone viewer says it cannot be changed
  const lastBlocked = useRef(0);
  const blocked = () => {
    const now = Date.now();
    if (now - lastBlocked.current < 1000) return;
    lastBlocked.current = now;
    if (viewMode) notify({ kind: 'transient', text: t('edm.viewReason'), ...(modes.enter ? { action: { label: t('edm.edit'), run: modes.enter } } : {}) });
    else notify({ kind: 'transient', text: t(pastView ? 'past.readOnly' : 'ph.viewer.readOnly') });
  };
  const live = useRef({ readOnly, ws, id, key, locale, t, isPhone, secondary, blocked, setError: (_: string | null) => undefined as void, setAlert: (_: { text: string; seq: number } | null) => undefined as void });
  live.current = { ...live.current, readOnly, ws, id, key, locale, t, isPhone, secondary, blocked, setError, setAlert };
  // #845: typing into a read-only field of this item (Properties in View mode) says why, like any other blocked edit
  useEffect(() => {
    if (!readOnly || secondary) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el || !('readOnly' in el) || !el.readOnly || !el.closest('.sh-editor')) return;
      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') live.current.blocked();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [readOnly, secondary]);
  const scope = () => ({ page: 'component', ws: live.current.ws, id: live.current.id });
  const stable = useMemo(() => {
    const guard = (fn: () => void) => { try { fn(); live.current.setError(null); } catch (e) { live.current.setError((e as Error).message); } };
    /** Undo / redo limited to this part's changes (undoScope); out of scope → a status message. */
    const nameOf = (part: string) => (part ? runtime.getSnapshot().current?.components[part]?.component.name ?? part : live.current.t('undo.projectPart'));
    /** Undo / redo of this part's own changes (per-part undo); `changeset` = exactly that change. A refused step → a
     *  status message saying why (e.g. "Undo first: … in …"); nothing changes. */
    const step = (dir: 'undo' | 'redo', changeset?: string) => {
      // SHL-NOTE-004: a step that was taken names itself, replacing the report of the change it undid
      const say = (m: { key: string; params?: Record<string, string> }) => notify({ kind: 'result', text: live.current.t(m.key as never, m.params as never) });
      const issue = scopedStep(runtime as never, scope() as never, dir, nameOf, changeset, cs => say(doneMessage(dir, cs)));
      if (issue) say(issue);
    };
    /** Result of the user's own action → status bar; Undo stays bound to the change it reports. */
    const report = (text: Text, opts?: { undo?: boolean }) => {
      const cs = opts?.undo ? runtime.getSnapshot().undo.at(-1)?.id : undefined;
      notify({ kind: 'result', text: msg(live.current.locale, text), ...(cs ? { undo: () => step('undo', cs) } : {}) });
      const st = notifier.get().status;
      lastReport.current = st ? { seq: st.seq, cs } : null;
    };
    /** frame.notify / props.notify (spec §7): results → status bar, warnings → the single message, failures → banner. */
    const routeNotify = (message: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => {
      if (!tone || tone === 'neutral' || tone === 'success') report(message);
      else if (tone === 'warning') notify({ kind: 'transient', text: message });
      else live.current.setAlert({ text: message, seq: Date.now() });
    };
    /** hostExtras.decide (S4c): a decision about this part → Notifications + its banner. */
    const decide = (d: Parameters<typeof decidePart>[2]) => decidePart(notifier, live.current.id, d);
    return { guard, step, report, routeNotify, decide, nameOf };
  }, [runtime]); // eslint-disable-line react-hooks/exhaustive-deps
  const { guard } = stable;
  const raiseImpactDecision = useRef((_: LastImpact) => undefined as void);
  const openPaneRef = useRef((_: PaneId | null) => undefined as void);
  openPaneRef.current = openPane;

  const frame: EditorFrame = useMemo(() => ({
    restored: lifecycles.restored(key),
    registerLifecycle: (l: EditorLifecycle) => lifecycles.register(key, l),
    highlight,
    readOnly,
    blocked: () => live.current.blocked(),
    focusMode,
    prefs: prefsState.display,
    beginInteraction: () => { setInteracting(true); rx.beginInteraction?.(id); },
    endInteraction: () => { setInteracting(false); rx.endInteraction?.(); },
    dispatchGrouped: (type: string, payload: Json, group: string, opts?: { label?: string }) => {
      if (live.current.readOnly) return;
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${id}`, payload, label: opts?.label }, { group: `${key}:${group}` })));
    },
    notify: stable.routeNotify,
    // v2 (sdk/chrome.ts)
    setChrome: (c: EditorChrome | null) => slot.setChrome(key, c),
    setObjectAnchor: (a: ObjectAnchor | null) => slot.setAnchor(key, a),
    mode,
    openPane: (p: PaneId | null) => openPaneRef.current(p),
    report: stable.report,
    onReveal: (h: (urns: Urn[]) => void) => { revealRef.current = h; return () => { if (revealRef.current === h) revealRef.current = null; }; },
  }), [key, highlight, readOnly, focusMode, prefsState.display, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // EditorProps callbacks with stable identities (they read the latest render through `handlers`)
  const handlers = useRef<Partial<Pick<EditorProps, 'dispatch' | 'select' | 'dispatchTo' | 'openComponent' | 'explain' | 'outputOf' | 'sourcePayload' | 'transact' | 'blobUrl'>>>({});
  const stableProps = useMemo(() => ({
    dispatch: ((...a) => handlers.current.dispatch!(...a)) as EditorProps['dispatch'],
    select: ((u) => handlers.current.select!(u)) as EditorProps['select'],
    dispatchTo: ((...a) => handlers.current.dispatchTo!(...a)) as NonNullable<EditorProps['dispatchTo']>,
    openComponent: ((...a) => handlers.current.openComponent!(...a)) as NonNullable<EditorProps['openComponent']>,
    explain: ((...a) => handlers.current.explain!(...a)) as NonNullable<EditorProps['explain']>,
    outputOf: ((...a) => handlers.current.outputOf!(...a)) as NonNullable<EditorProps['outputOf']>,
    sourcePayload: ((c) => handlers.current.sourcePayload!(c)) as NonNullable<EditorProps['sourcePayload']>,
    transact: ((...a) => handlers.current.transact!(...a)) as NonNullable<EditorProps['transact']>,
    blobUrl: ((p) => handlers.current.blobUrl!(p)) as EditorProps['blobUrl'],
  }), []);
  if (snap.loading || (!current && snap.current?.workspace.id !== ws && !snap.error)) return <div className="sh-page"><Skeleton rows={6} /></div>;
  if (params.at && !past) {
    return <div className="sh-page">{pastError ? <Banner tone="danger" glyph="✕" action={<Button size="sm" onClick={() => setParams({ at: undefined })}>{t('past.back')}</Button>}>{t('past.loadError')} <details><summary>{t('err.details')}</summary>{pastError}</details></Banner> : <Skeleton rows={6} />}</div>;
  }
  if (!lc || (!pastView && lc.component.lifecycle.deleted)) {
    return <div className="sh-page"><EmptyState icon={I.problems} text={params.at ? t('past.notThere') : t('ed.notFound')}
      primary={<Button variant="primary" onClick={() => navigate(params.at ? R.component(ws, id) : R.ws(ws))}>{params.at ? t('past.back') : t('wsp.components')}</Button>}
      secondary={lc?.component.lifecycle.deleted ? <Button onClick={() => navigate(R.wsTab(ws, 'recycle'))}>{t('wsp.recycle')}</Button> : undefined} /></div>;
  }
  const c = lc.component;
  /** A room on its own floor with nothing drawn yet: offer its start view (shell/rooms). */
  const roomPlan = roomSettingsOf(c.settings)?.plan;
  const roomStart = !!roomPlan && !!snap.current && snap.current.workspace.id === ws && planIsEmpty(snap.current, roomPlan);
  /** …and with walls drawn, while the house has rooms of its own: offer "Join the house" (no walls kept twice). */
  const roomJoin = !roomStart && !!roomPlan && !lockedTo(c.settings) && !!snap.current && snap.current.workspace.id === ws && !!snap.current.components[roomPlan] && !snap.current.components[roomPlan].component.lifecycle.deleted
    && (houseHasRooms(snap.current, snap.outputs as Record<string, Record<string, unknown> | undefined>, roomPlan)
      || otherHouse);   // …or the house is in another workspace
  const plugin = registry.get(c.type.id);
  const status = params.at ? past?.result.statuses[c.id] : snap.statuses[c.id];
  const planned = !plugin || plugin.manifest.maturity === 'planned' || !!c.lifecycle.planned;
  const m = plugin?.manifest;

  handlers.current = {
    dispatch: (type: string, payload: Json, opts) => {
      if (readOnly) { blocked(); return; }
      guard(() => drawn(() => runtime.dispatch({ type, target: `${ws}/${c.id}`, payload, label: opts?.label, claim: opts?.claim })));
    },
    select: (urns: Urn[]) => setParams({ sel: urns.length ? urns : undefined }),
    blobUrl: path => runtime.blobUrl(path),
    // E07-F01-S03: routed edit to the owning (upstream) component – same bus, same undo stack
    dispatchTo: (component: string, type: string, payload: Json, opts) => {
      if (readOnly) { blocked(); return; }
      const st = runtime.getSnapshot().current;
      if (!st) throw new Error('dispatchTo: no workspace is open');
      const r = checkRoute(st, c.id, component);
      if (!r.ok) throw new Error(r.reason);
      guard(() => { drawn(() => runtime.dispatch({ type, target: `${ws}/${r.target}`, payload, label: opts?.label, claim: opts?.claim })); });
    },
    openComponent: (component: string, select?: Urn[]) => {
      const { workspace, id: target } = routeTargetId(component, ws);
      navigate(R.component(workspace, target, select?.length ? { sel: select } : {}));
    },
    // R2 (frozen, optional): why-chain, read-only outputs, one-changeset command lists, unfiltered connector sources
    explain: (urn: string, field?: string) => whyStore.open({ urn: urn.includes('/') || !urn.includes('#') ? urn : `${ws}/${urn}`, ...(field ? { field } : {}) }),
    outputOf: (component: string, port: string) => outputs[component.split('/').pop()!]?.[port],
    sourcePayload: (connectorId: string) => unfilteredSource(c.connectors, outputs, connectorId),
    transact: (label: string, cmds: EditorCommand[]) => {
      try { const tid = own(() => runtime.transact(label, normalizeEditorCommands(ws, c.id, cmds))); setError(null); return tid; }
      catch (e) { setError((e as Error).message); return ''; }
    },
  };
  const props: EditorProps & { frame: EditorFrame } = {
    ...(secondary?.viewMode ? { viewMode: secondary.viewMode, ...(secondary.viewLevel ? { viewLevel: secondary.viewLevel } : {}) } : {}),
    component: lc, status, inputs, outputs: outputs[c.id] ?? {}, locale,
    dispatch: stableProps.dispatch,
    selection: (params.sel as Urn[] | undefined) ?? EMPTY_SEL,
    select: stableProps.select,
    project: state!,
    blobUrl: stableProps.blobUrl,
    dispatchTo: stableProps.dispatchTo,
    openComponent: stableProps.openComponent,
    frame,
    explain: stableProps.explain,
    outputOf: stableProps.outputOf,
    sourcePayload: stableProps.sourcePayload,
    ...(readOnly ? {} : { transact: stableProps.transact }),
    ...({ stageFile: (f: File) => runtime.stageFile(c.id, f), notify: stable.routeNotify, decide: stable.decide }),   // decide: S4c (hostExtras, additive)
  };
  const Editor = !planned && plugin ? editorFor(c.type.id, plugin.ui.editor) : null;

  // ---- E02-F01-S03: a missing required source → one banner with "Choose one" ----
  const missing = (m?.ports.inputs ?? []).filter(p => (p.required || p.cardinality === '1' || p.cardinality === '1..n') && !c.connectors.some(k => k.target.port === p.name));
  // #751 first open: until a needed input is linked the item offers use existing / start blank / build new; once the
  // user chose "Start blank" it shows a plain warning (never an error) with the way to link one later
  const blank = blankTick >= 0 && startedBlank(ws, c.id);
  const firstBuilder = missing.length ? builderFor(registry, missing[0].contract) : undefined;
  const buildNew = () => guard(() => {
    if (!firstBuilder) return;
    const bpl = registry.get(firstBuilder.type)!;
    const bid = runtime.createComponent({ type: firstBuilder.type, name: t('first.builtFor', { type: s.L(bpl.manifest.name), item: c.name }) });
    const req = { target: { component: c.id, port: missing[0].name }, source: { component: bid, port: firstBuilder.port } };
    if (runtime.canConnect(req).ok) runtime.connect(req);
    navigate(R.component(ws, bid, { from: c.id }));
  });
  const fromItem = params.from ? snap.current?.components[params.from] : undefined;
  const sourcesFor = (contract: string) => registry.list().filter(p => p.manifest.ports.outputs.some(o => o.contract.split('@')[0] === contract.split('@')[0])).map(p => s.L(p.manifest.name));

  // ---- "Use in a new part": types whose inputs accept one of this part's outputs ----
  const consumers = readOnly || planned ? [] : consumerCandidates(registry, c.type.id);
  // #895: the plan's unsaved edits are settled first (Save / Don't save), so "Don't save" can never take back the
  // new item it is about to open
  const useInNew = (type: string) => modes.leaveThen(() => guard(() => {
    const st = runtime.getSnapshot().current;
    if (!st) throw new Error(t('new.workspaceFirst'));
    const plan = planCreateConsumer(st, registry, { source: c.id, type, locale });
    runtime.transact(plan.label, plan.commands as never);
    stable.report(t('ed2.created', { name: plan.name, source: c.name }), { undo: true });
    navigate(R.component(ws, plan.id));
  }));

  // ---- host commands (Ctrl K): everything the old header and common tabs offered ----
  const roReason = readOnly ? { reason: t(viewMode ? 'edm.viewReason' : 'ed2.readOnlyReason') } : false as const;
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
    ...(rx.verifyDependsOn ? [hc('verify', t('ed2.cmd.verify'), I.check, () => { void rx.verifyDependsOn!().then(ms => { if (ms.length) notify({ kind: 'transient', text: ms.map(x => x.message).join('\n') }); else stable.report(t('ed2.cmd.checksOk')); }); })] : []),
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
      run: () => { runTemplate(runtime, registry, e, roomTemplateOptions(state, registry, room, locale)).then(focus => guard(() => { stable.report(e.template.title[locale] || e.template.title.en, { undo: true }); navigate(R.component(ws, focus)); }), err => guard(() => { throw err; })); },
    }));
  })();

  // owner banner: selected elements owned by another component (routed edits write there)
  const owners = [...new Set((params.sel ?? []).map(u => ownerOfUrn(u)).filter((x): x is string => !!x && x !== c.id))];
  const selection = (params.sel ?? []) as Urn[];
  // no declaration (planned / unknown type, or before the editor's first commit): the host's own chrome – the type
  // templates in an Insert tab, the part commands in Ctrl K, the generic Properties (PartProps)
  const hostOnly = !v2Chrome;
  const baseChrome: EditorChrome = v2Chrome
    ? { ...v2Chrome, more: [...(v2Chrome.more ?? []), ...templateCmds, ...hostMore] }
    : {
      tabs: templateCmds.length ? [{ id: 'insert', label: t('ed2.tab.insert'), commands: withMoreTools('insert', templateCmds, t('ed2.moreTools')) }] : [],
      panes: { props: { render: () => null } },
      status: { hint: t('ed2.status.ready'), facts: [] },
      canvasSummary: t('ed2.canvasLegacy', { type: typeName(c.type.id), name: c.name }),
      more: hostMore,
    };
  const chrome = enforceLimits(baseChrome, t('ed2.moreTools'), t('ed2.viewOptions'));

  // publish every command for Ctrl K (E01-F03-S01: every ribbon command is reachable from search) – after commit
  // Ctrl K: in View mode only what View offers, and Edit itself
  const paletteChrome = viewMode ? { ...chrome, tabs: [], trailing: viewExports(chrome.trailing), objectToolbar: undefined,
    more: [...(chrome.more ?? []), ...(modes.enter ? [hc('mode-edit', t('edm.edit'), I.edit, modes.enter, { keywords: ['edit mode', 'change', 'edytuj'] })] : [])] } : chrome;
  paletteRef.current = secondary ? null : chromeToActive(paletteChrome, locale, { more: t('ed2.cmd.group'), object: t('ed2.more'), view: t('ed2.view'), check: t('ed2.pane.check') });

  // ---- panes ----
  const ctx = { mode, readOnly, locale };
  const remarks = groupRemarks(snap.problems, c.id);
  const elementName = (p: Problem) => (p.urn ? msg(locale, chrome.elementLabel?.(p.urn)) || p.urn.split('#')[1] : undefined);
  const showOnDrawing = (p: Problem) => { if (!p.urn) return; if (revealRef.current) revealRef.current([p.urn]); setParams({ sel: [p.urn] }); };
  const fix = (p: Problem) => {
    if (!p.fix || readOnly) return;
    // a fix of a remark shown here may target another part (a façade's member): undoable from here (S6a)
    guard(() => { own(() => runtime.dispatch(fixCommand(p.fix!) as never)); stable.report(t('ed2.check.fixed', { label: p.fix!.label }), { undo: true }); });
  };
  const propsSlot = v2Chrome?.panes.props;
  // acceptance-5: a placement tool armed (any active tool but Select) – remark cards stay one line so the tool's
  // settings never move under the pointer
  const toolArmed = chrome.tabs.some(tb => tb.commands.some(cm => cm.kind === 'tool' && cm.active && cm.action !== 'tool.select' && !/(^|\.)select$/.test(cm.id)));
  const panes: FramePane[] = [
    { id: 'props', label: t('ed2.pane.props'), title: t('ed2.pane.props'),
      subtitle: propsSlot?.subtitle !== undefined ? msg(locale, propsSlot.subtitle) : selection.length ? t('ed2.props.subSel') : t('ed2.props.sub'),
      render: () => (propsSlot ? <>
        <SlotPane slot={slot} render={() => propsSlot.render(ctx)} />
        {/* S3: inline remarks of the selection (host data, same fix path as the Check pane). Usability round 7: below
            the fields, not above – a remark that appears after a commit pushed the fields down, so the next typed
            number went into the wrong box. */}
        <SelectionRemarks problems={snap.problems} component={c.id} selection={selection} locale={locale} readOnly={readOnly} onFix={fix} toolArmed={toolArmed}
          labels={{ practice: t('ed2.check.practice'), toFix: t('ed2.remark.toFix'), toConsider: t('ed2.remark.toConsider'), expand: t('ed2.remark.expand') }} />
      </> : <PartProps lc={lc} owners={owners} readOnly={readOnly} past={pastView} mode={mode} selected={selection.length} />) },
    { id: 'check', label: remarks.fix.length ? t('ed2.pane.checkN', { n: remarks.fix.length }) : t('ed2.pane.check'), title: t('ed2.pane.check'),
      subtitle: remarks.fix.length || remarks.consider.length ? t('ed2.check.subCount', { fix: remarks.fix.length, consider: remarks.consider.length }) : t('ed2.check.sub'),
      render: () => (
        <CheckPane problems={snap.problems} component={c.id} locale={locale} mode={mode} readOnly={readOnly} actions={chrome.panes.check?.actions}
          elementName={elementName} onFix={fix} onShow={showOnDrawing}
          labels={{ none: t('ed2.check.none'), practice: t('ed2.check.practice'), rule: id => t('ed2.check.rule', { id }), verify: t('ed2.check.verify'), show: name => t('ed2.check.show', { name }), actions: t('ed2.pane.check') }} />
      ) },
    ...(v2Chrome?.panes.list ? [{ id: 'list' as const, label: t('ed2.pane.list'), title: t('ed2.pane.list'), subtitle: msg(locale, v2Chrome.panes.list.subtitle) || t('ed2.list.sub'), render: () => <SlotPane slot={slot} render={() => v2Chrome.panes.list!.render(ctx)} /> }] : []),
    ...(v2Chrome?.panes.catalog ? [{ id: 'catalog' as const, label: t('ed2.pane.catalog'), title: t('ed2.pane.catalog'), subtitle: msg(locale, v2Chrome.panes.catalog.subtitle) || t('ed2.catalog.sub'), render: () => <SlotPane slot={slot} render={() => v2Chrome.panes.catalog!.render(ctx)} /> }] : []),
    { id: 'comments', label: t('ed2.pane.comments'), title: t('ed2.pane.comments'), subtitle: t('ed2.comments.sub'),
      render: () => <StateView kind="empty" icon="M4 5h16v11H9l-5 4z" title={t('ed2.comments.none')} text={t('ed2.comments.text')}
        primary={{ label: t('ed2.comments.share'), icon: I.members, onClick: () => navigate(R.wsTab(ws, 'members')), testId: 'comments-share' }} /> },
  ];

  // ---- ribbon: the same layout for every item type (./v2/ribbonLayout) ----
  const ITEM_TAB: [string, string][] = [['part.rename', t('ed2.item.rename')], ['part.details', t('ed2.item.details')], ['part.deps', t('ed2.item.deps')],
    ['part.history', t('ed2.item.history')], ['part.compare', t('ed2.item.compare')], ['part.text', t('ed2.item.text')]];
  const { chrome: laidOut, homeTab: ownHome } = layoutRibbon(chrome, {
    labels: { home: t('ed2.tab.home'), insert: t('ed2.tab.insert'), noPane: t('ed2.noPane'), noViewOptions: t('ed2.noViewOptions'),
      list: t('ed2.pane.list'), catalog: t('ed2.pane.catalog'), review: t('ed2.tab.review'), view: t('ed2.view'), item: t('ed2.tab.item'), issues: t('ed2.pane.check'), comments: t('ed2.pane.comments'),
      basic: t('ed2.basic'), pro: t('ed2.pro'), fullScreen: t('ed2.cmd.focus'), more: t('ed2.moreTools'), viewOptions: t('ed2.viewOptions') },
    panes: panes.map(x => ({ id: x.id, label: x.label })), pane, onPane: openPane, mode, onMode: setMode,
    focusMode, onFocusMode: () => setFocusMode(f => !f),
    // short labels on the Item tab (the tab says whose); Ctrl K keeps the long ones
    insert: hostOnly ? [] : hostMore.filter(x => x.id === 'part.import').map(x => ({ ...x, label: t('ed2.item.import') })),
    item: hostOnly ? [] : ITEM_TAB.flatMap(([id, label]) => hostMore.filter(x => x.id === id).map(x => ({ ...x, label }))),
  });
  // View mode: no editing tools – only Review, View and Item (the item's own tabs come back with Edit)
  const VIEW_TABS = ['review', 'view', 'item'];
  const ribbon = viewMode ? { ...laidOut, tabs: laidOut.tabs.filter(tb => VIEW_TABS.includes(tb.id)), activeTab: VIEW_TABS.includes(laidOut.activeTab ?? '') ? laidOut.activeTab : undefined,
    trailing: viewExports(laidOut.trailing), objectToolbar: undefined } : laidOut;
  const homeTab = viewMode ? 'view' : ownHome;
  // the user's click holds until the editor changes its activeTab (sdk/chrome.ts)
  const has = (x?: string) => !!x && ribbon.tabs.some(tb => tb.id === x);
  const activeTab = ribbonTab.forActive === ribbon.activeTab && has(ribbonTab.id) ? ribbonTab.id : has(ribbon.activeTab) ? ribbon.activeTab! : homeTab;
  const pickTab = (tabId: string) => setRibbonTab({ id: tabId, forActive: ribbon.activeTab });

  // ---- status bar ----
  // E06-F03-S02: a change that touched pinned / locked parts or a large cost → a decision (Notifications + part banner)
  raiseImpactDecision.current = (li: LastImpact) => {
    const names = (xs: string[]) => xs.map(x => snap.current?.components[x]?.component.name ?? x).join(', ');
    const orphaned = li.orphaned ?? [];
    const body = [
      orphaned.length ? t('imp.orphaned', { list: names(orphaned) }) : '',
      li.pinnedDependents.length ? t('imp.pinned', { list: names(li.pinnedDependents) }) : '',
      li.lockedChanged.length ? t('imp.locked', { list: names(li.lockedChanged) }) : '',
      Math.abs(li.costDelta) > 0 ? t('imp.cost', { d: li.costDelta.toFixed(0) }) : '',
    ].filter(Boolean).join(' ');
    notify({ kind: 'decision', id: `impact-${li.changeset.id}`, part: c.id, title: t('imp.modalTitle'), body, actions: [
      { label: t('imp.undo'), run: () => stable.step('undo', li.changeset.id), ...(orphaned.length ? { primary: true } : {}) },
      { label: t('imp.showWhat'), run: () => setShowWhat(true) },
      { label: t('imp.keep'), run: () => undefined, ...(orphaned.length ? {} : { primary: true }) },
    ] });
  };
  const impactNode = impact && !readOnly ? (() => {
    const n = new Set(impact.summary.items.filter(i => i.component !== c.id).map(i => i.component)).size;
    return <>{n === 1 ? t('ed2.status.updatedOne') : n ? t('ed2.status.updated', { n }) : t('ed2.status.noneUpdated')}{(impact.summary.items.length > 0 || impact.summary.problemsAdded.length > 0) && <> · <button type="button" className="sh-link ev2-status__link" onClick={() => setShowWhat(true)}>{t('ed2.status.showChanges')}</button></>}</>;
  })() : null;
  const facts = (chrome.status.facts ?? []).filter(f => !f.pro || mode === 'pro').map(f => ({ id: f.id, text: msg(locale, f.text), tone: f.tone }));
  // the notifier's status message (result / refreshed): Undo only while the reported change is the top of the stack
  const st = notices.status;
  const stale = !!st && lastReport.current?.seq === st.seq && !!lastReport.current.cs && !checkStep(runtime as never, 'undo', { changeset: lastReport.current.cs }).ok;
  const report: StatusReport | null = alert ? { id: alert.seq, text: alert.text, tone: 'danger' } : st ? {
    id: st.seq, text: msg(locale, st.text) + (st.count > 1 ? ` (×${st.count})` : ''),
    ...(st.action && !stale ? { undo: () => { st.action!.run(); notifier.clearStatus(st.seq); }, actionLabel: msg(locale, st.action.label) } : {}),
  } : null;

  // per-part undo: the reason says what to undo first when a multi-part change waits for another part
  const stepReason = (dir: 'undo' | 'redo') => {
    if (readOnly) return t(viewMode ? 'edm.viewReason' : 'ed2.readOnlyReason');
    const issue = issueOf(checkStep(runtime as never, dir, { part: c.id }), dir, c.id, stable.nameOf);
    return issue ? t(issue.key as never, issue.params as never) : undefined;
  };
  const undo = { run: () => stable.step('undo'), reason: stepReason('undo') };
  const redo = { run: () => stable.step('redo'), reason: stepReason('redo') };

  const onCanvasKeyDown = (e: ReactKeyboardEvent) => {
    if (hostOnly || readOnly || !toolKeyTarget(e)) return;
    const tool = toolKeys.handle(chrome, e, Date.now(), late => late.run?.());
    if (tool) { e.preventDefault(); tool.run?.(); }
  };

  const banners = <>
    {!secondary && <PartBanner part={c.id} />}
    {pastView && (
      <div className="sh-pastbar" role="status">
        <Banner tone="warning" glyph="🕑" action={<>
          {rx.restoreFrom && current && <Button size="sm" variant="primary" icon={I.restore} onClick={() => { void rx.restoreFrom!(params.at!, c.id).then(() => { setParams({ at: undefined }); stable.report(t('chg.restored'), { undo: true }); }, e => setError((e as Error).message)); }}>{t('past.restore')}</Button>}
          <Button size="sm" onClick={() => setParams({ at: undefined })}>{t('past.back')}</Button></>}>
          {t('past.banner', { at: past?.at ? fmtDateTime(past.at, locale) : params.at! })}
        </Banner>
      </div>
    )}
    {shared?.readOnly && !pastView && !isPhone && snap.current && (
      <div className="ev2-banner" role="note" data-testid="shared-readonly">
        <Banner tone="accent" glyph="🔗" action={<Button size="sm" variant="primary" onClick={() => { runtime.transact(t('slink.own'), [ownCopyCommand(snap.current!.workspace)] as never); stable.report(t('slink.ownDone'), { undo: true }); }}>{t('slink.own')}</Button>}>
          {shared.from ? t('slink.viewOnlyFrom', { from: shared.from }) : t('slink.viewOnly')}
        </Banner>
      </div>
    )}
    {lockedName && lockTool && !pastView && !isPhone && (
      <div className="ev2-banner" role="note" data-testid="room-locked">
        <Banner tone="accent" glyph="🔒" action={<Button size="sm" variant="primary" onClick={() => { runtime.transact(t('room.unlocked'), [unlockCommand(ws, lockTool.component.id, lockTool.component.settings)] as never); stable.report(t('room.unlocked'), { undo: true }); }}>{t('room.unlock')}</Button>}>
          {t('room.locked', { name: lockedNameOf(lockTool.component.settings, locale) ?? lockedName })}
        </Banner>
      </div>
    )}
    {!readOnly && !secondary && roomStart && dialog !== 'room' && (
      <div className="ev2-banner" role="note" data-testid="room-start-banner">
        <Banner tone="accent" glyph="▭" action={<Button size="sm" variant="primary" onClick={() => setDialog('room')}>{t('room.bannerBtn')}</Button>}>{t('room.banner')}</Banner>
      </div>
    )}
    {!readOnly && !secondary && roomJoin && dialog !== 'room' && (
      <div className="ev2-banner" role="note" data-testid="room-join-banner">
        <Banner tone="accent" glyph="⌂" action={<Button size="sm" variant="primary" data-testid="room-join-open" onClick={() => setDialog('room')}>{t('room.join.btn')}</Button>}>{t('room.join.banner')}</Banner>
      </div>
    )}
    {!readOnly && !secondary && fromItem && !fromItem.component.lifecycle.deleted && (
      <div className="ev2-banner" role="note" data-testid="first-back">
        <Banner tone="accent" glyph="←" action={<Button size="sm" variant="primary" data-testid="first-back-btn" onClick={() => navigate(R.component(ws, fromItem.component.id))}>{t('first.back', { item: fromItem.component.name })}</Button>}>{t('first.backLead', { item: fromItem.component.name })}</Banner>
      </div>
    )}
    {!readOnly && missing.length > 0 && !planned && !roomStart && !blank && (
      <div className="ev2-banner" role="note" data-testid="first-open">
        <Banner tone="warning" glyph="⚠" action={<span className="ds-row">
          <Button size="sm" variant="primary" icon={I.link} data-testid="first-use" onClick={() => setDialog('deps')}>{t('first.useBtn')}</Button>
          <Button size="sm" data-testid="first-blank" onClick={() => { markStartedBlank(ws, c.id); setBlankTick(n => n + 1); }}>{t('first.blankBtn')}</Button>
          {firstBuilder && <Button size="sm" data-testid="first-build" onClick={buildNew}>{t('first.buildBtn')}</Button>}
        </span>}>
          {t('first.lead', { item: c.name, what: missing.map(p => s.L(p.label)).join(t('c.or')) })}
        </Banner>
      </div>
    )}
    {!readOnly && missing.length > 0 && !planned && !roomStart && blank && (
      <div className="ev2-banner" role="note" data-testid="missing-source">
        <Banner tone="warning" glyph="⚠" action={<Button size="sm" icon={I.link} onClick={() => setDialog('deps')}>{t('ed2.choose')}</Button>}>
          {t('first.missing', { what: missing.map(p => s.L(p.label)).join(t('c.or')) })} {missing.map(p => t('ed2.missing', { what: s.L(p.label), sources: sourcesFor(p.contract).slice(0, 2).join(t('c.or')) || t('ed2.missingAny') })).join(' ')}
        </Banner>
      </div>
    )}
    {error && <div className="sh-edheaderr"><Banner tone="danger" glyph="✕" action={<IconButton size="sm" icon={I.close} label={t('c.close')} onClick={() => setError(null)} />}>{t('err.kept')} <details><summary>{t('err.details')}</summary>{error}</details></Banner></div>}
  </>;
  // the empty-part strip floats over the (empty) canvas instead of pushing it down (host-canvas density, E02-F01-S02)
  const canvasNotice = !readOnly && plugin && !planned && !roomStart && isEmptyComponent(plugin, lc, outputs[lc.component.id] ?? {})
    ? <ModesStrip key={lc.component.id} plugin={plugin} lc={lc} onYaml={() => setDialog('text')} onForm={() => openPane('props')} />
    : null;

  const canvas = Editor ? (
    <EditorBoundary resetKey={c.type.id + (params.at ?? '')} fallback={e => <FallbackEditor kind="error" detail={e} onRetry={() => setParams({})} />}>
      <Suspense fallback={<StateView kind="loading" text={t('ed.loading')} skeleton={<Skeleton rows={3} height={88} />} />}>
        {params.details
          ? <DetailsPage lc={lc} tab={params.details} onTab={d => setParams({ details: d })} onOpenEditor={() => setParams({ details: undefined })} />
          : params.compare && plugin
          ? <CompareView plugin={plugin} lc={lc} inputs={inputs} draftOutputs={outputs[c.id] ?? {}} param={params.compare} onChange={v => setParams({ compare: v })} onClose={() => setParams({ compare: undefined })} />
          : <div className="mh-editor" data-readonly={readOnly || undefined}><Editor key={`${key}|${params.at ?? 'live'}`} {...props} /></div>}
      </Suspense>
    </EditorBoundary>
  ) : <FallbackEditor kind={plugin ? 'planned' : 'unknown'} onIO={() => setDialog('deps')} typeId={c.type.id} />;

  // S6p: the phone shows the part view-only in the phone viewer (shell/phone/PartViewer) – no ribbon, panes or tools
  // view-mode switcher (#824): on the item itself, or on the 3D model shown for it in 3D / Dollhouse (in Split the
  // plan beside it carries the switcher)
  const vmItem = isPhone ? undefined : secondary ? (secondary.viewMode && secondary.viewMode !== 'split' ? secondary.primaryId : undefined)
    : hasViewModes(snap.current, registry, id) ? id : undefined;
  if (isPhone && !secondary) {
    const selName = selection.map(u => msg(locale, chrome.elementLabel?.(u)) || u.split('#').pop()).join(', ');
    return (
      <Suspense fallback={<StateView kind="loading" text={t('ed.loading')} />}>
        <PartViewer name={c.name} typeId={c.type.id} canvas={canvas} banners={banners} selection={selection} selectionLabel={selName}
          summary={msg(locale, chrome.canvasSummary)} onClearSelection={() => setParams({ sel: undefined })}
          details={propsSlot ? <>
            <SelectionRemarks problems={snap.problems} component={c.id} selection={selection} locale={locale} readOnly onFix={fix} labels={{ practice: t('ed2.check.practice') }} />
            <SlotPane slot={slot} render={() => propsSlot.render({ mode: 'basic', readOnly: true, locale })} />
          </>
            : <PartProps lc={lc} owners={owners} readOnly={pastView} mode="basic" selected={selection.length} />} />
      </Suspense>
    );
  }

  return (
    <>
      <EditorFrameV2
        chrome={ribbon} locale={locale} t={t} mode={mode} onMode={setMode} activeTab={activeTab} onTab={pickTab}
        undo={undo} redo={redo} banners={banners} canvasNotice={canvasNotice}
        canvas={canvas} canvasLabel={`${t('ed2.canvas')}: ${c.name}`} canvasSummary={msg(locale, chrome.canvasSummary)} onCanvasKeyDown={onCanvasKeyDown}
        panes={panes} pane={pane} onPane={openPane} paneWidth={paneWidth} onPaneWidth={w => prefs.setPane(typeId, { width: w ?? undefined })}
        anchors={anchors}
        status={{ hint: msg(locale, chrome.status.hint), hintTone: chrome.status.tone, report, impact: impactNode, facts, units: t(`units.${prefsState.display.units}` as 'units.mm') }}
        interacting={interacting} focusMode={focusMode} onExitFocus={() => setFocusMode(false)} readOnly={lockedRO} overlayPane={overlayPane} modeActions={modes.actions}
        viewActions={vmItem ? <ViewModeSwitch ws={ws} item={vmItem} sel={(params.sel as string[] | undefined) ?? []} /> : undefined}
        secondary={secondary ? { title: c.name, onClose: secondary.onClose } : undefined} splitKey={key} hostOnly={hostOnly}
      />
      {modes.dialog}
      <Dialog open={dialog === 'rename'} onClose={() => setDialog(null)} title={t('ed2.dlg.rename')} closeLabel={t('c.close')}>
        {dialog === 'rename' && <RenameForm name={c.name} labels={{ name: t('ed2.dlg.name'), save: t('ed2.dlg.save'), cancel: t('ed2.dlg.cancel') }}
          onCancel={() => setDialog(null)} onSave={v => { if (v && v !== c.name) guard(() => runtime.renameComponent(c.id, v)); setDialog(null); }} />}
      </Dialog>
      <Dialog open={dialog === 'deps'} onClose={() => setDialog(null)} width={720} title={t('ed2.cmd.deps')} closeLabel={t('c.close')}>
        {/* #930: only a past version hides the list; View mode and other read-only states list the connections read-only */}
        {dialog === 'deps' && (pastView ? <p className="ds-hint">{t('past.ioReadOnly')}</p> : <>
          {readOnly && <p className="ds-hint" data-testid="deps-ro">{t(viewMode ? 'edm.viewReason' : 'ed2.lockedReason')}{' '}
            {viewMode && modes.enter && <Button size="sm" icon={I.edit} data-testid="deps-edit" onClick={modes.enter}>{t('edm.edit')}</Button>}</p>}
          <IOPanel id={c.id} onHighlight={setHighlight} readOnly={readOnly} />
        </>)}
      </Dialog>
      <Dialog open={dialog === 'text'} onClose={() => setDialog(null)} width={960} title={t('ed2.cmd.text')} closeLabel={t('c.close')}>
        {dialog === 'text' && plugin && <Suspense fallback={<Skeleton rows={4} />}><YamlPanel lc={lc} plugin={plugin} readOnly={readOnly} /></Suspense>}
      </Dialog>
      <Dialog open={dialog === 'history'} onClose={() => setDialog(null)} width={720} title={t('ed2.cmd.history')} closeLabel={t('c.close')}>
        {dialog === 'history' && <ChangesPanel id={c.id} readOnly={readOnly} onShowAt={v => { setDialog(null); setParams({ at: v }); }} />}
      </Dialog>
      {dialog === 'room' && snap.current && !readOnly && <Suspense fallback={null}><RoomStart tool={c.id} onClose={() => { setDialog(null); if (params.dialog) setParams({ dialog: undefined }); }} /></Suspense>}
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
