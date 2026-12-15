// Floor plan editor (E15; ux-v2 S3 – the pilot of the editor contract). It renders ONLY its canvas: display list
// (static + overlay), tools as state machines (select/move, wall, door/window, room, move/copy/rotate/mirror/array,
// match properties, text, dimension, wall from underlay), inference snaps, the floating value box, the dimension
// chips and the decision bar of protected values. Everything else is declared through useEditorChrome (./chrome.ts):
// ribbon tabs, the on-object toolbar (./objectActions.ts, also the context menu), the view bar, the Properties /
// List / Catalog panes (./PropsPane.tsx, ./ListPane.tsx, ./CatalogPane.tsx), the status hint and the canvas summary.
// Writes only through `dispatch` with the frozen floor plan command catalogue; previews run locally at frame rate,
// pointer-up commits one command. Results of the user's actions go to frame.report / frame.notify (status bar).
//
// Performance: the declaration is rebuilt every render, but the host re-renders its chrome only when the visible
// shape changes, and the canvas (<PlanCanvas>, memoised with stable callbacks) re-renders only when its display
// lists, cursor or initial box change – never for a pane, tab, mode or status change.
import { elementStage, inStage } from '../../../contracts/stages';
import { useStageFilter } from '../../../sdk/stageFilter';
import { libraryWallTypes } from '../plan-model';
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, EditorProps, Json, Parts } from '../../../sdk';
import { claimForIntent, elementOf, fmtNum, parseUrn, storeyLinkCommands, urnOf } from '../../../sdk';
import {
  CanvasView, ContextMenu, DecisionBar, FloatingValueBox, KeyMatcher, PickCycler, ShortcutSheet, SnapEngine, SpatialIndex,
  keyOf, loadScheme, saveScheme, scaleLabel, escapeStep, applyFilter, zoomAt, renderSvg,
  type CanvasPointer, type CanvasViewApi, type CanvasViewProps, type ContextItem, type Emitted, type FilterKind, type PointerInfo, type ResistDecision, type SchemeId, type Snap, type SnapKind, type Tool, type View,
} from '../../../sdk/ui';
import { Button, Input, StateView } from '../../../sdk/ui/kit';
import { useEditorChrome } from '../../../sdk/frame';
import type { Urn } from '../../../core/model';
import { commands as planCommands } from '../commands';
import '../commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them
import { resistanceOf } from '../resistance';
import { buildPlanDisplay, doorFacts, PLAN_BG } from './display';
import { prepare } from './emit';
import { authoredParams, openingDeltaSign, planTypes, readable, roomMeta, solvePlanView, storedAnnotations, storedDimensions, storedSeparators } from './fromLegacy';
import { heightColor, heightItems } from './heights';
import { heightReadings, roomHeights } from '../roomHeights';
import { ghostSolution, levelBelow, levelsOf, loadGhost, saveGhost } from './levels';
import { buildOverlay, shapeOf } from './overlay';
import { planInputs, plotConnectors, plotView, stairConnector } from './plot';
import { stairsOf } from '../stairs';
import { furnitureOf } from '../furniture';
import { furnitureConnectors } from './furnitureLinks';
import { floorTilesOf } from '../finishes';
import { floorFinishOf } from './floorFinish';
import { stairItems } from './stairs';
import { measureLines, measurementItems, rescaleOf, underlayBounds, underlayItems, underlayPages, underlayVectors, unionBox, type Affine } from './overlays';
import { alongUnit, elementIds, frame as wallFrame, kindIndex, openingOf, planBounds, prunedSelection, roomOf, wallOf } from './plan';
import { DEFAULT_DOOR, OPENING_PRESETS, WALL_TYPES, presetOf } from './presets';
import { planSnapSources, underlaySnapSources, type FaceData } from './snapsource';
import type { PlanToolCtx, ToolOptions } from './tools/context';
import { DimensionTool, TextTool } from './tools/annotate';
import { OpeningTool } from './tools/opening';
import { RoomTool } from './tools/room';
import { SelectTool } from './tools/select';
import { MatchTool, TransformTool } from './tools/transform';
import { WallTool } from './tools/wall';
import { TraceTool } from './tools/trace';
import { SeparatorTool } from './tools/separator';
import { mergeCollinear } from './trace';
import { defaultWallType } from './walldraw';
import { roomBySizeCommands } from './roomsize';
import type { GeometryLevel } from '../model';
import { planNorthDeg } from '../compute';
import { frameOf } from '../../../sdk/frame';
import { buildPlanChrome, TOOL_ACTION, TOOL_LABEL, type ToolId } from './chrome';
import { objectActions, type FocusField } from './objectActions';
import { FOCUS_ATTR, PlanProps, propsSubtitle } from './PropsPane';
import { PlanList } from './ListPane';
import { PlanCatalog } from './CatalogPane';
import { KeyCrosshair, keyBelongsToControl } from './drafts';
import './editor.css';

const commandByType = new Map(planCommands.map(c => [c.type, c]));
const FILTER_ALL: FilterKind[] = ['wall', 'opening', 'room', 'annotation', 'other'];
/** Drawing tools whose first point Enter places at the keyboard crosshair (acceptance-5 minor 1). */
const KB_START: ReadonlySet<string> = new Set(['wall', 'room', 'dimension']);
/** 100 % zoom = drawing scale 1:100 on a 96 dpi screen (px per mm). */
const K100 = 96 / 25.4 / 100;
const READ_ONLY_TEXT = 'This is a past version – it cannot be changed.';

interface Pending { cmd: Emitted; expression?: string; reason: string; status?: Status }

/** Render counter of the canvas (tests and the plan-keyboard e2e read it through globalThis.__mhCount). */
const counter = () => (globalThis as { __mhCount?: Record<string, number> }).__mhCount;
/** The canvas: re-renders only when its own props change (display lists, cursor, box) – the editor passes stable
 *  callbacks, so chrome / pane / status updates never reach it (E32-F01-S02). */
export const PlanCanvas = memo(forwardRef<CanvasViewApi, CanvasViewProps>(function PlanCanvas(p, ref) {
  const c = counter(), last = useRef<CanvasViewProps | null>(null);
  if (c) {
    c.fpCanvas = (c.fpCanvas ?? 0) + 1;
    const changed = last.current ? (Object.keys(p) as (keyof CanvasViewProps)[]).filter(k => p[k] !== last.current![k]) : ['mount'];
    (c as unknown as { fpChanged?: string[] }).fpChanged = changed as string[];   // which prop caused the render (diagnostics)
  }
  last.current = p;
  return <CanvasView ref={ref} {...p} />;
}));

/** Latest-value ref + a stable function calling it (for handlers handed to memoised children). */
function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

export default function FloorplanEditor(props: EditorProps) {
  const { component, locale, dispatch } = props;
  // the plan's own inputs, stable while only the plot changes (the plot follows the plan – it must not re-solve it)
  const inputsRef = useRef<EditorProps['inputs'] | null>(null);
  const inputs = useMemo(() => {
    const next = planInputs(props.inputs), prev = inputsRef.current;
    // the host rebuilds every port list on each snapshot: compare connector ids and payload identities, not the arrays
    const same = prev && Object.keys(next).length === Object.keys(prev).length && Object.keys(next).every(k => prev[k]?.length === next[k].length
      && next[k].every((x, i) => x.connectorId === prev[k][i].connectorId && x.payload === prev[k][i].payload));
    return (inputsRef.current = same ? prev : next);
  }, [props.inputs]);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const units = frame?.prefs?.units ?? 'mm';
  const ws = component.component.workspace, compId = component.component.id, settings = component.component.settings;
  const parts = component.parts;
  const urn = useCallback((id: string) => urnOf(ws, compId, id), [ws, compId]);

  // ───────── messages: results → status bar (frame.report), problems → the host's single message ─────────
  const [localMsg, setLocalMsg] = useState<string | null>(null);   // only without a host frame (tests, standalone)
  const say = useStableFn((m: string, tone: 'neutral' | 'warning' | 'danger' = 'warning') => { if (frame) frame.notify(m, tone); else setLocalMsg(m); });
  /** An edit attempt while read-only (#845): the host says why (View mode → Edit), else the past-version text. */
  const blocked = useStableFn(() => { if (frame?.blocked) frame.blocked(); else say(READ_ONLY_TEXT); });

  // ───────── solution ─────────
  const base: PlanSolution = useMemo(() => {
    if (readable(parts)) { try { return solvePlanView(parts, settings, inputs); } catch { /* fall through */ } }
    const out = (props.outputs?.level as GeometryLevel & { solution?: PlanSolution } | undefined)?.solution;
    return out ?? solvePlanView({}, settings);
  }, [parts, settings, inputs, props.outputs]);
  const params = useMemo(() => authoredParams(parts), [parts]);
  const [previewCmd, setPreviewCmd] = useState<Emitted | null>(null);
  // drag preview: apply ANY catalogue command locally (pure apply) and solve in preview mode (no surfaces)
  const sol: PlanSolution = useMemo(() => {
    if (!previewCmd) return base;
    const def = commandByType.get(previewCmd.type);
    if (!def) return base;
    try {
      const next = def.apply({ component: component.component, at: '1970-01-01T00:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } }, parts, def.schema.parse(previewCmd.payload) as never).parts as Parts;
      return solvePlanView({ ...parts, ...next }, settings, inputs, true);
    } catch { return base; }
  }, [previewCmd, base, parts, component.component, settings, inputs]);
  const areaBefore = useMemo(() => (sol === base ? undefined : new Map(base.rooms.map(r => [r.id, r.area_m2.v]))), [sol, base]);

  // ───────── selection (shared URNs ↔ element ids; honours ?sel= on open) ─────────
  const selection = useMemo(() => props.selection.map(u => parseUrn(u)).filter(p => !p.component || p.component === compId).map(p => p.element).filter(Boolean), [props.selection, compId]);
  const selRef = useRef(selection); selRef.current = selection;
  const select = useStableFn((ids: string[]) => props.select(ids.filter(id => !id.startsWith('dim:') && !id.startsWith('ddim:') && !id.startsWith('odim:') && !id.startsWith('meas:')).map(urn)));

  // ───────── view options ─────────
  const levels = useMemo(() => levelsOf(props.project, component.component.type.id), [props.project, component.component.type.id]);
  const below = useMemo(() => levelBelow(levels, compId), [levels, compId]);
  const [ghostOn, setGhostOn] = useState(() => loadGhost(compId));
  const ghost = useMemo(() => (ghostOn ? ghostSolution(props.project, below) : null), [ghostOn, props.project, below]);
  const pages = useMemo(() => underlayPages(inputs), [inputs]);
  const [underlayOpacity, setUnderlayOpacity] = useState(0.4);
  const [underlayOn, setUnderlayOn] = useState(true);
  const [trace, setTrace] = useState(false);
  // Land decision 1: the plot under the walls (connected from the Land part with one click, remembered per browser)
  const plot = useMemo(() => plotView(props.inputs), [props.inputs.site?.[0]?.payload, props.inputs.siteFeatures?.[0]?.payload]); // eslint-disable-line react-hooks/exhaustive-deps
  const [plotOn, setPlotOn] = useState(() => { try { return globalThis.localStorage?.getItem('myhouse.floorplan.plot') !== '0'; } catch { return true; } });
  const plotShown = plotOn && plot.items.length > 0;
  const plotLink = plotConnectors(props.project, component.component.connectors);
  const connecting = useRef(false);
  useEffect(() => { connecting.current = false; }, [component.component.connectors]);
  const togglePlot = () => {
    if (!plot.items.length && plotLink?.add.length && props.transact && !readOnly) {
      if (connecting.current) return;   // a second click before the connectors arrive
      connecting.current = true;
      props.transact('Show the plot', plotLink.add.map(k => ({ type: 'core.connect', payload: { connector: k } as unknown as Json, label: 'Show the plot' })));
      setPlotOn(true); try { globalThis.localStorage?.setItem('myhouse.floorplan.plot', '1'); } catch { /* ignore */ }
      return;
    }
    setPlotOn(v => { try { globalThis.localStorage?.setItem('myhouse.floorplan.plot', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  };
  // Building item 4: a plan the building model reads shows the model's stairs – connected once, on the first open
  // (remembered per browser, so an Undo of the connection is not fought)
  const stairLink = useMemo(() => stairConnector(props.project, compId, component.component.connectors), [props.project, compId, component.component.connectors]);
  const stairsAsked = useRef(false);
  useEffect(() => {
    if (!stairLink || readOnly || !props.transact) return;
    if (stairsAsked.current) return;
    stairsAsked.current = true;
    const key = `myhouse.floorplan.stairs.${ws}/${compId}`;
    try { if (globalThis.localStorage?.getItem(key)) return; globalThis.localStorage?.setItem(key, '1'); } catch { /* ignore */ }
    props.transact('Show the stairs', [{ type: 'core.connect', payload: { connector: stairLink } as unknown as Json, label: 'Show the stairs' }]);
  }, [stairLink, readOnly, ws, compId]); // eslint-disable-line react-hooks/exhaustive-deps
  // usability round 3: furniture, fixtures and kitchen units of the items that use this plan's rooms, shown on the plan.
  // Connected when the plan opens; each link once per browser, so an Undo of it is not fought.
  const furnLinks = useMemo(() => furnitureConnectors(props.project as never, compId, component.component.connectors as never), [props.project, compId, component.component.connectors]);
  useEffect(() => {
    if (!furnLinks.length || readOnly || !props.transact) return;
    const fresh = furnLinks.filter(k => { const key = `myhouse.floorplan.furniture.${ws}/${compId}/${k.source.component}`; try { if (globalThis.localStorage?.getItem(key)) return false; globalThis.localStorage?.setItem(key, '1'); } catch { /* ignore */ } return true; });
    if (fresh.length) props.transact('Show the furniture', fresh.map(k => ({ type: 'core.connect', payload: { connector: k } as unknown as Json, label: 'Show the furniture' })));
  }, [furnLinks, readOnly, ws, compId]); // eslint-disable-line react-hooks/exhaustive-deps
  const tolerance = useMemo(() => { const k = component.component.connectors.find(c => c.target.port === 'measurements'); const v = k?.options?.tolerance_mm; return typeof v === 'number' ? v : 5; }, [component.component.connectors]);
  const mlines = useMemo(() => measureLines(inputs, sol), [inputs, sol]);
  const hReadings = useMemo(() => heightReadings(inputs), [inputs]);
  const heights = useMemo(() => roomHeights(sol, hReadings, params, tolerance), [sol, hReadings, params, tolerance]);
  const [heightsMode, setHeightsMode] = useState(() => { try { return globalThis.localStorage?.getItem('myhouse.floorplan.heights') === '1'; } catch { return false; } });
  const toggleHeights = () => setHeightsMode(m => { try { globalThis.localStorage?.setItem('myhouse.floorplan.heights', m ? '0' : '1'); } catch { /* ignore */ } return !m; });
  const annotations = useMemo(() => storedAnnotations(parts), [parts]);
  const drivingDims = useMemo(() => storedDimensions(parts), [parts]);
  const separators = useMemo(() => storedSeparators(parts), [parts]);
  // round 8: a corrected underlay scale left the traced walls at the old size – the plan remembers where each page
  // was when it last saw it and offers to scale the walls with the drawing
  const pagesKey = `myhouse.floorplan.underlay.${ws}/${compId}`;
  const [rescale, setRescale] = useState<{ page: string; factor: number; about: [number, number]; to: Affine } | null>(null);
  // Each page is stored with the traced walls' total length when it was last seen: after an Undo of the walls and
  // then of the page (or a peer that already scaled them) the walls fit the page again, and no offer is made.
  type Seen = { t: Affine; len: number };
  const wallLength = () => sol.walls.reduce((s, w) => s + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0);
  const readSeen = (): Record<string, Seen | Affine> => { try { return JSON.parse(globalThis.localStorage?.getItem(pagesKey) ?? '{}'); } catch { return {}; } };
  const seenPage = (page: string, t: Affine, len: number) => { try { const m = readSeen(); m[page] = { t, len }; globalThis.localStorage?.setItem(pagesKey, JSON.stringify(m)); } catch { /* ignore */ } };
  useEffect(() => {
    const seen = readSeen(), len = wallLength();
    for (const p of pages) {
      const id = `${p.connectorId}:${p.label}`, raw = seen[id];
      const was: Seen | undefined = Array.isArray(raw) ? { t: raw, len: 0 } : raw;
      const r = was && sol.walls.length && !readOnly ? rescaleOf(was.t, p.transform) : null;
      const fitsAlready = r && was!.len > 0 && Math.abs(len - was!.len * r.factor) < 1e-3 * len;
      if (r && !fitsAlready) { setRescale({ page: id, ...r, about: [r.about[0], r.about[1]], to: p.transform }); return; }
      if (!was || was.t.some((v, i) => v !== p.transform[i])) seenPage(id, p.transform, len);
    }
    setRescale(null);
  }, [pages, pagesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyRescale = (scale: boolean) => {
    const r = rescale; if (!r) return;
    seenPage(r.page, r.to, scale ? wallLength() * r.factor : wallLength()); setRescale(null);
    if (scale) emit({ type: 'floorplan.transform', payload: { ids: [...sol.walls.map(w => w.id), ...sol.rooms.map(x => x.id), ...separators.map(x => x.id)], op: 'scale', factor: r.factor, about: r.about } });
  };
  const [snapsOn, setSnapsOn] = useState(true);
  const [snapKinds, setSnapKinds] = useState<Partial<Record<SnapKind, boolean>>>({});
  const [filter, setFilter] = useState<Set<FilterKind>>(new Set(FILTER_ALL));
  const [scheme, setScheme] = useState<SchemeId>(() => loadScheme());
  const matcher = useRef(new KeyMatcher(scheme));
  useEffect(() => { matcher.current.setScheme(scheme); saveScheme(scheme); }, [scheme]);

  // ───────── display lists ─────────
  const view = useRef<View>({ x: 0, y: 0, k: 0.1 });
  const [viewTick, setViewTick] = useState(0);
  const kBucket = 2 ** (Math.round(Math.log2(view.current.k) * 4) / 4);
  // Building item 4: the model's stairs on this storey (read-only here; edited in the building model)
  // the stage slicer (top bar): elements outside the chosen construction stage are drawn faded; tiles and furniture
  // (interior) only when the interior is shown
  const stageF = useStageFilter();
  const outOfStage = useMemo(() => {
    if (!stageF) return undefined;
    const hostKind = new Map(sol.walls.map(w => [w.id, w.kind]));
    return new Set([...sol.walls.filter(w => !inStage(stageF, elementStage(w.kind, w.stage))).map(w => w.id),
      ...sol.frozen.filter(f => !inStage(stageF, elementStage(f.kind))).map(f => f.id),
      ...sol.openings.filter(o => !inStage(stageF, elementStage(o.kind, o.stage, hostKind.get(o.host)))).map(o => o.id)]);
  }, [sol, stageF]);
  // what the slicer fades cannot stay selected (Delete or a nudge would act on elements the user cannot see)
  useEffect(() => { if (outOfStage?.size && selection.some(id => outOfStage.has(id))) select(selection.filter(id => !outOfStage.has(id))); }, [outOfStage]); // eslint-disable-line react-hooks/exhaustive-deps
  const interiorShown = inStage(stageF, 'interior');
  const stairs = useMemo(() => [...stairItems(stairsOf(props.inputs, sol.level.id), view.current.k),
    ...(!interiorShown ? [] : [
    // furniture and fixtures from the fit-out items: thin outlines, read-only (moved in their own item)
    // floor tiles laid in the Finishes item: hairlines under the furniture
    ...floorTilesOf(props.inputs, `${ws}/${compId}`, sol.surfaces).flatMap(f => f.pieces.map(pts => ({ k: 'path' as const, pts, closed: true, style: { stroke: '#B8C0CC', width: 0.5 } }))),
    ...furnitureOf(props.inputs, undefined, `${ws}/${compId}`).flatMap(f => [{ k: 'path' as const, pts: f.outline, closed: true, style: { fill: 'rgba(255,255,255,0.6)', stroke: '#6B7280', width: 1 } },
      ...(f.labelAt ? [{ k: 'text' as const, at: f.labelAt, text: f.label, size: 10, sizeMm: 90, anchor: 'middle' as const, baseline: 'middle' as const, color: '#4B5563' }] : [])])])],
  [props.inputs.building?.[0]?.payload, props.inputs.placements, props.inputs.finishes, sol, kBucket, interiorShown]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => buildPlanDisplay(sol, {
    urn, locale, k: kBucket, ghost, outOfStage, plot: plotShown ? plot.items : undefined, stairs, underlay: underlayOn ? underlayItems(pages) : [], underlayOpacity, annotations, separators, areaBefore, dimensions: drivingDims as never,
    measurements: measurementItems(mlines, urn, tolerance, locale),
    ...(heightsMode ? { roomFill: (id: string) => { const h = heights.find(x => x.room === id); return h ? heightColor(h.value, h.levelDefault) : undefined; } } : {}),
    heights: placed => heightItems(sol, heights, { mode: heightsMode, locale, k: kBucket, placed }),
  }), [sol, urn, locale, ghost, outOfStage, plotShown, plot, underlayOn, pages, underlayOpacity, annotations, separators, areaBefore, mlines, tolerance, drivingDims, kBucket, heights, heightsMode, stairs]);
  const mmPerPx = 1 / view.current.k;
  const index = useMemo(() => SpatialIndex.of(list, mmPerPx), [list, Math.round(Math.log2(mmPerPx) * 2)]); // eslint-disable-line react-hooks/exhaustive-deps
  const traceLines = useMemo(() => mergeCollinear([...underlayVectors(pages).flatMap(l => l.slice(1).map((b, i) => ({ a: l[i], b }))), ...(plotShown ? plot.edges.map(([a, b]) => ({ a, b })) : [])]), [pages, plotShown, plot]);
  // the underlay line layer is indexed once per underlay; the plan's own sources per solve
  const underlaySnaps = useMemo(() => new SnapEngine<FaceData>(underlaySnapSources(traceLines.map(l => [l.a, l.b]))), [traceLines]);
  const snapEngine = useMemo(() => new SnapEngine<FaceData>(planSnapSources(base), 1000, trace || underlayOn ? [underlaySnaps] : []), [base, trace, underlayOn, underlaySnaps]);
  // acceptance-5 minor 12: a visible underlay with a line layer is snapped to while drawing (not only in Trace mode)
  const kindOf = useMemo(() => kindIndex(sol), [sol]);

  // ───────── commands ─────────
  const readOnlyRef = useRef(readOnly); readOnlyRef.current = readOnly;
  const frameRef = useRef(frame); frameRef.current = frame;
  const previewing = useRef(false);
  const [pending, setPending] = useState<Pending | null>(null);
  // one owner of wall types: a storey that reads them from another floor plan sends a new or changed type there
  const typesOwner = component.component.connectors.find(k => k.target.port === 'wallTypes' && props.project?.components[k.source.component]?.component.type.id === component.component.type.id)?.source.component;
  const send = useCallback((cmd: Emitted, claim: ClaimInput) => {
    try {
      if (cmd.type === 'floorplan.upsertWallType' && typesOwner && props.dispatchTo) props.dispatchTo(typesOwner, cmd.type, cmd.payload as Json, { claim, ...(cmd.label ? { label: cmd.label } : {}) });
      else dispatch(cmd.type, cmd.payload as Json, { claim, ...(cmd.label ? { label: cmd.label } : {}) });
    }
    catch (e) { say(`That did not work: ${e instanceof Error ? e.message : String(e)}`, 'danger'); }
  }, [dispatch, say, typesOwner]);
  const emit = useCallback((raw: Emitted, status?: Status) => {
    if (readOnlyRef.current) { blocked(); return; }
    const { cmd, claim, expression } = prepare(raw, status), payload = cmd.payload;
    const r = resistanceOf(parts, cmd.type, payload, status === 'measured' ? { status: 'measured' } : undefined);
    if (r) { setPending({ cmd, expression, status, reason: r === 'measured' ? 'This value was measured on site.' : 'This value belongs to an ordered element.' }); return; }
    send(cmd, claim);
  }, [parts, send, say]);
  const sendChecked = useCallback((cmd: Emitted, claim: ClaimInput) => { if (readOnlyRef.current) { blocked(); return; } send(cmd, claim); }, [send, say]);
  const decide = (choice: ResistDecision) => { const p = pending; setPending(null); if (p && choice !== 'cancel') send(p.cmd, claimForIntent(choice, p.expression)); };

  // ───────── tools ─────────
  // Catalog types keep `catalog` after their first use, so every command that uses one carries its definition (per-part
  // undo replays a later wall without the earlier copy). Mirrored '~' plan types are left out: the tools mirror by side.
  // A connected TypeLibrary owns its types: its version wins over this plan's copy, as in the solver.
  const wallTypes = useMemo(() => { const cat = libraryWallTypes(inputs), inCat = new Set(cat.map(t => t.id)); const own = planTypes(parts).filter(t => !t.id.endsWith('~') && !inCat.has(t.id)).map(t => ({ ...presetOf({ ...t, layers: t.layers.map(l => ({ ...l, thickness: { value: l.thickness.value } })) }), ...(inCat.has(t.id) ? { catalog: true } : {}) })); const lib = cat.map(t => ({ ...presetOf(t), catalog: true })); const mine = [...own, ...lib]; return [...mine, ...WALL_TYPES.filter(w => !mine.some(o => o.id === w.id))]; }, [parts, inputs]);
  // round 8: the wall tool forgot the wall type and location line each time the plan was opened again – the owner's
  // last choice is kept per floor plan on this device
  const toolKey = `myhouse.floorplan.walltool.${ws}/${compId}`;
  const remembered = useMemo(() => { try { return JSON.parse(globalThis.localStorage?.getItem(toolKey) ?? 'null') as { type?: string; location?: ToolOptions['location'] } | null; } catch { return null; } }, [toolKey]);
  const [opts, setOpts] = useState<ToolOptions>(() => ({ wallType: wallTypes.find(w => w.id === remembered?.type) ?? defaultWallType(wallTypes, base) ?? WALL_TYPES[0], location: remembered?.location ?? 'axis', opening: DEFAULT_DOOR, roomName: '' }));
  // default wall type: exterior in an empty plan / while the outline is open, partition inside a closed outline –
  // until the owner picks a type (the selector always wins)
  const typeChosen = useRef(!!remembered?.type && wallTypes.some(w => w.id === remembered.type));
  /** "Split" a room arms the wall tool with a partition only for that drawing (typeChosen resets afterwards). */
  const splitting = useRef(false);
  const autoWallType = useCallback((start?: [number, number]) => {
    if (typeChosen.current) return;
    const d = defaultWallType(live.current.wallTypes, live.current.base, start);
    if (d) setOpts(o => (o.wallType.id === d.id ? o : { ...o, wallType: d }));
  }, []);
  // A remembered type from a connected library arrives with the inputs, after the first render.
  useEffect(() => {
    if (typeChosen.current || !remembered?.type) return;
    const t = wallTypes.find(w => w.id === remembered.type);
    if (t) { typeChosen.current = true; setOpts(o => ({ ...o, wallType: t })); }
  }, [wallTypes, remembered]);
  useEffect(() => {
    if (splitting.current) return;
    const type = typeChosen.current ? opts.wallType.id : remembered?.type;
    try { globalThis.localStorage?.setItem(toolKey, JSON.stringify({ ...(type ? { type } : {}), location: opts.location })); } catch { /* ignore */ }
  }, [opts.wallType.id, opts.location, toolKey]);
  const live = useRef({ sol, base, index, opts, emit, select, locale, kindOf, filter, parts, drivingDims, traceLines, wallTypes });
  live.current = { sol, base, index, opts, emit, select, locale, kindOf, filter, parts, drivingDims, traceLines, wallTypes };
  const [tick, bump] = useReducer((x: number) => x + 1, 0);
  const touchRef = useRef(false);
  const ctx: PlanToolCtx = useMemo(() => ({
    sol: () => live.current.base,
    selection: () => selRef.current,
    select: ids => live.current.select(ids),
    emit: c => live.current.emit(c),
    pick: at => live.current.index.pick(at, tolMm()).map(h => elementOf(h.id)),
    pickBox: (box, mode) => applyFilter(live.current.index.inBox(box, mode).map(elementOf).filter(id => !id.includes(':')), live.current.kindOf as (id: string) => FilterKind, live.current.filter),
    tol: () => tolMm(),
    preview: c => {   // E06-F02-S05: coalesce propagation while the drag preview runs
      const f = frameRef.current, was = previewing.current;
      previewing.current = !!c;
      if (c && !was) f?.beginInteraction(); else if (!c && was) f?.endInteraction();
      setPreviewCmd(c);
    },
    readOnly: () => readOnlyRef.current,
    blocked: () => blocked(),
    options: () => live.current.opts,
    notify: m => say(m),
    locale: () => live.current.locale,
    dimensions: () => live.current.drivingDims as never,
    alongSign: id => openingDeltaSign(live.current.parts, live.current.base, id),
    autoWallType: start => autoWallType(start),
    separator: id => { const s = storedSeparators(live.current.parts).find(x => x.id === id); return s ? [s.a, s.b] : null; },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  function tolMm() { return (touchRef.current ? 22 : 9) / view.current.k; }
  const tools = useMemo(() => ({
    select: new SelectTool(ctx), wall: new WallTool(ctx), opening: new OpeningTool(ctx), room: new RoomTool(ctx),
    move: new TransformTool(ctx, 'move'), copy: new TransformTool(ctx, 'copy'), rotate: new TransformTool(ctx, 'rotate'), mirror: new TransformTool(ctx, 'mirror'), array: new TransformTool(ctx, 'array'),
    match: new MatchTool(ctx), text: new TextTool(ctx), dimension: new DimensionTool(ctx), trace: new TraceTool(ctx, () => live.current.traceLines),
    separator: new SeparatorTool(ctx, () => storedSeparators(live.current.parts)),
  }) as Record<ToolId, Tool>, [ctx]);
  const [toolId, setToolId] = useState<ToolId>('select');
  const toolRef = useRef<ToolId>('select'); toolRef.current = toolId;
  const tool = tools[toolId];
  useEffect(() => { if (!tools.wall.busy()) autoWallType(); }, [base, toolId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a selected element that no longer exists (deleted, undone) leaves the selection
  const prevIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = elementIds(base), prev = prevIds.current;
    prevIds.current = ids;
    const keep = prev && prunedSelection(selRef.current, prev, ids);
    if (keep) select(keep);
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectTool = tools.select as SelectTool;
  const [box, setBox] = useState<{ seed: string; key: number; field?: number } | null>(null);
  const activate = useStableFn((id: ToolId, preset?: 'door' | 'window') => {
    if (readOnly && id !== 'select') { blocked(); return; }
    if (preset) setOpts(o => (o.opening.kind === preset ? o : { ...o, opening: (preset === 'door' ? DEFAULT_DOOR : OPENING_PRESETS.find(x => x.kind === preset)) ?? o.opening }));
    else if (id === 'opening') setOpts(o => (o.opening.kind === 'door' ? o : { ...o, opening: DEFAULT_DOOR }));
    tool.cancel(); setPreviewCmd(null); setBox(null); setToolId(id); kb.current.reset();
    if (splitting.current && id !== 'wall') { splitting.current = false; typeChosen.current = false; }
  });

  // ───────── pointer → tools ─────────
  const [hover, setHover] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snap | null>(null);
  const cursor = useRef<{ screen: [number, number]; world: [number, number] } | null>(null);
  const cycler = useRef(new PickCycler());
  const dimIndex = useRef(new SpatialIndex());
  const alt = useRef(false);
  const api = useRef<CanvasViewApi>(null);
  const root = useRef<HTMLDivElement>(null);
  // focus the canvas at once (keys typed right after ⏎ must reach the canvas, not the closing value box or the
  // page), and again after the box has unmounted
  const refocus = () => { root.current?.focus({ preventScroll: true }); setTimeout(() => root.current?.focus({ preventScroll: true }), 0); };
  const [menu, setMenu] = useState<{ at: [number, number]; ids: string[] } | null>(null);
  const [help, setHelp] = useState(false);

  const candidates = (world: [number, number]) => {
    const raw = [...dimIndex.current.pick(world, tolMm()), ...index.pick(world, tolMm())].map(h => elementOf(h.id));
    return raw.filter(id => id.startsWith('dim:') || id.startsWith('ddim:') || id.startsWith('odim:') || id.startsWith('meas:') || filter.has(kindOf(id) as FilterKind));
  };
  const onPointer = useStableFn((kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer) => {
    touchRef.current = p.touch;
    if (kind === 'cancel') { tool.cancel(); setPreviewCmd(null); bump(); return; }
    if (Number.isNaN(p.world[0])) { setHover(null); setSnap(null); cursor.current = null; return; }
    cursor.current = { screen: p.screen, world: p.world };
    const hits = candidates(p.world);
    const top = cycler.current.update(p.world, hits, tolMm());
    const wantsSnap = tool.snaps?.() ?? false;
    const anchor = tool.anchor?.();
    const s = wantsSnap ? snapEngine.infer(p.world, { tol: tolMm(), from: anchor, ortho: p.shift && !!anchor, suppress: !snapsOn || p.alt || alt.current, grid: snapKinds.grid === false ? 0 : 10, enabled: snapKinds }) : null;
    const info: PointerInfo = { world: p.world, at: s?.pt ?? p.world, snap: s, shift: p.shift, ctrl: p.ctrl, alt: p.alt, touch: p.touch, hit: top, hits };
    if (kind === 'down') { if (document.activeElement !== root.current && !(document.activeElement as HTMLElement | null)?.closest?.('.mh-valuebox')) root.current?.focus({ preventScroll: true }); tool.down?.(info); }
    else if (kind === 'up') {
      if (top?.startsWith('meas:') && toolId === 'select') { openMapping(top.slice(5)); return; }
      tool.up?.(info);
      if (toolId === 'select' && selectTool.dim) setBox({ seed: '', key: Date.now() });
    }
    else tool.move?.(info);
    setHover(toolId === 'select' || toolId === 'match' || toolId === 'move' || toolId === 'copy' ? top : null);
    setSnap(s);
    bump();
  });
  const openLevel = useStableFn((id: string) => {
    if (id === compId) return;
    if (props.openComponent) props.openComponent(id);
    else if (typeof window !== 'undefined') window.location.hash = `#/w/${ws}/c/${id}`;   // URL scheme (ux.md §2.8)
  });
  const openMapping = (key: string) => {
    const m = mlines.find(x => x.key === key);
    if (m && typeof window !== 'undefined') window.location.hash = `#/w/${ws}/k/${m.connectorId}`;
  };
  const panOnDrag = useStableFn((p: CanvasPointer) => {
    if (!p.touch || toolId !== 'select') return false;
    const top = candidates(p.world)[0];
    return !(top && selRef.current.includes(top) && (wallOf(base, top) || openingOf(base, top)));
  });
  const onContext = useStableFn((p: CanvasPointer) => {
    const hit = candidates(p.world).find(id => !id.includes(':')) ?? null, r = root.current?.querySelector('.fp-canvas')?.getBoundingClientRect();
    const ids = hit && !selRef.current.includes(hit) ? [hit] : selRef.current;
    if (hit && !selRef.current.includes(hit)) select([hit]);
    setMenu({ at: [p.screen[0] + (r?.left ?? 0), p.screen[1] + (r?.top ?? 0)], ids });
  });
  /** Pointer events from the canvas (real mouse / touch): the keyboard crosshair stops. */
  const onCanvasPointer = useStableFn((kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer) => { kb.current.pointer(); onPointer(kind, p); });
  const onView = useStableFn((v: View) => { view.current = v; setViewTick(x => x + 1); });

  // ───────── view: fit, zoom, reveal ─────────
  const fitAll = useStableFn(() => { const b = unionBox(unionBox(planBounds(base), underlayOn ? underlayBounds(pages) : null), plotShown ? plot.box : null); api.current?.fitBox(b ?? [-1000, -1000, 9000, 7000], 0.08); });
  const fitIds = useStableFn((ids: string[]) => {
    const pts = ids.flatMap(id => shapeOf(live.current.base, id, storedSeparators(live.current.parts)) ?? []);
    if (!pts.length) return fitAll();
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    api.current?.fitBox([Math.min(...xs) - 500, Math.min(...ys) - 500, Math.max(...xs) + 500, Math.max(...ys) + 500], 0.15);
  });
  const fitSel = () => fitIds(selRef.current);
  const zoomBy = (f: number) => { const a = api.current; if (!a) return; const s = a.size(); a.setView(zoomAt(a.view(), [s.width / 2, s.height / 2], f)); };
  // "Show on the plan" from the host's Check / Comments panes: select (host) and bring the elements into view
  useEffect(() => frame?.onReveal?.(urns => {
    const ids = urns.map(u => parseUrn(u)).filter(p => !p.component || p.component === compId).map(p => p.element).filter(Boolean);
    if (ids.length) requestAnimationFrame(() => fitIds(ids));
  }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Arrow nudges: consecutive nudges of the same selection merge into ONE undo step (frame.dispatchGrouped, finding
   *  N3); measured / ordered values still resist through the decision bar. */
  const nudge = (dx: number, dy: number, step: number) => {
    // #926: in View any arrow on a selection is an edit attempt and says so, also for a room (arrows never move a room)
    if (readOnlyRef.current && selRef.current.length) { blocked(); return; }
    const group = `nudge:${selRef.current.join(',')}`;
    const go = (cmd: Emitted) => {
      if (readOnlyRef.current) { blocked(); return; }
      if (frame?.dispatchGrouped && !resistanceOf(parts, cmd.type, cmd.payload)) frame.dispatchGrouped(cmd.type, cmd.payload as Json, group, { label: `Moved ${selRef.current.join(', ')}` });
      else emit(cmd);
    };
    for (const id of selRef.current) {
      const w = wallOf(base, id), o = openingOf(base, id);
      if (w) { const n = wallFrame(w).n, d = Math.round((dx * n[0] + dy * n[1]) * 1e6) / 1e6; if (d) go({ type: 'floorplan.moveWall', payload: { wall: id, delta: Math.sign(d) * step } }); }
      else if (o) { const host = wallOf(base, o.host); if (!host) continue; const u = alongUnit(host), d = dx * u[0] + dy * u[1]; if (Math.abs(d) > 1e-9) go({ type: 'floorplan.moveOpening', payload: { opening: id, delta: Math.sign(d) * step * openingDeltaSign(parts, base, id) } }); }
    }
  };
  /** Elements in reading order (top to bottom in 1 m bands, then left to right): arrows walk them with nothing selected. */
  const readingOrder = () => {
    const at = (id: string) => { const pts = shapeOf(base, id, separators) ?? []; return pts.length ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] : [0, 0]; };
    return [...base.rooms.map(r => r.id), ...base.walls.map(w => w.id), ...base.openings.map(o => o.id)].filter(id => filter.has(kindOf(id) as FilterKind))
      .map(id => ({ id, p: at(id) })).sort((a, b) => Math.floor(a.p[1] / 1000) - Math.floor(b.p[1] / 1000) || a.p[0] - b.p[0]).map(x => x.id);
  };
  const selectAll = () => select([...base.walls.map(w => w.id), ...base.openings.map(o => o.id), ...base.rooms.map(r => r.id)].filter(id => filter.has(kindOf(id) as FilterKind) && !outOfStage?.has(id)));
  const toggleGhost = () => setGhostOn(g => { saveGhost(compId, !g); return !g; });
  const runAction = (a: string) => {
    if (a === 'tool.opening') { activate('opening', 'door'); return; }
    if (a.startsWith('tool.')) { const id = (Object.keys(TOOL_ACTION) as ToolId[]).find(k => TOOL_ACTION[k] === a); if (id) activate(id); return; }
    switch (a) {
      case 'edit.delete': if (selRef.current.length) emit({ type: 'floorplan.deleteElements', payload: { ids: selRef.current } }); return;
      case 'edit.selectAll': selectAll(); return;
      case 'view.fit': fitAll(); return;
      case 'view.fitSelection': fitSel(); return;
      case 'view.ghost': toggleGhost(); return;
      case 'view.help': setHelp(true); return;
      case 'snap.toggle': setSnapsOn(s => !s); return;
    }
  };
  /** The Properties pane field for an on-object action ("Rename", "Clear height", "Length", "Width"). */
  const focusField = useStableFn((f: FocusField) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      // the pane of THIS editor's frame (a split shows two frames)
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLInputElement>(`[${FOCUS_ATTR}="${f}"]`);
      if (el) { el.focus(); el.select?.(); return; }
      if (++tries < 10) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  /** Keyboard crosshair of the drawing tools (spec §13.2): arrows move it on a 100 mm grid (Shift 1 m, Ctrl 10 mm),
   *  Enter places the point – a wall, room or opening can be drawn without a pointer. */
  const kb = useRef(new KeyCrosshair());
  /** keyboard focus arriving on the drawing with a drawing tool armed shows the crosshair at once (acceptance-5) */
  // a drawing tool armed by its letter while the drawing has the keyboard focus: show the crosshair at once
  useEffect(() => {
    const el = root.current;
    if (!el || document.activeElement !== el || toolId === 'select' || kb.current.active || tool.busy()) return;
    let kbd = false; try { kbd = el.matches(':focus-visible'); } catch { /* old engines */ }
    if (kbd) { kbMove(0, 0, 0); bump(); }
  }, [toolId]); // eslint-disable-line react-hooks/exhaustive-deps
  const onRootFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || toolId === 'select' || kb.current.active || tool.busy()) return;
    let kbd = false; try { kbd = e.currentTarget.matches(':focus-visible'); } catch { /* old engines */ }
    if (kbd) { kbMove(0, 0, 0); bump(); }
  };
  const kbPointer = (at: [number, number]): CanvasPointer => ({ world: at, screen: (api.current?.toScreen(at) ?? [0, 0]) as [number, number], shift: false, ctrl: false, alt: false, button: 0, touch: false });
  const viewCentre = (): [number, number] => {
    const v = api.current?.view(), sz = api.current?.size();
    return v && sz ? [Math.round((v.x + sz.width / 2 / v.k) / 100) * 100, Math.round((v.y + sz.height / 2 / v.k) / 100) * 100] : [0, 0];
  };
  const kbMove = (dx: number, dy: number, step: number) => onPointer('move', kbPointer(kb.current.move(dx, dy, step, tool.anchor?.() as [number, number] | undefined, viewCentre())));
  const kbPlace = () => { const at = kb.current.place(); if (!at) return; onPointer('down', kbPointer(at)); onPointer('up', kbPointer(at)); };
  const onKey = (e: React.KeyboardEvent) => {
    const tgt = e.target as HTMLElement;
    // keys on a control inside the drawing (decision bar buttons, links, dialogs, fields) belong to that control – never
    // a tool's Enter / arrows (acceptance-5 review)
    if (keyBelongsToControl(tgt, e.currentTarget)) return;
    const k = keyOf(e.nativeEvent);
    if (e.key === 'Alt') { alt.current = true; return; }
    if (e.key === 'Escape') {
      setMenu(null); setBox(null);
      const step = escapeStep({ gesture: tool.busy(), tool: toolId, selection: selRef.current });
      if (step === 'gesture') { tool.cancel(); setPreviewCmd(null); }
      else if (step === 'tool') activate('select');
      else if (step === 'selection') select([]);
      else { bump(); return; }   // nothing left to cancel: the host may use Esc (leave focus mode)
      e.preventDefault(); bump(); return;
    }
    if (e.key === 'Tab' && !e.altKey) {
      // Tab is used only while a gesture is under way (next candidate under the cursor, the angle field of a wall
      // being drawn); otherwise it leaves the drawing – no keyboard trap (WCAG 2.1.2)
      if (cycler.current.count() > 1 && toolId === 'select' && !e.shiftKey) { e.preventDefault(); setHover(cycler.current.next()); return; }
      const n = tool.fields().length;
      if (n && (tool.busy() || (toolId === 'select' && !!selectTool.dim))) { e.preventDefault(); setBox({ seed: '', key: Date.now(), field: n > 1 ? (e.shiftKey ? n - 1 : 1) : 0 }); }
      return;
    }
    if (e.key === 'Enter' && toolId !== 'select' && kb.current.active) { e.preventDefault(); kbPlace(); bump(); return; }
    // acceptance-5 minor 1: Enter with a drawing tool armed and nothing started places the first point at the
    // crosshair (the view centre, or where the last chain ended) – no arrow press needed first
    if (e.key === 'Enter' && KB_START.has(toolId) && !tool.busy()) { e.preventDefault(); kbMove(0, 0, 0); kbPlace(); bump(); return; }
    if (e.key.startsWith('Arrow') && toolId !== 'select' && !e.altKey) {
      e.preventDefault();
      const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      kbMove(dx, dy, e.ctrlKey ? 10 : e.shiftKey ? 1000 : 100); return;
    }
    if (/^[0-9.,+\-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && tool.fields().length) { e.preventDefault(); setBox({ seed: e.key, key: Date.now() }); return; }
    if ((e.key === '+' || e.key === '=') && !e.ctrlKey) { e.preventDefault(); zoomBy(1.25); return; }
    if (e.key === '-' && !e.ctrlKey) { e.preventDefault(); zoomBy(0.8); return; }
    if (e.key === '0' && !e.ctrlKey) { e.preventDefault(); fitAll(); return; }
    if (e.key === 'Enter' && toolId === 'trace') { e.preventDefault(); (tool as TraceTool).commit(); bump(); return; }
    if (e.key === 'Enter' && toolId === 'wall' && (tool as WallTool).endChain()) { e.preventDefault(); bump(); return; }
    if ((e.key === 'End' || e.key === 'F8') && tool.actions?.().some(a => a.key === e.key)) { e.preventDefault(); const a = tool.actions!().find(x => x.key === e.key)!; const err = tool.action?.(a.id, locale); if (err) say(err); else if (a.id === 'ortho') say(tool.actions!().find(x => x.id === 'ortho')!.label[locale]); bump(); return; }
    if (e.key === 'Enter' && tool.fields().length) { e.preventDefault(); setBox({ seed: '', key: Date.now() }); return; }
    if (e.key === 'Enter' && toolId === 'select' && selRef.current.length === 1) { e.preventDefault(); focusField(roomOf(base, selRef.current[0]) ? 'name' : 'main'); return; }
    if (k.endsWith('Arrow') && toolId === 'select') {
      e.preventDefault();
      const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (selRef.current.length) { nudge(dx, dy, e.ctrlKey ? 1 : e.shiftKey ? 100 : 10); return; }
      const order = readingOrder();
      if (order.length) select([dx + dy > 0 ? order[0] : order[order.length - 1]]);
      return;
    }
    if (k === 'F3') { e.preventDefault(); runAction('snap.toggle'); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); runAction('edit.delete'); return; }
    const r = matcher.current.feed(k, Date.now());
    if (r === 'pending') { e.preventDefault(); setTimeout(() => { const a = matcher.current.flush(); if (a) runAction(a); }, 950); return; }
    if (r) { e.preventDefault(); runAction(r); }
    // anything else (e.g. O for Window) bubbles to the host, which binds the chrome's tool keys
  };
  const onKeyUp = (e: React.KeyboardEvent) => { if (e.key === 'Alt') alt.current = false; };

  // ───────── overlay ─────────
  const overlay = useMemo(() => buildOverlay({
    sol, urn, selection, hover, snap, highlight: (frame?.highlight ?? []).map(u => parseUrn(u)).filter(x => !x.component || x.component === compId).map(x => x.element), tool: tool.overlay(mmPerPx), dim: toolId === 'select' ? selectTool.dim : null, locale, mmPerPx, separators,
  }), [sol, urn, selection, hover, snap, tool, toolId, selectTool, locale, mmPerPx, previewCmd, viewTick, box, pending, tick, frame?.highlight]); // eslint-disable-line react-hooks/exhaustive-deps
  dimIndex.current = SpatialIndex.of({ layers: overlay.layers.filter(l => l.id === 'dims') }, mmPerPx);

  useEffect(() => frame?.registerLifecycle({
    canDeactivate: () => !previewing.current,
    onDeactivate: () => ({ view: { ...view.current }, tool: toolRef.current }),
    hasUncommittedToolState: () => tools[toolRef.current].busy(),
    discardToolState: () => { tools[toolRef.current].cancel(); },
    commitToolState: () => { tools[toolRef.current].cancel(); },
  }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // restore the view of the last visit to this tab
    const r = frame?.restored as { view?: View } | undefined;
    if (r?.view && api.current) api.current.setView(r.view);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fields = tool.fields();
  const firstBox = unionBox(unionBox(planBounds(base), underlayOn ? underlayBounds(pages) : null), plotShown ? plot.box : null);
  const boundsKey = JSON.stringify(firstBox?.map(v => Math.round(v / 100)));
  const initialBox = useMemo(() => firstBox ?? [-1000, -1000, 9000, 7000] as [number, number, number, number], [boundsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Screen area below the visible viewport (on-screen keyboard) – fitting keeps the plan visible above it. */
  const insets = useCallback(() => {
    const host = root.current?.querySelector('.fp-canvas')?.getBoundingClientRect();
    if (!host || typeof document === 'undefined') return {};
    const bottom = Math.max(0, host.bottom - (window.visualViewport?.height ?? window.innerHeight));
    return { bottom: Math.min(bottom, host.height * 0.6) };
  }, []);

  // ───────── names, links, chrome ─────────
  const label = (id: string): string => {
    const r = roomOf(base, id); if (r) return r.name || r.id;
    if (wallOf(base, id)) return `Wall ${id}`;
    if (separators.some(s => s.id === id)) return `Room separator ${id}`;
    const o = openingOf(base, id); if (o) return `${o.kind === 'window' ? 'Window' : o.kind === 'door' ? 'Door' : 'Opening'} ${id}`;
    return id;
  };
  const partOf = (type: string) => Object.values(props.project?.components ?? {}).find(c => c.component.type.id === type && !c.component.lifecycle.deleted)?.component.id;
  const opener = (type: string) => { const id = partOf(type); return id && props.openComponent ? () => props.openComponent!(id) : undefined; };
  // usability round 3: Insert › Furniture / Kitchen units / Bathroom fixtures. Opens the item that already reads this
  // plan's rooms, else creates it beside the plan (same folder), wired to the plan's rooms and walls, with the workspace
  // Catalog (created when there is none) – one undo step – and opens it.
  const fitOut = (type: string, name: string) => {
    const comps = Object.values(props.project?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
    const mine = comps.find(c => c.component.type.id === type && c.component.connectors.some(k => k.source.component === compId && k.target.port === 'rooms'));
    if (!props.openComponent) return undefined;
    if (mine) return () => props.openComponent!(mine.component.id);
    if (readOnly || !props.transact) return opener(type);
    return () => {
      const taken = new Set(Object.keys(props.project?.components ?? {}));
      const uid = (base: string) => { let id = base; for (let i = 2; taken.has(id); i++) id = `${base}-${i}`; taken.add(id); return id; };
      const base = name.toLowerCase(), id = uid(`${base}-${compId}`.slice(0, 40));
      const folder = component.component.folder;
      const k = (cid: string, port: string, from: string, out: string, policy: 'live' | 'pinned' = 'live') => ({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: cid, target: { port }, source: { component: from, port: out }, policy } } as unknown as Json });
      const cmds: { type: string; target?: string; payload: Json }[] = [
        { type: 'core.createComponent', target: `${ws}/`, payload: { id, type, name, ...(folder ? { folder } : {}) } },
        k('c-rooms', 'rooms', compId, 'rooms'), k('c-level', 'level', compId, 'level'),
      ];
      if (type !== 'myhouse.bathroom') {
        let lib = comps.find(c => c.component.type.id === 'myhouse.library')?.component.id;
        if (!lib) { lib = uid('catalog'); cmds.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: lib, type: 'myhouse.library', name: 'Catalog' } }); }
        cmds.push(k('c-products', 'products', lib, 'products', 'pinned'));
        cmds.push({ type: 'core.connect', target: `${ws}/${compId}`, payload: { connector: { id: `c-placements-${id}`, target: { port: 'placements' }, source: { component: id, port: 'placements' }, policy: 'live' } } as unknown as Json });
      }
      props.transact!(`New ${name.toLowerCase()} for this plan`, cmds.map(c => ({ ...c, label: `New ${name.toLowerCase()}` })) as never);
      props.openComponent!(id);
    };
  };
  // usability round 5: "Add storey" – the next floor plan up, wired into the room tables and 3D models of the house
  // usability round 7: a second room in a one-room workspace needed drawing walls – "Add a room by size" puts the
  // typed room 1 m to the right of what is drawn (a room of its own; move it into place afterwards)
  const [sizeForm, setSizeForm] = useState(false);
  const addStorey = !readOnly && props.transact && props.openComponent ? () => {
    const comps = props.project?.components ?? {};
    const taken = new Set(Object.keys(comps));
    const used = new Set(Object.values(comps).filter(c => c.component.type.id === component.component.type.id).map(c => String(c.component.settings?.level ?? 'L0')));
    let n = levels.length; while (used.has(`L${n}`)) n++;
    let id = `floor-${n}`; for (let i = 2; taken.has(id); i++) id = `floor-${n}-${i}`;
    const top = levels.length ? levels[levels.length - 1] : undefined;
    const elevation = Math.round((top?.elevation ?? 0) + sol.level.wallTop.v);   // this storey's wall top as the storey height
    const name = n === 1 ? 'First floor' : n === 2 ? 'Second floor' : `Floor ${n}`;
    const folder = component.component.folder;
    props.transact!(`Add storey ${name}`, [
      { type: 'core.createComponent', target: `${ws}/`, payload: { id, type: component.component.type.id, name, ...(folder ? { folder } : {}), settings: { level: `L${n}`, levelName: name, elevation } } as unknown as Json, label: 'Add storey' },
      ...storeyLinkCommands(props.project, component.component.type.id, id, ws),
    ] as never);
    frame?.report?.(`${name} added at ${fmtNum(elevation / 1000, locale, 2)} m – the room tables and 3D models now include it.`, { undo: true });
    props.openComponent!(id);
  } : undefined;
  const sourceOf = (id: string, param: string) => {
    const path = `${kindOf(id) === 'wall' ? 'walls' : 'openings'}/${id}/${param}`;
    for (const [port, list] of Object.entries(inputs)) for (const { connectorId, payload } of list) {
      const r = ((payload as { readings?: { key: string; label: string; param?: string }[] })?.readings ?? []).find(x => x.param === path);
      if (!r) continue;
      const k = component.component.connectors.find(c => c.id === connectorId), src = k ? String(k.source.component) : port;
      return { label: `${src} · ${r.label}`, onJump: () => (props.openComponent ? props.openComponent(src, [urnOf(ws, src, r.key)]) : openLevel(src)) };
    }
    return undefined;
  };
  // one project north: the setting is written to every storey's floor plan in one undo step
  const setNorth = (deg: number) => {
    const lbl = `Plan north ${fmtNum(deg, locale, 1)}°`, payload = { settings: { northDeg: deg } };
    const others = levels.map(l => l.component).filter(id => id !== compId);
    if (others.length && props.transact) props.transact(lbl, [compId, ...others].map(id => ({ type: 'core.updateSettings', target: id, payload })));
    else dispatch('core.updateSettings', payload, { label: lbl });
  };
  const busy = tool.busy() || toolId !== 'select';
  const obj = objectActions(selection, {
    sol: base, readOnly, label, tool: activate, focusField, emit, select, fitSelection: fitSel,
    split: () => { const p = wallTypes.find(w => w.kind === 'partition'); activate('wall'); if (p) { typeChosen.current = true; splitting.current = true; setOpts(o => ({ ...o, wallType: p })); } },
  });
  const drawingTool = toolId === 'wall' || toolId === 'opening' || toolId === 'room' ? toolId : null;
  const propsInput = {
    wallTypes,
    sol, params, selection, locale, units, readOnly, emit, send: sendChecked, select, heights, sourceOf,
    // several commands as ONE undo step (round 7 "Save as a wall type"); without a host changeset they go one by one
    group: (label: string, cmds: Emitted[]) => {
      if (readOnly) return;
      // a new wall type goes to the floor plan that owns the wall types of the house (this storey reads them from there)
      if (props.transact) props.transact(label, cmds.map(c => ({ type: c.type, target: `${ws}/${c.type === 'floorplan.upsertWallType' && typesOwner ? typesOwner : compId}`, payload: c.payload as Json, label })) as never);
      else cmds.forEach(c => emit(c));
    },
    roomMeta: (id: string) => roomMeta(parts, id),
    floorFinish: (id: string) => {
      // #929: the Finishes item is usually wired to the building model, not to this plan – read every Finishes item
      const connected = (props.inputs.finishes ?? []).map(x => ({ source: component.component.connectors.find(k => k.id === x.connectorId)?.source.component ?? '', payload: x.payload }));
      const others = Object.values(props.project?.components ?? {}).filter(c => c.component.type.id === 'myhouse.cladding' && !c.component.lifecycle.deleted && !connected.some(x => x.source === c.component.id))
        .map(c => ({ source: c.component.id, payload: props.outputOf?.(`${ws}/${c.component.id}`, 'layout') }));
      const f = floorFinishOf([...connected.filter(x => x.source), ...others], `${ws}/${compId}`, id);
      return { text: f?.text, open: f && props.openComponent ? () => props.openComponent!(f.source, [`${ws}/${compId}#${id}.F`]) : undefined };
    },
    explain: props.explain ? (id: string, field?: string) => props.explain!(urn(id), field) : undefined,
    north: { deg: planNorthDeg(settings), ...(readOnly ? {} : { set: setNorth }) },
    tool: drawingTool ? { id: drawingTool, opts, wallTypes, set: (o: Partial<ToolOptions>) => setOpts(x => ({ ...x, ...o })), chooseType: () => { typeChosen.current = true; } } : undefined,
    underlay: pages.length ? { opacity: underlayOpacity, set: setUnderlayOpacity } : undefined,
  };
  const one = selection.length === 1 ? selection[0] : null;
  const counts = { rooms: base.rooms.length, windows: base.openings.filter(o => o.kind === 'window').length, doors: base.openings.filter(o => o.kind === 'door').length, walls: base.walls.length };
  const selRoom = one ? roomOf(base, one) : undefined;
  const hint = pending ? 'This value is protected – choose below how to change it.'
    : busy ? tool.hint(locale)
    // #926: the hint promises only what works here – nothing to change in View; a room has no typed dimensions or
    // arrow moves (its walls do)
    : one && readOnly ? `Selected: ${label(one)}. Select Edit to change it.`
    : one && selRoom ? `Selected: ${label(one)}. Drag it to move it; select a wall to type a dimension.`
    : one ? `Selected: ${label(one)}. Click a dimension to type it; arrows move it by 10 mm.`
    : selection.length && readOnly ? `${selection.length} elements selected. Select Edit to change them.`
    : selection.length ? `${selection.length} elements selected. Arrows move them; Delete removes them.`
    : tool.hint(locale);
  const pct = Math.round((view.current.k / K100) * 100);

  // Export › Plan as SVG drawing (#707): what is drawn on this level – walls, openings, rooms, texts and dimensions –
  // without the underlay, the plot or the level below (those are references, not the plan)
  const exportSvg = () => {
    const svg = renderSvg(buildPlanDisplay(sol, { urn, locale, annotations, separators, areaBefore, dimensions: drivingDims as never, stairs }), { width: 1600 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    a.download = `${(component.component.name || 'floor-plan').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'floor-plan'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say('Plan exported as an SVG drawing.', 'neutral');
  };

  useEditorChrome(props, () => buildPlanChrome({
    tool: toolId, openingKind: opts.opening.kind, readOnly, hasTrace: traceLines.length > 0,
    levels: levels.map(l => ({ value: l.component, label: `${l.level} (${fmtNum(l.elevation / 1000, locale, 2)} m)` })), level: compId,
    view: { heights: heightsMode, ghost: ghostOn, ghostAvailable: !!below, snaps: snapsOn, underlay: pages.length ? { on: underlayOn, trace } : null, plot: plot.items.length ? { on: plotOn } : plotLink?.add.length && !readOnly && props.transact ? { on: false, connect: true } : null, filter, snapKinds },
    zoomPercent: pct,
    links: { land: opener('myhouse.site'), underlay: opener('myhouse.underlay'), survey: opener('myhouse.survey'), furniture: fitOut('myhouse.furnishing', 'Furniture'), kitchen: fitOut('myhouse.kitchen', 'Kitchen'), bathroom: fitOut('myhouse.bathroom', 'Bathroom'), schedule: opener('myhouse.schedule'), sheet: opener('myhouse.sheet'), ...(addStorey ? { storey: addStorey } : {}), ...(!readOnly && base.walls.length ? { roomBySize: () => setSizeForm(true) } : {}) },
    hasSelection: selection.length > 0,
    status: {
      hint,
      facts: [
        ...(snap ? [{ id: 'snap', text: `Snap: ${snap.label.en}`, pro: true }] : []),
        ...(snapsOn ? [] : [{ id: 'snapoff', text: 'Snapping off', tone: 'warning' as const }]),
        { id: 'scale', text: scaleLabel(view.current), pro: true },
        ...(readOnly ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : []),
      ],
    },
    summary: `${sol.level.name || 'Level'} floor plan: ${counts.rooms} rooms, ${counts.windows} windows, ${counts.doors} doors, ${counts.walls} walls.`
      + (one ? ` Selected: ${label(one)}${selRoom ? `, ${fmtNum(selRoom.area_m2.v, locale, 2)} m²` : ''}.` : selection.length ? ` ${selection.length} elements selected.` : '')
      + ' The full list is in the List pane.',
    objectToolbar: !busy && !pending ? obj.toolbar : null,
    panes: {
      props: { subtitle: propsSubtitle({ sol, selection, tool: propsInput.tool }), render: ctx => <div className="mh-editor fp-props"><PlanProps {...propsInput} mode={ctx.mode} readOnly={readOnly || ctx.readOnly} /></div> },
      list: { subtitle: 'Everything on the plan', render: () => <PlanList sol={base} locale={locale} selected={one} onSelect={id => { select([id]); requestAnimationFrame(() => fitIds([id])); }} onDraw={readOnly ? undefined : () => activate('wall')} /> },
      catalog: { subtitle: 'Ready windows, doors and wall types', render: () => <PlanCatalog wallTypes={wallTypes} locale={locale} readOnly={readOnly}
        selected={toolId === 'opening' ? `opening:${opts.opening.id}` : toolId === 'wall' && typeChosen.current ? `wall:${opts.wallType.id}` : null}
        onPick={p => {
          if (p.kind === 'opening') { activate('opening', p.preset.kind === 'window' ? 'window' : 'door'); setOpts(o => ({ ...o, opening: p.preset })); frame?.report?.(`${p.preset.name.en}: click a wall to place it.`); }
          else { typeChosen.current = true; setOpts(o => ({ ...o, wallType: p.type })); activate('wall'); frame?.report?.(`${p.type.name.en}: click the start of the wall.`); }
          refocus();
        }} /> },
    },
    elementLabel: (u: Urn) => { const p = parseUrn(u); return (!p.component || p.component === compId) && p.element ? label(p.element) : undefined; },
  }, {
    tool: (id, preset) => { activate(id, preset); refocus(); },
    openPane: p => frame?.openPane?.(p),
    toggle: v => { refocus(); if (v === 'heights') toggleHeights(); else if (v === 'ghost') toggleGhost(); else if (v === 'underlay') setUnderlayOn(u => !u); else if (v === 'trace') setTrace(x => !x); else if (v === 'plot') togglePlot(); else setSnapsOn(x => !x); },
    filter: k => setFilter(f => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n; }),
    snapKind: k => setSnapKinds(m => ({ ...m, [k]: m[k] === false })),
    openLevel,
    // round 8: after Fit all / zoom the keyboard stayed on the button, and typed lengths then landed in a dropdown
    // of the tool settings – view commands hand the keys back to the drawing
    zoomIn: () => { zoomBy(1.25); refocus(); }, zoomOut: () => { zoomBy(0.8); refocus(); }, fit: () => { fitAll(); refocus(); }, fitSelection: () => { fitSel(); refocus(); },
    selectAll: () => { selectAll(); refocus(); }, help: () => setHelp(true),
    exportSvg,
  }));

  // on-object toolbar position: the selection's screen box, relative to the host's canvas area (own channel – no
  // re-publish of the declaration on pan / zoom)
  const lastAnchor = useRef('');
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null, el = root.current?.querySelector('.fp-canvas');
    let a: { x: number; y: number; width: number; height: number } | null = null;
    if (area && el && api.current && selection.length && !busy) {
      const pts = selection.flatMap(id => shapeOf(base, id, separators) ?? []).map(p => api.current!.toScreen(p));
      if (pts.length) {
        const off = el.getBoundingClientRect(), ar = area.getBoundingClientRect();
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(off.width, Math.max(...xs)), y1 = Math.min(off.height, Math.max(...ys));
        if (x1 > x0 - 1 && y1 > y0 - 1) a = { x: Math.round(off.left - ar.left + x0), y: Math.round(off.top - ar.top + area.scrollTop + y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
      }
    }
    const k = JSON.stringify(a);
    if (k !== lastAnchor.current) { lastAnchor.current = k; frame.setObjectAnchor(a); }
  });

  const size = api.current?.size();
  const dim = toolId === 'select' ? selectTool.dim : null;
  const showBox = !!box && fields.length > 0;
  const ctxItems = (ids: string[]): ContextItem[] => {
    const all = (ids === selection ? obj : objectActions(ids, { sol: base, readOnly, label, tool: activate, focusField, emit, select, fitSelection: () => fitIds(ids), split: () => activate('wall') })).all;
    return [
      ...all.map(c => ({ id: c.id.split('.').pop()!, label: typeof c.label === 'string' ? c.label : c.label.en, disabled: !!c.disabled, danger: c.id.endsWith('.delete'), onSelect: () => c.run?.() })),
      { id: 'heights', label: heightsMode ? 'Hide the Heights view' : 'Heights view', onSelect: toggleHeights },
      { id: 'fit', label: 'Fit all', onSelect: fitAll },
    ];
  };

  return (
    <div ref={root} className="fp-editor" tabIndex={0} onKeyDown={onKey} onKeyUp={onKeyUp} onFocus={onRootFocus}
      data-canvas-focus="" role="application" aria-roledescription="drawing" aria-label="Floor plan drawing">
      <div className="fp-canvas">
        <PlanCanvas ref={api} list={list} overlay={overlay} initialBox={initialBox} insets={insets} fitPad={0.06} label="Floor plan" background={PLAN_BG}
          cursor={toolId === 'select' ? (hover ? 'pointer' : 'default') : 'crosshair'} imageUrl={props.blobUrl}
          panOnDrag={panOnDrag} onPointer={onCanvasPointer} onContext={onContext} onView={onView} />
        {/* plain counts for tests and assistive tech (the host shows the canvas summary) */}
        <div className="ds-sr" data-fp-counts="">Walls: <span data-testid="fp-count-walls">{base.walls.length}</span>, rooms: <span data-testid="fp-count-rooms">{base.rooms.length}</span>.
          {' '}<span data-testid="fp-doors">{doorFacts(base).join('; ')}</span></div>
        {sizeForm && !readOnly && base.walls.length > 0 && (
          <div className="fp-empty fp-empty--more" data-testid="fp-more-room-by-size">
            <StateView kind="empty" compact text="Add another room by its inside size. It appears next to the plan; move it into place after."
              secondary={{ label: 'Cancel', onClick: () => { setSizeForm(false); refocus(); } }}>
              <RoomBySizeForm onCreate={(width, length) => {
                // the walls' full footprints (a/b are reference lines, which can be a face); the new room's own walls
                // are built outside its inside size, so the gap leaves room for them too
                const xs = base.walls.flatMap(w => w.outline.map(q => q[0])), ys = base.walls.flatMap(w => w.outline.map(q => q[1]));
                const own = opts.wallType.thickness;
                const origin: [number, number] = [Math.round(Math.max(...xs) + 1000 + own), Math.round(Math.min(...ys) + own)];
                const cmds = roomBySizeCommands(base, { width, length, name: 'Room', wallType: opts.wallType, origin });
                if (props.transact) props.transact('Room by size', cmds.map(c => ({ ...(c as Emitted), label: 'Room by size' })) as never);
                else for (const c of cmds) emit(c as Emitted);
                const msg = `Room ${fmtNum(width / 1000, 'en', 2)} × ${fmtNum(length / 1000, 'en', 2)} m inside, ${fmtNum(width * length / 1e6, 'en', 2)} m², placed right of the plan.`;
                if (frame?.report) frame.report(msg, { undo: true }); else say(msg, 'neutral');
                setSizeForm(false);
                requestAnimationFrame(() => api.current?.fitBox([Math.min(...xs) - 800, Math.min(...ys) - 800, origin[0] + width + 1500, Math.max(Math.max(...ys), origin[1] + length) + 1500], 0.1));
              }} />
            </StateView>
          </div>)}
        {!base.walls.length && !tool.busy() && toolId === 'select' && !(underlayOn && pages.length > 0) && (
          <div className="fp-empty">
            <StateView kind="empty" compact text="The plan is empty. Draw the first wall, or start from a file."
              primary={readOnly ? undefined : { label: 'Draw walls', onClick: () => { activate('wall'); refocus(); }, testId: 'fp-empty-draw' }}
              secondary={opener('myhouse.underlay') || opener('myhouse.documents') ? { label: 'Upload a plan', onClick: (opener('myhouse.underlay') ?? opener('myhouse.documents'))! } : undefined}>
              {!readOnly && <RoomBySizeForm onCreate={(width, length) => {
                // the inside is exactly width × length (finish faces), with the tool's current wall type
                const cmds = roomBySizeCommands(base, { width, length, name: 'Room', wallType: opts.wallType });
                const msg = `Room ${fmtNum(width / 1000, 'en', 2)} × ${fmtNum(length / 1000, 'en', 2)} m inside, ${fmtNum(width * length / 1e6, 'en', 2)} m².`;
                // one undo step for the walls and the room
                if (props.transact) props.transact('Room by size', cmds.map(c => ({ ...(c as Emitted), label: 'Room by size' })) as never);
                else for (const c of cmds) emit(c as Emitted);
                if (frame?.report) frame.report(msg, { undo: true }); else say(msg, 'neutral');
                requestAnimationFrame(() => api.current?.fitBox([-800, -800, width + 800, length + 800], 0.15));
              }} />}
            </StateView>
          </div>)}
        {showBox && (
          <FloatingValueBox key={box!.key} fields={fields} at={cursor.current?.screen ?? (size ? [size.width / 2, size.height / 2] : null)} bounds={size} locale={locale} seed={box!.seed} initialField={box!.field} resetKey={box!.key}
            onSubmit={v => { const e = tool.submit?.(v, locale) ?? null; if (!e) { setBox(null); bump(); refocus(); } return e; }}
            onChange={tool.typing ? (v => { tool.typing!(v); bump(); }) : undefined}
            onEmptySubmit={toolId === 'wall' ? () => { (tool as WallTool).endChain(); setBox(null); bump(); refocus(); } : undefined}
            actions={tool.actions?.()} onAction={id => { const toggle = tool.actions?.().find(a => a.id === id)?.toggle; const e = tool.action?.(id, locale) ?? null; if (!e && toggle) { say(tool.actions!().find(a => a.id === id)!.label[locale]); bump(); } else if (!e) { setBox(null); bump(); refocus(); } return e; }}
            onClose={() => { setBox(null); if (toolId === 'select' && selectTool.dim) { selectTool.cancel(); bump(); } refocus(); }} />)}
        {dim && (
          <div className="fp-chips" role="group" aria-label="Which end moves">
            <span>Dimension {dim.label}</span>
            <span className="muted">moves:</span>
            <button type="button" className={dim.moving === 'a' ? 'on' : ''} aria-pressed={dim.moving === 'a'} onClick={() => { selectTool.setMoving('a'); bump(); }}>{dim.label.split(' ↔ ')[0]}</button>
            {dim.canMoveB && <button type="button" className={dim.moving === 'b' ? 'on' : ''} aria-pressed={dim.moving === 'b'} onClick={() => { selectTool.setMoving('b'); bump(); }}>{dim.label.split(' ↔ ')[1]}</button>}
            {dim.id.startsWith('dim:') && <button type="button" title="Save as a driving dimension – the plan keeps this value" onClick={() => { selectTool.saveDriving(); setBox(null); bump(); refocus(); }}>⨍ Keep dimension</button>}
          </div>)}
        {rescale && !dim && (
          <div className="fp-chips" role="group" aria-label="Underlay scale changed">
            <span>The drawing's scale changed ({rescale.factor > 1 ? '+' : '−'}{fmtNum(Math.abs(rescale.factor - 1) * 100, locale)} %). The walls traced on it are still at the old size.</span>
            <button type="button" className="on" onClick={() => applyRescale(true)}>Scale the walls with it</button>
            <button type="button" onClick={() => applyRescale(false)}>Keep the walls</button>
          </div>)}
        {heightsMode && (
          <div className="fp-hlegend" role="note" aria-label="Height legend">
            <b>Clear heights</b>
            <span><i style={{ background: heightColor(sol.level.ceiling.v - 300, sol.level.ceiling.v) }} />lower</span>
            <span><i style={{ background: heightColor(sol.level.ceiling.v, sol.level.ceiling.v) }} />default {fmtNum(sol.level.ceiling.v, locale)}</span>
            <span><i style={{ background: heightColor(sol.level.ceiling.v + 300, sol.level.ceiling.v) }} />higher</span>
            <span className="muted">select a room to change it</span>
          </div>)}
        {pending && <div className="fp-decision"><DecisionBar reason={pending.reason} locale={locale} onDecide={decide} /></div>}
        {menu && <ContextMenu at={menu.at} items={ctxItems(menu.ids)} onClose={() => setMenu(null)} label="Actions for the selection" />}
        {!frame && localMsg && <div className="fp-msg" role="status">{localMsg}</div>}
      </div>
      {help && <ShortcutSheet scheme={scheme} onScheme={setScheme} onClose={() => setHelp(false)} locale={locale} />}
    </div>);
}

/** Labels of the tools for tests / docs (Door and Window share the opening tool). */
export const toolLabels = TOOL_LABEL;

/** "Room by size" on the empty plan (usability round 2): type the inside size you measured, get four walls and the room. */
function RoomBySizeForm({ onCreate }: { onCreate(width: number, length: number): void }) {
  const [w, setW] = useState(''), [l, setL] = useState('');
  const mm = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n > 0 ? (n < 50 ? n * 1000 : n) : NaN; };   // 2.4 = metres, 2400 = mm
  const W = mm(w), L = mm(l), ok = W >= 500 && L >= 500 && W <= 50000 && L <= 50000;
  return (
    <form className="fp-roomsize" data-testid="fp-room-by-size" onSubmit={e => { e.preventDefault(); if (ok) onCreate(Math.round(W), Math.round(L)); }}>
      <p className="fp-roomsize__lead">Or type the room's inside size, as measured:</p>
      <div className="fp-roomsize__row">
        <Input label="Width" value={w} onChange={e => setW(e.target.value)} placeholder="2400" suffix="mm" inputMode="decimal" data-testid="fp-roomsize-w" />
        <span className="fp-roomsize__x" aria-hidden="true">×</span>
        <Input label="Length" value={l} onChange={e => setL(e.target.value)} placeholder="3000" suffix="mm" inputMode="decimal" data-testid="fp-roomsize-l" />
        <Button type="submit" disabled={!ok} data-testid="fp-roomsize-create">Create room</Button>
      </div>
    </form>
  );
}
