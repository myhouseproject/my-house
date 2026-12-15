// Building model 3D editor – "Massing and roof" (E16-F01-S02..S05, E16-F02-S01..S03, E07-F01-S03 editor side; ux-v2 S4a).
// The model's own Scene3D output, composed by URN (scene/composer.ts) in an on-demand three.js viewer; CAD navigation
// with a view cube and keyboard orbit; optional plan alongside with shared selection and a per-level cutaway; pick a
// wall and move it in place – the edit is routed by URN to the floor plan that owns it (dispatchTo).
// Everything outside the canvas is declared through useEditorChrome (./chrome.ts): ribbon Roof / Present / Check,
// view bar Outside | Top + level + View options, on-object toolbar (./objectActions.ts), Properties (./PropsPane.tsx),
// List (./ListPane.tsx). The editor renders only the canvas.
import { inStage } from '../../../contracts/stages';
import { useStageFilter } from '../../../sdk/stageFilter';
import { sceneItemStage } from './stage';
import './model.css';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';
import type { ClaimInput, EditorProps, Json } from '../../../sdk';
import { claimForIntent, frameOf, readPart } from '../../../sdk';
import { useEditorChrome } from '../../../sdk/frame';
import type { Urn } from '../../../core/model';
import type { ResistDecision } from '../../../sdk/ui';
import { Button, FieldHeader, StateView } from '../../../sdk/ui/kit';
import { MODEL, ModelPart, type P3 } from '../model';
import { CATEGORIES, defaultOptions, normaliseScene, ownerOfUrn, type Category, type SceneItem } from '../scene/adapter';
import { NAMED_VIEWS, snapMm, type NamedView, type Pose } from '../scene/camera';
import { intersectBoxes, OPEN_BOX, type ClipBox } from '../scene/caps';
import { toProject, toViewer, type V3 } from '../scene/geometry';
import { applyLevelDefs, floorToFloor, levelExtent, levelsFromInputs, type LevelInfo } from '../scene/levels';
import { defaultRidgeAxis, nextId, payloadOfRoof, slabFromModel, slabPayload, toPutRoof, type RoofPayload, type SlabDraft } from '../scene/roof';
import { declutterLabels, labelWidth } from '../scene/labels';
import { heightCommand, roomHeights, snapHeight, type HeightScope } from '../scene/heights';
import { canRoute, ownerParamStatus, routeCommand, routeExplanation, type ModelCommands, type PlanCommands, type PlanCommandType, type Pt, type RouteCheck } from '../scene/routing';
import { risersFor, stairFromModel, stairPath, stairPayload, stairPreview, type StairDraft } from '../scene/stair';
import { railingGhost } from '../scene/railghost';
import { fovOfLens, lensOfFov, type SavedView } from '../scene/views';
import { ModelViewer, deviceTier, isPhone, prefersReducedMotion, type Tier } from '../scene/viewer';
import { SitePanel, useTilesBackdrop } from './SitePanel';
import { DEFAULT_UNDULATION_M, hasSiteContext, siteContextFromInputs, withContext } from '../scene/site';
import { PostPanel, RailingPanel, SectionPanel, SlabPanel, StairPanel, ViewsPanel, type PostDraft, type RailingDraft } from './Panels';
import { Plan2D } from './Plan2D';
import { useSavedViews } from './useSavedViews';
import { ViewCube } from './ViewCube';
import { buildModelChrome, type CameraView, type Layout, type Tool } from './chrome';
import { objectActions, type FocusField, type SelKind } from './objectActions';
import { nextRoofWindowId, sidesOf } from '../roofwindows';
import { FOCUS_ATTR, effectiveRoof, OpeningProps, PartProps, RoofProps, RoomProps, SurfaceProps, ToolProps, WallProps } from './PropsPane';
import { ModelList } from './ListPane';

interface Pending { owner: string; type: PlanCommandType; payload: PlanCommands[PlanCommandType]; expression?: string; reason: string; label: string }

const CAT_LABEL: Record<Category, string> = {
  structure: 'Structure', roof: 'Roof', openings: 'Openings', finishes: 'Finishes', furniture: 'Furniture', services: 'Services', site: 'Surroundings', annotation: 'Annotations',
};
const VIEW_LABEL: Record<NamedView, string> = {
  top: 'the top', bottom: 'below', front: 'the front', back: 'the back', left: 'the left', right: 'the right',
  isoSE: 'the south-east corner', isoSW: 'the south-west corner', isoNE: 'the north-east corner', isoNW: 'the north-west corner',
};
type TierPref = 'auto' | Tier;
const TIER_KEY = 'myhouse.model.tier';
const readTier = (): TierPref => { try { const v = globalThis.localStorage?.getItem(TIER_KEY); return v === 'high' || v === 'low' ? v : 'auto'; } catch { return 'auto'; } };
const mmToM = (v: number) => v / 1000;
/** English-first UI (ux-v2): the legacy tool panels keep their (pl, en) pairs; the English text is shown. */
const t = (_pl: string, en: string) => en;
const READ_ONLY_ROUTE: RouteCheck = { ok: false, reason: 'read-only' };
const CANVAS_LABEL = '3D view of the building. Arrow keys orbit, Shift with arrows pans, plus and minus zoom, T looks from the top, H returns to the home view, Enter edits the selection.';

/** Render counter of the canvas (tests and the model-roof e2e read it through globalThis.__mhCount). */
const counter = () => (globalThis as { __mhCount?: Record<string, number> }).__mhCount;
/** The 3D surface: a stable element the viewer draws into. Chrome / pane / status updates never re-render it. */
const ModelCanvas = memo(function ModelCanvas({ hostRef, onKey }: { hostRef: RefObject<HTMLDivElement>; onKey(e: KeyboardEvent<HTMLDivElement>): void }) {
  const c = counter(); if (c) c.meCanvas = (c.meCanvas ?? 0) + 1;
  return <div className="me-canvas" ref={hostRef} tabIndex={0} role="application" aria-roledescription="3D view" aria-label={CANVAS_LABEL} data-canvas-focus="" onKeyDown={onKey} />;
});

/** Latest-value ref + a stable function calling it (for handlers handed to memoised children). */
function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

export default function ModelEditor(props: EditorProps) {
  const { component, outputs, inputs, locale, dispatch, selection, select, project } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const highlight = frame?.highlight;
  const part = readPart<ModelPart>(component.parts, MODEL);
  const cut = part.cut_mm;
  const myId = component.component.id, ws = component.component.workspace;
  const ownUrn = useCallback((id: string) => `${ws}/${myId}#${id}`, [ws, myId]);
  const own = useMemo(() => { const r = ModelPart.safeParse(component.parts[MODEL]); return r.success ? r.data : null; }, [component.parts]);
  const levels = useMemo(() => applyLevelDefs(levelsFromInputs(inputs, component.component.connectors), outputs.levelDefs, own?.levels),
    [inputs, component.component.connectors, outputs.levelDefs, own?.levels]);
  const bands = useMemo(() => levels.map(l => ({ id: l.id, elevation: l.elevation / 1000 })), [levels]);
  // R2 (G-06): optional site inputs – terrain (cut under the lowest storey), neighbours/parcels/trees, 3D tiles
  const [undulation, setUndulation] = useState(DEFAULT_UNDULATION_M);
  const siteCtx = useMemo(() => {
    const ext = levels[0] ? levelExtent(levels[0]) : null;
    const hole: [number, number][][] = ext ? [[[ext[0], ext[1]], [ext[2], ext[1]], [ext[2], ext[3]], [ext[0], ext[3]]]] : [];
    return siteContextFromInputs(inputs, hole, undulation);
  }, [inputs, levels, undulation]);
  // the stage slicer (top bar): the building as it stands up to / at a construction stage
  const stageF = useStageFilter();
  const scene = useMemo(() => {
    const s = normaliseScene(withContext(outputs.scene, siteCtx.scene), bands);
    return stageF ? { ...s, items: s.items.filter(i => inStage(stageF, sceneItemStage(i))) } : s;
  }, [outputs.scene, siteCtx.scene, bands, stageF]);

  // ---------- view state ----------
  const [layout, setLayout] = useState<Layout>('3d');      // the 3D view fills the editor; the plan alongside is a View option
  const [activeLevel, setActiveLevel] = useState<string | null>(null);
  const [cats, setCats] = useState<Set<Category>>(() => new Set(CATEGORIES));
  const [xray, setXray] = useState(false);
  const [edges, setEdges] = useState(true);
  const [tool, setTool] = useState<Tool>('select');
  const [sectionOn, setSectionOn] = useState(false);
  const [section, setSection] = useState<ClipBox | null>(null);
  // the camera direction changes on every frame of an orbit: only the view cube follows it live (its own store), the
  // editor re-renders only when the view switches between top and outside (phones: a full re-render per frame was
  // the main cost of turning the model)
  const dirStore = useMemo(() => liveValue<V3>(NAMED_VIEWS.isoSE), []);
  const [topView, setTopView] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [pending, setPending] = useState<Pending | null>(null);
  const [poseTick, setPoseTick] = useState(0);
  const labelsLive = useRef(false);   // height labels on screen follow the camera; nothing else needs a re-render per frame
  const poseRaf = useRef(0);
  const dist = useRef<{ base: number | null; now: number }>({ base: null, now: 0 });
  const [heightScope, setHeightScope] = useState<HeightScope>('room');
  const [heightsOn, setHeightsOn] = useState(false);
  const [heightDrag, setHeightDrag] = useState<number | null>(null);
  const [heightError, setHeightError] = useState<string | undefined>();
  const [dragDelta, setDragDelta] = useState<number | null>(null);
  const [hover, setHover] = useState<SceneItem | null>(null);
  const [glError, setGlError] = useState<{ text: string; details?: unknown } | null>(null);
  const [glTry, setGlTry] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const viewer = useRef<ModelViewer | null>(null);
  const savedViews = useSavedViews(props);
  // ---------- lighting tier (E16-F02-S04): auto by device, overridable (kept in this browser) ----------
  const [tierPref, setTierPref] = useState<TierPref>(readTier);
  const tier: Tier = tierPref === 'auto' ? deviceTier() : tierPref;
  const phone = isPhone();   // Speed info and the 'slow quality' warning: phones only (they cover the canvas corner on desktops)
  // lite drawing (pixel ratio 1, no image-based light): on by default on phones, remembered per device
  // only a choice made in the Speed info panel is remembered; otherwise it follows the tier (phone quality → lite)
  const [liteChoice, setLiteChoice] = useState<boolean | null>(() => { try { const v = localStorage.getItem('myhouse.model.lite'); return v === null ? null : v === '1'; } catch { return null; } });
  const lite = props.viewMode === 'split' ? true : liteChoice ?? tier === 'low';   // #828: split runs 3D at lower quality
  const setLite = (on: boolean) => { setLiteChoice(on); try { localStorage.setItem('myhouse.model.lite', on ? '1' : '0'); } catch { /* private mode */ } };
  const [perfOpen, setPerfOpen] = useState(false);
  const [perf, setPerf] = useState<ReturnType<ModelViewer['renderInfo']> | null>(null);
  useEffect(() => { viewer.current?.setLite(lite); }, [lite, glTry, tier]);
  useEffect(() => {
    if (!perfOpen) return;
    const tick = () => setPerf(viewer.current?.renderInfo() ?? null); tick();
    const id = setInterval(tick, 500); return () => clearInterval(id);
  }, [perfOpen]);
  const chooseTier = (p: TierPref) => { setTierPref(p); try { globalThis.localStorage?.setItem(TIER_KEY, p); } catch { /* storage blocked */ } };
  const [gen, setGen] = useState(0);                       // bumps when the viewer is (re)created
  // ---------- options A/B/C of the finishes (view-side switch; the decision itself belongs to Finishes) ----------
  const [chosen, setChosen] = useState<Map<string, string>>(() => defaultOptions(scene.options));
  useEffect(() => {
    setChosen(prev => { const d = defaultOptions(scene.options); for (const [g, o] of prev) if (scene.options.some(x => x.group === g && x.options.some(y => y.id === o))) d.set(g, o); return d; });
  }, [scene.options]);
  const [lens, setLens] = useState(35);
  const [correction, setCorrection] = useState(true);

  const levelIndex = useMemo(() => new Map(levels.map((l, i) => [l.id, i])), [levels]);
  const active = levels.find(l => l.id === activeLevel) ?? null;
  const planLevel = active ?? levels[0] ?? null;
  // host view modes (#828–#830): split draws only the plan's storey; dollhouse takes the roof off and cuts the model at
  // that storey (a view, nothing in the model changes); plain 3D shows every storey with everything
  const vm = props.viewMode, vLevel = props.viewLevel;
  useEffect(() => {
    if (!vm) return;
    const lv = (vLevel && levelIndex.has(vLevel) ? vLevel : levels[0]?.id) ?? null;
    if (vm === 'dollhouse') { setCats(new Set(CATEGORIES.filter(c => c !== 'roof' && c !== 'site'))); setActiveLevel(lv); }
    else if (vm === 'split') { setCats(new Set(CATEGORIES)); setActiveLevel(lv); }
    else { setCats(new Set(CATEGORIES)); setActiveLevel(null); }
  }, [vm, vLevel, levelIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // element lookup by URN
  const elements = useMemo(() => {
    const m = new Map<string, { level: LevelInfo; wall?: LevelInfo['walls'][number]; opening?: LevelInfo['openings'][number]; room?: LevelInfo['rooms'][number] }>();
    for (const l of levels) {
      for (const w of l.walls) m.set(w.urn, { level: l, wall: w });
      for (const o of l.openings) m.set(o.urn, { level: l, opening: o });
      for (const r of l.rooms) m.set(r.urn, { level: l, room: r });
    }
    return m;
  }, [levels]);
  const selUrn = selection.length === 1 ? selection[0] : null;
  const sel = selUrn ? elements.get(selUrn) : undefined;
  const selItem = selUrn ? scene.items.find(i => i.pick === selUrn) : undefined;
  const selOwner = selUrn ? (selItem?.owner ?? ownerOfUrn(selUrn).owner) : null;
  const selRoute: RouteCheck = readOnly ? READ_ONLY_ROUTE : canRoute(props, selOwner);
  const ownPrefix = `${ws}/${myId}#`;
  const ownSel = selUrn?.startsWith(ownPrefix) ? selUrn.slice(ownPrefix.length) : selItem?.owner === myId ? selItem.element : null;
  // a picked roof window selects its roof (its windows are edited in the roof's Properties)
  const selRoof = ownSel ? own?.roofs.find(r => r.id === ownSel || (r.windows ?? []).some(w => w.id === ownSel)) : undefined;
  /** What a stored roof really is (per-side slopes win over kind / pitch / overhang). */
  const effRoof = (r: NonNullable<typeof own>['roofs'][number]) => effectiveRoof(payloadOfRoof(r as Parameters<typeof payloadOfRoof>[0]));
  const roofWords = (r: NonNullable<typeof own>['roofs'][number]) => { const e = effRoof(r); return e.mixed ? 'different slopes per side' : e.kind === 'flat' ? 'flat' : `${e.kind === 'hip' ? 'hip' : e.kind === 'mono' ? 'mono-pitch' : 'gable'}, ${e.pitchDeg}°`; };

  const ownerLabel = (owner: string | null) => {
    if (!owner) return 'an unknown part';
    if (owner === myId) return 'this building model';
    const c = project?.components?.[owner]?.component;
    const lvl = levels.find(l => l.owner === owner);
    return `${c?.type.id === 'myhouse.floorplan' ? 'the floor plan' : 'the part'} “${c?.name ?? lvl?.name ?? owner}”`;
  };
  const say = useStableFn((m: string, tone: 'neutral' | 'warning' = 'warning') => frame?.notify(m, tone));
  const report = (m: string) => { if (frame?.report) frame.report(m, { undo: true }); else frame?.notify(m, 'success'); };

  // ---------- clip region: section box ∩ level cutaway ----------
  const cutZ = useMemo(() => {
    if (!cut) return null;
    const base = active ?? levels[0];
    return mmToM((base?.elevation ?? 0) + cut);
  }, [cut, active, levels]);
  const clip = useMemo<ClipBox | null>(() => {
    let c: ClipBox = OPEN_BOX;
    if (cutZ !== null) c = intersectBoxes(c, { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, cutZ] });
    if (sectionOn && section) c = intersectBoxes(c, section);
    return c === OPEN_BOX ? null : c;
  }, [cutZ, sectionOn, section]);

  const fitSection = useCallback((): ClipBox | null => {
    const b = scene.bounds;
    if (!b) return null;
    const m = 0.3;
    return { min: [b[0][0] - m, b[0][1] - m, b[0][2] - m], max: [b[1][0] + m, b[1][1] + m, b[1][2] + m] };
  }, [scene.bounds]);

  // ---------- viewer lifecycle ----------
  const handlers = useRef<{ pick(i: SceneItem | null, p: P3 | null, e: { shift: boolean; ctrl: boolean }): void; gizmo(d: number, done: boolean, m: { shift: boolean; alt: boolean }): void; box(b: ClipBox, done: boolean): void }>(null!);
  const lastPose = useRef<Pose | null>(null);
  useEffect(() => {
    const el = host.current; if (!el) return;
    let v: ModelViewer;
    try {
      v = new ModelViewer(el, {
        tier, reducedMotion: prefersReducedMotion(), resolve: path => { try { return props.blobUrl(path) || null; } catch { return null; } },
        events: {
          onPick: (i, p, e) => handlers.current.pick(i, p, e),
          onHover: i => setHover(i),
          onPose: p => {
            dist.current.now = p.distance; if (dist.current.base === null && p.distance > 0) dist.current.base = p.distance;
            setZoomPct(dist.current.base && p.distance ? Math.round((dist.current.base / p.distance) * 100) : 100);   // same value → no re-render
            dirStore.set(p.dir); setTopView(p.dir[0] * NAMED_VIEWS.top[0] + p.dir[1] * NAMED_VIEWS.top[1] + p.dir[2] * NAMED_VIEWS.top[2] > 0.985);
            if (labelsLive.current && !poseRaf.current) poseRaf.current = requestAnimationFrame(() => { poseRaf.current = 0; setPoseTick(k => k + 1); });
          },
          onGizmoDrag: (d, done, m) => handlers.current.gizmo(d, done, m),
          onBoxDrag: (b, done) => handlers.current.box(b, done),
          onContextLost: () => setGlError({ text: 'The 3D view stopped: the browser released the graphics memory.' }),
        },
      });
    } catch (e) {
      setGlError({ text: 'The 3D view could not start on this device.', details: e });
      return;
    }
    setGlError(null);
    viewer.current = v;
    v.setLens(fovOfLens(lens)); v.setLite(lite);
    setGen(g => g + 1);
    (window as unknown as { __modelViewer?: ModelViewer }).__modelViewer = v;           // test/debug hook
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => v.setReducedMotion(mq.matches);
    mq?.addEventListener?.('change', onMq);
    return () => { const pose = v.pose(); mq?.removeEventListener?.('change', onMq); v.dispose(); viewer.current = null; lastPose.current = pose; delete (window as unknown as { __modelViewer?: ModelViewer }).__modelViewer; };
  }, [tier, glTry]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const v = viewer.current; if (!v) return; v.setScene(scene); if (lastPose.current) { v.setPose(lastPose.current, false); lastPose.current = null; } }, [scene, gen]);
  useEffect(() => { viewer.current?.setOptions(chosen); }, [chosen, scene, gen]);
  useEffect(() => { viewer.current?.setLens(fovOfLens(lens)); }, [lens, gen]);
  // the stage slicer hid what was selected: it leaves the selection (no edits on elements the user cannot see)
  useEffect(() => {
    if (!stageF || !selection.length) return;
    const shown = new Set(scene.items.map(i => i.pick)), keep = selection.filter(p => shown.has(p));
    if (keep.length !== selection.length) select(keep);
  }, [stageF, scene]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { viewer.current?.setSelection(selection); }, [selection, scene, gen]);
  useEffect(() => {
    const ai = activeLevel ? levelIndex.get(activeLevel) ?? Infinity : Infinity;
    const only = props.viewMode === 'split' && !!activeLevel;   // #828: Split draws only the plan's storey
    viewer.current?.setVisibility(i => cats.has(i.category) && (i.level === null || (only ? (levelIndex.get(i.level) ?? 0) === ai : (levelIndex.get(i.level) ?? 0) <= ai)));
  }, [cats, activeLevel, levelIndex, scene, gen, props.viewMode]);
  useEffect(() => { viewer.current?.setXray(xray); }, [xray, gen]);
  useEffect(() => { viewer.current?.setTerrain(cats.has('site') ? siteCtx.terrain : null); }, [siteCtx.terrain, cats, gen]);
  const [tilesOn, setTilesOn] = useState(false);
  const tilesState = useTilesBackdrop(viewer.current, siteCtx, tilesOn && cats.has('site'), gen);
  useEffect(() => { viewer.current?.setEdges(edges); }, [edges, gen]);
  useEffect(() => { viewer.current?.setClip(clip, sectionOn ? section : null); }, [clip, sectionOn, section, gen]);
  useEffect(() => { viewer.current?.setHighlight(highlight ?? []); }, [highlight, scene, gen]);
  // the 3D side resizes with its box (ResizeObserver) – opening the pane keeps the camera

  // ---------- routed edits ----------
  const send = (owner: string, type: PlanCommandType, payload: PlanCommands[PlanCommandType], claim: ClaimInput, label: string) => {
    if (readOnly) return;
    const r = routeCommand(props, owner, type, payload as never, { claim, label });
    if (!r.ok) say(`Not saved: ${routeExplanation(r, t)}`);
    else report(`${label} – saved in ${ownerLabel(owner)}`);
  };
  const request = <K extends PlanCommandType>(owner: string | null, type: K, payload: PlanCommands[K], opts: { expression?: string; status?: string; label: string }) => {
    if (!owner) return;
    const claim: ClaimInput = { status: 'assumed', ...(opts.expression ? { expression: opts.expression } : {}) };
    if (opts.status === 'measured' || opts.status === 'ordered') {
      setPending({ owner, type, payload, expression: opts.expression, label: opts.label,
        reason: opts.status === 'measured' ? 'This value was measured on site.' : 'This value belongs to an ordered element.' });
      return;
    }
    send(owner, type, payload, claim, opts.label);
  };
  const decide = (c: ResistDecision) => {
    const p = pending; setPending(null);
    if (p && c !== 'cancel') send(p.owner, p.type, p.payload, claimForIntent(c, p.expression), p.label);
  };
  useEffect(() => { setPending(null); setHeightError(undefined); }, [selUrn]);

  const moveWall = (delta: number, expression: string) => {
    if (!sel?.wall || !delta) return;
    request(selOwner, 'floorplan.moveWall', { wall: sel.wall.id, delta }, { expression, status: ownerParamStatus(project, selOwner, 'walls.yaml', sel.wall.id, 'line') ?? sel.wall.status, label: `Wall ${sel.wall.id} moved ${delta > 0 ? '+' : ''}${delta} mm` });
  };

  // ---------- room / level heights (owner feedback R2): drag the ceiling or type '2880', '+50' ----------
  const roomCentroid = (poly: Pt[]): Pt => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
  const heights = sel?.room ? roomHeights(project, selOwner, sel.room.id, { levelCeiling: sel.level.ceiling, clear: sel.room.clearHeight }) : null;
  const setHeight = (raw: number, scope: HeightScope, expression?: string) => {
    if (!sel?.room || !heights) return;
    const value = snapHeight(raw);
    if (value < 1500 || value > 6000) { setHeightError('Type a height between 1 500 and 6 000 mm.'); return; }
    setHeightError(undefined);
    const cmd = heightCommand(scope, sel.room.id, value);
    const label = scope === 'room' ? `Clear height of ${sel.room.name || sel.room.id}: ${value} mm` : `Clear height of ${sel.level.name}: ${value} mm`;
    request(selOwner, cmd.type, cmd.payload as never, { ...(expression ? { expression } : {}), status: scope === 'room' ? heights.status : 'project', label });
  };
  const setLevelCeiling = (l: LevelInfo, raw: number, expression?: string) => {
    if (!l.owner) return;
    const value = snapHeight(raw);
    if (value < 1500 || value > 6000) { say('Type a height between 1 500 and 6 000 mm.'); return; }
    request(l.owner, 'floorplan.setLevel', { ceiling: value }, { ...(expression ? { expression } : {}), label: `Clear height of ${l.name}: ${value} mm` });
  };

  // a room's own 3D view (bathroom, room on its own floor): no roof offer – it is an interior, not a building
  const roomView = props.component.component.settings?.roomView === true;
  // height labels: always for the selected / hovered room; for every room of the shown level only with "Room heights"
  // or the cutaway / section box – decluttered in screen space (larger rooms first, overlaps and slivers dropped).
  const hoverRoom = hover && !sel?.room ? levels.flatMap(l => l.rooms.map(r => ({ l, r }))).find(x => x.r.urn === hover.pick) ?? null : null;
  // (not in a room's own 3D view: its cutaway is on from the start, and a height arrow stood in the middle of the room)
  const allHeights = heightsOn || ((cut !== null || sectionOn) && !roomView);
  const dims = useMemo(() => {
    const list: { key: string; at: P3; a: P3; b: P3; h: number; override: boolean; pinned: boolean; corners: P3[] }[] = [];
    const seen = new Set<string>();
    const add = (l: LevelInfo, r: LevelInfo['rooms'][number], pinned: boolean) => {
      if (seen.has(r.urn)) return; seen.add(r.urn);
      const c = roomCentroid(r.polygon as Pt[]), h = r.clearHeight ?? l.ceiling, z = mmToM(l.elevation);
      const a: P3 = [mmToM(c[0]), mmToM(c[1]), z], b: P3 = [a[0], a[1], mmToM(l.elevation + h)];
      const xs = r.polygon.map(p => mmToM(p[0])), ys = r.polygon.map(p => mmToM(p[1]));
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      list.push({ key: r.urn, at: [a[0], a[1], (a[2] + b[2]) / 2], a, b, h, pinned, override: r.clearHeight !== null && Math.abs(r.clearHeight - l.ceiling) > 0.5,
        corners: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] });
    };
    if (sel?.room) add(sel.level, sel.room, true);
    if (hoverRoom) add(hoverRoom.l, hoverRoom.r, true);
    if (allHeights) { const l = active ?? levels[0]; for (const r of l?.rooms ?? []) add(l!, r, false); }
    return list;
  }, [allHeights, sel?.room, sel?.level, hoverRoom?.r, active, levels]); // eslint-disable-line react-hooks/exhaustive-deps
  void poseTick;
  labelsLive.current = dims.length > 0;
  const dimLabels = (() => {
    const v = viewer.current; if (!v || !dims.length) return [];
    const el = v.renderer.domElement;
    const cands = dims.map(d => {
      const s0 = v.toScreen(d.at); if (!s0) return null;
      const cs = d.corners.map(p => v.toScreen(p)).filter((p): p is { x: number; y: number } => !!p);
      const ex: [number, number] = cs.length ? [Math.max(...cs.map(p => p.x)) - Math.min(...cs.map(p => p.x)), Math.max(...cs.map(p => p.y)) - Math.min(...cs.map(p => p.y))] : [0, 0];
      return { d, s: s0, c: { key: d.key, x: s0.x, y: s0.y, w: labelWidth(String(d.h)), h: 18, roomPx: ex, pinned: d.pinned } };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const keep = declutterLabels(cands.map(x => x.c), { w: el.clientWidth, h: el.clientHeight });
    return cands.filter(x => keep.has(x.d.key)).map(x => ({ ...x.d, s: x.s }));
  })();
  const dimKey = dimLabels.map(d => d.key).join('|');
  useEffect(() => { viewer.current?.setDims(dimLabels.map(d => ({ a: d.a, b: d.b }))); }, [dimKey, dims, gen]); // eslint-disable-line react-hooks/exhaustive-deps

  // gizmo for a selected wall, or the ceiling handle of a selected room (vertical)
  const gizmoWall = tool === 'select' && sel?.wall && selRoute.ok && !pending ? sel : null;
  const gizmoRoom = tool === 'select' && sel?.room && selRoute.ok && !pending ? sel : null;
  useEffect(() => {
    const v = viewer.current; if (!v) return;
    if (gizmoRoom?.room && heights) {
      const c = roomCentroid(gizmoRoom.room.polygon as Pt[]);
      v.setGizmo({ origin: [mmToM(c[0]), mmToM(c[1]), mmToM(gizmoRoom.level.elevation + heights.effective)], axis: 'z', reach: 0.6 });
      return;
    }
    if (!gizmoWall?.wall) { v.setGizmo(null); return; }
    const w = gizmoWall.wall, l = gizmoWall.level, [x0, y0, x1, y1] = w.rect;
    const top = l.elevation + w.zTop, zc = cutZ !== null ? Math.min(cutZ * 1000, top) : top;
    v.setGizmo({ origin: [mmToM((x0 + x1) / 2), mmToM((y0 + y1) / 2), mmToM(zc) + 0.25], axis: w.axis === 'x' ? 'y' : 'x', reach: Math.max(0.5, mmToM(w.thickness) + 0.35) });
  }, [gizmoWall?.wall, gizmoWall?.level, gizmoRoom?.room, heights?.effective, cutZ, gen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- model-owned elements: roofs edit in place; slabs and stairs are drafted, then saved ----------
  const topLevel = levels[levels.length - 1] ?? null;
  const [slab, setSlab] = useState<(SlabDraft & { loop?: Pt[] }) | null>(null);
  const [stair, setStair] = useState<StairDraft | null>(null);
  const [railing, setRailing] = useState<RailingDraft | null>(null);
  const [post, setPost] = useState<PostDraft | null>(null);
  const [pickStart, setPickStart] = useState(false);
  const ownIds = own ? [...own.roofs.flatMap(r => [r, ...(r.windows ?? [])]), ...own.slabs, ...own.stairs, ...(own.railings ?? []), ...(own.columns ?? [])].map(x => x.id) : [];
  const heightFrom = (from: string, to?: string) => {
    const a = levels.find(l => l.id === from), b = levels.find(l => l.id === to);
    return a && b ? b.elevation - a.elevation : floorToFloor(levels, from);
  };
  const newSlab = (): SlabDraft => { const l = planLevel ?? topLevel; return { id: nextId('SL', ownIds), level: l?.id ?? 'L0', thickness: l?.slab || 250, boundary: 'outer-core' }; };
  const newStair = (): StairDraft => {
    const l = planLevel ?? levels[0], ext = (l && levelExtent(l)) ?? [0, 0, 4000, 4000], next = l ? levels[levels.indexOf(l) + 1] : undefined;
    return { id: nextId('ST', ownIds), from: l?.id ?? 'L0', to: next?.id ?? '', kind: 'straight', start: [Math.round((ext[0] + ext[2]) / 20) * 10, Math.round((ext[1] + ext[3]) / 20) * 10], dir: '+x', turn: 'left', width: 1000, going: 280, risers: risersFor(l ? heightFrom(l.id, next?.id) : 2900) };
  };
  const newRailing = (): RailingDraft => ({ id: nextId('RL', ownIds), level: (planLevel ?? levels[levels.length - 1])?.id ?? 'L0', path: [], height: 1100, infill: 'bars' });
  const loadRailing = (id: string | null) => { const r = id && own?.railings?.find(x => x.id === id); setRailing(r ? { id: r.id, level: r.level, path: r.path.map(p => [p[0], p[1]] as [number, number]), height: r.height_mm, infill: r.infill } : newRailing()); };
  const loadPost = (id: string | null) => {
    const c = id && own?.columns?.find(x => x.id === id);
    setPost(c ? { id: c.id, level: c.level, shape: c.shape, size: c.size_mm, material: c.material, height: c.height_mm, at: [c.at[0], c.at[1]] }
      : { id: null, level: (planLevel ?? levels[0])?.id ?? 'L0', shape: post?.shape ?? 'square', size: post?.size ?? 150, material: post?.material ?? 'timber', ...(post?.height !== undefined ? { height: post.height } : {}) });
  };
  /** A post placed where the floor or the ground was clicked, with the settings in the panel (one command each). */
  const placePost = (q: Pt, onLevel?: string) => {
    if (!post || readOnly) return;
    const id = nextId('C', ownIds), level = onLevel && levels.some(l => l.id === onLevel) ? onLevel : post.level;
    put('model.putColumn', { id, level, at: [q[0], q[1]], shape: post.shape, size_mm: Math.round(post.size), material: post.material, ...(post.height !== undefined ? { height_mm: Math.round(post.height) } : {}) }, `Post ${id} placed`);
    setPost({ ...post, id, level, at: [q[0], q[1]] });
  };
  // the draft follows the model: undo / redo of a placed post's change, or of the post itself
  useEffect(() => {
    if (!post?.id) return;
    const c = own?.columns?.find(x => x.id === post.id);
    if (!c) { setPost(p => p && { ...p, id: null, at: undefined }); return; }
    const d: PostDraft = { id: c.id, level: c.level, shape: c.shape, size: c.size_mm, material: c.material, height: c.height_mm, at: [c.at[0], c.at[1]] };
    if (JSON.stringify(d) !== JSON.stringify({ ...post, height: post.height })) setPost(d);
  }, [own]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Panel edits of a placed post save at once; before the first click they only set what the next post gets. */
  const changePost = (d: PostDraft) => {
    setPost(d);
    if (d.id && d.at && !readOnly) put('model.putColumn', { id: d.id, level: d.level, at: d.at, shape: d.shape, size_mm: Math.round(d.size), material: d.material, ...(d.height !== undefined ? { height_mm: Math.round(d.height) } : {}) }, `Post ${d.id} changed`);
  };
  const loadSlab = (id: string | null) => { const r = id && own?.slabs.find(x => x.id === id); setSlab(r ? slabFromModel(r) : newSlab()); };
  const loadStair = (id: string | null) => { const r = id && own?.stairs.find(x => x.id === id); setStair(r ? stairFromModel(r, risersFor(heightFrom(r.from, r.to))) : newStair()); };
  useEffect(() => {
    if (tool === 'slab' && !slab) loadSlab(own?.slabs[0]?.id ?? null);
    if (tool === 'stair' && !stair) loadStair(own?.stairs[0]?.id ?? null);
    if (tool === 'railing' && !railing) loadRailing(null);
    // the Post tool opened from the ribbon starts a new post (its settings kept), never edits the last one placed
    if (tool === 'post' && !(ownSel && own?.columns?.some(c => c.id === ownSel))) loadPost(null);
    if (tool !== 'stair') setPickStart(false);
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  // picking a model-owned slab / stair opens its tool with that element (roofs are edited in Properties directly)
  useEffect(() => {
    if (!ownSel || !own) return;
    if (own.slabs.some(r => r.id === ownSel)) { loadSlab(ownSel); setTool('slab'); }
    else if (own.stairs.some(r => r.id === ownSel)) { loadStair(ownSel); setTool('stair'); }
    else if (own.railings?.some(r => r.id === ownSel)) { loadRailing(ownSel); setTool('railing'); }
    else if (own.columns?.some(r => r.id === ownSel)) { loadPost(ownSel); setTool('post'); }
  }, [selUrn]); // eslint-disable-line react-hooks/exhaustive-deps

  const levelById = (id: string | undefined) => levels.find(l => l.id === id);
  const slabLevel = levelById(slab?.level), stairLevel = levelById(stair?.from);
  const stairHeight = stair ? heightFrom(stair.from, stair.to || undefined) : 0;
  const slabRoom = slab?.room ? elements.get(slab.room)?.room : undefined;
  const slabCheck = slab ? slabPayload(slab, (slabRoom?.polygon as Pt[] | undefined) ?? slab.loop) : null;
  const slabPutOf = (d: SlabDraft & { loop?: Pt[] }, poly?: Pt[]) => { const r = slabPayload(d, poly ?? d.loop); return r.ok ? r.slab : null; };
  const stairPutOf = (d: StairDraft) => { const r = stairPayload(d); return r.ok ? r.stair : null; };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const savedSlab = slab && own?.slabs.find(r => r.id === slab.id);
  const slabDirty = !!slabCheck?.ok && (!savedSlab || !same(slabCheck.slab, slabPutOf(slabFromModel(savedSlab))));
  const savedRailing = railing && own?.railings?.find(r => r.id === railing.id);
  const railingPut = railing && railing.path.length >= 2 ? { id: railing.id, level: railing.level, path: railing.path, height_mm: Math.round(railing.height), infill: railing.infill } : null;
  const railingDirty = !!railingPut && (!savedRailing || !same(railingPut, { id: savedRailing.id, level: savedRailing.level, path: savedRailing.path, height_mm: savedRailing.height_mm, infill: savedRailing.infill }));
  const stairCheck = stair ? stairPayload(stair) : null;
  const savedStair = stair && own?.stairs.find(r => r.id === stair.id);
  const stairDirty = !!stairCheck?.ok && (!savedStair || !same(stairCheck.stair, stairPutOf(stairFromModel(savedStair, stairCheck.stair.risers ?? 0))));

  // ghost preview of the active tool (unsaved drafts only)
  useEffect(() => {
    const v = viewer.current; if (!v) return;
    if (tool === 'slab' && slab && slabLevel && slabDirty) {
      const ext = levelExtent(slabLevel), z1 = slabLevel.elevation + (slab.over ? slabLevel.ceiling + slab.thickness : 0), z0 = z1 - slab.thickness, poly = (slabRoom?.polygon as Pt[] | undefined) ?? slab.loop;
      if (slab.boundary === 'room' && poly) {
        const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
        v.setGhost(null, [{ min: [mmToM(Math.min(...xs)), mmToM(Math.min(...ys)), mmToM(z0)], max: [mmToM(Math.max(...xs)), mmToM(Math.max(...ys)), mmToM(z1)] }]);
      } else v.setGhost(null, ext ? [{ min: [mmToM(ext[0]), mmToM(ext[1]), mmToM(z0)], max: [mmToM(ext[2]), mmToM(ext[3]), mmToM(z1)] }] : []);
    } else if (tool === 'stair' && stair && stairLevel && stairHeight > 0 && stairDirty) {
      v.setGhost(null, stairPreview(stair, stairLevel.elevation, stairHeight));
    } else if (tool === 'railing' && railing && railing.path.length && (railingDirty || railing.path.length < 2)) {
      v.setGhost(null, railingGhost(railing, levelById(railing.level)?.elevation ?? 0));
    } else v.setGhost(null);
  }, [tool, slab, stair, railing, slabLevel, stairLevel, stairHeight, slabRoom, slabDirty, stairDirty, railingDirty, gen]); // eslint-disable-line react-hooks/exhaustive-deps

  const put = <K extends keyof ModelCommands>(type: K, payload: ModelCommands[K], label: string) => {
    if (readOnly) return;
    dispatch(type, payload as unknown as Json, { label });
    report(label);
  };
  const putRoof = (r: RoofPayload, level: string, label: string) => put('model.putRoof', toPutRoof(r, level), label);
  const applySlab = () => { if (slab && slabCheck?.ok) put('model.putSlab', slabCheck.slab, `Slab ${slab.id} saved`); };
  const applyStair = () => { if (stair && stairCheck?.ok) put('model.putStair', stairCheck.stair, `Stair ${stair.id} saved`); };
  const applyRailing = () => { if (railingPut) put('model.putRailing', railingPut, `Railing ${railingPut.id} saved`); };
  const removeOwn = (kind: 'roof' | 'slab' | 'stair' | 'railing' | 'post', id: string) => {
    put('model.removeElement', { kind: kind === 'post' ? 'column' : kind, id }, `${{ roof: 'Roof', slab: 'Slab', stair: 'Stair', railing: 'Railing', post: 'Post' }[kind]} ${id} deleted`);
    if (kind === 'slab') setSlab(null); if (kind === 'stair') setStair(null); if (kind === 'railing') setRailing(null); if (kind === 'post') setPost(null);
    select([]); setTool('select');
  };

  /** The Properties pane field for an on-object action ("Pitch", "Move", "Clear height" …). */
  const focusField = useStableFn((f: FocusField) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLInputElement | HTMLSelectElement>(`[${FOCUS_ATTR}="${f}"]`);
      if (el) { el.focus(); (el as HTMLInputElement).select?.(); return; }
      if (++tries < 12) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  /** "Roof shape": the roof made from the outline of the top level's walls (one undo step), then its Shape field. */
  const addRoof = () => {
    if (readOnly || !topLevel || roomView) return;
    const id = nextId('RF', ownIds);
    // ridge along the longer side – the same default the kernel and the sections use (D1)
    putRoof({ id, kind: 'gable', pitchDeg: 38, overhang: 500, ridgeAxis: defaultRidgeAxis(levelExtent(topLevel)) }, topLevel.id, `Roof ${id} added`);
    setTool('select'); select([ownUrn(id)]); focusField('shape');
  };
  const roofShape = () => {
    const first = own?.roofs[0];
    if (!first) { addRoof(); return; }
    setTool('select'); select([ownUrn(first.id)]); focusField('shape');
  };

  /** A clicked corner of the railing being drawn (plan mm); a click on the last point is ignored. */
  const addRailingPoint = (q: Pt) => setRailing(r => {
    if (!r) return r;
    const last = r.path[r.path.length - 1];
    return last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 50 ? r : { ...r, path: [...r.path, [q[0], q[1]]] };
  });

  // ---------- pointer handlers (kept current through a ref) ----------
  handlers.current = {
    pick: (i, p, e) => {
      if (pickStart && stair && p) { setStair({ ...stair, start: [Math.round(p[0] * 100) * 10, Math.round(p[1] * 100) * 10] }); setPickStart(false); return; }
      if (tool === 'railing' && railing && p && !readOnly) { addRailingPoint([Math.round(p[0] * 100) * 10, Math.round(p[1] * 100) * 10]); return; }
      if (tool === 'post' && post && p && !readOnly) { placePost([Math.round(p[0] * 100) * 10, Math.round(p[1] * 100) * 10], i?.level ?? undefined); return; }
      if (!i) { if (!e.shift && !e.ctrl) select([]); return; }
      if (e.shift || e.ctrl) select(selection.includes(i.pick) ? selection.filter(x => x !== i.pick) : [...selection, i.pick]);
      else select([i.pick]);
    },
    gizmo: (raw, done, m) => {
      if (sel?.room && heights && viewer.current) {
        // ceiling handle: live preview plane at the snapped height (10 mm; Shift 1 mm, Alt 50 mm)
        const v = viewer.current, step = m.shift ? 1 : m.alt ? 50 : 10;
        const next = snapHeight(heights.effective + raw, step), xs = sel.room.polygon.map(p => p[0]), ys = sel.room.polygon.map(p => p[1]);
        if (!done) {
          setHeightDrag(next);
          const z = mmToM(sel.level.elevation + next);
          v.setGhost(null, [{ min: [mmToM(Math.min(...xs)), mmToM(Math.min(...ys)), z - 0.004], max: [mmToM(Math.max(...xs)), mmToM(Math.max(...ys)), z + 0.004] }]);
          return;
        }
        v.setGhost(null); setHeightDrag(null);
        if (next !== heights.effective && next >= 1500 && next <= 6000) setHeight(next, heightScope);
        return;
      }
      const w = sel?.wall, v = viewer.current; if (!w || !v) return;
      const d = snapMm(raw, m.shift ? 'fine' : m.alt ? 'coarse' : 'normal');
      const hosted = sel!.level.openings.filter(o => o.host === w.id).map(o => o.urn);
      if (!done) {
        setDragDelta(d);
        v.setPreview([w.urn, ...hosted], w.axis === 'x' ? [0, mmToM(d), 0] : [mmToM(d), 0, 0]);
        return;
      }
      v.setPreview(null); setDragDelta(null);
      if (d) moveWall(d, (d > 0 ? '+' : '') + d);
    },
    box: (b, _done) => setSection(b),
  };

  // ---------- camera commands ----------
  const viewNamed = (k: NamedView) => viewer.current?.view(NAMED_VIEWS[k]);
  const frameSel = useStableFn(() => viewer.current?.frameSelection(selection));
  const fitAll = () => viewer.current?.frame();
  const home = useStableFn(() => viewer.current?.view(NAMED_VIEWS.isoSE));
  const camera: CameraView = topView ? 'top' : 'outside';
  /** Enter on the drawing: the main field of the selection in Properties. */
  const editSelection = () => {
    if (selRoof) focusField(effRoof(selRoof).kind === 'flat' ? 'shape' : 'pitch');
    else if (sel?.wall || sel?.opening) focusField('move');
    else if (sel?.room) focusField('height');
    else if (ownSel && own?.railings?.some(r => r.id === ownSel)) { loadRailing(ownSel); chooseTool('railing'); }
    else if (ownSel && own?.columns?.some(r => r.id === ownSel)) { loadPost(ownSel); chooseTool('post'); }
  };
  const onKey = useStableFn((e: KeyboardEvent<HTMLDivElement>) => {
    const v = viewer.current; if (!v || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = Math.PI / 12, k = e.key;
    let handled = true;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      const sx = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, sy = k === 'ArrowUp' ? 1 : k === 'ArrowDown' ? -1 : 0;
      if (e.shiftKey) v.panBy(sx * 0.08, sy * 0.08); else v.orbitBy(-sx * step, -sy * step);
    } else if (k === '+' || k === '=') v.zoomBy(0.85);
    else if (k === '-' || k === '_') v.zoomBy(1 / 0.85);
    else if (k === 'h' || k === 'H' || k === 'Home') home();
    else if (k === 't' || k === 'T') viewNamed('top');
    else if (k === 'x' || k === 'X') setXray(x => !x);
    else if (k === 'Enter' && selection.length === 1) editSelection();
    else if (k === 'Escape') { if (pickStart) setPickStart(false); else if (tool !== 'select') setTool('select'); else if (selection.length) select([]); else handled = false; }
    else handled = false;
    if (handled) e.preventDefault();
  });
  useEffect(() => frame?.onReveal?.(urns => { viewer.current?.frameSelection(urns); }), [frame]);

  // ---------- saved views ----------
  const pickOption = (group: string, id: string) => setChosen(prev => new Map(prev).set(group, id));
  const capturePng = () => {
    const v = viewer.current; if (!v) { say('The 3D view is not running – there is nothing to save.'); return; }
    try {
      const a = document.createElement('a');
      a.href = v.capture(); a.download = `${component.component.name || 'model'}-view.png`.replace(/[\\/:*?"<>|]+/g, '_');
      a.click();
      frame?.report?.('View snapshot saved (PNG).');
    } catch { say('The snapshot could not be saved.'); }
  };
  const saveView = (name: string) => {
    const v = viewer.current; if (!v || readOnly) return;
    const p = v.pose(), pos = [p.target[0] + p.dir[0] * p.distance, p.target[1] + p.dir[1] * p.distance, p.target[2] + p.dir[2] * p.distance] as V3;
    const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
    const view: SavedView = { id: `V${Date.now().toString(36)}`, name, camera: { target: toProject(p.target).map(r4) as V3, position: toProject(pos).map(r4) as V3, fovDeg: fovOfLens(lens), ...(correction ? { verticalCorrection: true } : {}) }, section: sectionOn && section ? section : null,
      categories: CATEGORIES.filter(c => cats.has(c)), level: activeLevel, cutaway: cut !== null, ...(xray ? { xray } : {}), ...(chosen.size ? { options: Object.fromEntries(chosen) } : {}) };
    savedViews.save(view);
  };
  const applyView = (sv: SavedView) => {
    const v = viewer.current;
    setCats(new Set(sv.categories)); setActiveLevel(sv.level && levelIndex.has(sv.level) ? sv.level : null); setXray(!!sv.xray);
    setSectionOn(!!sv.section); if (sv.section) setSection(sv.section);
    setLens(Math.round(lensOfFov(sv.camera.fovDeg))); setCorrection(!!sv.camera.verticalCorrection);
    if (sv.options) setChosen(prev => { const n = new Map(prev); for (const [g, o] of Object.entries(sv.options!)) if (scene.options.some(x => x.group === g)) n.set(g, o); return n; });
    if (sv.cutaway !== (cut !== null) && !readOnly) dispatch('model.setCut', { cut_mm: sv.cutaway ? 1600 : null });
    if (v) {
      const target = toViewer(sv.camera.target), pos = toViewer(sv.camera.position);
      const d: V3 = [pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]], dd = Math.hypot(...d) || 1;
      v.setPose({ target, dir: [d[0] / dd, d[1] / dd, d[2] / dd], distance: dd } as Pose);
    }
  };

  // ---------- toggles ----------
  const toggleSection = () => {
    const on = !sectionOn;
    if (on && !section) setSection(fitSection());
    setSectionOn(on);
    if (on) { setTool('section'); frame?.openPane?.('props'); }
    else if (tool === 'section') setTool('select');
  };
  const toggleCut = () => { if (!readOnly) dispatch('model.setCut', { cut_mm: cut ? null : 1600 }, { label: cut ? 'Cutaway off' : 'Cutaway at 1.6 m' }); };
  const chooseTool = (k: Tool) => {
    if (k === 'section') { toggleSection(); return; }
    setTool(k);
    if (k !== 'select') frame?.openPane?.('props');
  };

  // ---------- selection subject (labels, kind) ----------
  const finishItems = selUrn ? scene.items.filter(i => i.pick === selUrn && (i.category === 'finishes' || i.category === 'furniture') && (!i.option || chosen.get(i.option.group) === i.option.id)) : [];
  const finishRows = finishItems.map(i => ({ i, m: scene.materials.get(i.material) })).filter(x => x.m && x.m.kind && x.m.kind !== 'joint');
  const elementName = (urn: string): string | undefined => {
    const e = elements.get(urn), id = urn.startsWith(ownPrefix) ? urn.slice(ownPrefix.length) : null;
    if (id && own) {
      if (own.roofs.some(r => r.id === id)) return `Roof ${id}`;
      if (own.slabs.some(r => r.id === id) || id.startsWith('SL-')) return `Slab ${id}`;
      if (own.stairs.some(r => r.id === id)) return `Stair ${id}`;
      if (own.railings?.some(r => r.id === id)) return `Railing ${id}`;
      if (own.columns?.some(r => r.id === id)) return `Post ${id}`;
      if (own.roofs.some(r => (r.windows ?? []).some(w => w.id === id))) return `Roof window ${id}`;
    }
    if (e?.wall) return `Wall ${e.wall.id}`;
    if (e?.opening) return `${e.opening.type === 'window' ? 'Window' : e.opening.type === 'door' ? 'Door' : 'Opening'} ${e.opening.id}`;
    if (e?.room) return e.room.name ? `${e.room.name} (${e.room.id})` : `Room ${e.room.id}`;
    return undefined;
  };
  const selKind: SelKind | null = !selUrn ? null : selRoof ? 'roof' : ownSel && own?.slabs.some(s => s.id === ownSel) ? 'slab' : ownSel && own?.stairs.some(s => s.id === ownSel) ? 'stair' : ownSel && own?.railings?.some(s => s.id === ownSel) ? 'railing' : ownSel && own?.columns?.some(s => s.id === ownSel) ? 'post'
    : sel?.wall ? 'wall' : sel?.opening ? 'opening' : sel?.room ? 'room' : selItem || finishRows.length ? 'other' : null;
  const selTitle = selUrn ? elementName(selUrn) ?? ownerOfUrn(selUrn).element : '';
  const routedOwner = selKind === 'wall' || selKind === 'opening' || selKind === 'room' || selKind === 'other' ? (selOwner && selOwner !== myId ? selOwner : null) : null;
  const openOwner = routedOwner && props.openComponent ? () => props.openComponent!(routedOwner, selection) : undefined;
  const obj = objectActions({
    kind: selKind, title: selTitle, count: selection.length, readOnly,
    canEdit: selKind === 'roof' || selKind === 'slab' || selKind === 'stair' || selKind === 'railing' || selKind === 'post' ? true : selRoute.ok,
    whyNot: selRoute.ok ? undefined : routeExplanation(selRoute, t),
    focusField, fitSelection: frameSel, clear: () => select([]), openOwner,
    edit: () => { if (selKind === 'slab' && ownSel) { loadSlab(ownSel); chooseTool('slab'); } else if (selKind === 'stair' && ownSel) { loadStair(ownSel); chooseTool('stair'); } else if (selKind === 'railing' && ownSel) { loadRailing(ownSel); chooseTool('railing'); } else if (selKind === 'post' && ownSel) { loadPost(ownSel); chooseTool('post'); } },
    // a picked roof window is removed on its own; its roof stays
    remove: ownSel && selKind === 'roof' && selRoof && selRoof.id !== ownSel ? () => put('model.removeRoofWindow', { roof: selRoof.id, id: ownSel }, `Roof window ${ownSel} removed`)
      : ownSel && (selKind === 'roof' || selKind === 'slab' || selKind === 'stair' || selKind === 'railing' || selKind === 'post') ? () => removeOwn(selKind, selKind === 'roof' && selRoof ? selRoof.id : ownSel) : undefined,
  });
  const showToolbar = tool === 'select' && !pending && dragDelta === null && heightDrag === null && !pickStart;

  // ---------- the Properties pane ----------
  const roofFacts = (id: string) => {
    const r = own?.roofs.find(x => x.id === id), b = (outputs.building as { roofs?: { urn: string; outline: [number, number][]; pitchDeg: number; ridge_mm: number; parapet_mm?: number; planes?: { outline: [number, number][] }[] }[] } | undefined)?.roofs?.find(x => x.urn.endsWith(`#${id}`));
    const lvl = levelById(r?.level);
    const base = lvl ? lvl.elevation + lvl.wallTop : undefined;
    const e = r ? effRoof(r) : null;
    const tan = Math.tan(((e?.kind === 'flat' ? 0 : e?.pitchDeg ?? 0) * Math.PI) / 180);
    const polyArea = (o: [number, number][]) => Math.abs(o.reduce((a, p, i) => { const q = o[(i + 1) % o.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 / 1e6;
    // behind a parapet the roof is its inner area (the published outline includes the parapet ring)
    const planArea = e?.kind === 'flat' && b?.planes?.length ? b.planes.reduce((s, pl) => s + polyArea(pl.outline), 0) : b?.outline?.length ? polyArea(b.outline) : undefined;
    return {
      ridge: b?.ridge_mm, base, eave: base !== undefined && e ? base - e.overhang * tan : undefined,
      area: planArea !== undefined ? planArea / Math.cos(Math.atan(tan)) : undefined,
    };
  };
  /** The slopes a window can go on, read from the published roof planes (per-side roofs: the exact ones). */
  const roofWindowMisfits = new Set(((outputs.building as { problems?: { code: string; elements: string[] }[] } | undefined)?.problems ?? []).filter(p => p.code.startsWith('roof-window-')).flatMap(p => p.elements));
  const roofWindowSides = (id: string) => {
    const b = (outputs.building as { roofs?: { urn: string; planes?: { outline: [number, number][]; eq: [number, number, number] }[] }[] } | undefined)?.roofs?.find(x => x.urn.endsWith(`#${id}`));
    return sidesOf((b?.planes ?? []).map(p => ({ plan: p.outline, eq: p.eq })));
  };
  const routed = (ctxRO: boolean) => ({
    ownerLabel: ownerLabel(selOwner), canEdit: selRoute.ok, whyNot: selRoute.ok ? undefined : routeExplanation(selRoute, t), openOwner,
    pending: pending ? { reason: pending.reason } : null, decide, readOnly: readOnly || ctxRO,
  });
  const renderProps = (ctx: { mode: 'basic' | 'pro'; readOnly: boolean }) => {
    const c = { locale, mode: ctx.mode, readOnly: readOnly || ctx.readOnly };
    const OWN: RouteCheck = c.readOnly ? READ_ONLY_ROUTE : { ok: true, component: myId };
    const picker = (kind: 'slab' | 'stair' | 'railing' | 'post', current: string, list: { id: string }[], load: (id: string | null) => void) => (
      <span className="me-picker">
        <select aria-label={`${{ slab: 'Slab', stair: 'Stair', railing: 'Railing', post: 'Post' }[kind]} to edit`} value={list.some(x => x.id === current) ? current : ''} onChange={e => load(e.target.value || null)}>
          <option value="">+ new{list.some(x => x.id === current) ? '' : ` (${current})`}</option>
          {list.map(x => <option key={x.id} value={x.id}>{x.id}</option>)}
        </select>
        {list.some(x => x.id === current) && <Button size="sm" variant="danger" disabled={c.readOnly} onClick={() => removeOwn(kind, current)}>Delete</Button>}
      </span>);
    if (tool === 'slab' && slab) return <ToolProps title={`Slab ${slab.id}`} kind="Slab" tiered actions={picker('slab', slab.id, own?.slabs ?? [], loadSlab)}>
      <SlabPanel draft={slab} levels={levels} rooms={(slabLevel?.rooms ?? []).map(r => ({ urn: r.urn, label: `${r.id} ${r.name}` }))} t={t} locale={locale} route={OWN} dirty={slabDirty} onChange={d => setSlab({ ...d, ...(d.boundary === 'room' && !d.room ? { loop: slab.loop } : { loop: undefined }) })} onApply={applySlab}
        autoSlabs={own?.autoSlabs ?? true} onAutoSlabs={on => put('model.setAutoSlabs', { on }, on ? 'Automatic slabs on' : 'Automatic slabs off')}
        error={slabCheck && !slabCheck.ok ? (slabCheck.reason === 'no-room' ? 'Choose a room.' : 'Thickness 50–1000 mm.') : null} /></ToolProps>;
    if (tool === 'stair' && stair) return <ToolProps title={`Stair ${stair.id}`} kind="Stair" tiered actions={picker('stair', stair.id, own?.stairs ?? [], loadStair)}>
      <StairPanel draft={stair} levels={levels} t={t} locale={locale} route={OWN} dirty={stairDirty} picking={pickStart} onPick={() => setPickStart(p => !p)} onChange={setStair} onApply={applyStair} height={stairHeight} /></ToolProps>;
    if (tool === 'railing' && railing) return <ToolProps title={`Railing ${railing.id}`} kind="Railing" tiered actions={picker('railing', railing.id, own?.railings ?? [], loadRailing)}>
      <RailingPanel draft={railing} levels={levels} t={t} locale={locale} route={OWN} dirty={railingDirty} onChange={setRailing} onApply={applyRailing} /></ToolProps>;
    if (tool === 'post' && post) return <ToolProps title={post.id ? `Post ${post.id}` : 'New post'} kind="Post" tiered actions={picker('post', post.id ?? nextId('C', ownIds), own?.columns ?? [], loadPost)}>
      <PostPanel draft={post} levels={levels} t={t} locale={locale} route={OWN} wallTop={levelById(post.level)?.wallTop ?? 2700} onChange={changePost} /></ToolProps>;
    if (tool === 'section' && sectionOn && section) return <ToolProps title="Section box" kind="View" actions={<Button size="sm" onClick={toggleSection}>Turn off</Button>}>
      <SectionPanel box={section} t={t} locale={locale} onChange={setSection} onReset={() => setSection(fitSection())} /></ToolProps>;
    if (tool === 'views') return <ToolProps title="Saved views" kind="Present">
      <ViewsPanel views={savedViews.views} t={t} lens={lens} onLens={setLens} correction={correction} onCorrection={setCorrection} onSave={saveView} onApply={applyView} onDelete={savedViews.remove} legacy={savedViews.legacy} onImport={savedViews.importLegacy} readOnly={c.readOnly} /></ToolProps>;
    if (selection.length > 1) return <><FieldHeader title={`${selection.length} elements selected`} /><p className="ds-hint">Select one element to change it.</p><Button size="sm" onClick={frameSel}>Zoom to them</Button></>;
    if (!selUrn) {
      const r = own?.roofs[0];
      return <PartProps {...c} levels={levels} elementCount={scene.items.length}
        roof={r ? { id: r.id, label: `Roof ${r.id}: ${roofWords(r)}` } : null}
        canEditLevel={l => (c.readOnly ? false : canRoute(props, l.owner).ok)} setCeiling={(l, v, e) => setLevelCeiling(l, v, e)}
        roomView={roomView} addRoof={c.readOnly || !topLevel || roomView ? undefined : addRoof} editRoof={r ? () => { select([ownUrn(r.id)]); focusField(effRoof(r).kind === 'flat' ? 'shape' : 'pitch'); } : undefined}
        pending={pending ? { reason: pending.reason } : null} decide={decide}
        autoSlabs={own?.autoSlabs ?? true} onAutoSlabs={c.readOnly ? undefined : on => put('model.setAutoSlabs', { on }, on ? 'Automatic slabs on' : 'Automatic slabs off')}
        site={hasSiteContext(siteCtx) ? <div className="mh-editor me-props"><SitePanel t={t} locale={locale} ctx={siteCtx} visible={cats.has('site')} tilesOn={tilesOn} onTiles={setTilesOn} undulation={undulation} onUndulation={setUndulation} tiles={tilesState} /></div> : undefined} />;
    }
    if (selRoof) {
      const roofAxis = (id: string) => { const lv = levelById(id) ?? topLevel; return defaultRidgeAxis(lv ? levelExtent(lv) : null); };
      const payload = payloadOfRoof(selRoof as Parameters<typeof payloadOfRoof>[0]);
      return <RoofProps key={selRoof.id} {...c} roof={{ ...payload, level: selRoof.level }} levels={levels} defaultAxis={roofAxis(selRoof.level)} facts={roofFacts(selRoof.id)} put={putRoof}
        windows={selRoof.windows ?? []} misfits={roofWindowMisfits} windowSides={roofWindowSides(selRoof.id)} nextWindowId={nextRoofWindowId(own?.roofs ?? [])}
        putWindow={(w, label) => put('model.putRoofWindow', { roof: selRoof.id, ...w }, label)} removeWindow={id => put('model.removeRoofWindow', { roof: selRoof.id, id }, `Roof window ${id} removed`)} />;
    }
    if (sel?.wall) return <WallProps key={selUrn} {...c} {...routed(ctx.readOnly)} wall={sel.wall} level={sel.level} drag={dragDelta} move={moveWall}
      thickness={v => request(selOwner, 'floorplan.setThickness', { wall: sel.wall!.id, value: v }, { status: sel.wall!.status, label: `Wall ${sel.wall!.id}: thickness ${v} mm` })} />;
    if (sel?.opening) return <OpeningProps key={selUrn} {...c} {...routed(ctx.readOnly)} opening={sel.opening}
      move={(v, expression) => request(selOwner, 'floorplan.moveOpening', { opening: sel.opening!.id, delta: v }, { expression, status: ownerParamStatus(project, selOwner, 'openings.yaml', sel.opening!.id, 'along') ?? sel.opening!.status, label: `${sel.opening!.id} moved ${v > 0 ? '+' : ''}${v} mm` })} />;
    if (sel?.room && heights) return <RoomProps key={selUrn} {...c} {...routed(ctx.readOnly)} room={sel.room} level={sel.level} heights={heights} scope={heightScope} onScope={setHeightScope} drag={heightDrag} error={heightError}
      setHeight={(v, scope, e) => setHeight(v, scope, e)} />;
    if (finishRows.length) {
      const mm = (v: number) => Math.round(v * 1000);
      const kindLabel = (k?: string) => ({ tile: 'Tiles', board: 'Boards', panel: 'Panels', paint: 'Paint', plaster: 'Plaster', product: 'Fixture' } as Record<string, string>)[k ?? ''] ?? k ?? '';
      const el = ownerOfUrn(selUrn).element;
      return <SurfaceProps title={finishRows[0].m!.kind === 'product' ? `Fixture ${el}` : `Surface ${el}`} zoom={frameSel}
        rows={finishRows.map(({ i, m }) => [`${kindLabel(m!.kind)}${i.option ? ` · option ${i.option.id}` : ''}`,
          `${m!.productName ?? m!.product ?? '—'}${m!.tile ? ` · ${mm(m!.tile[0])}×${mm(m!.tile[1])} mm` : ''}${m!.joint ? ` · joint ${mm(m!.joint.width)} mm` : ''}${m!.map ? '' : ' · no texture (product colour)'}`] as [string, string])} />;
    }
    return <><FieldHeader title={selTitle} kind="Element" /><p className="ds-hint">{`Made from ${ownerLabel(selOwner)}.`}</p>{openOwner && <Button size="sm" variant="ghost" onClick={openOwner}>Open the floor plan</Button>}</>;
  };
  const propsSubtitle = tool === 'slab' ? 'Slab tool' : tool === 'stair' ? 'Stair tool' : tool === 'railing' ? 'Railing tool' : tool === 'post' ? 'Post tool' : tool === 'section' && sectionOn ? 'Section box of the 3D view' : tool === 'views' ? 'Camera views of this model'
    : selection.length > 1 ? `${selection.length} elements selected in 3D` : !selUrn ? 'The building model – nothing selected'
    : selKind === 'roof' ? 'Roof selected in 3D' : selKind === 'wall' ? 'Wall selected in 3D' : selKind === 'opening' ? 'Opening selected in 3D' : selKind === 'room' ? 'Room selected in 3D' : 'Element selected in 3D';

  // ---------- the List pane ----------
  const listItems = useMemo(() => ({
    roofs: (own?.roofs ?? []).map(r => ({ urn: ownUrn(r.id), id: r.id, label: `Roof ${r.id}`, value: roofWords(r) })),
    slabs: (own?.slabs ?? []).map(s => ({ urn: ownUrn(s.id), id: s.id, label: `Slab ${s.id}`, value: `${s.thickness_mm.value} mm` })),
    stairs: (own?.stairs ?? []).map(s => ({ urn: ownUrn(s.id), id: s.id, label: `Stair ${s.id}` })),
    railings: (own?.railings ?? []).map(r => ({ urn: ownUrn(r.id), id: r.id, label: `Railing ${r.id}`, value: `${r.height_mm} mm` })),
    posts: (own?.columns ?? []).map(c => ({ urn: ownUrn(c.id), id: c.id, label: `Post ${c.id}`, value: `${c.shape === 'round' ? 'ø' : ''}${c.size_mm} mm ${c.material}` })),
    rooms: levels.flatMap(l => l.rooms.map(r => ({ urn: r.urn, id: r.id, label: `${r.name || r.id}${levels.length > 1 ? ` · ${l.name}` : ''}`, area: r.area }))),
  }), [own, levels, ownUrn]);

  // ---------- chrome ----------
  const levelOpts = levels.map(l => ({ value: l.id, label: l.name }));
  const pct = zoomPct;
  const roofCount = own?.roofs.length ?? 0;
  const hint = pending ? 'This value is protected – choose in Properties how to change it.'
    : pickStart ? 'Click on a floor where the stair starts. Esc cancels.'
    : dragDelta !== null ? `Moving the wall ${dragDelta > 0 ? '+' : ''}${dragDelta} mm. Shift moves in 1 mm steps, Alt in 50 mm.`
    : heightDrag !== null ? `Clear height ${heightDrag} mm.`
    : tool === 'slab' ? 'Set the slab in Properties, then save it.'
    : tool === 'stair' ? 'Set the stair in Properties, then save it.'
    : tool === 'railing' ? 'Click on a floor to add the corners of the railing, then save it in Properties.'
    : tool === 'post' ? 'Click on a floor or the ground to place a post. Its size and material are in Properties.'
    : tool === 'section' ? 'Drag the blue handles of the box, or type its limits in Properties.'
    : tool === 'views' ? 'Set up the camera, then save the view in Properties.'
    : selection.length === 1 ? `Selected: ${selTitle}. Enter edits it in Properties; arrows keep orbiting.`
    : selection.length > 1 ? `${selection.length} elements selected.`
    : 'Drag to orbit or use the arrow keys. Click a wall, room or the roof to select it.';
  const summary = `Building model in 3D: ${levels.length} level${levels.length === 1 ? '' : 's'}${levels.length ? ` (${levels.map(l => l.name).join(', ')})` : ''}, ${roofCount ? `${roofCount} roof${roofCount === 1 ? '' : 's'}` : 'no roof'}, ${scene.items.length} elements.`
    + (selection.length === 1 ? ` Selected: ${selTitle}.` : selection.length ? ` ${selection.length} elements selected.` : '')
    + ' The List pane lists the roofs, slabs, stairs and rooms.';

  useEditorChrome(props, () => buildModelChrome({
    tool, readOnly, hasLevels: levels.length > 0, hasBounds: !!scene.bounds, hasRoof: roofCount > 0, sectionOn, layout, camera,
    levels: levelOpts, level: activeLevel ?? '',
    roomView,
    view: { cut: !!cut, edges, xray, heights: heightsOn, tier: tierPref, autoTier: deviceTier(), tiles: siteCtx.tiles ? tilesOn : null },
    categories: CATEGORIES.map(c => ({ id: c, label: CAT_LABEL[c], on: cats.has(c) })),
    namedViews: (Object.keys(NAMED_VIEWS) as NamedView[]).map(k => ({ id: k, label: VIEW_LABEL[k] })),
    options: scene.options.map(g => ({ group: g.group, label: g.label, options: g.options.map(o => ({ id: o.id, name: o.name, on: chosen.get(g.group) === o.id })) })),
    zoomPercent: pct, hasSelection: selection.length > 0,
    status: {
      hint,
      facts: [
        ...(activeLevel ? [{ id: 'level', text: levels.find(l => l.id === activeLevel)?.name ?? activeLevel }] : []),
        ...(cut ? [{ id: 'cut', text: 'Cutaway 1.6 m' }] : []),
        { id: 'elements', text: `${scene.items.length} 3D elements`, pro: true },
        ...(readOnly ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : []),
      ],
    },
    summary,
    objectToolbar: showToolbar ? obj.toolbar : null,
    panes: {
      props: { subtitle: propsSubtitle, render: ctx => <div className="mh-editor me-paneprops">{renderProps(ctx)}</div> },
      list: { subtitle: 'Roofs, slabs, stairs, railings, posts and rooms', render: () => <ModelList {...listItems} selected={selUrn} locale={locale} onAddRoof={readOnly || !topLevel || roomView ? undefined : addRoof}
        onSelect={u => { setTool('select'); select([u]); requestAnimationFrame(() => viewer.current?.frameSelection([u])); }} /> },
    },
    elementLabel: (u: Urn) => elementName(u),
  }, {
    tool: chooseTool, roofShape, toggleSection, snapshot: capturePng,
    openPane: p => frame?.openPane?.(p),
    camera: v => (v === 'top' ? viewNamed('top') : home()),
    namedView: id => viewNamed(id as NamedView),
    level: id => setActiveLevel(id || null),
    layout: setLayout,
    toggle: v => { if (v === 'cut') toggleCut(); else if (v === 'edges') setEdges(e => !e); else if (v === 'xray') setXray(x => !x); else if (v === 'heights') setHeightsOn(x => !x); else setTilesOn(x => !x); },
    tier: p => chooseTier(p),
    category: id => setCats(s0 => { const n = new Set(s0); const c = id as Category; if (n.has(c)) n.delete(c); else n.add(c); return n; }),
    option: pickOption,
    zoomIn: () => viewer.current?.zoomBy(0.8), zoomOut: () => viewer.current?.zoomBy(1.25), fit: fitAll, fitSelection: frameSel,
  }));

  // on-object toolbar position: the selection's screen box, relative to the host's canvas area (own channel)
  const lastAnchor = useRef('');
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null, el = host.current;
    let a: { x: number; y: number; width: number; height: number } | null = null;
    const v = viewer.current;
    if (area && el && v && selection.length && showToolbar && layout !== '2d') {
      const b = v.screenBoxOf(selection);
      if (b) {
        const off = el.getBoundingClientRect(), ar = area.getBoundingClientRect();
        a = { x: Math.round(off.left - ar.left + b.x), y: Math.round(off.top - ar.top + area.scrollTop + b.y), width: Math.round(b.width), height: Math.round(b.height) };
      }
    }
    const k = JSON.stringify(a);
    if (k !== lastAnchor.current) { lastAnchor.current = k; frame.setObjectAnchor(a); }
  });

  const show3d = layout !== '2d', show2d = layout !== '3d';
  const stairOverlay = tool === 'stair' && stair && stair.from === planLevel?.id ? { path: stairPath(stair), width: stair.width } : undefined;
  const firstPlan = levels.find(l => l.owner)?.owner;

  return (
    <div className="me-root" ref={root}>
      <div className={`me-body mode-${layout}`}>
        {show2d && (
          <div className="me-view2d">
            {levels.length > 1 && (
              <div className="me-levels" role="group" aria-label="Plan level">
                {levels.map(l => <button key={l.id} type="button" aria-pressed={planLevel?.id === l.id} className={planLevel?.id === l.id ? 'on' : ''} onClick={() => setActiveLevel(l.id)}>{l.name}</button>)}
              </div>)}
            <Plan2D level={planLevel} selection={selection} highlight={highlight} locale={locale} onSelect={u => select(u ? [u] : [])}
              pickPoint={pickStart || ((tool === 'railing' || tool === 'post') && !readOnly)} onPoint={p => { if (tool === 'railing' && !pickStart) { addRailingPoint(p); return; } if (tool === 'post' && !pickStart) { placePost(p, planLevel?.id); return; } if (stair) setStair({ ...stair, start: p }); setPickStart(false); }}
              overlay={stairOverlay} section={sectionOn ? section : null} />
          </div>)}
        <div className="me-view3d" style={show3d ? undefined : { display: 'none' }}>
          <ModelCanvas hostRef={host} onKey={onKey} />
          {glError && <div className="me-state"><StateView kind="error" text={glError.text} details={glError.details}
            primary={{ label: 'Try again', onClick: () => { setGlError(null); setGlTry(x => x + 1); }, testId: 'me-gl-retry' }}
            secondary={firstPlan && props.openComponent ? { label: 'Open the floor plan', onClick: () => props.openComponent!(firstPlan, []) } : undefined} /></div>}
          {!glError && !outputs.scene && <div className="me-state"><StateView kind="empty" compact text="The model is built from the floor plans. Connect a floor plan in Dependencies to see the building in 3D." /></div>}
          {dimLabels.map(d => (
            <span key={d.key} className={`me-dim${d.override ? ' me-dim--override' : ''}`} style={{ left: d.s!.x, top: d.s!.y }}
              title={d.override ? 'Clear height – this room only' : 'Clear height – level default'}>
              {(heightDrag !== null && sel?.room?.urn === d.key ? heightDrag : d.h).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB')}
            </span>))}
          {phone && tier === 'high' && !perfOpen && <div className="me-banner me-banner--action" role="status" data-testid="me-heavy">
            3D quality is set to shadows and ambient light, which is slow on a phone.
            <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={() => { chooseTier('auto'); setLiteChoice(null); try { localStorage.removeItem('myhouse.model.lite'); } catch { /* private mode */ } }} data-testid="me-heavy-fix">Use phone quality</button>
          </div>}
          {phone && <button type="button" className="me-perf-btn" aria-expanded={perfOpen} onClick={() => setPerfOpen(o => !o)} data-testid="me-perf">Speed info</button>}
          {perfOpen && phone && <div className="me-perf" role="status" data-testid="me-perf-panel">
            <b>3D speed</b>
            <span>{perf?.fps ? `${perf.fps} frames/s while turning` : 'Turn the model to measure'}</span>
            <span>Graphics: {perf?.gpu ?? '…'}</span>
            <span>Resolution {perf?.canvas ?? '…'} · ×{perf?.dpr ?? '…'} · {perf?.calls ?? 0} draws · {perf?.triangles ?? 0} triangles</span>
            <span>{perf?.tier === 'low' ? 'Phone' : 'Computer'} mode · build {__BUILD__}{tierPref !== 'auto' ? ` · quality set by hand (${tierPref === 'high' ? 'shadows' : 'light'})` : ''}</span>
            {tier === 'high' && <button type="button" className="ds-btn ds-btn--sm" onClick={() => { chooseTier('auto'); setLiteChoice(null); try { localStorage.removeItem('myhouse.model.lite'); } catch { /* private mode */ } }} data-testid="me-perf-auto">Use phone quality</button>}
            <label><input type="checkbox" checked={lite} onChange={e => setLite(e.target.checked)} data-testid="me-lite" /> Lite drawing (faster, a bit flatter)</label>
          </div>}
          <LiveViewCube store={dirStore} locale="en" onView={d => viewer.current?.view(d)} onHome={home} />
          {dragDelta !== null && <div className="me-dragchip" aria-hidden="true">Δ {dragDelta > 0 ? '+' : ''}{dragDelta} mm</div>}
          {hover && dragDelta === null && <div className="me-hover" aria-hidden="true">{elementName(hover.pick) ?? ownerOfUrn(hover.pick).element}</div>}
          {tilesState.status === 'on' && <div className="me-attribution" role="note">{tilesState.attribution || 'Google'}</div>}
          {pickStart && <div className="me-banner" role="status">Click on a floor where the stair starts (Esc cancels).</div>}
        </div>
      </div>
    </div>);
}

/** A value that changes many times a second, read by one small component only (useSyncExternalStore). */
function liveValue<T>(initial: T) {
  let v = initial; const subs = new Set<() => void>();
  return { get: () => v, set: (n: T) => { v = n; for (const f of subs) f(); }, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; } };
}
function LiveViewCube({ store, ...rest }: { store: ReturnType<typeof liveValue<V3>> } & Omit<Parameters<typeof ViewCube>[0], 'dir'>) {
  const dir = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <ViewCube dir={dir} {...rest} />;
}
