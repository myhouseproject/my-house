// Floor plan editor (E15): the authoring surface. Canvas display list (static + overlay), tools as state machines
// (select/move, wall, opening, room, move/copy/rotate/mirror/array, match properties, text, dimension), inference
// snaps, floating value box, inspector with claim stacks, level switcher with ghost, underlay and survey overlays,
// keyboard schemes, touch gestures and a phone layout (bottom sheet, keypad). Writes only through `dispatch`
// with the frozen floor plan command catalogue; previews run locally at frame rate, pointer-up commits one command.
import { libraryWallTypes } from '../plan-model';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, EditorProps, Json, Parts } from '../../../sdk';
import { claimForIntent, elementOf, fmtNum, parseUrn, urnOf } from '../../../sdk';
import {
  BottomSheet, CanvasView, ContextMenu, DecisionBar, FloatingValueBox, KeyMatcher, PickCycler, ShortcutSheet, SnapEngine, SpatialIndex,
  shortcutOf, keyOf, loadScheme, saveScheme, scaleLabel, useIsPhone, withShortcut, escapeStep, applyFilter,
  type CanvasPointer, type CanvasViewApi, type ContextItem, type Emitted, type FilterKind, type PointerInfo, type ResistDecision, type SchemeId, type Snap, type SnapKind, type Tool, type View, SNAP_META,
} from '../../../sdk/ui';
import { commands as planCommands, resistanceOf } from '../commands';
import { buildPlanDisplay, PLAN_BG } from './display';
import { prepare } from './emit';
import { authoredParams, openingDeltaSign, planTypes, readable, roomMeta, solvePlanView, storedAnnotations, storedDimensions } from './fromLegacy';
import { Inspector } from './Inspector';
import { heightColor, heightItems, labelPoint } from './heights';
import { heightReadings, roomHeights } from '../heights';
import { RoomHeightPanel } from './RoomHeight';
import { ghostSolution, levelBelow, levelsOf, loadGhost, saveGhost } from './levels';
import { buildOverlay, shapeOf } from './overlay';
import { measureLines, measurementItems, underlayItems, underlayPages, underlayVectors } from './overlays';
import { alongUnit, elementIds, frame as wallFrame, kindIndex, openingOf, planBounds, prunedSelection, wallOf } from './plan';
import { OPENING_PRESETS, WALL_TYPES, presetOf } from './presets';
import { planSnapSources, type FaceData } from './snapsource';
import type { LocationLine, PlanToolCtx, ToolOptions } from './tools/context';
import { DimensionTool, TextTool } from './tools/annotate';
import { OpeningTool } from './tools/opening';
import { RoomTool } from './tools/room';
import { SelectTool } from './tools/select';
import { MatchTool, TransformTool } from './tools/transform';
import { WallTool } from './tools/wall';
import { TraceTool } from './tools/trace';
import { mergeCollinear } from './trace';
import { defaultWallType } from './walldraw';
import type { GeometryLevel } from '../model';
import { planNorthDeg } from '../compute';
import { frameOf, type FrameRibbonGroup } from '../../../sdk/frame';
import './editor.css';

type ToolId = 'select' | 'wall' | 'opening' | 'room' | 'move' | 'copy' | 'rotate' | 'mirror' | 'array' | 'match' | 'text' | 'dimension' | 'trace';
const TOOL_ACTION: Record<ToolId, string> = { select: 'tool.select', wall: 'tool.wall', opening: 'tool.opening', room: 'tool.room', move: 'tool.move', copy: 'tool.copy', rotate: 'tool.rotate', mirror: 'tool.mirror', array: 'tool.array', match: 'tool.match', text: 'tool.text', dimension: 'tool.dimension', trace: 'tool.trace' };
const TOOL_LABEL: Record<ToolId, [string, string, string]> = {
  select: ['Zaznacz', 'Select', '⬚'], wall: ['Ściana', 'Wall', '━'], opening: ['Otwór', 'Opening', '⌐'], room: ['Pomieszczenie', 'Room', '▢'],
  move: ['Przesuń', 'Move', '✥'], copy: ['Kopiuj', 'Copy', '⧉'], rotate: ['Obróć', 'Rotate', '⟳'], mirror: ['Odbij', 'Mirror', '⇋'], array: ['Szyk', 'Array', '⋯'],
  match: ['Dopasuj', 'Match', '⌖'], text: ['Tekst', 'Text', 'T'], dimension: ['Wymiar', 'Dimension', '↔'], trace: ['Ściana z podkładu', 'Wall from underlay', '⟋'],
};
/** 24×24 stroke icons for the frame ribbon (path data, ds Icon convention). */
const TOOL_ICON: Record<ToolId, string> = {
  select: 'M4 4h4M12 4h4M20 4v4M20 12v4M4 8v4M4 16v4h4M12 20h4M16 4h4M20 20h-4',
  wall: 'M3 9h18v6H3z',
  opening: 'M3 9h6v6H3zM15 9h6v6h-6zM9 15a6 6 0 0 0 6-6',
  room: 'M4 4h16v16H4zM8 12h8',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  rotate: 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5',
  mirror: 'M12 3v18M9 7 4 12l5 5zM15 7l5 5-5 5z',
  array: 'M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z',
  match: 'M14 4l6 6-9 9H5v-6zM12 6l6 6',
  dimension: 'M4 8v8M20 8v8M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  trace: 'M4 18 10 6l4 8 2-4 4 8M3 21h18',
};
const ICON = {
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', ghost: 'M4 8h16v12H4zM8 4h12v12', underlay: 'M4 6h16v12H4zM4 14l5-4 4 3 3-2 4 3',
  trace: 'M4 18 10 6l4 8 2-4 4 8', help: 'M9 9a3 3 0 1 1 4 2.8c-.8.4-1 1-1 2.2M12 17h.01', snap: 'M12 4v4M12 16v4M4 12h4M16 12h4M12 12h.01',
  height: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M3 3h4M3 21h4', wall: 'M3 9h18v6H3z', opening: 'M3 9h6v6H3zM15 9h6v6h-6z', room: 'M4 4h16v16H4z', annotation: 'M5 6h14M5 12h10M5 18h7', level: 'M3 8l9-5 9 5-9 5zM3 14l9 5 9-5',
};
const commandByType = new Map(planCommands.map(c => [c.type, c]));
const FILTER_ALL: FilterKind[] = ['wall', 'opening', 'room', 'annotation', 'other'];

interface Pending { cmd: Emitted; expression?: string; reason: string; status?: Status }

export default function FloorplanEditor(props: EditorProps) {
  const { component, locale, dispatch, inputs } = props;
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const phone = useIsPhone();
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  /** Desktop with the shell's editor frame: tools live in the frame ribbon, texts in its status bar. */
  const framed = !!frame && !phone;
  const ws = component.component.workspace, compId = component.component.id, settings = component.component.settings;
  const parts = component.parts;
  const urn = useCallback((id: string) => urnOf(ws, compId, id), [ws, compId]);

  // ───────── solution (legacy adapter today, kernel.solvePlan after integration) ─────────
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

  // ───────── selection (shared URNs ↔ element ids) ─────────
  const selection = useMemo(() => props.selection.map(u => parseUrn(u)).filter(p => !p.component || p.component === compId).map(p => p.element).filter(Boolean), [props.selection, compId]);
  const selRef = useRef(selection); selRef.current = selection;
  const select = useCallback((ids: string[]) => props.select(ids.filter(id => !id.startsWith('dim:') && !id.startsWith('ddim:') && !id.startsWith('odim:') && !id.startsWith('meas:')).map(urn)), [props, urn]);

  // ───────── view options ─────────
  const levels = useMemo(() => levelsOf(props.project, component.component.type.id), [props.project, component.component.type.id]);
  const below = useMemo(() => levelBelow(levels, compId), [levels, compId]);
  const [ghostOn, setGhostOn] = useState(() => loadGhost(compId));
  const ghost = useMemo(() => (ghostOn ? ghostSolution(props.project, below) : null), [ghostOn, props.project, below]);
  const pages = useMemo(() => underlayPages(inputs), [inputs]);
  const [underlayOpacity, setUnderlayOpacity] = useState(0.4);
  const [underlayOn, setUnderlayOn] = useState(true);
  const [trace, setTrace] = useState(false);
  const tolerance = useMemo(() => { const k = component.component.connectors.find(c => c.target.port === 'measurements'); const v = k?.options?.tolerance_mm; return typeof v === 'number' ? v : 5; }, [component.component.connectors]);
  const mlines = useMemo(() => measureLines(inputs, sol), [inputs, sol]);
  // R2 heights: level default / room override / survey reading per room
  const hReadings = useMemo(() => heightReadings(inputs), [inputs]);
  const heights = useMemo(() => roomHeights(sol, hReadings, params, tolerance), [sol, hReadings, params, tolerance]);
  const [heightsMode, setHeightsMode] = useState(() => { try { return globalThis.localStorage?.getItem('myhouse.floorplan.heights') === '1'; } catch { return false; } });
  const toggleHeights = () => setHeightsMode(m => { try { globalThis.localStorage?.setItem('myhouse.floorplan.heights', m ? '0' : '1'); } catch { /* ignore */ } return !m; });
  const [hpop, setHpop] = useState<{ rooms: string[]; key: number } | null>(null);
  const annotations = useMemo(() => storedAnnotations(parts), [parts]);
  const drivingDims = useMemo(() => storedDimensions(parts), [parts]);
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
  const list = useMemo(() => buildPlanDisplay(sol, {
    urn, locale, k: kBucket, ghost, underlay: underlayOn ? underlayItems(pages) : [], underlayOpacity, annotations, areaBefore, dimensions: drivingDims as never,
    measurements: measurementItems(mlines, urn, tolerance, locale),
    ...(heightsMode ? { roomFill: (id: string) => { const h = heights.find(x => x.room === id); return h ? heightColor(h.value, h.levelDefault) : undefined; } } : {}),
    heights: heightItems(sol, heights, { mode: heightsMode, locale, k: kBucket }),
  }), [sol, urn, locale, ghost, underlayOn, pages, underlayOpacity, annotations, areaBefore, mlines, tolerance, drivingDims, kBucket, heights, heightsMode]);
  const mmPerPx = 1 / view.current.k;
  const index = useMemo(() => SpatialIndex.of(list, mmPerPx), [list, Math.round(Math.log2(mmPerPx) * 2)]); // eslint-disable-line react-hooks/exhaustive-deps
  // R2: underlay vector segments (mm) merged into maximal collinear lines – Trace snaps and the trace tool
  const traceLines = useMemo(() => mergeCollinear(underlayVectors(pages).flatMap(l => l.slice(1).map((b, i) => ({ a: l[i], b })))), [pages]);
  const snapEngine = useMemo(() => new SnapEngine<FaceData>(planSnapSources(base, { underlay: trace ? traceLines.map(l => [l.a, l.b]) : [] })), [base, trace, traceLines]);
  const kindOf = useMemo(() => kindIndex(sol), [sol]);

  // ───────── commands ─────────
  const readOnlyRef = useRef(readOnly); readOnlyRef.current = readOnly;
  const frameRef = useRef(frame); frameRef.current = frame;
  const previewing = useRef(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const h = setTimeout(() => setToast(null), 3500); return () => clearTimeout(h); }, [toast]);
  const send = useCallback((cmd: Emitted, claim: ClaimInput) => {
    try { dispatch(cmd.type, cmd.payload as Json, { claim, ...(cmd.label ? { label: cmd.label } : {}) }); }
    catch (e) { setToast(t('Nie udało się: ', 'Failed: ') + (e instanceof Error ? e.message : String(e))); }
  }, [dispatch]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = useCallback((raw: Emitted, status?: Status) => {
    if (readOnlyRef.current) { setToast(t('Wersja archiwalna – tylko do odczytu.', 'Past version – read-only.')); return; }
    const { cmd, claim, expression } = prepare(raw, status), payload = cmd.payload;
    const r = resistanceOf(parts, cmd.type, payload, status === 'measured' ? { status: 'measured' } : undefined);
    if (r) {
      setPending({ cmd, expression, status, reason: r === 'measured' ? t('Ta wartość jest zmierzona na budowie.', 'This value was measured on site.') : t('Ta wartość dotyczy zamówionego elementu.', 'This value belongs to an ordered element.') });
      return;
    }
    send(cmd, claim);
  }, [parts, send]); // eslint-disable-line react-hooks/exhaustive-deps
  const sendChecked = useCallback((cmd: Emitted, claim: ClaimInput) => {
    if (readOnlyRef.current) { setToast(t('Wersja archiwalna – tylko do odczytu.', 'Past version – read-only.')); return; }
    send(cmd, claim);
  }, [send]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = (choice: ResistDecision) => { const p = pending; setPending(null); if (p && choice !== 'cancel') send(p.cmd, claimForIntent(choice, p.expression)); };

  // ───────── tools ─────────
  const wallTypes = useMemo(() => { const own = planTypes(parts).map(t => presetOf({ ...t, layers: t.layers.map(l => ({ ...l, thickness: { value: l.thickness.value } })) })); const lib = libraryWallTypes(inputs).filter(t => !own.some(o => o.id === t.id)).map(presetOf); const mine = [...own, ...lib]; return [...mine, ...WALL_TYPES.filter(w => !mine.some(o => o.id === w.id))]; }, [parts, inputs]);
  const [opts, setOpts] = useState<ToolOptions>(() => ({ wallType: defaultWallType(wallTypes, base) ?? WALL_TYPES[0], location: 'axis', opening: OPENING_PRESETS.find(o => o.kind === 'door') ?? OPENING_PRESETS[0], roomName: '' }));
  // default wall type: exterior in an empty plan / while the outline is open, partition inside a closed outline –
  // until the owner picks a type in the selector (the selector always wins)
  const typeChosen = useRef(false);
  const autoWallType = useCallback((start?: [number, number]) => {
    if (typeChosen.current) return;
    const d = defaultWallType(live.current.wallTypes, live.current.base, start);
    if (d) setOpts(o => (o.wallType.id === d.id ? o : { ...o, wallType: d }));
  }, []);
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
    options: () => live.current.opts,
    notify: m => setToast(m),
    locale: () => live.current.locale,
    dimensions: () => live.current.drivingDims as never,
    alongSign: id => openingDeltaSign(live.current.parts, live.current.base, id),
    autoWallType: start => autoWallType(start),
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  function tolMm() { return (touchRef.current ? 22 : 9) / view.current.k; }
  const tools = useMemo(() => ({
    select: new SelectTool(ctx), wall: new WallTool(ctx), opening: new OpeningTool(ctx), room: new RoomTool(ctx),
    move: new TransformTool(ctx, 'move'), copy: new TransformTool(ctx, 'copy'), rotate: new TransformTool(ctx, 'rotate'), mirror: new TransformTool(ctx, 'mirror'), array: new TransformTool(ctx, 'array'),
    match: new MatchTool(ctx), text: new TextTool(ctx), dimension: new DimensionTool(ctx), trace: new TraceTool(ctx, () => live.current.traceLines),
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
  const activate = (id: ToolId) => {
    if (readOnly && id !== 'select') { setToast(t('Wersja archiwalna – tylko do odczytu.', 'Past version – read-only.')); return; }
    tool.cancel(); setPreviewCmd(null); setBox(null); setToolId(id);
  };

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
  /** Value box: `field` = the field focused first (digits / ⏎ → length, Tab → the second field, e.g. the angle). */
  const [box, setBox] = useState<{ seed: string; key: number; field?: number } | null>(null);
  const [menu, setMenu] = useState<{ at: [number, number]; hit: string | null } | null>(null);
  const [help, setHelp] = useState(false);
  const [sheet, setSheet] = useState(false);

  const candidates = (world: [number, number]) => {
    const raw = [...dimIndex.current.pick(world, tolMm()), ...index.pick(world, tolMm())].map(h => elementOf(h.id));
    return raw.filter(id => id.startsWith('dim:') || id.startsWith('ddim:') || id.startsWith('odim:') || id.startsWith('meas:') || filter.has(kindOf(id) as FilterKind));
  };
  const downAt = useRef<[number, number] | null>(null);
  /** R2 heights: a click (no drag) on a room's tag – or anywhere in a room in the Wysokości view – opens the height box. */
  const roomTagClick = (p: CanvasPointer, top: string | null) => {
    const d = downAt.current;
    if (!d || Math.hypot(p.screen[0] - d[0], p.screen[1] - d[1]) > 4 || p.shift || p.ctrl) return false;
    const r = top ? sol.rooms.find(x => x.id === top) : undefined;
    if (!r || r.polygon.length < 3 || !api.current) return false;
    const c = api.current.toScreen(labelPoint(r.polygon as [number, number][]));
    if (!heightsMode && Math.hypot(p.screen[0] - c[0], p.screen[1] - c[1]) > 48) return false;
    setHpop({ rooms: [r.id], key: Date.now() });
    return true;
  };
  const onPointer = (kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer) => {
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
    if (kind === 'down') { downAt.current = p.screen; if (hpop) setHpop(null); if (document.activeElement !== root.current && !(document.activeElement as HTMLElement | null)?.closest?.('.mh-valuebox')) root.current?.focus({ preventScroll: true }); tool.down?.(info); }
    else if (kind === 'up') {
      if (top?.startsWith('meas:') && toolId === 'select') { openMapping(top.slice(5)); return; }
      tool.up?.(info);
      if (toolId === 'select' && selectTool.dim) setBox({ seed: '', key: Date.now() });
      else if (toolId === 'select') roomTagClick(p, top);
    }
    else tool.move?.(info);
    setHover(toolId === 'select' || toolId === 'match' || toolId === 'move' || toolId === 'copy' ? top : null);
    setSnap(s);
    bump();
  };
  const openLevel = (id: string) => {
    if (props.openComponent) props.openComponent(id);
    else if (typeof window !== 'undefined') window.location.hash = `#/w/${ws}/c/${id}`;   // URL scheme (ux.md §2.8)
  };
  const openMapping = (key: string) => {
    const m = mlines.find(x => x.key === key);
    if (m && typeof window !== 'undefined') window.location.hash = `#/w/${ws}/k/${m.connectorId}`;
  };
  const panOnDrag = (p: CanvasPointer) => {
    if (!p.touch) return false;
    if (toolId !== 'select') return false;
    const top = candidates(p.world)[0];
    return !(top && selRef.current.includes(top) && (wallOf(base, top) || openingOf(base, top)));
  };

  // ───────── keyboard ─────────
  const fitAll = () => { const b = planBounds(base); api.current?.fitBox(b ?? [-1000, -1000, 9000, 7000], 0.08); };
  const fitSel = () => {
    const pts = selRef.current.flatMap(id => shapeOf(base, id) ?? []);
    if (!pts.length) return fitAll();
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    api.current?.fitBox([Math.min(...xs) - 500, Math.min(...ys) - 500, Math.max(...xs) + 500, Math.max(...ys) + 500], 0.15);
  };
  const nudge = (dx: number, dy: number, fine: boolean) => {
    const step = fine ? 1 : 10;
    for (const id of selRef.current) {
      const w = wallOf(base, id), o = openingOf(base, id);
      if (w) { const n = wallFrame(w).n, d = Math.round((dx * n[0] + dy * n[1]) * 1e6) / 1e6; if (d) emit({ type: 'floorplan.moveWall', payload: { wall: id, delta: Math.sign(d) * step } }); }
      else if (o) { const host = wallOf(base, o.host); if (!host) continue; const u = alongUnit(host), d = dx * u[0] + dy * u[1]; if (Math.abs(d) > 1e-9) emit({ type: 'floorplan.moveOpening', payload: { opening: id, delta: Math.sign(d) * step * openingDeltaSign(parts, base, id) } }); }
    }
  };
  const runAction = (a: string) => {
    if (a.startsWith('tool.')) { const id = (Object.keys(TOOL_ACTION) as ToolId[]).find(k => TOOL_ACTION[k] === a); if (id) activate(id); return; }
    switch (a) {
      case 'edit.delete': if (selRef.current.length) emit({ type: 'floorplan.deleteElements', payload: { ids: selRef.current } }); return;
      case 'edit.selectAll': select([...base.walls.map(w => w.id), ...base.openings.map(o => o.id), ...base.rooms.map(r => r.id)].filter(id => filter.has(kindOf(id) as FilterKind))); return;
      case 'view.fit': fitAll(); return;
      case 'view.fitSelection': fitSel(); return;
      case 'view.ghost': setGhostOn(g => { saveGhost(compId, !g); return !g; }); return;
      case 'view.help': setHelp(true); return;
      case 'snap.toggle': setSnapsOn(s => !s); return;
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const tgt = e.target as HTMLElement;
    if (tgt.closest?.('input,textarea,select,[role=dialog]')) return;
    const k = keyOf(e.nativeEvent);
    if (e.key === 'Alt') { alt.current = true; return; }
    if (e.key === 'Escape') {
      e.preventDefault(); setMenu(null); setBox(null);
      const step = escapeStep({ gesture: tool.busy(), tool: toolId, selection: selRef.current });
      if (step === 'gesture') { tool.cancel(); setPreviewCmd(null); }
      else if (step === 'tool') activate('select');
      else if (step === 'selection') select([]);
      bump(); return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (cycler.current.count() > 1) { setHover(cycler.current.next()); return; }
      const n = tool.fields().length;
      if (n) setBox({ seed: '', key: Date.now(), field: n > 1 ? (e.shiftKey ? n - 1 : 1) : 0 });
      return;
    }
    if (/^[0-9.,+\-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && tool.fields().length) { e.preventDefault(); setBox({ seed: e.key, key: Date.now() }); return; }
    if (e.key === 'Enter' && toolId === 'trace') { e.preventDefault(); (tool as TraceTool).commit(); bump(); return; }
    if (e.key === 'Enter' && toolId === 'wall' && (tool as WallTool).endChain()) { e.preventDefault(); bump(); return; }
    if (e.key === 'End' && tool.actions?.().some(a => a.key === 'End')) { e.preventDefault(); const a = tool.actions!().find(x => x.key === 'End')!; const err = tool.action?.(a.id, locale); if (err) setToast(err); bump(); return; }
    if (e.key === 'Enter' && tool.fields().length) { e.preventDefault(); setBox({ seed: '', key: Date.now() }); return; }
    if (k.endsWith('Arrow') && selRef.current.length && toolId === 'select') {
      e.preventDefault();
      const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      nudge(dx, dy, e.shiftKey); return;
    }
    if (k === 'F3') { e.preventDefault(); runAction('snap.toggle'); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); runAction('edit.delete'); return; }
    const r = matcher.current.feed(k, Date.now());
    if (r === 'pending') { e.preventDefault(); setTimeout(() => { const a = matcher.current.flush(); if (a) runAction(a); }, 950); return; }
    if (r) { e.preventDefault(); runAction(r); }
  };
  const onKeyUp = (e: React.KeyboardEvent) => { if (e.key === 'Alt') alt.current = false; };

  // ───────── overlay ─────────
  const overlay = useMemo(() => buildOverlay({
    sol, urn, selection, hover, snap, highlight: (frame?.highlight ?? []).map(u => parseUrn(u)).filter(x => !x.component || x.component === compId).map(x => x.element), tool: tool.overlay(mmPerPx), dim: toolId === 'select' ? selectTool.dim : null, locale, mmPerPx,
  }), [sol, urn, selection, hover, snap, tool, toolId, selectTool, locale, mmPerPx, previewCmd, viewTick, box, pending, tick, frame?.highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  dimIndex.current = SpatialIndex.of({ layers: overlay.layers.filter(l => l.id === 'dims') }, mmPerPx);
  // ───────── editor frame (IR-F-01): ribbon, status, lifecycle ─────────
  const cmdOf = (id: ToolId) => ({ id, label: t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), icon: TOOL_ICON[id], onClick: () => activate(id), active: toolId === id, disabled: readOnly && id !== 'select', shortcut: shortcutOf(TOOL_ACTION[id], scheme), size: (['select', 'wall', 'opening', 'room'].includes(id) ? 'large' : 'small') as 'large' | 'small' });
  const ribbonKey = JSON.stringify([heightsMode, toolId, ghostOn, !!below, underlayOn, pages.length, traceLines.length, trace, snapsOn, [...filter], levels.map(l => l.component), scheme, locale, readOnly]);
  useEffect(() => {
    if (!framed || !frame) return;
    const home: FrameRibbonGroup[] = [
      { id: 'fp-draw', label: t('Rysuj', 'Draw'), commands: ([...(['select', 'wall', 'opening', 'room'] as ToolId[]), ...(traceLines.length ? ['trace' as ToolId] : [])]).map(cmdOf) },
      { id: 'fp-modify', label: t('Zmień', 'Modify'), commands: (['move', 'copy', 'rotate', 'mirror', 'array', 'match'] as ToolId[]).map(cmdOf) },
    ];
    const toggle = (id: string, label: string, icon: string, on: boolean, fn: () => void, disabled = false) => ({ id, label, icon, onClick: fn, active: on, disabled, size: 'small' as const });
    // tab ids equal to the common tabs are merged into them by the shell (editor groups first)
    const filterGroup = { id: 'fp-filter', label: t('Filtr zaznaczania', 'Selection filter'), commands: (['wall', 'opening', 'room', 'annotation'] as FilterKind[]).map(k => toggle('f-' + k, ({ wall: t('Ściany', 'Walls'), opening: t('Otwory', 'Openings'), room: t('Pomieszczenia', 'Rooms'), annotation: t('Opisy', 'Annotations') } as Record<string, string>)[k], ICON[k as 'wall'], filter.has(k), () => setFilter(f => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n; }))) };
    frame.setRibbon([
      { id: 'insert', label: t('Wstaw', 'Insert'), groups: [{ id: 'fp-annotate', label: t('Opisz', 'Annotate'), commands: (['dimension', 'text'] as ToolId[]).map(cmdOf) }] },
      { id: 'analyze', label: t('Analiza', 'Analyze'), groups: [filterGroup, { id: 'fp-heights', label: t('Wysokości', 'Heights'), commands: [toggle('heights-a', t('Wysokości', 'Heights'), ICON.height, heightsMode, toggleHeights)] }] },
      { id: 'view', label: t('Widok', 'View'), groups: [
      { id: 'fp-view', label: t('Widok', 'View'), commands: [
        { id: 'fit', label: t('Pokaż wszystko', 'Zoom to fit'), icon: ICON.fit, onClick: fitAll, shortcut: shortcutOf('view.fit', scheme) },
        toggle('heights', t('Wysokości', 'Heights'), ICON.height, heightsMode, toggleHeights),
        toggle('ghost', t('Kondygnacja poniżej', 'Level below'), ICON.ghost, ghostOn, () => setGhostOn(g => { saveGhost(compId, !g); return !g; }), !below),
        ...(pages.length ? [toggle('underlay', t('Podkład', 'Underlay'), ICON.underlay, underlayOn, () => setUnderlayOn(u => !u)), toggle('trace', t('Obrys podkładu', 'Trace underlay'), ICON.trace, trace, () => setTrace(x => !x))] : []),
        ...(traceLines.length ? [cmdOf('trace')] : []),
        toggle('help', t('Skróty klawiszowe', 'Keyboard shortcuts'), ICON.help, false, () => setHelp(true)),
      ] },
      { id: 'fp-snap', label: t('Przyciąganie', 'Snapping'), commands: [toggle('snaps', t('Przyciąganie', 'Snapping'), ICON.snap, snapsOn, () => setSnapsOn(x => !x))] },
      ...(levels.length > 1 ? [{ id: 'fp-levels', label: t('Kondygnacje', 'Levels'), commands: levels.map(l => ({ id: 'lv-' + l.component, label: `${l.level} (${fmtNum(l.elevation / 1000, locale, 2)} m)`, icon: ICON.level, onClick: () => openLevel(l.component), active: l.component === compId, size: 'small' as const })) }] : []),
    ] }], home);
  }, [ribbonKey, framed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => frameRef.current?.setRibbon([], []), []);
  const hintText = pending ? '' : tool.hint(locale);
  const statusKey = JSON.stringify([hintText, snap?.label[locale] ?? '', scaleLabel(view.current), selection.length]);
  useEffect(() => {
    if (!framed || !frame) return;
    frame.setStatus([
      { id: 'hint', text: hintText },
      ...(snap ? [{ id: 'snap', text: '⌖ ' + snap.label[locale] }] : []),
      ...(snapsOn ? [] : [{ id: 'snapoff', text: t('Przyciąganie wył.', 'Snapping off'), tone: 'warning' as const }]),
      { id: 'scale', text: scaleLabel(view.current) },
      ...(selection.length ? [{ id: 'sel', text: t(`zaznaczono ${selection.length}`, `${selection.length} selected`) }] : []),
      ...(readOnly ? [{ id: 'ro', text: t('tylko do odczytu', 'read-only'), tone: 'warning' as const }] : []),
    ]);
  }, [statusKey, framed, snapsOn, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const boundsKey = JSON.stringify(planBounds(base)?.map(v => Math.round(v / 100)));
  const initialBox = useMemo(() => planBounds(base) ?? [-1000, -1000, 9000, 7000] as [number, number, number, number], [boundsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Screen area covered by bottom sheets (phone) – fitting keeps the plan visible above them. */
  const insets = useCallback(() => {
    const host = root.current?.querySelector('.fp-canvas')?.getBoundingClientRect();
    if (!host || typeof document === 'undefined') return {};
    let bottom = Math.max(0, host.bottom - (window.visualViewport?.height ?? window.innerHeight));   // canvas below the fold
    for (const el of document.querySelectorAll('.sh-edpane.is-sheet, .mh-sheet, .mh-valuebox.phone')) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top < host.bottom && r.bottom > host.top + 40) bottom = Math.max(bottom, host.bottom - r.top);
    }
    return { bottom: Math.min(bottom, host.height * 0.6) };
  }, []);

  const ctxItems = (hit: string | null): ContextItem[] => {
    const items: ContextItem[] = [];
    if (hit && !selRef.current.includes(hit) && !hit.includes(':')) items.push({ id: 'sel', label: t(`Zaznacz ${hit}`, `Select ${hit}`), onSelect: () => select([hit]) });
    const any = selRef.current.length > 0 || !!hit;
    const ensure = () => { if (hit && !selRef.current.includes(hit) && !hit.includes(':')) select([hit]); };
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array'] as ToolId[]) items.push({ id, label: t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), hint: shortcutHint(id), disabled: !any, onSelect: () => { ensure(); activate(id); } });
    items.push({ id: 'match', label: t('Dopasuj właściwości', 'Match properties'), hint: shortcutHint('match'), onSelect: () => activate('match') });
    const hRooms = (selRef.current.length ? selRef.current : hit ? [hit] : []).filter(id => sol.rooms.some(r => r.id === id));
    if (hRooms.length) items.push({ id: 'height', label: hRooms.length > 1 ? t(`Wysokość w świetle (${hRooms.length} pomieszczenia)…`, `Clear height (${hRooms.length} rooms)…`) : t('Wysokość w świetle…', 'Clear height…'), onSelect: () => { ensure(); setHpop({ rooms: hRooms, key: Date.now() }); } });
    items.push({ id: 'heights', label: heightsMode ? t('Ukryj widok Wysokości', 'Hide the Heights view') : t('Widok Wysokości', 'Heights view'), onSelect: toggleHeights });
    if (phone) items.push({ id: 'props', label: t('Właściwości', 'Properties'), disabled: !any, onSelect: () => { ensure(); setSheet(true); } });
    items.push({ id: 'fit', label: t('Pokaż wszystko', 'Zoom to fit'), onSelect: fitAll });
    if (any) items.push({ id: 'del', label: t('Usuń', 'Delete'), danger: true, onSelect: () => { const ids = selRef.current.length ? selRef.current : hit ? [hit] : []; if (ids.length) emit({ type: 'floorplan.deleteElements', payload: { ids } }); } });
    return items;
  };
  const shortcutHint = (id: ToolId) => shortcutOf(TOOL_ACTION[id], scheme);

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
    const label = t(`Północ rzutu ${fmtNum(deg, locale, 1)}°`, `Plan north ${deg}°`), payload = { settings: { northDeg: deg } };
    const others = levels.map(l => l.component).filter(id => id !== compId);
    if (others.length && props.transact) props.transact(label, [compId, ...others].map(id => ({ type: 'core.updateSettings', target: id, payload })));
    else dispatch('core.updateSettings', payload, { label });
  };
  const inspector = (
    <Inspector sol={sol} params={params} selection={selection} locale={locale} emit={emit} select={select} readOnly={readOnly}
      sourceOf={sourceOf} explain={props.explain ? (id, field) => props.explain!(urn(id), field) : undefined} heights={heights} send={sendChecked}
      roomMeta={id => roomMeta(parts, id)}
      north={{ deg: planNorthDeg(settings), ...(readOnly ? {} : { set: setNorth }) }} />
  );
  const size = api.current?.size();
  const dim = toolId === 'select' ? selectTool.dim : null;
  const showBox = !!box && fields.length > 0;

  return (
    <div ref={root} className={'fp-editor' + (phone ? ' is-phone' : '')} tabIndex={0} onKeyDown={onKey} onKeyUp={onKeyUp} aria-label={t('Edytor rzutu', 'Floor plan editor')}>
      <div className={'fp-ribbon' + (framed ? ' framed' : '')} role="toolbar" aria-label={t('Narzędzia rzutu', 'Plan tools')} hidden={framed && !['wall', 'opening', 'room'].includes(toolId) && !pages.length}>
        {!framed && <>
        <div className="grp" role="group" aria-label={t('Rysuj', 'Draw')}>
          {(['select', 'wall', 'opening', 'room'] as ToolId[]).map(id => (
            <button key={id} type="button" data-testid={`fp-tool-${id}`} className={'tool' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        <div className="grp" role="group" aria-label={t('Zmień', 'Modify')}>
          {(['move', 'copy', 'rotate', 'mirror', 'array', 'match'] as ToolId[]).map(id => (
            <button key={id} type="button" data-testid={`fp-tool-${id}`} className={'tool sm' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        <div className="grp" role="group" aria-label={t('Opisz', 'Annotate')}>
          {(['dimension', 'text'] as ToolId[]).map(id => (
            <button key={id} type="button" data-testid={`fp-tool-${id}`} className={'tool sm' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        </>}
        <div className="grp opts" role="group" aria-label={t('Opcje narzędzia', 'Tool options')}>
          {toolId === 'wall' && <>
            <label>{t('Typ', 'Type')}<select value={opts.wallType.id} onChange={e => { typeChosen.current = true; setOpts(o => ({ ...o, wallType: wallTypes.find(w => w.id === e.target.value)! })); }}>{wallTypes.map(w => <option key={w.id} value={w.id}>{w.name[locale]}</option>)}</select></label>
            <label>{t('Linia odniesienia', 'Location line')}<select value={opts.location} onChange={e => setOpts(o => ({ ...o, location: e.target.value as LocationLine }))}>
              <option value="axis">{t('oś ściany', 'wall centre')}</option>
              <option value="finish:out">{t('lico wykończenia – zewnętrzne (obrys)', 'finish face – exterior (outline)')}</option><option value="core:out">{t('lico rdzenia – zewnętrzne', 'core face – exterior')}</option>
              <option value="finish:in">{t('lico wykończenia – wewnętrzne', 'finish face – interior')}</option><option value="core:in">{t('lico rdzenia – wewnętrzne', 'core face – interior')}</option>
              <option value="core:-1">{t('lico rdzenia (lewe)', 'core face (left)')}</option><option value="core:1">{t('lico rdzenia (prawe)', 'core face (right)')}</option>
              <option value="finish:-1">{t('lico wykończenia (lewe)', 'finish face (left)')}</option><option value="finish:1">{t('lico wykończenia (prawe)', 'finish face (right)')}</option>
            </select></label>
          </>}
          {toolId === 'opening' && <label>{t('Rodzaj', 'Type')}<select value={opts.opening.id} onChange={e => setOpts(o => ({ ...o, opening: OPENING_PRESETS.find(x => x.id === e.target.value)! }))}>{OPENING_PRESETS.map(x => <option key={x.id} value={x.id}>{x.name[locale]}</option>)}</select></label>}
          {toolId === 'room' && <label>{t('Nazwa', 'Name')}<input value={opts.roomName} placeholder={t('Pomieszczenie', 'Room')} onChange={e => setOpts(o => ({ ...o, roomName: e.target.value }))} /></label>}
        </div>
        {framed ? (pages.length > 0 && <div className="grp view"><label className="range">{t('Krycie podkładu', 'Underlay opacity')} {Math.round(underlayOpacity * 100)} %<input type="range" min={0} max={100} step={5} value={Math.round(underlayOpacity * 100)} onChange={e => setUnderlayOpacity(Number(e.target.value) / 100)} /></label></div>) :
        <div className="grp view" role="group" aria-label={t('Widok', 'View')}>
          {levels.length > 0 && <label>{t('Kondygnacja', 'Level')}<select value={compId} onChange={e => openLevel(e.target.value)} disabled={levels.length < 2}>
            {levels.map(l => <option key={l.component} value={l.component}>{l.level} ({fmtNum(l.elevation / 1000, locale, 2)} m) · {l.name}</option>)}
          </select></label>}
          <label className="chk" title={t('Pomieszczenia w kolorach wysokości w świetle', 'Rooms coloured by clear height')}><input type="checkbox" checked={heightsMode} onChange={toggleHeights} />{t('Wysokości', 'Heights')}</label>
          <label className="chk" title={withShortcut(t('Cień kondygnacji poniżej (15 %)', 'Ghost of the level below (15 %)'), 'view.ghost', scheme)}><input type="checkbox" checked={ghostOn} disabled={!below} onChange={e => { setGhostOn(e.target.checked); saveGhost(compId, e.target.checked); }} />{t('Poniżej', 'Below')}</label>
          {pages.length > 0 && <>
            <label className="chk"><input type="checkbox" checked={underlayOn} onChange={e => setUnderlayOn(e.target.checked)} />{t('Podkład', 'Underlay')}</label>
            <label className="range">{Math.round(underlayOpacity * 100)} %<input type="range" min={0} max={100} step={5} value={Math.round(underlayOpacity * 100)} onChange={e => setUnderlayOpacity(Number(e.target.value) / 100)} aria-label={t('Krycie podkładu', 'Underlay opacity')} /></label>
            <label className="chk" title={t('Przyciągaj do linii podkładu', 'Snap to underlay lines')}><input type="checkbox" checked={trace} onChange={e => setTrace(e.target.checked)} />{t('Obrys', 'Trace')}</label>
          </>}
          <button type="button" className="tool sm" title={withShortcut(t('Pokaż wszystko', 'Zoom to fit'), 'view.fit', scheme)} onClick={fitAll}><span aria-hidden="true">⤢</span><span className="lbl">{t('Całość', 'Fit')}</span></button>
          <button type="button" className="tool sm" title={withShortcut(t('Skróty klawiszowe', 'Keyboard shortcuts'), 'view.help', scheme)} onClick={() => setHelp(true)}><span aria-hidden="true">?</span></button>
        </div>}
      </div>

      <div className="fp-main">
        <div className="fp-canvas">
          <CanvasView ref={api} list={list} overlay={overlay} initialBox={initialBox} insets={insets} fitPad={phone ? 0.03 : 0.06} label={t('Rzut kondygnacji', 'Floor plan')} background={PLAN_BG}
            cursor={toolId === 'select' ? (hover ? 'pointer' : 'default') : 'crosshair'} imageUrl={props.blobUrl}
            panOnDrag={panOnDrag} onPointer={onPointer} onContext={p => { const hit = candidates(p.world)[0] ?? null, r = root.current?.querySelector('.fp-canvas')?.getBoundingClientRect(); setMenu({ at: [p.screen[0] + (r?.left ?? 0), p.screen[1] + (r?.top ?? 0)], hit }); }}
            onView={v => { view.current = v; setViewTick(x => x + 1); }} />
          {!base.walls.length && !tool.busy() && toolId === 'select' && (
            <div className="fp-empty"><p>{t('Rzut jest pusty. Narysuj ściany narzędziem Ściana (W): kliknij początek, wpisz długość ⏎, Tab – kąt.', 'The plan is empty. Draw walls with the Wall tool (W): click the start, type the length ⏎, Tab – angle.')}</p>
              <button type="button" className="btn primary" onClick={() => activate('wall')}>{t('Rysuj ściany', 'Draw walls')}</button></div>)}
          {showBox && (
            <FloatingValueBox key={box!.key} fields={fields} at={cursor.current?.screen ?? (size ? [size.width / 2, size.height / 2] : null)} bounds={size} locale={locale} phone={phone} seed={box!.seed} initialField={box!.field} resetKey={box!.key}
              onSubmit={v => { const e = tool.submit?.(v, locale) ?? null; if (!e) { setBox(null); bump(); refocus(); } return e; }}
              onChange={tool.typing ? (v => { tool.typing!(v); bump(); }) : undefined}
              onEmptySubmit={toolId === 'wall' ? () => { (tool as WallTool).endChain(); setBox(null); bump(); refocus(); } : undefined}
              actions={tool.actions?.()} onAction={id => { const e = tool.action?.(id, locale) ?? null; if (!e) { setBox(null); bump(); refocus(); } return e; }}
              onClose={() => { setBox(null); if (toolId === 'select' && selectTool.dim) { selectTool.cancel(); bump(); } refocus(); }} />)}
          {dim && (
            <div className="fp-chips" role="group" aria-label={t('Która strona się przesuwa', 'Which end moves')}>
              <span>{t('Wymiar', 'Dimension')} {dim.label}</span>
              <span className="muted">{t('przesuwa się:', 'moves:')}</span>
              <button type="button" className={dim.moving === 'a' ? 'on' : ''} aria-pressed={dim.moving === 'a'} onClick={() => { selectTool.setMoving('a'); bump(); }}>{dim.label.split(' ↔ ')[0]}</button>
              {dim.canMoveB && <button type="button" className={dim.moving === 'b' ? 'on' : ''} aria-pressed={dim.moving === 'b'} onClick={() => { selectTool.setMoving('b'); bump(); }}>{dim.label.split(' ↔ ')[1]}</button>}
              {dim.id.startsWith('dim:') && <button type="button" title={t('Zapisz jako wymiar wiodący – jądro utrzyma tę wartość', 'Save as a driving dimension – the kernel keeps this value')} onClick={() => { selectTool.saveDriving(); setBox(null); bump(); refocus(); }}>⨍ {t('Zapisz wymiar', 'Keep dimension')}</button>}
            </div>)}
          {phone && fields.length > 0 && !showBox && <button type="button" className="fp-keypad-btn" onClick={() => setBox({ seed: '', key: Date.now() })}>⌨ {fields[0].label[locale]}</button>}
          {heightsMode && (
            <div className="fp-hlegend" aria-label={t('Legenda wysokości', 'Height legend')}>
              <b>{t('Wysokości w świetle', 'Clear heights')}</b>
              <span><i style={{ background: heightColor(sol.level.ceiling.v - 300, sol.level.ceiling.v) }} />{t('niższe', 'lower')}</span>
              <span><i style={{ background: heightColor(sol.level.ceiling.v, sol.level.ceiling.v) }} />{t('domyślna', 'default')} {fmtNum(sol.level.ceiling.v, locale)}</span>
              <span><i style={{ background: heightColor(sol.level.ceiling.v + 300, sol.level.ceiling.v) }} />{t('wyższe', 'higher')}</span>
              <span className="muted">{t('kliknij pomieszczenie, aby zmienić', 'click a room to change')}</span>
            </div>)}
          {hpop && (() => {
            const r = sol.rooms.find(x => x.id === hpop.rooms[0]);
            if (!r || r.polygon.length < 3) return null;
            const c = api.current?.toScreen(labelPoint(r.polygon as [number, number][])) ?? [100, 100];
            const W = 300, sz = size ?? { width: 800, height: 600 };
            const left = phone ? 8 : Math.max(8, Math.min(sz.width - W - 8, c[0] - W / 2)), top = phone ? undefined : Math.max(8, Math.min(sz.height - 260, c[1] + 24));
            return (
              <div key={hpop.key} className={'fp-hpop' + (phone ? ' phone' : '')} role="dialog" aria-label={t('Wysokość w świetle', 'Clear height')} style={{ left, ...(top !== undefined ? { top } : { bottom: 8, right: 8 }) }}
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setHpop(null); refocus(); } }} onPointerDown={e => e.stopPropagation()}>
                <button type="button" className="close" aria-label={t('Zamknij', 'Close')} onClick={() => { setHpop(null); refocus(); }}>×</button>
                <div className="fp-hpop-title">{hpop.rooms.length > 1 ? hpop.rooms.join(', ') : `${r.id} · ${r.name}`}</div>
                <RoomHeightPanel sol={sol} rooms={hpop.rooms} heights={heights} params={params} locale={locale} readOnly={readOnly} emit={emit} send={sendChecked}
                  explain={props.explain ? (id, field) => props.explain!(urn(id), field) : undefined} autoFocus={!phone} compact />
              </div>);
          })()}
          {pending && <div className="fp-decision"><DecisionBar reason={pending.reason} locale={locale} onDecide={decide} /></div>}
          {menu && <ContextMenu at={menu.at} items={ctxItems(menu.hit)} onClose={() => setMenu(null)} label={t('Menu kontekstowe', 'Context menu')} />}
          {toast && <div className="fp-toast" role="status">{toast}</div>}
        </div>
        {!phone && <aside className="fp-inspector" aria-label={t('Właściwości', 'Properties')}>{inspector}</aside>}
      </div>

      {!framed && <div className="fp-status" role="status" aria-live="polite">
        <span className="hint">{pending ? '' : phone && toolId === 'select' && !tool.busy() ? t('Dotknij element · jeden palec przesuwa widok · dwa palce – powiększenie · przytrzymaj – menu', 'Tap an element · one finger pans · pinch zooms · long-press – menu') : tool.hint(locale)}</span>
        {snap && <span className="snap" style={{ color: snap.color }}>⌖ {snap.label[locale]}</span>}
        <button type="button" className={'mini' + (snapsOn ? ' on' : '')} aria-pressed={snapsOn} title={withShortcut(t('Przyciąganie', 'Snapping'), 'snap.toggle', scheme)} onClick={() => setSnapsOn(s => !s)}>{t('Przyciąganie', 'Snaps')}</button>
        <details className="filter"><summary title={t('Rodzaje przyciągania', 'Snap kinds')}>{t('Rodzaje ▾', 'Kinds ▾')}</summary><div className="dd">
          {(['endpoint', 'midpoint', 'intersection', 'perpendicular', 'parallel', 'extension', 'onFace', 'axis', 'grid'] as SnapKind[]).map(k => (
            <label key={k} style={{ color: SNAP_META[k].color }}><input type="checkbox" checked={snapKinds[k] !== false} onChange={e => setSnapKinds(m => ({ ...m, [k]: e.target.checked }))} />{SNAP_META[k].label[locale]}</label>))}
        </div></details>
        <details className="filter"><summary title={t('Filtr zaznaczania', 'Selection filter')}>{t('Filtr ▾', 'Filter ▾')}</summary><div className="dd">
          {(['wall', 'opening', 'room', 'annotation'] as FilterKind[]).map(k => (
            <label key={k}><input type="checkbox" checked={filter.has(k)} onChange={e => setFilter(f => { const n = new Set(f); if (e.target.checked) n.add(k); else n.delete(k); return n; })} />{({ wall: t('Ściany', 'Walls'), opening: t('Otwory', 'Openings'), room: t('Pomieszczenia', 'Rooms'), annotation: t('Opisy', 'Annotations') } as Record<string, string>)[k]}</label>))}
        </div></details>
        {!phone && cursor.current && <span className="num coords">{fmtNum(cursor.current.world[0], locale, 0)} ; {fmtNum(cursor.current.world[1], locale, 0)}</span>}
        <span className="num">{scaleLabel(view.current)}</span>
        {selection.length > 0 && <span>{t(`zazn. ${selection.length}`, `${selection.length} sel.`)}</span>}
        {phone && selection.length > 0 && <button type="button" className="mini" onClick={() => setSheet(true)}>{t('Właściwości', 'Properties')}</button>}
      </div>}

      {phone && <BottomSheet open={sheet} title={t('Właściwości', 'Properties')} onClose={() => setSheet(false)} locale={locale}>{inspector}</BottomSheet>}
      {help && <ShortcutSheet scheme={scheme} onScheme={setScheme} onClose={() => setHelp(false)} locale={locale} />}
    </div>);
}
