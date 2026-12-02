// Building model 3D editor (E16-F01-S02..S05, E16-F02-S01..S03, E07-F01-S03 editor side).
// The model's own Scene3D output, composed by URN (scene/composer.ts) in an on-demand three.js viewer; CAD
// navigation with a view cube and keyboard alternatives; split 2D/3D with shared selection and a per-level cutaway;
// pick a wall and move it in place – the edit is routed by URN to the floor plan that owns it (dispatchTo).
import './model.css';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ClaimInput, EditorProps, Json, ParsedLength } from '../../../sdk';
import { claimForIntent, frameOf, readPart, type FrameRibbonGroup, type FrameRibbonTab } from '../../../sdk';
import { L, type ResistDecision } from '../../../sdk/ui';
import { MODEL, ModelPart, type P3 } from '../model';
import { CATEGORIES, defaultOptions, normaliseScene, ownerOfUrn, type Category, type SceneItem } from '../scene/adapter';
import { NAMED_VIEWS, POLE, snapMm, type NamedView, type Pose } from '../scene/camera';
import { intersectBoxes, OPEN_BOX, type ClipBox } from '../scene/caps';
import { toProject, toViewer, type V3 } from '../scene/geometry';
import { applyLevelDefs, floorToFloor, levelExtent, levelsFromInputs, type LevelInfo } from '../scene/levels';
import { defaultRoof, nextId, roofFromModel, roofPayload, roofPreview, slabFromModel, slabPayload, toPutRoof, type RoofDraft, type SlabDraft } from '../scene/roof';
import { declutterLabels, labelWidth } from '../scene/labels';
import { heightCommand, resolveHeight, roomHeights, snapHeight, type HeightScope } from '../scene/heights';
import { canRoute, ownerParamStatus, routeCommand, type ModelCommands, type PlanCommands, type PlanCommandType, type Pt, type RouteCheck } from '../scene/routing';
import { risersFor, stairFromModel, stairPath, stairPayload, stairPreview, type StairDraft } from '../scene/stair';
import { fovOfLens, lensOfFov, type SavedView } from '../scene/views';
import { ModelViewer, deviceTier, prefersReducedMotion, type Tier } from '../scene/viewer';
import { Seg } from './fields';
import { HeightPanel, LevelHeights } from './HeightPanel';
import { SitePanel, useTilesBackdrop } from './SitePanel';
import { DEFAULT_UNDULATION_M, hasSiteContext, siteContextFromInputs, withContext } from '../scene/site';
import { OpeningPanel, OwnerBanner, RoofPanel, Section, SectionPanel, SlabPanel, StairPanel, ViewsPanel, WallPanel } from './Panels';
import { Plan2D } from './Plan2D';
import { useSavedViews } from './useSavedViews';
import { ViewCube } from './ViewCube';

type Mode = '3d' | 'split' | '2d';
type Tool = 'select' | 'roof' | 'slab' | 'stair' | 'section' | 'views';
interface Pending { owner: string; type: PlanCommandType; payload: PlanCommands[PlanCommandType]; expression?: string; reason: string; label: string }

const CAT_LABEL: Record<Category, { pl: string; en: string }> = {
  structure: { pl: 'Konstrukcja', en: 'Structure' }, roof: { pl: 'Dach', en: 'Roof' }, openings: { pl: 'Otwory', en: 'Openings' }, finishes: { pl: 'Wykończenia', en: 'Finishes' },
  furniture: { pl: 'Meble', en: 'Furniture' }, services: { pl: 'Instalacje', en: 'Services' }, site: { pl: 'Teren', en: 'Site' }, annotation: { pl: 'Opisy', en: 'Annotations' },
};
const VIEW_LABEL: Record<NamedView, { pl: string; en: string }> = {
  top: { pl: 'Góra (rzut)', en: 'Top (plan)' }, bottom: { pl: 'Dół', en: 'Bottom' }, front: { pl: 'Przód (od +Y)', en: 'Front (from +Y)' }, back: { pl: 'Tył (od −Y)', en: 'Back (from −Y)' },
  left: { pl: 'Lewo (od −X)', en: 'Left (from −X)' }, right: { pl: 'Prawo (od +X)', en: 'Right (from +X)' },
  isoSE: { pl: 'Izometria PD-W', en: 'Iso SE' }, isoSW: { pl: 'Izometria PD-Z', en: 'Iso SW' }, isoNE: { pl: 'Izometria PN-W', en: 'Iso NE' }, isoNW: { pl: 'Izometria PN-Z', en: 'Iso NW' },
};
/** 24×24 stroke icons (path data) for the frame ribbon. */
const ICONS = {
  plan: 'M4 4h16v16H4zM4 12h9M13 4v16', cube: 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8', split: 'M4 5h16v14H4zM12 5v14',
  roof: 'M3 12 12 4l9 8M5 10v10h14V10', slab: 'M3 10h18v4H3z', stair: 'M4 20h4v-4h4v-4h4V8h4', open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  levels: 'M4 18h16M4 13h16M4 8h16', level: 'M4 12h16', cut: 'M3 12h18M6 8l6-4 6 4M6 16l6 4 6-4', frame: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  top: 'M12 4v16M8 8l4-4 4 4', front: 'M4 6h16v12H4z', edges: 'M4 4h16v16H4zM4 4l16 16', xray: 'M12 5c-5 0-9 7-9 7s4 7 9 7 9-7 9-7-4-7-9-7zM12 9v6',
  views: 'M4 7h12v12H4zM8 3h12v12', options: 'M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7z', quality: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', png: 'M4 5h16v14H4zM8 13l3-3 5 5M14 11l2-2 4 4', pane: 'M4 4h16v16H4zM15 4v16', box: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10', category: 'M4 6h16M4 12h10M4 18h6',
};
const isPhone = () => typeof window !== 'undefined' && window.innerWidth < 768;
type TierPref = 'auto' | Tier;
const TIER_KEY = 'myhouse.model.tier';
const readTier = (): TierPref => { try { const v = globalThis.localStorage?.getItem(TIER_KEY); return v === 'high' || v === 'low' ? v : 'auto'; } catch { return 'auto'; } };
const mmToM = (v: number) => v / 1000;

export default function ModelEditor(props: EditorProps) {
  const { component, outputs, inputs, locale, dispatch, selection, select, project } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const highlight = frame?.highlight;
  const part = readPart<ModelPart>(component.parts, MODEL);
  const cut = part.cut_mm;
  const myId = component.component.id;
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
  const scene = useMemo(() => normaliseScene(withContext(outputs.scene, siteCtx.scene), bands), [outputs.scene, siteCtx.scene, bands]);

  // ---------- view state ----------
  const [mode, setMode] = useState<Mode>(() => (isPhone() ? '3d' : 'split'));
  const [activeLevel, setActiveLevel] = useState<string | null>(null);
  const [cats, setCats] = useState<Set<Category>>(() => new Set(CATEGORIES));
  const [xray, setXray] = useState(false);
  const [edges, setEdges] = useState(true);
  const [tool, setTool] = useState<Tool>('select');
  const [sectionOn, setSectionOn] = useState(false);
  const [section, setSection] = useState<ClipBox | null>(null);
  const [dir, setDir] = useState<V3>(NAMED_VIEWS.isoSE);
  const [pending, setPending] = useState<Pending | null>(null);
  const [poseTick, setPoseTick] = useState(0);
  const poseRaf = useRef(0);
  const [heightScope, setHeightScope] = useState<HeightScope>('room');
  const [heightsOn, setHeightsOn] = useState(false);
  const [heightDrag, setHeightDrag] = useState<number | null>(null);
  const [dragDelta, setDragDelta] = useState<number | null>(null);
  const [hover, setHover] = useState<SceneItem | null>(null);
  const [status, setStatus] = useState('');
  const [glError, setGlError] = useState<string | null>(null);
  const [paneOpen, setPaneOpen] = useState(() => !isPhone());
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<ModelViewer | null>(null);
  const savedViews = useSavedViews(props);
  // ---------- lighting tier (E16-F02-S04): auto by device, overridable (kept in this browser) ----------
  const [tierPref, setTierPref] = useState<TierPref>(readTier);
  const tier: Tier = tierPref === 'auto' ? deviceTier() : tierPref;
  const chooseTier = (p: TierPref) => { setTierPref(p); try { globalThis.localStorage?.setItem(TIER_KEY, p); } catch { /* storage blocked */ } };
  const [gen, setGen] = useState(0);                       // bumps when the viewer is (re)created
  // ---------- options A/B/C of the finishes (view-side switch; the decision itself belongs to the cladding) ----------
  const [chosen, setChosen] = useState<Map<string, string>>(() => defaultOptions(scene.options));
  useEffect(() => {
    // new groups get their active option; known choices are kept while the option still exists
    setChosen(prev => { const d = defaultOptions(scene.options); for (const [g, o] of prev) if (scene.options.some(x => x.group === g && x.options.some(y => y.id === o))) d.set(g, o); return d; });
  }, [scene.options]);
  const [lens, setLens] = useState(35);
  const [correction, setCorrection] = useState(true);
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => { const on = () => setPhone(isPhone()); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  useEffect(() => { if (phone && mode === 'split') setMode('3d'); }, [phone, mode]);

  const levelIndex = useMemo(() => new Map(levels.map((l, i) => [l.id, i])), [levels]);
  const active = levels.find(l => l.id === activeLevel) ?? null;
  const planLevel = active ?? levels[0] ?? null;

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
  const READ_ONLY: RouteCheck = { ok: false, reason: 'read-only' };
  const selRoute: RouteCheck = readOnly ? READ_ONLY : canRoute(props, selOwner);

  const ownerLabel = (owner: string | null) => {
    if (!owner) return t('nieznany', 'unknown');
    if (owner === myId) return t('Ten model budynku', 'This building model');
    const c = project?.components?.[owner]?.component;
    const lvl = levels.find(l => l.owner === owner);
    const typeName = c?.type.id === 'myhouse.floorplan' ? t('Rzut kondygnacji', 'Floor plan') : t('Składnik', 'Component');
    return `${typeName} · ${c?.name ?? lvl?.name ?? owner}`;
  };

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
  const selRef = useRef(selection);
  selRef.current = selection;
  const handlers = useRef<{ pick(i: SceneItem | null, p: P3 | null, e: { shift: boolean; ctrl: boolean }): void; gizmo(d: number, done: boolean, m: { shift: boolean; alt: boolean }): void; box(b: ClipBox, done: boolean): void }>(null!);

  useEffect(() => {
    const el = host.current; if (!el) return;
    let v: ModelViewer;
    try {
      v = new ModelViewer(el, {
        tier, reducedMotion: prefersReducedMotion(), resolve: path => { try { return props.blobUrl(path) || null; } catch { return null; } },
        events: {
          onPick: (i, p, e) => handlers.current.pick(i, p, e),
          onHover: i => setHover(i),
          onPose: p => { setDir(p.dir); if (!poseRaf.current) poseRaf.current = requestAnimationFrame(() => { poseRaf.current = 0; setPoseTick(k => k + 1); }); },
          onGizmoDrag: (d, done, m) => handlers.current.gizmo(d, done, m),
          onBoxDrag: (b, done) => handlers.current.box(b, done),
          onContextLost: () => setGlError(t('Przeglądarka zwolniła kontekst grafiki 3D. Odśwież stronę.', 'The browser dropped the 3D graphics context. Reload the page.')),
        },
      });
    } catch {
      setGlError(t('Ta przeglądarka nie obsługuje WebGL – widok 3D jest niedostępny. Rzut 2D działa.', 'This browser has no WebGL – the 3D view is unavailable. The 2D plan works.'));
      return;
    }
    viewer.current = v;
    v.setLens(fovOfLens(lens));
    setGen(g => g + 1);
    (window as unknown as { __modelViewer?: ModelViewer }).__modelViewer = v;           // test/debug hook
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => v.setReducedMotion(mq.matches);
    mq?.addEventListener?.('change', onMq);
    return () => { const pose = v.pose(); mq?.removeEventListener?.('change', onMq); v.dispose(); viewer.current = null; lastPose.current = pose; delete (window as unknown as { __modelViewer?: ModelViewer }).__modelViewer; };
  }, [tier]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastPose = useRef<Pose | null>(null);

  useEffect(() => { const v = viewer.current; if (!v) return; v.setScene(scene); if (lastPose.current) { v.setPose(lastPose.current, false); lastPose.current = null; } }, [scene, gen]);
  useEffect(() => { viewer.current?.setOptions(chosen); }, [chosen, scene, gen]);
  useEffect(() => { viewer.current?.setLens(fovOfLens(lens)); }, [lens, gen]);
  useEffect(() => { viewer.current?.setSelection(selection); }, [selection, scene, gen]);
  useEffect(() => {
    const ai = activeLevel ? levelIndex.get(activeLevel) ?? Infinity : Infinity;
    viewer.current?.setVisibility(i => cats.has(i.category) && (i.level === null || (levelIndex.get(i.level) ?? 0) <= ai));
  }, [cats, activeLevel, levelIndex, scene, gen]);
  useEffect(() => { viewer.current?.setXray(xray); }, [xray, gen]);
  useEffect(() => { viewer.current?.setTerrain(cats.has('site') ? siteCtx.terrain : null); }, [siteCtx.terrain, cats, gen]);
  const [tilesOn, setTilesOn] = useState(false);
  const tilesState = useTilesBackdrop(viewer.current, siteCtx, tilesOn && cats.has('site'), gen);
  useEffect(() => { viewer.current?.setEdges(edges); }, [edges, gen]);
  useEffect(() => { viewer.current?.setClip(clip, sectionOn ? section : null); }, [clip, sectionOn, section, gen]);
  // the 3D side resizes when the split changes – nothing to do (ResizeObserver)

  // ---------- routed edits ----------
  const send = (owner: string, type: PlanCommandType, payload: PlanCommands[PlanCommandType], claim: ClaimInput, label: string) => {
    if (readOnly) return;
    const r = routeCommand(props, owner, type, payload as never, { claim, label });
    if (!r.ok) setStatus(t('Nie można zapisać: ', 'Cannot save: ') + r.reason);
    else setStatus(t(`Zapisano w: ${ownerLabel(owner)}`, `Saved to: ${ownerLabel(owner)}`));
  };
  const request = <K extends PlanCommandType>(owner: string | null, type: K, payload: PlanCommands[K], opts: { expression?: string; status?: string; label: string }) => {
    if (!owner) return;
    const claim: ClaimInput = { status: 'assumed', ...(opts.expression ? { expression: opts.expression } : {}) };
    if (opts.status === 'measured' || opts.status === 'ordered') {
      setPending({ owner, type, payload, expression: opts.expression, label: opts.label,
        reason: opts.status === 'measured' ? t('Ta wartość jest zmierzona na budowie.', 'This value was measured on site.') : t('Ta wartość dotyczy zamówionego elementu.', 'This value belongs to an ordered element.') });
      return;
    }
    send(owner, type, payload, claim, opts.label);
  };
  const decide = (c: ResistDecision) => {
    const p = pending; setPending(null);
    if (p && c !== 'cancel') send(p.owner, p.type, p.payload, claimForIntent(c, p.expression), p.label);
  };
  useEffect(() => { setPending(null); if (selUrn && phone) setPaneOpen(true); }, [selUrn]); // eslint-disable-line react-hooks/exhaustive-deps

  const moveWall = (v: ParsedLength) => {
    if (!sel?.wall || !v.value) return;
    request(selOwner, 'floorplan.moveWall', { wall: sel.wall.id, delta: v.value }, { expression: v.expression, status: ownerParamStatus(project, selOwner, 'walls.yaml', sel.wall.id, 'line') ?? sel.wall.status, label: t(`Przesuń ${sel.wall.id} (z modelu 3D)`, `Move ${sel.wall.id} (from 3D)`) });
  };

  // ---------- room / level heights (owner feedback R2): drag the ceiling or type '2880', '+50' ----------
  const roomCentroid = (poly: Pt[]): Pt => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
  const heights = sel?.room ? roomHeights(project, selOwner, sel.room.id, { levelCeiling: sel.level.ceiling, clear: sel.room.clearHeight }) : null;
  const setHeight = (value: number, scope: HeightScope, expression?: string) => {
    if (!sel?.room || !heights) return;
    const cmd = heightCommand(scope, sel.room.id, value);
    const label = scope === 'room' ? t(`Wysokość ${sel.room.id}: ${value} mm (z modelu 3D)`, `Height of ${sel.room.id}: ${value} mm (from 3D)`) : t(`Wysokość kondygnacji ${sel.level.name}: ${value} mm (z modelu 3D)`, `Level ${sel.level.name} ceiling: ${value} mm (from 3D)`);
    request(selOwner, cmd.type, cmd.payload as never, { ...(expression ? { expression } : {}), status: scope === 'room' ? heights.status : 'project', label });
  };
  const setLevelCeiling = (l: LevelInfo, value: number, expression?: string) => {
    if (!l.owner) return;
    request(l.owner, 'floorplan.setLevel', { ceiling: value }, { ...(expression ? { expression } : {}), label: t(`Wysokość kondygnacji ${l.name}: ${value} mm (z modelu 3D)`, `Level ${l.name} ceiling: ${value} mm (from 3D)`) });
  };

  // height labels: always for the selected / hovered room; for every room of the shown level only in the height
  // mode (Wysokości) or the cutaway / section box – decluttered in screen space (larger rooms first, overlaps and
  // rooms smaller than their label dropped), so dense real plans stay readable.
  const hoverRoom = hover && !sel?.room ? levels.flatMap(l => l.rooms.map(r => ({ l, r }))).find(x => x.r.urn === hover.pick) ?? null : null;
  const allHeights = heightsOn || cut !== null || sectionOn;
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

  // ---------- tools: drafts (slabs, roofs, stairs are owned by this model – plain dispatch of model.put*) ----------
  const topLevel = levels[levels.length - 1] ?? null;
  const [roof, setRoof] = useState<RoofDraft | null>(null);
  const [slab, setSlab] = useState<(SlabDraft & { loop?: Pt[] }) | null>(null);
  const [stair, setStair] = useState<StairDraft | null>(null);
  const [pickStart, setPickStart] = useState(false);
  const ownIds = own ? [...own.roofs, ...own.slabs, ...own.stairs].map(x => x.id) : [];
  const heightFrom = (from: string, to?: string) => {
    const a = levels.find(l => l.id === from), b = levels.find(l => l.id === to);
    return a && b ? b.elevation - a.elevation : floorToFloor(levels, from);
  };
  const newRoof = () => defaultRoof(nextId('RF', ownIds), topLevel?.id ?? 'L0');
  const newSlab = (): SlabDraft => { const l = planLevel ?? topLevel; return { id: nextId('SL', ownIds), level: l?.id ?? 'L0', thickness: l?.slab || 250, boundary: 'outer-core' }; };
  const newStair = (): StairDraft => {
    const l = planLevel ?? levels[0], ext = (l && levelExtent(l)) ?? [0, 0, 4000, 4000], next = l ? levels[levels.indexOf(l) + 1] : undefined;
    return { id: nextId('ST', ownIds), from: l?.id ?? 'L0', to: next?.id ?? '', kind: 'straight', start: [Math.round((ext[0] + ext[2]) / 20) * 10, Math.round((ext[1] + ext[3]) / 20) * 10], dir: '+x', turn: 'left', width: 1000, going: 280, risers: risersFor(l ? heightFrom(l.id, next?.id) : 2900) };
  };
  const loadRoof = (id: string | null) => { const r = id && own?.roofs.find(x => x.id === id); setRoof(r ? roofFromModel(r) : newRoof()); };
  const loadSlab = (id: string | null) => { const r = id && own?.slabs.find(x => x.id === id); setSlab(r ? slabFromModel(r) : newSlab()); };
  const loadStair = (id: string | null) => { const r = id && own?.stairs.find(x => x.id === id); setStair(r ? stairFromModel(r, risersFor(heightFrom(r.from, r.to))) : newStair()); };
  useEffect(() => {
    if (tool === 'roof' && !roof) loadRoof(own?.roofs[0]?.id ?? null);
    if (tool === 'slab' && !slab) loadSlab(own?.slabs[0]?.id ?? null);
    if (tool === 'stair' && !stair) loadStair(own?.stairs[0]?.id ?? null);
    if (tool !== 'stair') setPickStart(false);
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  // picking a model-owned roof / slab / stair in 3D opens its tool with that element
  useEffect(() => {
    if (!selItem || selItem.owner !== myId || !own) return;
    const id = selItem.element;
    if (own.roofs.some(r => r.id === id)) { loadRoof(id); setTool('roof'); }
    else if (own.slabs.some(r => r.id === id)) { loadSlab(id); setTool('slab'); }
    else if (own.stairs.some(r => r.id === id)) { loadStair(id); setTool('stair'); }
  }, [selUrn]); // eslint-disable-line react-hooks/exhaustive-deps

  const levelById = (id: string | undefined) => levels.find(l => l.id === id);
  const roofLevel = levelById(roof?.level), slabLevel = levelById(slab?.level), stairLevel = levelById(stair?.from);
  const stairHeight = stair ? heightFrom(stair.from, stair.to || undefined) : 0;
  const slabRoom = slab?.room ? elements.get(slab.room)?.room : undefined;
  const slabCheck = slab ? slabPayload(slab, (slabRoom?.polygon as Pt[] | undefined) ?? slab.loop) : null;

  // saved state of the drafts (the ghost shows only unsaved changes; saved ones come back in the Scene3D)
  const roofPutOf = (d: RoofDraft) => { const r = roofPayload(d); return r.ok ? toPutRoof(r.roof, d.level) : null; };
  const slabPutOf = (d: SlabDraft & { loop?: Pt[] }, poly?: Pt[]) => { const r = slabPayload(d, poly ?? d.loop); return r.ok ? r.slab : null; };
  const stairPutOf = (d: StairDraft) => { const r = stairPayload(d); return r.ok ? r.stair : null; };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const roofMap = roof ? roofPayload(roof) : null;
  const roofPut = roof ? roofPutOf(roof) : null;
  const savedRoof = roof && own?.roofs.find(r => r.id === roof.id);
  const roofDirty = !!roofPut && (!savedRoof || !same(roofPut, roofPutOf(roofFromModel(savedRoof))));
  const savedSlab = slab && own?.slabs.find(r => r.id === slab.id);
  const slabDirty = !!slabCheck?.ok && (!savedSlab || !same(slabCheck.slab, slabPutOf(slabFromModel(savedSlab))));
  const stairCheck = stair ? stairPayload(stair) : null;
  const savedStair = stair && own?.stairs.find(r => r.id === stair.id);
  const stairDirty = !!stairCheck?.ok && (!savedStair || !same(stairCheck.stair, stairPutOf(stairFromModel(savedStair, stairCheck.stair.risers ?? 0))));

  // ghost preview of the active tool (unsaved drafts only)
  useEffect(() => {
    const v = viewer.current; if (!v) return;
    if (tool === 'roof' && roof && roofLevel && roofDirty && roofMap?.ok) {
      const ext = levelExtent(roofLevel);
      v.setGhost(ext ? roofPreview(roofMap.roof, ext, roofLevel.elevation + roofLevel.wallTop) : null);
    } else if (tool === 'slab' && slab && slabLevel && slabDirty) {
      const ext = levelExtent(slabLevel), z1 = slabLevel.elevation + (slab.over ? slabLevel.ceiling + slab.thickness : 0), z0 = z1 - slab.thickness, poly = (slabRoom?.polygon as Pt[] | undefined) ?? slab.loop;
      if (slab.boundary === 'room' && poly) {
        const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
        v.setGhost(null, [{ min: [mmToM(Math.min(...xs)), mmToM(Math.min(...ys)), mmToM(z0)], max: [mmToM(Math.max(...xs)), mmToM(Math.max(...ys)), mmToM(z1)] }]);
      } else v.setGhost(null, ext ? [{ min: [mmToM(ext[0]), mmToM(ext[1]), mmToM(z0)], max: [mmToM(ext[2]), mmToM(ext[3]), mmToM(z1)] }] : []);
    } else if (tool === 'stair' && stair && stairLevel && stairHeight > 0 && stairDirty) {
      v.setGhost(null, stairPreview(stair, stairLevel.elevation, stairHeight));
    } else v.setGhost(null);
  }, [tool, roof, slab, stair, roofLevel, slabLevel, stairLevel, stairHeight, slabRoom, roofDirty, slabDirty, stairDirty, gen]); // eslint-disable-line react-hooks/exhaustive-deps

  const put = <K extends keyof ModelCommands>(type: K, payload: ModelCommands[K], label: string) => {
    if (readOnly) return;
    dispatch(type, payload as unknown as Json, { label });
    setStatus(t(`Zapisano w modelu: ${label}`, `Saved in the model: ${label}`));
  };
  const applyRoof = () => { if (roof && roofPut) put('model.putRoof', roofPut, t(`Dach ${roof.id}`, `Roof ${roof.id}`)); };
  const applySlab = () => { if (slab && slabCheck?.ok) put('model.putSlab', slabCheck.slab, t(`Strop ${slab.id}`, `Slab ${slab.id}`)); };
  const applyStair = () => { if (stair && stairCheck?.ok) put('model.putStair', stairCheck.stair, t(`Schody ${stair.id}`, `Stair ${stair.id}`)); };
  const removeOwn = (kind: 'roof' | 'slab' | 'stair', id: string) => {
    put('model.removeElement', { kind, id }, t(`Usunięto ${id}`, `Removed ${id}`));
    if (kind === 'roof') setRoof(null); if (kind === 'slab') setSlab(null); if (kind === 'stair') setStair(null);
    setTool('select');
  };

  // ---------- pointer handlers (kept current through a ref) ----------
  handlers.current = {
    pick: (i, p, e) => {
      if (pickStart && stair && p) { setStair({ ...stair, start: [Math.round(p[0] * 100) * 10, Math.round(p[1] * 100) * 10] }); setPickStart(false); return; }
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
      if (d) moveWall({ value: d, relative: true, expression: (d > 0 ? '+' : '') + d });
    },
    box: (b, _done) => setSection(b),
  };

  // ---------- camera commands ----------
  const viewNamed = (k: NamedView) => viewer.current?.view(NAMED_VIEWS[k]);
  const frameSel = () => viewer.current?.frameSelection(selection);
  const home = () => viewer.current?.view(NAMED_VIEWS.isoSE);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const v = viewer.current; if (!v) return;
    const step = Math.PI / 12, k = e.key;
    let handled = true;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      const sx = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, sy = k === 'ArrowUp' ? 1 : k === 'ArrowDown' ? -1 : 0;
      if (e.shiftKey) v.panBy(sx * 0.08, sy * 0.08); else v.orbitBy(-sx * step, -sy * step);
    } else if (k === '+' || k === '=') v.zoomBy(0.85);
    else if (k === '-' || k === '_') v.zoomBy(1 / 0.85);
    else if (k === 'f' || k === 'F') frameSel();
    else if (k === 'h' || k === 'H' || k === 'Home') home();
    else if (k === 't' || k === 'T') viewNamed('top');
    else if (k === 'x' || k === 'X') setXray(x => !x);
    else if (k === 'Escape') { if (tool !== 'select') setTool('select'); else select([]); }
    else handled = false;
    if (handled) e.preventDefault();
  };
  // global F / 1-2-3 shortcuts while focus is inside the editor but not in a field
  const onRootKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '1') { setMode('2d'); e.preventDefault(); } else if (e.key === '2') { setMode('3d'); e.preventDefault(); } else if (e.key === '3') { setMode('split'); e.preventDefault(); }
    else if ((e.key === 'f' || e.key === 'F') && (e.target as HTMLElement).closest('.me-view3d') === null) { frameSel(); e.preventDefault(); }
  };

  // ---------- saved views ----------
  const pickOption = (group: string, id: string) => setChosen(prev => new Map(prev).set(group, id));
  const capturePng = () => {
    const v = viewer.current; if (!v) return;
    try {
      const a = document.createElement('a');
      a.href = v.capture(); a.download = `${component.component.name || 'model'}-widok.png`.replace(/[\\/:*?"<>|]+/g, '_');
      a.click();
      setStatus(t('Zapisano obraz widoku (PNG).', 'View image saved (PNG).'));
    } catch { setStatus(t('Nie udało się zapisać obrazu.', 'Could not save the image.')); }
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
      const d: V3 = [pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]], dist = Math.hypot(...d) || 1;
      v.setPose({ target, dir: [d[0] / dist, d[1] / dist, d[2] / dist], distance: dist } as Pose);
    }
  };

  // ---------- toggles ----------
  const toggleTool = (k: Tool) => { setTool(x => (x === k ? 'select' : k)); if (!paneOpen) setPaneOpen(true); };
  const toggleSection = () => {
    const on = !sectionOn;
    if (on && !section) setSection(fitSection());
    setSectionOn(on);
    if (on) setTool('section');
    else if (tool === 'section') setTool('select');
  };
  const toggleCut = () => { if (!readOnly) dispatch('model.setCut', { cut_mm: cut ? null : 1600 }); };

  // ---------- editor frame (IR-F-01): ribbon tabs, status bar, highlight ----------
  const ownerOfSel = selOwner && selOwner !== myId ? selOwner : null;
  useEffect(() => {
    if (!frame) return;
    const C = (id: string, label: string, icon: string, onClick: () => void, o: { size?: 'large' | 'small'; active?: boolean; disabled?: boolean; shortcut?: string } = {}) => ({ id, label, icon, onClick, ...o });
    const layout: FrameRibbonGroup = { id: 'm-layout', label: t('Układ', 'Layout'), commands: [
      C('m-2d', '2D', ICONS.plan, () => setMode('2d'), { active: mode === '2d', shortcut: '1' }),
      C('m-3d', '3D', ICONS.cube, () => setMode('3d'), { active: mode === '3d', shortcut: '2', size: 'small' }),
      ...(phone ? [] : [C('m-split', t('Podział', 'Split'), ICONS.split, () => setMode('split'), { active: mode === 'split', shortcut: '3', size: 'small' })]),
    ] };
    const tools: FrameRibbonGroup = { id: 'm-tools', label: t('Elementy modelu', 'Model elements'), commands: [
      C('m-roof', t('Dach', 'Roof'), ICONS.roof, () => toggleTool('roof'), { active: tool === 'roof', disabled: !levels.length }),
      C('m-slab', t('Strop', 'Slab'), ICONS.slab, () => toggleTool('slab'), { active: tool === 'slab', disabled: !levels.length }),
      C('m-stair', t('Schody', 'Stair'), ICONS.stair, () => toggleTool('stair'), { active: tool === 'stair', disabled: !levels.length }),
    ] };
    const owner: FrameRibbonGroup[] = ownerOfSel && props.openComponent ? [{ id: 'm-owner', label: t('Właściciel', 'Owner'), commands: [
      C('m-open', t('Otwórz rzut', 'Open plan'), ICONS.open, () => props.openComponent!(ownerOfSel, selection)),
    ] }] : [];
    const tabs: FrameRibbonTab[] = [
      // ids match the common tabs so a host that merges by id puts the groups there (IR-E-7)
      { id: 'insert', label: t('Model', 'Model'), groups: [tools, ...owner] },
      { id: 'view', label: t('Widok 3D', '3D view'), groups: [
        layout,
        { id: 'm-levels', label: t('Kondygnacje', 'Levels'), commands: [
          C('m-lv-all', t('Wszystkie', 'All'), ICONS.levels, () => setActiveLevel(null), { active: activeLevel === null }),
          ...levels.map(l => C(`m-lv-${l.id}`, l.name, ICONS.level, () => setActiveLevel(l.id), { active: activeLevel === l.id, size: 'small' as const })),
          C('m-cut', cut ? t(`Przekrój ${(cut / 1000).toLocaleString('pl-PL')} m`, `Cut ${cut / 1000} m`) : t('Przekrój poziomy', 'Cutaway'), ICONS.cut, toggleCut, { active: !!cut, disabled: readOnly, size: 'small' }),
        ] },
        { id: 'm-camera', label: t('Kamera', 'Camera'), commands: [
          C('m-frame', selection.length ? t('Pokaż zaznaczenie', 'Frame selection') : t('Pokaż całość', 'Frame all'), ICONS.frame, frameSel, { shortcut: 'F' }),
          C('m-top', t('Góra', 'Top'), ICONS.top, () => viewNamed('top'), { size: 'small', shortcut: 'T' }),
          C('m-front', t('Przód', 'Front'), ICONS.front, () => viewNamed('front'), { size: 'small' }),
          C('m-right', t('Prawo', 'Right'), ICONS.front, () => viewNamed('right'), { size: 'small' }),
          C('m-iso', t('Izometria', 'Iso'), ICONS.cube, () => viewNamed('isoSE'), { size: 'small', shortcut: 'H' }),
        ] },
        ...scene.options.map(g => ({ id: `m-opt-${g.group}`, label: t(`Warianty: ${g.label}`, `Options: ${g.label}`), commands: g.options.map(o =>
          C(`m-opt-${g.group}-${o.id}`, o.name, ICONS.options, () => pickOption(g.group, o.id), { active: chosen.get(g.group) === o.id, size: 'small' as const })) })),
        { id: 'm-quality', label: t('Jakość 3D', '3D quality'), commands: [
          C('m-q-auto', t(`Auto (${deviceTier() === 'high' ? 'komputer' : 'telefon'})`, `Auto (${deviceTier() === 'high' ? 'desktop' : 'phone'})`), ICONS.quality, () => chooseTier('auto'), { active: tierPref === 'auto', size: 'small' }),
          C('m-q-low', t('Telefon', 'Phone'), ICONS.quality, () => chooseTier('low'), { active: tierPref === 'low', size: 'small' }),
          C('m-q-high', t('Komputer (cienie, AO)', 'Desktop (shadows, AO)'), ICONS.quality, () => chooseTier('high'), { active: tierPref === 'high', size: 'small' }),
        ] },
        { id: 'm-style', label: t('Styl', 'Style'), commands: [
          C('m-edges', t('Krawędzie', 'Edges'), ICONS.edges, () => setEdges(e => !e), { active: edges, size: 'small' }),
          C('m-xray', t('Rentgen', 'X-ray'), ICONS.xray, () => setXray(x => !x), { active: xray, size: 'small', shortcut: 'X' }),
          C('m-heights', t('Wysokości', 'Heights'), ICONS.levels, () => setHeightsOn(x => !x), { active: heightsOn, size: 'small' }),
          C('m-views', t('Zapisane widoki', 'Saved views'), ICONS.views, () => toggleTool('views'), { active: tool === 'views' }),
          C('m-png', t('Obraz PNG', 'PNG image'), ICONS.png, capturePng, { size: 'small' }),
          C('m-pane', t('Właściwości modelu', 'Model properties'), ICONS.pane, () => setPaneOpen(o => !o), { active: paneOpen, size: 'small' }),
        ] },
      ] },
      { id: 'analyze', label: t('Analiza 3D', '3D analysis'), groups: [
        { id: 'm-section', label: t('Przekrój', 'Section'), commands: [
          C('m-box', t('Ramka przekroju', 'Section box'), ICONS.box, toggleSection, { active: sectionOn, disabled: !scene.bounds }),
        ] },
        { id: 'm-cats', label: t('Kategorie', 'Categories'), commands: CATEGORIES.map(c => C(`m-cat-${c}`, CAT_LABEL[c][locale], ICONS.category, () => setCats(s0 => { const n = new Set(s0); if (n.has(c)) n.delete(c); else n.add(c); return n; }), { active: cats.has(c), size: 'small' as const })) },
      ] },
    ];
    frame.setRibbon(tabs, [layout, tools]);
  }, [frame, mode, tool, activeLevel, cut, levels, selection, sectionOn, cats, edges, xray, paneOpen, readOnly, phone, locale, ownerOfSel, scene.bounds, scene.options, chosen, tierPref]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => frame?.setRibbon([], []), [frame]);
  useEffect(() => {
    if (!frame) return;
    const items: { id: string; text: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' }[] = [];
    if (readOnly) items.push({ id: 'm-ro', text: t('Tylko do odczytu', 'Read only'), tone: 'warning' });
    if (status) items.push({ id: 'm-status', text: status, tone: 'success' });
    if (dragDelta !== null) items.push({ id: 'm-drag', text: `Δ ${dragDelta > 0 ? '+' : ''}${dragDelta} mm` });
    items.push({ id: 'm-sel', text: selection.length ? t(`Zaznaczono: ${selection.length === 1 ? ownerOfUrn(selection[0]).element : selection.length}`, `Selected: ${selection.length === 1 ? ownerOfUrn(selection[0]).element : selection.length}`) : t(`${scene.items.length} elementów 3D`, `${scene.items.length} 3D elements`) });
    if (activeLevel) items.push({ id: 'm-level', text: levels.find(l => l.id === activeLevel)?.name ?? activeLevel });
    frame.setStatus(items);
  }, [frame, status, readOnly, dragDelta, selection, scene.items.length, activeLevel, levels, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => frame?.setStatus([]), [frame]);
  useEffect(() => { viewer.current?.setHighlight(highlight ?? []); }, [highlight, scene, gen]);

  const show3d = mode !== '2d', show2d = mode !== '3d';
  const stairOverlay = tool === 'stair' && stair && stair.from === planLevel?.id ? { path: stairPath(stair), width: stair.width } : undefined;
  const roofOverlay = tool === 'roof' && roof && planLevel ? { rect: levelExtent(planLevel) } : undefined;

  // ---------- inspector ----------
  const inspector = (() => {
    const OWN: RouteCheck = readOnly ? READ_ONLY : { ok: true, component: myId };
    const picker = (kind: 'roof' | 'slab' | 'stair', current: string, list: { id: string }[], load: (id: string | null) => void) => (
      <span className="me-picker">
        <select aria-label={t('Element', 'Element')} value={list.some(x => x.id === current) ? current : ''} onChange={e => load(e.target.value || null)}>
          <option value="">{t('+ nowy', '+ new')}{list.some(x => x.id === current) ? '' : ` (${current})`}</option>
          {list.map(x => <option key={x.id} value={x.id}>{x.id}</option>)}
        </select>
        {list.some(x => x.id === current) && <button type="button" className="btn sm danger" onClick={() => removeOwn(kind, current)}>{t('Usuń', 'Delete')}</button>}
      </span>);
    const ownNote = <p className="hint">{t('Właściciel: ten model budynku – zapis od razu, cofanie Ctrl+Z.', 'Owned by this building model – saved directly, undo with Ctrl+Z.')}</p>;
    if (tool === 'roof' && roof) return <Section title={t('Dach', 'Roof')} actions={picker('roof', roof.id, own?.roofs ?? [], loadRoof)}>{ownNote}<RoofPanel draft={roof} levels={levels} t={t} locale={locale} route={OWN} dirty={roofDirty} onChange={setRoof} onApply={applyRoof} /></Section>;
    if (tool === 'slab' && slab) return <Section title={t('Strop', 'Slab')} actions={picker('slab', slab.id, own?.slabs ?? [], loadSlab)}>{ownNote}<SlabPanel draft={slab} levels={levels} rooms={(slabLevel?.rooms ?? []).map(r => ({ urn: r.urn, label: `${r.id} ${r.name}` }))} t={t} locale={locale} route={OWN} dirty={slabDirty} onChange={d => setSlab({ ...d, ...(d.boundary === 'room' && !d.room ? { loop: slab.loop } : { loop: undefined }) })} onApply={applySlab}
      autoSlabs={own?.autoSlabs ?? true} onAutoSlabs={on => put('model.setAutoSlabs', { on }, on ? t('Stropy automatyczne', 'Automatic slabs') : t('Bez stropów automatycznych', 'No automatic slabs'))}
      error={slabCheck && !slabCheck.ok ? (slabCheck.reason === 'no-room' ? t('Wybierz pomieszczenie.', 'Choose a room.') : t('Grubość 50–1000 mm.', 'Thickness 50–1000 mm.')) : null} /></Section>;
    if (tool === 'stair' && stair) return <Section title={t('Schody', 'Stair')} actions={picker('stair', stair.id, own?.stairs ?? [], loadStair)}>{ownNote}<StairPanel draft={stair} levels={levels} t={t} locale={locale} route={OWN} dirty={stairDirty} picking={pickStart} onPick={() => setPickStart(p => !p)} onChange={setStair} onApply={applyStair} height={stairHeight} /></Section>;
    if (tool === 'section' && sectionOn && section) return <Section title={t('Ramka przekroju', 'Section box')} actions={<button type="button" className="btn sm" onClick={toggleSection}>{t('Wyłącz', 'Turn off')}</button>}><SectionPanel box={section} t={t} locale={locale} onChange={setSection} onReset={() => setSection(fitSection())} /></Section>;
    if (tool === 'views') return <Section title={t('Zapisane widoki', 'Saved views')}><ViewsPanel views={savedViews.views} t={t} lens={lens} onLens={setLens} correction={correction} onCorrection={setCorrection} onSave={saveView} onApply={applyView} onDelete={savedViews.remove} legacy={savedViews.legacy} onImport={savedViews.importLegacy} readOnly={readOnly} /></Section>;
    if (selection.length > 1) return <Section title={t('Zaznaczenie', 'Selection')}><p>{t(`Zaznaczono ${selection.length} elementy.`, `${selection.length} elements selected.`)}</p><button type="button" className="btn sm" onClick={frameSel}>{t('Pokaż zaznaczenie (F)', 'Frame selection (F)')}</button></Section>;
    if (!selUrn) return (
      <Section title={t('Model budynku', 'Building model')}>
        <p className="hint">{t('Kliknij ścianę, otwór lub pomieszczenie w 3D albo w rzucie. Ściany przesuwasz tutaj – zmiana zapisuje się w rzucie, do którego należą.', 'Click a wall, opening or room in 3D or in the plan. Walls are moved here – the change is saved in the floor plan that owns them.')}</p>
        <dl className="me-kv">
          <dt>{t('Kondygnacje', 'Levels')}</dt><dd>{levels.map(l => l.name).join(', ') || '—'}</dd>
          <dt>{t('Elementy 3D', '3D elements')}</dt><dd className="num">{scene.items.length}{scene.skipped ? ` (+${scene.skipped})` : ''}</dd>
        </dl>
        {hasSiteContext(siteCtx) && <SitePanel t={t} locale={locale} ctx={siteCtx} visible={cats.has('site')} tilesOn={tilesOn} onTiles={setTilesOn} undulation={undulation} onUndulation={setUndulation} tiles={tilesState} />}
        <LevelHeights t={t} locale={locale} levels={levels} readOnly={readOnly} canEdit={l => (readOnly ? false : canRoute(props, l.owner).ok)} pending={pending ? { reason: pending.reason } : null} onDecide={decide}
          onValue={(l, v) => { const h = resolveHeight(v, l.ceiling); if (h !== null) setLevelCeiling(l, h, v.expression); else setStatus(t('Wysokość poza zakresem 1500–6000 mm.', 'Height outside 1500–6000 mm.')); }} />
        <p className="hint">{t('Nawigacja: lewy przycisk – obrót, prawy lub Shift – przesuwanie, kółko – powiększenie, F – pokaż zaznaczenie, H – widok domyślny. Klawiatura (fokus na widoku 3D): strzałki – obrót, Shift+strzałki – przesuwanie, +/− – powiększenie, T – rzut z góry.', 'Navigation: left button orbit, right or Shift pan, wheel zoom, F frame selection, H home. Keyboard (focus on the 3D view): arrows orbit, Shift+arrows pan, +/− zoom, T top view.')}</p>
      </Section>);
    // finishes and furniture: what is on the picked surface in the shown option (product, tile, joint)
    const finishItems = scene.items.filter(i => i.pick === selUrn && (i.category === 'finishes' || i.category === 'furniture') && (!i.option || chosen.get(i.option.group) === i.option.id));
    const finishRows = finishItems.map(i => ({ i, m: scene.materials.get(i.material) })).filter(x => x.m && x.m.kind && x.m.kind !== 'joint');
    if (!sel && finishRows.length) {
      const mm = (v: number) => Math.round(v * 1000);
      const kindLabel = (k?: string) => ({ tile: t('Płytki', 'Tiles'), board: t('Deski', 'Boards'), panel: t('Panele', 'Panels'), paint: t('Farba', 'Paint'), plaster: t('Tynk', 'Plaster'), product: t('Wyposażenie', 'Fixture') } as Record<string, string>)[k ?? ''] ?? k ?? '';
      return (
        <Section title={finishRows[0].m!.kind === 'product' ? t(`Wyposażenie ${ownerOfUrn(selUrn).element}`, `Fixture ${ownerOfUrn(selUrn).element}`) : t(`Powierzchnia ${ownerOfUrn(selUrn).element}`, `Surface ${ownerOfUrn(selUrn).element}`)} actions={<button type="button" className="btn sm" onClick={frameSel} title="F">{t('Pokaż', 'Frame')}</button>}>
          <dl className="me-kv">
            {finishRows.map(({ i, m }) => (<Fragment key={i.id}>
              <dt>{kindLabel(m!.kind)}{i.option ? ` · ${t('wariant', 'option')} ${i.option.id}` : ''}</dt>
              <dd>{m!.productName ?? m!.product ?? '—'}{m!.tile ? ` · ${mm(m!.tile[0])}×${mm(m!.tile[1])} mm` : ''}{m!.joint ? t(` · fuga ${mm(m!.joint.width)} mm`, ` · joint ${mm(m!.joint.width)} mm`) : ''}{m!.map ? '' : t(' · bez tekstury (kolor produktu)', ' · no texture (product colour)')}</dd>
            </Fragment>))}
          </dl>
          <p className="hint">{t('Układ płytek zmieniasz w składniku Okładziny; tutaj przełączasz warianty A/B/C do porównania.', 'The tile layout is edited in the Cladding component; here you switch options A/B/C to compare.')}</p>
        </Section>);
    }
    const kind = sel?.wall ? t('Ściana', 'Wall') : sel?.opening ? t('Otwór', 'Opening') : sel?.room ? t('Pomieszczenie', 'Room') : t('Element', 'Element');
    const id = sel?.wall?.id ?? sel?.opening?.id ?? sel?.room?.id ?? ownerOfUrn(selUrn).element;
    return (
      <Section title={`${kind} ${id}`} actions={<button type="button" className="btn sm" onClick={frameSel} title="F">{t('Pokaż', 'Frame')}</button>}>
        <OwnerBanner ownerLabel={ownerLabel(selOwner)} route={selRoute} t={t} onOpen={props.openComponent && selOwner ? () => props.openComponent!(selOwner, [selUrn]) : undefined} />
        {sel?.wall && <WallPanel wall={sel.wall} level={sel.level} route={selRoute} t={t} locale={locale} pending={pending ? { reason: pending.reason } : null} onDecide={decide}
          onMove={moveWall} dragDelta={dragDelta}
          onThickness={v => request(selOwner, 'floorplan.setThickness', { wall: sel.wall!.id, value: v }, { status: sel.wall!.status, label: t(`Grubość ${sel.wall!.id} (z modelu 3D)`, `Thickness of ${sel.wall!.id} (from 3D)`) })} />}
        {sel?.opening && <OpeningPanel opening={sel.opening} route={selRoute} t={t} locale={locale}
          onMove={v => request(selOwner, 'floorplan.moveOpening', { opening: sel.opening!.id, delta: v.value }, { expression: v.expression, status: ownerParamStatus(project, selOwner, 'openings.yaml', sel.opening!.id, 'along') ?? sel.opening!.status, label: t(`Przesuń ${sel.opening!.id} (z modelu 3D)`, `Move ${sel.opening!.id} (from 3D)`) })} />}
        {sel?.room && heights && <HeightPanel t={t} locale={locale} info={heights} roomId={sel.room.id} levelName={sel.level.name} scope={heightScope} onScope={setHeightScope}
          route={selRoute} drag={heightDrag} pending={pending ? { reason: pending.reason } : null} onDecide={decide}
          onValue={v => { const h = resolveHeight(v, heightScope === 'room' ? heights.effective : heights.level); if (h !== null) setHeight(h, heightScope, v.expression); else setStatus(t('Wysokość poza zakresem 1500–6000 mm.', 'Height outside 1500–6000 mm.')); }} />}
        {sel?.room && <dl className="me-kv"><dt>{t('Nazwa', 'Name')}</dt><dd>{sel.room.name}</dd><dt>{t('Powierzchnia', 'Area')}</dt><dd className="num">{sel.room.area.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 2 })} m²</dd><dt>{t('Kondygnacja', 'Level')}</dt><dd>{sel.level.name}</dd></dl>}
      </Section>);
  })();

  const cutLabel = cut ? `${(cut / 1000).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB')} m` : '';

  return (
    <div className="me-root" onKeyDown={onRootKey}>
      {!frame && <div className="me-ribbon" role="toolbar" aria-label={t('Narzędzia modelu', 'Model tools')}>
        <div className="me-group">
          <span className="me-group__label">{t('Widok', 'View')}</span>
          <Seg<Mode> label={t('Układ', 'Layout')} value={mode} onChange={setMode}
            options={[{ value: '2d', label: '2D', title: '1' }, { value: '3d', label: '3D', title: '2' }, ...(phone ? [] : [{ value: 'split' as Mode, label: t('Podział', 'Split'), title: '3' }])]} />
          <select aria-label={t('Kondygnacja', 'Level')} value={activeLevel ?? ''} onChange={e => setActiveLevel(e.target.value || null)}>
            <option value="">{t('Wszystkie kondygnacje', 'All levels')}</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <label className="me-check"><input type="checkbox" checked={!!cut} onChange={toggleCut} /> {t('Przekrój poziomy', 'Cutaway')} {cutLabel}</label>
        </div>
        <div className="me-group">
          <span className="me-group__label">{t('Model', 'Model')}</span>
          <button type="button" className={`btn sm${tool === 'roof' ? ' primary' : ''}`} aria-pressed={tool === 'roof'} onClick={() => toggleTool('roof')} disabled={!levels.length}>⌂ {t('Dach', 'Roof')}</button>
          <button type="button" className={`btn sm${tool === 'slab' ? ' primary' : ''}`} aria-pressed={tool === 'slab'} onClick={() => toggleTool('slab')} disabled={!levels.length}>▤ {t('Strop', 'Slab')}</button>
          <button type="button" className={`btn sm${tool === 'stair' ? ' primary' : ''}`} aria-pressed={tool === 'stair'} onClick={() => toggleTool('stair')} disabled={!levels.length}>⌇ {t('Schody', 'Stair')}</button>
        </div>
        <div className="me-group">
          <span className="me-group__label">{t('Widoki', 'Views')}</span>
          <button type="button" className={`btn sm${sectionOn ? ' primary' : ''}`} aria-pressed={sectionOn} onClick={toggleSection} disabled={!scene.bounds}>⬚ {t('Ramka przekroju', 'Section box')}</button>
          <button type="button" className={`btn sm${tool === 'views' ? ' primary' : ''}`} aria-pressed={tool === 'views'} onClick={() => toggleTool('views')}>⧉ {t('Zapisane widoki', 'Saved views')}</button>
          <select aria-label={t('Ustaw widok kamery', 'Set camera view')} value="" onChange={e => { if (e.target.value) viewNamed(e.target.value as NamedView); }}>
            <option value="">{t('Kamera…', 'Camera…')}</option>
            {(Object.keys(NAMED_VIEWS) as NamedView[]).map(k => <option key={k} value={k}>{VIEW_LABEL[k][locale]}</option>)}
          </select>
          <button type="button" className={`btn sm${heightsOn ? ' primary' : ''}`} aria-pressed={heightsOn} onClick={() => setHeightsOn(x => !x)}>↕ {t('Wysokości', 'Heights')}</button>
          <button type="button" className="btn sm" onClick={frameSel} title="F">{selection.length ? t('Pokaż zaznaczenie', 'Frame selection') : t('Pokaż całość', 'Frame all')}</button>
        </div>
        <div className="me-group">
          <span className="me-group__label">{t('Styl', 'Style')}</span>
          <label className="me-check"><input type="checkbox" checked={edges} onChange={e => setEdges(e.target.checked)} /> {t('Krawędzie', 'Edges')}</label>
          <label className="me-check"><input type="checkbox" checked={xray} onChange={e => setXray(e.target.checked)} /> {t('Rentgen', 'X-ray')}</label>
          <select aria-label={t('Jakość 3D', '3D quality')} value={tierPref} onChange={e => chooseTier(e.target.value as TierPref)}>
            <option value="auto">{t('Jakość: auto', 'Quality: auto')} ({deviceTier() === 'high' ? t('komputer', 'desktop') : t('telefon', 'phone')})</option>
            <option value="low">{t('Jakość: telefon', 'Quality: phone')}</option>
            <option value="high">{t('Jakość: komputer (cienie, AO)', 'Quality: desktop (shadows, AO)')}</option>
          </select>
          <button type="button" className="btn sm" onClick={capturePng}>{t('Obraz PNG', 'PNG image')}</button>
          <details className="me-cats">
            <summary>{t('Kategorie', 'Categories')}</summary>
            <div className="me-cats__list">
              {CATEGORIES.map(c => (
                <label key={c} className="me-check"><input type="checkbox" checked={cats.has(c)} onChange={e => setCats(s => { const n = new Set(s); if (e.target.checked) n.add(c); else n.delete(c); return n; })} /> {CAT_LABEL[c][locale]}</label>))}
            </div>
          </details>
        </div>
        <span className="grow" />
        <button type="button" className="btn sm me-panetoggle" aria-expanded={paneOpen} onClick={() => setPaneOpen(o => !o)}>{paneOpen ? t('Ukryj właściwości', 'Hide properties') : t('Właściwości', 'Properties')}</button>
      </div>}

      <div className={`me-body mode-${mode}${paneOpen ? '' : ' no-pane'}`}>
        {show2d && (
          <div className="me-view2d">
            {levels.length > 1 && (
              <div className="me-levels" role="tablist" aria-label={t('Kondygnacja rzutu', 'Plan level')}>
                {levels.map(l => <button key={l.id} type="button" role="tab" aria-selected={planLevel?.id === l.id} className={planLevel?.id === l.id ? 'on' : ''} onClick={() => setActiveLevel(l.id)}>{l.name}</button>)}
              </div>)}
            <Plan2D level={planLevel} selection={selection} highlight={highlight} locale={locale} onSelect={u => select(u ? [u] : [])}
              pickPoint={pickStart} onPoint={p => { if (stair) setStair({ ...stair, start: p }); setPickStart(false); }}
              overlay={stairOverlay ?? roofOverlay} section={sectionOn ? section : null} />
          </div>)}
        <div className="me-view3d" style={show3d ? undefined : { display: 'none' }}>
          <div className="me-canvas" ref={host} tabIndex={0} role="application" onKeyDown={onKey}
            aria-label={t('Widok 3D modelu. Strzałki – obrót, Shift+strzałki – przesuwanie, plus/minus – powiększenie, F – pokaż zaznaczenie, H – widok domyślny.', '3D model view. Arrows orbit, Shift+arrows pan, plus/minus zoom, F frame selection, H home view.')} />
          {glError && <div className="me-glerror" role="alert">{glError}</div>}
          {!outputs.scene && <div className="me-empty"><p>{t('Podłącz kondygnację (rzut) do wejścia „Kondygnacje”.', 'Connect a level (floor plan) to the “Levels” input.')}</p></div>}
          {dimLabels.map(d => (
            <span key={d.key} className={`me-dim${d.override ? ' me-dim--override' : ''}`} style={{ left: d.s!.x, top: d.s!.y }}
              title={d.override ? t('Wysokość w świetle – nadpisana dla pomieszczenia', 'Clear height – room override') : t('Wysokość w świetle – domyślna kondygnacji', 'Clear height – level default')}>
              {(heightDrag !== null && sel?.room?.urn === d.key ? heightDrag : d.h).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB')}
            </span>))}
          <ViewCube dir={dir} locale={locale} onView={d => viewer.current?.view(d)} onHome={home} />
          {scene.options.length > 0 && (
            <div className="me-options" role="group" aria-label={t('Warianty wykończenia', 'Finish options')}>
              {scene.options.map(g => (
                <div key={g.group} className="me-options__group" role="radiogroup" aria-label={g.label}>
                  <span className="me-options__label">{g.label}</span>
                  {g.options.map(o => (
                    <button key={o.id} type="button" role="radio" aria-checked={chosen.get(g.group) === o.id} title={o.name}
                      className={`me-options__btn${chosen.get(g.group) === o.id ? ' on' : ''}`} onClick={() => pickOption(g.group, o.id)}>
                      {o.id}{o.active ? <span className="me-options__star" aria-label={t(' (wybrany w okładzinie)', ' (chosen in the cladding)')}>★</span> : null}
                    </button>))}
                </div>))}
            </div>)}
          <div className="me-navbtns" role="group" aria-label={t('Nawigacja bez przeciągania', 'Navigation without dragging')}>
            <button type="button" className="icon-btn sm" aria-label={t('Obróć w lewo', 'Orbit left')} onClick={() => viewer.current?.orbitBy(Math.PI / 12, 0)}>⟲</button>
            <button type="button" className="icon-btn sm" aria-label={t('Obróć w prawo', 'Orbit right')} onClick={() => viewer.current?.orbitBy(-Math.PI / 12, 0)}>⟳</button>
            <button type="button" className="icon-btn sm" aria-label={t('Przybliż', 'Zoom in')} onClick={() => viewer.current?.zoomBy(0.8)}>+</button>
            <button type="button" className="icon-btn sm" aria-label={t('Oddal', 'Zoom out')} onClick={() => viewer.current?.zoomBy(1.25)}>−</button>
            <button type="button" className="icon-btn sm" aria-label={t('Rzut z góry', 'Top view')} onClick={() => viewer.current?.view([0, Math.cos(POLE), Math.sin(POLE)])}>⊤</button>
          </div>
          {phone && <button type="button" className="btn sm me-fabprops" aria-expanded={paneOpen} onClick={() => setPaneOpen(o => !o)}>{paneOpen ? t('Ukryj właściwości', 'Hide properties') : t('Właściwości', 'Properties')}</button>}
          {dragDelta !== null && <div className="me-dragchip" aria-hidden="true">Δ {dragDelta > 0 ? '+' : ''}{dragDelta} mm</div>}
          {hover && !dragDelta && <div className="me-hover" aria-hidden="true">{ownerOfUrn(hover.pick).element}{hover.owner ? ` · ${ownerLabel(hover.owner)}` : ''}</div>}
          {tilesState.status === 'on' && <div className="me-attribution" role="note">{tilesState.attribution || 'Google'}</div>}
          {pickStart && <div className="me-banner" role="status">{t('Kliknij na podłodze, gdzie zaczynają się schody (Esc – anuluj).', 'Click on a floor where the stair starts (Esc to cancel).')}</div>}
        </div>
        {paneOpen && <aside className="me-pane" aria-label={t('Właściwości', 'Properties')}>{inspector}{!frame && <div className="me-status" role="status" aria-live="polite">{status}</div>}</aside>}
      </div>
    </div>);
}

