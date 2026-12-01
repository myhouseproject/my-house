// Floor plan editor (E15): the authoring surface. Canvas display list (static + overlay), tools as state machines
// (select/move, wall, opening, room, move/copy/rotate/mirror/array, match properties, text, dimension), inference
// snaps, floating value box, inspector with claim stacks, level switcher with ghost, underlay and survey overlays,
// keyboard schemes, touch gestures and a phone layout (bottom sheet, keypad). Writes only through `dispatch`
// with the frozen floor plan command catalogue; previews run locally at frame rate, pointer-up commits one command.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, EditorProps, Json, Parts } from '../../../sdk';
import { claimForIntent, elementOf, fmtNum, parseUrn, urnOf } from '../../../sdk';
import {
  BottomSheet, CanvasView, ContextMenu, DecisionBar, FloatingValueBox, KeyMatcher, PickCycler, ShortcutSheet, SnapEngine, SpatialIndex,
  shortcutOf, keyOf, loadScheme, saveScheme, scaleLabel, useIsPhone, withShortcut, escapeStep, applyFilter,
  type CanvasPointer, type CanvasViewApi, type ContextItem, type Emitted, type FilterKind, type PointerInfo, type ResistDecision, type SchemeId, type Snap, type SnapKind, type Tool, type View, SNAP_META,
} from '../../../sdk/ui';
import { commands as legacyCommands, resistanceOf } from '../commands';
import { buildPlanDisplay, PLAN_BG } from './display';
import { authoredParams, readable, solvePlanView, storedAnnotations, fromGeometryLevel } from './fromLegacy';
import { Inspector } from './Inspector';
import { ghostSolution, levelBelow, levelsOf, loadGhost, saveGhost } from './levels';
import { buildOverlay, shapeOf } from './overlay';
import { measureLines, measurementItems, underlayItems, underlayPages, underlayVectors } from './overlays';
import { alongUnit, frame, kindIndex, openingOf, planBounds, wallOf } from './plan';
import { OPENING_PRESETS, WALL_TYPES } from './presets';
import { planSnapSources, type FaceData } from './snapsource';
import type { LocationLine, PlanToolCtx, ToolOptions } from './tools/context';
import { DimensionTool, TextTool } from './tools/annotate';
import { OpeningTool } from './tools/opening';
import { RoomTool } from './tools/room';
import { SelectTool } from './tools/select';
import { MatchTool, TransformTool } from './tools/transform';
import { WallTool } from './tools/wall';
import type { GeometryLevel } from '../model';
import './editor.css';

type ToolId = 'select' | 'wall' | 'opening' | 'room' | 'move' | 'copy' | 'rotate' | 'mirror' | 'array' | 'match' | 'text' | 'dimension';
const TOOL_ACTION: Record<ToolId, string> = { select: 'tool.select', wall: 'tool.wall', opening: 'tool.opening', room: 'tool.room', move: 'tool.move', copy: 'tool.copy', rotate: 'tool.rotate', mirror: 'tool.mirror', array: 'tool.array', match: 'tool.match', text: 'tool.text', dimension: 'tool.dimension' };
const TOOL_LABEL: Record<ToolId, [string, string, string]> = {
  select: ['Zaznacz', 'Select', '⬚'], wall: ['Ściana', 'Wall', '━'], opening: ['Otwór', 'Opening', '⌐'], room: ['Pomieszczenie', 'Room', '▢'],
  move: ['Przesuń', 'Move', '✥'], copy: ['Kopiuj', 'Copy', '⧉'], rotate: ['Obróć', 'Rotate', '⟳'], mirror: ['Odbij', 'Mirror', '⇋'], array: ['Szyk', 'Array', '⋯'],
  match: ['Dopasuj', 'Match', '⌖'], text: ['Tekst', 'Text', 'T'], dimension: ['Wymiar', 'Dimension', '↔'],
};
/** Commands whose payload has an `expression` slot; for the others the typed expression travels in the claim. */
const EXPR_IN_PAYLOAD = new Set(['floorplan.setWallLine', 'floorplan.setThickness', 'floorplan.setOpeningParam', 'floorplan.setLayer', 'floorplan.setOpeningFromCorner', 'floorplan.addDimension', 'floorplan.setDimension']);
const legacyByType = new Map(legacyCommands.map(c => [c.type, c]));
const FILTER_ALL: FilterKind[] = ['wall', 'opening', 'room', 'annotation', 'other'];

interface Pending { cmd: Emitted; expression?: string; reason: string; status?: Status }

export default function FloorplanEditor(props: EditorProps) {
  const { component, locale, dispatch, inputs } = props;
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const phone = useIsPhone();
  const ws = component.component.workspace, compId = component.component.id, settings = component.component.settings;
  const parts = component.parts;
  const urn = useCallback((id: string) => urnOf(ws, compId, id), [ws, compId]);

  // ───────── solution (legacy adapter today, kernel.solvePlan after integration) ─────────
  const base: PlanSolution = useMemo(() => {
    if (readable(parts)) { try { return solvePlanView(parts, settings, ws, compId); } catch { /* fall through */ } }
    const out = props.outputs?.level as GeometryLevel | undefined;
    return out ? fromGeometryLevel(out) : fromGeometryLevel({ level: { id: 'L0', name: '—', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_mm: 250 }, walls: [], frozen: [], openings: [], rooms: [], slabs: [] });
  }, [parts, settings, ws, compId, props.outputs]);
  const params = useMemo(() => authoredParams(parts), [parts]);
  const [previewCmd, setPreviewCmd] = useState<Emitted | null>(null);
  const sol: PlanSolution = useMemo(() => {
    if (!previewCmd) return base;
    const def = legacyByType.get(previewCmd.type);
    if (!def) return base;
    try {
      const next = def.apply({ component: component.component, at: '1970-01-01T00:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } }, parts, previewCmd.payload as never).parts as Parts;
      return solvePlanView(next, settings, ws, compId);
    } catch { return base; }
  }, [previewCmd, base, parts, component.component, settings, ws, compId]);
  const areaBefore = useMemo(() => (sol === base ? undefined : new Map(base.rooms.map(r => [r.id, r.area_m2.v]))), [sol, base]);

  // ───────── selection (shared URNs ↔ element ids) ─────────
  const selection = useMemo(() => props.selection.map(u => parseUrn(u)).filter(p => !p.component || p.component === compId).map(p => p.element).filter(Boolean), [props.selection, compId]);
  const selRef = useRef(selection); selRef.current = selection;
  const select = useCallback((ids: string[]) => props.select(ids.filter(id => !id.startsWith('dim:') && !id.startsWith('odim:') && !id.startsWith('meas:')).map(urn)), [props, urn]);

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
  const annotations = useMemo(() => storedAnnotations(parts), [parts]);
  const [snapsOn, setSnapsOn] = useState(true);
  const [snapKinds, setSnapKinds] = useState<Partial<Record<SnapKind, boolean>>>({});
  const [filter, setFilter] = useState<Set<FilterKind>>(new Set(FILTER_ALL));
  const [scheme, setScheme] = useState<SchemeId>(() => loadScheme());
  const matcher = useRef(new KeyMatcher(scheme));
  useEffect(() => { matcher.current.setScheme(scheme); saveScheme(scheme); }, [scheme]);

  // ───────── display lists ─────────
  const list = useMemo(() => buildPlanDisplay(sol, {
    urn, locale, ghost, underlay: underlayOn ? underlayItems(pages) : [], underlayOpacity, annotations, areaBefore,
    measurements: measurementItems(mlines, urn, tolerance, locale),
  }), [sol, urn, locale, ghost, underlayOn, pages, underlayOpacity, annotations, areaBefore, mlines, tolerance]);
  const view = useRef<View>({ x: 0, y: 0, k: 0.1 });
  const [viewTick, setViewTick] = useState(0);
  const mmPerPx = 1 / view.current.k;
  const index = useMemo(() => SpatialIndex.of(list, mmPerPx), [list, Math.round(Math.log2(mmPerPx) * 2)]); // eslint-disable-line react-hooks/exhaustive-deps
  const snapEngine = useMemo(() => new SnapEngine<FaceData>(planSnapSources(base, { underlay: trace ? underlayVectors(pages) : [] })), [base, trace, pages]);
  const kindOf = useMemo(() => kindIndex(sol), [sol]);

  // ───────── commands ─────────
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const h = setTimeout(() => setToast(null), 3500); return () => clearTimeout(h); }, [toast]);
  const upserted = useRef(new Set<string>());
  const send = useCallback((cmd: Emitted, claim: ClaimInput) => {
    try { dispatch(cmd.type, cmd.payload as Json, { claim, ...(cmd.label ? { label: cmd.label } : {}) }); }
    catch (e) { setToast(t('Nie udało się: ', 'Failed: ') + (e instanceof Error ? e.message : String(e))); }
  }, [dispatch]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = useCallback((raw: Emitted, status?: Status) => {
    const payload = { ...raw.payload };
    const expression = typeof payload.expression === 'string' ? payload.expression : undefined;
    if (!EXPR_IN_PAYLOAD.has(raw.type)) delete payload.expression;
    const cmd = { ...raw, payload };
    if (cmd.type === 'floorplan.addWall' && typeof payload.type === 'string' && !upserted.current.has(payload.type)) {
      const preset = WALL_TYPES.find(w => w.id === payload.type);
      if (preset && !base.walls.some(w => w.type === preset.id)) send({ type: 'floorplan.upsertWallType', payload: { type: { id: preset.id, name: preset.name.pl, priority: preset.priority, layers: preset.layers } } }, { status: 'project' });
      upserted.current.add(payload.type);
    }
    const claim: ClaimInput = { status: status ?? 'assumed', ...(expression ? { expression } : {}) };
    const r = legacyByType.has(cmd.type) ? resistanceOf(parts, cmd.type, payload, status === 'measured' ? { status: 'measured' } : undefined) : null;
    if (r) {
      setPending({ cmd, expression, status, reason: r === 'measured' ? t('Ta wartość jest zmierzona na budowie.', 'This value was measured on site.') : t('Ta wartość dotyczy zamówionego elementu.', 'This value belongs to an ordered element.') });
      return;
    }
    send(cmd, claim);
  }, [parts, send, base]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = (choice: ResistDecision) => { const p = pending; setPending(null); if (p && choice !== 'cancel') send(p.cmd, claimForIntent(choice, p.expression)); };

  // ───────── tools ─────────
  const [opts, setOpts] = useState<ToolOptions>({ wallType: WALL_TYPES[0], location: 'axis', opening: OPENING_PRESETS[0], roomName: '' });
  const live = useRef({ sol, base, index, opts, emit, select, locale, kindOf, filter });
  live.current = { sol, base, index, opts, emit, select, locale, kindOf, filter };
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
    preview: c => setPreviewCmd(c),
    options: () => live.current.opts,
    notify: m => setToast(m),
    locale: () => live.current.locale,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  function tolMm() { return (touchRef.current ? 22 : 9) / view.current.k; }
  const tools = useMemo(() => ({
    select: new SelectTool(ctx), wall: new WallTool(ctx), opening: new OpeningTool(ctx), room: new RoomTool(ctx),
    move: new TransformTool(ctx, 'move'), copy: new TransformTool(ctx, 'copy'), rotate: new TransformTool(ctx, 'rotate'), mirror: new TransformTool(ctx, 'mirror'), array: new TransformTool(ctx, 'array'),
    match: new MatchTool(ctx), text: new TextTool(ctx), dimension: new DimensionTool(ctx),
  }) as Record<ToolId, Tool>, [ctx]);
  const [toolId, setToolId] = useState<ToolId>('select');
  const tool = tools[toolId];
  const selectTool = tools.select as SelectTool;
  const activate = (id: ToolId) => { tool.cancel(); setPreviewCmd(null); setBox(null); setToolId(id); };

  // ───────── pointer → tools ─────────
  const [hover, setHover] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snap | null>(null);
  const cursor = useRef<{ screen: [number, number]; world: [number, number] } | null>(null);
  const cycler = useRef(new PickCycler());
  const dimIndex = useRef(new SpatialIndex());
  const alt = useRef(false);
  const api = useRef<CanvasViewApi>(null);
  const root = useRef<HTMLDivElement>(null);
  const refocus = () => setTimeout(() => root.current?.focus({ preventScroll: true }), 0);
  const [box, setBox] = useState<{ seed: string; key: number } | null>(null);
  const [menu, setMenu] = useState<{ at: [number, number]; hit: string | null } | null>(null);
  const [help, setHelp] = useState(false);
  const [sheet, setSheet] = useState(false);

  const candidates = (world: [number, number]) => {
    const raw = [...dimIndex.current.pick(world, tolMm()), ...index.pick(world, tolMm())].map(h => elementOf(h.id));
    return raw.filter(id => id.startsWith('dim:') || id.startsWith('odim:') || id.startsWith('meas:') || filter.has(kindOf(id) as FilterKind));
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
      if (w) { const n = frame(w).n, d = Math.round((dx * n[0] + dy * n[1]) * 1e6) / 1e6; if (d) emit({ type: 'floorplan.moveWall', payload: { wall: id, delta: Math.sign(d) * step } }); }
      else if (o) { const host = wallOf(base, o.host); if (!host) continue; const u = alongUnit(host), d = dx * u[0] + dy * u[1]; if (Math.abs(d) > 1e-9) emit({ type: 'floorplan.moveOpening', payload: { opening: id, delta: Math.sign(d) * step } }); }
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
      if (tool.fields().length) setBox({ seed: '', key: Date.now() });
      return;
    }
    if (/^[0-9.,+\-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && tool.fields().length) { e.preventDefault(); setBox({ seed: e.key, key: Date.now() }); return; }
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
    sol, urn, selection, hover, snap, tool: tool.overlay(mmPerPx), dim: toolId === 'select' ? selectTool.dim : null, locale, mmPerPx,
  }), [sol, urn, selection, hover, snap, tool, toolId, selectTool, locale, mmPerPx, previewCmd, viewTick, box, pending, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  dimIndex.current = SpatialIndex.of({ layers: overlay.layers.filter(l => l.id === 'dims') }, mmPerPx);
  const fields = tool.fields();
  const initialBox = useMemo(() => planBounds(base) ?? [-1000, -1000, 9000, 7000] as [number, number, number, number], []); // eslint-disable-line react-hooks/exhaustive-deps

  const ctxItems = (hit: string | null): ContextItem[] => {
    const items: ContextItem[] = [];
    if (hit && !selRef.current.includes(hit) && !hit.includes(':')) items.push({ id: 'sel', label: t(`Zaznacz ${hit}`, `Select ${hit}`), onSelect: () => select([hit]) });
    const any = selRef.current.length > 0 || !!hit;
    const ensure = () => { if (hit && !selRef.current.includes(hit) && !hit.includes(':')) select([hit]); };
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array'] as ToolId[]) items.push({ id, label: t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), hint: shortcutHint(id), disabled: !any, onSelect: () => { ensure(); activate(id); } });
    items.push({ id: 'match', label: t('Dopasuj właściwości', 'Match properties'), hint: shortcutHint('match'), onSelect: () => activate('match') });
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
  const inspector = (
    <Inspector sol={sol} params={params} selection={selection} locale={locale} emit={emit} select={select}
      sourceOf={sourceOf} />
  );
  const size = api.current?.size();
  const dim = toolId === 'select' ? selectTool.dim : null;
  const showBox = !!box && fields.length > 0;

  return (
    <div ref={root} className={'fp-editor' + (phone ? ' is-phone' : '')} tabIndex={0} onKeyDown={onKey} onKeyUp={onKeyUp} aria-label={t('Edytor rzutu', 'Floor plan editor')}>
      <div className="fp-ribbon" role="toolbar" aria-label={t('Narzędzia rzutu', 'Plan tools')}>
        <div className="grp" role="group" aria-label={t('Rysuj', 'Draw')}>
          {(['select', 'wall', 'opening', 'room'] as ToolId[]).map(id => (
            <button key={id} type="button" className={'tool' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        <div className="grp" role="group" aria-label={t('Zmień', 'Modify')}>
          {(['move', 'copy', 'rotate', 'mirror', 'array', 'match'] as ToolId[]).map(id => (
            <button key={id} type="button" className={'tool sm' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        <div className="grp" role="group" aria-label={t('Opisz', 'Annotate')}>
          {(['dimension', 'text'] as ToolId[]).map(id => (
            <button key={id} type="button" className={'tool sm' + (toolId === id ? ' on' : '')} aria-pressed={toolId === id} title={withShortcut(t(TOOL_LABEL[id][0], TOOL_LABEL[id][1]), TOOL_ACTION[id], scheme)} onClick={() => activate(id)}>
              <span aria-hidden="true">{TOOL_LABEL[id][2]}</span><span className="lbl">{t(TOOL_LABEL[id][0], TOOL_LABEL[id][1])}</span>
            </button>))}
        </div>
        <div className="grp opts" role="group" aria-label={t('Opcje narzędzia', 'Tool options')}>
          {toolId === 'wall' && <>
            <label>{t('Typ', 'Type')}<select value={opts.wallType.id} onChange={e => setOpts(o => ({ ...o, wallType: WALL_TYPES.find(w => w.id === e.target.value)! }))}>{WALL_TYPES.map(w => <option key={w.id} value={w.id}>{w.name[locale]}</option>)}</select></label>
            <label>{t('Linia odniesienia', 'Location line')}<select value={opts.location} onChange={e => setOpts(o => ({ ...o, location: e.target.value as LocationLine }))}>
              <option value="axis">{t('oś ściany', 'wall centre')}</option><option value="core:-1">{t('lico rdzenia (lewe)', 'core face (left)')}</option><option value="core:1">{t('lico rdzenia (prawe)', 'core face (right)')}</option>
              <option value="finish:-1">{t('lico wykończenia (lewe)', 'finish face (left)')}</option><option value="finish:1">{t('lico wykończenia (prawe)', 'finish face (right)')}</option>
            </select></label>
          </>}
          {toolId === 'opening' && <label>{t('Rodzaj', 'Type')}<select value={opts.opening.id} onChange={e => setOpts(o => ({ ...o, opening: OPENING_PRESETS.find(x => x.id === e.target.value)! }))}>{OPENING_PRESETS.map(x => <option key={x.id} value={x.id}>{x.name[locale]}</option>)}</select></label>}
          {toolId === 'room' && <label>{t('Nazwa', 'Name')}<input value={opts.roomName} placeholder={t('Pomieszczenie', 'Room')} onChange={e => setOpts(o => ({ ...o, roomName: e.target.value }))} /></label>}
        </div>
        <div className="grp view" role="group" aria-label={t('Widok', 'View')}>
          {levels.length > 0 && <label>{t('Kondygnacja', 'Level')}<select value={compId} onChange={e => openLevel(e.target.value)} disabled={levels.length < 2}>
            {levels.map(l => <option key={l.component} value={l.component}>{l.level} ({fmtNum(l.elevation / 1000, locale, 2)} m) · {l.name}</option>)}
          </select></label>}
          <label className="chk" title={withShortcut(t('Cień kondygnacji poniżej (15 %)', 'Ghost of the level below (15 %)'), 'view.ghost', scheme)}><input type="checkbox" checked={ghostOn} disabled={!below} onChange={e => { setGhostOn(e.target.checked); saveGhost(compId, e.target.checked); }} />{t('Poniżej', 'Below')}</label>
          {pages.length > 0 && <>
            <label className="chk"><input type="checkbox" checked={underlayOn} onChange={e => setUnderlayOn(e.target.checked)} />{t('Podkład', 'Underlay')}</label>
            <label className="range">{Math.round(underlayOpacity * 100)} %<input type="range" min={0} max={100} step={5} value={Math.round(underlayOpacity * 100)} onChange={e => setUnderlayOpacity(Number(e.target.value) / 100)} aria-label={t('Krycie podkładu', 'Underlay opacity')} /></label>
            <label className="chk" title={t('Przyciągaj do linii podkładu', 'Snap to underlay lines')}><input type="checkbox" checked={trace} onChange={e => setTrace(e.target.checked)} />{t('Obrys', 'Trace')}</label>
          </>}
          <button type="button" className="tool sm" title={withShortcut(t('Pokaż wszystko', 'Zoom to fit'), 'view.fit', scheme)} onClick={fitAll}><span aria-hidden="true">⤢</span><span className="lbl">{t('Całość', 'Fit')}</span></button>
          <button type="button" className="tool sm" title={withShortcut(t('Skróty klawiszowe', 'Keyboard shortcuts'), 'view.help', scheme)} onClick={() => setHelp(true)}><span aria-hidden="true">?</span></button>
        </div>
      </div>

      <div className="fp-main">
        <div className="fp-canvas">
          <CanvasView ref={api} list={list} overlay={overlay} initialBox={initialBox} label={t('Rzut kondygnacji', 'Floor plan')} background={PLAN_BG}
            cursor={toolId === 'select' ? (hover ? 'pointer' : 'default') : 'crosshair'} imageUrl={props.blobUrl}
            panOnDrag={panOnDrag} onPointer={onPointer} onContext={p => { const hit = candidates(p.world)[0] ?? null, r = root.current?.querySelector('.fp-canvas')?.getBoundingClientRect(); setMenu({ at: [p.screen[0] + (r?.left ?? 0), p.screen[1] + (r?.top ?? 0)], hit }); }}
            onView={v => { view.current = v; setViewTick(x => x + 1); }} />
          {!base.walls.length && !tool.busy() && toolId === 'select' && (
            <div className="fp-empty"><p>{t('Rzut jest pusty. Narysuj ściany narzędziem Ściana (W): kliknij początek, wpisz długość ⏎, Tab – kąt.', 'The plan is empty. Draw walls with the Wall tool (W): click the start, type the length ⏎, Tab – angle.')}</p>
              <button type="button" className="btn primary" onClick={() => activate('wall')}>{t('Rysuj ściany', 'Draw walls')}</button></div>)}
          {showBox && (
            <FloatingValueBox key={box!.key} fields={fields} at={cursor.current?.screen ?? (size ? [size.width / 2, size.height / 2] : null)} bounds={size} locale={locale} phone={phone} seed={box!.seed} resetKey={box!.key}
              onSubmit={v => { const e = tool.submit?.(v, locale) ?? null; if (!e) { setBox(null); bump(); refocus(); } return e; }}
              onClose={() => { setBox(null); if (toolId === 'select' && selectTool.dim) { selectTool.cancel(); bump(); } refocus(); }} />)}
          {dim && (
            <div className="fp-chips" role="group" aria-label={t('Która strona się przesuwa', 'Which end moves')}>
              <span>{t('Wymiar', 'Dimension')} {dim.label}</span>
              <span className="muted">{t('przesuwa się:', 'moves:')}</span>
              <button type="button" className={dim.moving === 'a' ? 'on' : ''} aria-pressed={dim.moving === 'a'} onClick={() => { selectTool.setMoving('a'); bump(); }}>{dim.label.split(' ↔ ')[0]}</button>
              {dim.canMoveB && <button type="button" className={dim.moving === 'b' ? 'on' : ''} aria-pressed={dim.moving === 'b'} onClick={() => { selectTool.setMoving('b'); bump(); }}>{dim.label.split(' ↔ ')[1]}</button>}
            </div>)}
          {phone && fields.length > 0 && !showBox && <button type="button" className="fp-keypad-btn" onClick={() => setBox({ seed: '', key: Date.now() })}>⌨ {fields[0].label[locale]}</button>}
          {pending && <div className="fp-decision"><DecisionBar reason={pending.reason} locale={locale} onDecide={decide} /></div>}
          {menu && <ContextMenu at={menu.at} items={ctxItems(menu.hit)} onClose={() => setMenu(null)} label={t('Menu kontekstowe', 'Context menu')} />}
          {toast && <div className="fp-toast" role="status">{toast}</div>}
        </div>
        {!phone && <aside className="fp-inspector" aria-label={t('Właściwości', 'Properties')}>{inspector}</aside>}
      </div>

      <div className="fp-status" role="status" aria-live="polite">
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
      </div>

      {phone && <BottomSheet open={sheet} title={t('Właściwości', 'Properties')} onClose={() => setSheet(false)} locale={locale}>{inspector}</BottomSheet>}
      {help && <ShortcutSheet scheme={scheme} onScheme={setScheme} onClose={() => setHelp(false)} locale={locale} />}
    </div>);
}
