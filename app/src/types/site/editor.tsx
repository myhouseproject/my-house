// Site editor (ux-v2 S4b – on the editor contract; mockup Site.dc.html). It renders ONLY its canvas: the map (2D, live
// layers, plots, setbacks, the placed house with live distances, shadows) or the terrain 3D preview, plus a banner when
// the background map cannot load. Everything else is declared through useEditorChrome (./ui/chrome.ts): ribbon tabs
// Draw / Insert / Check, the view bar (Plan | Terrain 3D, Map background, Shadow at time, zoom), the on-object toolbar
// of the building or a plot, the Properties pane (./ui/PropsPane.tsx – plot balance, placement, the former side-panel
// sections), the List pane (./ui/ListPane.tsx), the status hint and facts (coordinates, CRS – Pro).
// Remarks (distance to the boundary …) come from the engine check (./checks.ts) and are shown by the host in the Check
// pane and at the top of Properties for the selected building – never computed once and kept (finding m-k).
// Writes only through `dispatch`; rotations and nudges by keyboard merge into one undo step (frame.dispatchGrouped).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, inputPayloads, parseUrn } from '../../sdk';
import './commands.impl';   // installs the Land command bodies (lazy chunk) – an open editor always has them
import { useEditorChrome } from '../../sdk/frame';
import { Banner, Button } from '../../sdk/ui/kit';
import type { Urn } from '../../core/model';
import { externalSources, type FeatureInfo, type ImportedFile, type SourceInfo } from '../../contracts/external';
import {
  CRS_LABEL, convergenceDeg, fromLonLat, gridToProject, isGridCrs, pl2000For, pointInPolygon, projectToGrid, toLonLat, transform, type GridCrs, type XY,
} from '../../contracts/geo';
import { terrainHeightAt, type SitePlacement } from '../../contracts/site';
import { buildingOf, featuresOut, frameOf as siteFrame, geoReference, shapedTerrain, siteInForce, sitePart, sitePlacement } from './compute';
import { buildingUrn, parcelUrn } from './checks';
import type { LevelInput, SitePart } from './model';
import { GARDEN_PART, landKindOf, type LandKind } from './model';
import { itemCommand } from './items';
import { LAND_NAME, landSiblings, mergedLand, ownerOf, routeToItem } from './landEditor';
import { GARDEN, gardenKindOf, MAX_PADS, newParcelId, plotLabel, type GardenKind } from './model';
import { MapView, type LayerIssue, type MapData, type View } from './MapView';
import { View3D } from './View3D';
import { areaOfInterest, boxOf, contours, featuresToPayload, importedToPayloads, kmlDocument, parcelsToPayload, planGrid, stampFor, terrainFromHeights } from './plan';
import { findPlot } from './search';
import { angleDiff, footprintCentre, placeCentred, planNorthOf, rotateKeepingCentre, rotationForNorth, withRotation } from './placement';
import type { GeoPart } from './model';
import { fmtDist, placementCheck, type Wall } from './boundary';
import { prismShadow, shadowVector, sunPosition, sunTimes } from './sun';
import { gardenAt, plotNumbers } from './garden';
import { addSides, draftSummary, fmtArea, largePlotQuestion, LOCAL_MPP, parseRectangle, parseSides, rectangle, ringArea } from './manual';
import { buildSiteChrome, ICON, type SiteTool, type Topic } from './ui/chrome';
import { FOCUS_ATTR, SiteProps, TOPIC_TITLE, type SitePaneModel } from './ui/PropsPane';
import { SiteList } from './ui/ListPane';
import { plotBalance } from './ui/balance';
import './site.css';

const POLAND: View = { cx: 500000, cy: 500000, mpp: 400 };
/** 100 % zoom = site scale 1:500 on a 96 dpi screen (metres per pixel). */
const MPP100 = (500 * 25.4) / 96 / 1000;
const READ_ONLY_TEXT = 'This is a past version – it cannot be changed.';
const nowIso = () => new Date().toISOString();
const n2 = (v: number, d = 2) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }).format(v);
const deg = (v: number, d = 2) => n2(((Math.round(v * 10 ** d) / 10 ** d) % 360 + 360) % 360, d);
const num = (s: string) => { const v = Number(s.replace(',', '.').trim()); return Number.isFinite(v) && s.trim() !== '' ? v : undefined; };

/** Latest-value ref + a stable function calling it (for handlers handed to the memoised map). */
function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

export default function SiteEditor(props: EditorProps) {
  const { component, dispatch, inputs, blobUrl } = props;
  const frame = frameOf(props), host = hostExtras(props);
  const ro = !!frame?.readOnly;
  const ws = component.component.workspace, compId = component.component.id;
  const levels = useMemo(() => inputPayloads<LevelInput>(inputs, 'plan').filter(l => Array.isArray(l?.walls)), [inputs]);
  // one project north: with a floor plan connected the placement shown and edited is the one in force (its bearing
  // follows the plan's north arrow – ./north), never a second stored north that could disagree
  // a turn made here is shown at once (and held while keys repeat) until the plan's new north comes back through its
  // output – otherwise the building would snap back for a frame and fast repeats would start from the old bearing
  const [pendingTurn, setPendingTurn] = useState<{ geo: GeoPart; northDeg: number; committed: boolean } | null>(null);
  // Land split (2026-12-10): every Land item opens this canvas; it shows the whole Land and edits the open item's layer
  const kind: LandKind = landKindOf(component.component.type.id) ?? 'plot';
  const sib = useMemo(() => landSiblings(props.project, { id: compId, kind }), [props.project, compId, kind]);
  // an item reads the Plot's placement in force (its output follows the floor plan's north)
  const placed = kind === 'plot' ? null : (inputPayloads<SitePlacement>(inputs, 'site')[0] ?? (sib.plot ? props.outputOf?.(sib.plot, 'site') as SitePlacement | undefined : undefined) ?? null);
  const part: SitePart = useMemo(() => {
    if (kind !== 'plot') return mergedLand(props.project, sib, { kind }, placed);
    let p: SitePart; try { p = sitePart(component.parts); } catch { p = sitePart({}); }
    return mergedLand(props.project, sib, { kind, plot: pendingTurn ? { ...p, geo: pendingTurn.geo } : siteInForce(p, levels) });
  }, [component.parts, levels, pendingTurn, kind, sib, props.project, placed]);   // eslint-disable-line react-hooks/exhaustive-deps
  const partRef = useRef(part); partRef.current = part;
  const building = useMemo(() => buildingOf(levels) ?? (Array.isArray(placed?.footprint) && placed!.footprint.length >= 3 ? { outline: placed!.footprint as XY[], height_mm: 6000, walls: [] as XY[][] } : null), [levels, placed]);
  const planNorth = planNorthOf(levels);
  // plans this editor can write the north to (a plan from another workspace cannot be changed from here)
  const planSources = component.component.connectors.filter(k => k.target.port === 'plan' && typeof k.source.component === 'string' && !k.source.component.includes('/')).map(k => k.source.component as string);
  const planNorthNow = planNorth;
  useEffect(() => {
    if (!pendingTurn?.committed) return;
    if (planNorthNow !== null && Math.abs(angleDiff(planNorthNow, pendingTurn.northDeg)) < 2e-3) { setPendingTurn(null); return; }
    const t = setTimeout(() => setPendingTurn(null), 3000);   // never hold a turn the plan did not take
    return () => clearTimeout(t);
  }, [pendingTurn, planNorthNow]);
  const svc = externalSources();
  const [rev, setRev] = useState(0);
  useEffect(() => svc?.subscribe(() => setRev(r => r + 1)), [svc]);
  const sources = useMemo(() => svc?.list() ?? [], [svc, rev]);   // eslint-disable-line react-hooks/exhaustive-deps
  const by = (cap: SourceInfo['provides'][number]) => sources.filter(s => s.provides.includes(cap));
  const firstReady = (cap: SourceInfo['provides'][number]) => by(cap).find(s => s.ready);

  const crs: GridCrs = part.geo?.crs ?? 'EPSG:2180';
  const toView = (c: GridCrs, p: XY): XY => (c === crs ? p : transform(c, crs, p));
  const pcsToView = (p: XY): XY => (part.geo ? projectToGrid(siteFrame(part.geo), p) : p);

  const initialView = (): View => {
    const r = frame?.restored as { view?: View } | undefined;
    if (r?.view) return r.view;
    if (part.geo) return { cx: part.geo.origin.e, cy: part.geo.origin.n, mpp: 0.15 };
    const aoi = areaOfInterest(part, crs);
    if (aoi) return { cx: (aoi[0] + aoi[2]) / 2, cy: (aoi[1] + aoi[3]) / 2, mpp: Math.max(0.05, (aoi[2] - aoi[0]) / 700) };
    // acceptance-5 minor 3: nothing to show yet and no background map – start at plot scale (a 2 m grid where a
    // 25 × 40 m plot fits), not on 10 km squares; with a background map the country view helps to find the place
    if (!part.layers.length) return { cx: Math.round(POLAND.cx), cy: Math.round(POLAND.cy), mpp: LOCAL_MPP };
    return POLAND;
  };
  const [view, setView] = useState<View>(initialView);
  const viewRef = useRef(view); viewRef.current = view;
  const [size, setSize] = useState<[number, number]>([800, 600]);
  const [tool, setTool] = useState<SiteTool>('pan');
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const HOME: Record<LandKind, Topic> = { plot: 'plot', map: 'layers', terrain: 'terrain', surroundings: 'context', garden: 'garden' };
  const [topic, setTopicState] = useState<Topic>(() => HOME[landKindOf(props.component.component.type.id) ?? 'plot']);
  const [busy, setBusy] = useState('');
  const [cursor, setCursor] = useState<XY | null>(null);
  const [marker, setMarker] = useState<XY | undefined>();
  const [draft, setDraft] = useState<XY[]>([]);
  /** Land decision 2: what the Garden tool draws (the draft points are shared with the plot outline). */
  const [gardenKind, setGardenKind] = useState<GardenKind>('lawn');
  const [info, setInfo] = useState<(FeatureInfo & { source: SourceInfo })[]>([]);
  const [attr, setAttr] = useState<string[]>([]);
  const [layerIssues, setLayerIssues] = useState<LayerIssue[]>([]);
  const [attr3d, setAttr3d] = useState('');
  const [showMap, setShowMap] = useState(true);
  const [showShadows, setShowShadows] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [contourStep, setContourStep] = useState('0.5');
  const [g3d, setG3d] = useState('');
  const [gOffset, setGOffset] = useState('32');
  const [preview, setPreview] = useState<{ file: ImportedFile; crsPick: GridCrs | '4326' | '' } | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => frame?.registerLifecycle({ onDeactivate: () => ({ view: viewRef.current } as unknown as Json), hasUncommittedToolState: () => draftRef.current.length > 0, discardToolState: () => setDraft([]) }), [frame]);   // eslint-disable-line react-hooks/exhaustive-deps
  const draftRef = useRef(draft); draftRef.current = draft;

  // messages: results → status bar (frame.report), problems → the host's single message; never check results
  const report = (text: string, undo = false) => { frame?.report?.(text, { undo }); };
  const warn = (text: string) => { frame?.notify(text, 'warning'); };
  const gardenIds = useMemo(() => new Set(((sib.garden ? (props.project?.components[sib.garden]?.parts[GARDEN_PART] as { features?: { id: string }[] } | undefined)?.features : undefined) ?? []).map(f => f.id)), [props.project, sib.garden]);
  /** Write a Plot command where its data lives: the open item (dispatch) or another Land item (one transact step that
   *  also creates and connects the item when it is missing). */
  const routed = useRef<{ base: unknown; project: typeof props.project; sib: typeof sib } | null>(null);
  const run = (type: string, payload: unknown, label?: string): boolean => {
    if (ro) { warn(READ_ONLY_TEXT); return false; }
    const owner = type.startsWith('site.') ? ownerOf(type, payload, id => gardenIds.has(id)) : kind;
    if (owner === kind) { dispatch(itemCommand(kind, type) ?? type, payload as Json, label ? { label } : undefined); return true; }
    if (!props.transact) { warn(`Open the ${LAND_NAME[owner]} to change this.`); return false; }
    // a second routed write in the same handler (a file import: objects, then terrain) sees the item the first one added
    const at = routed.current?.base === props.project ? routed.current : { base: props.project, project: props.project, sib };
    const r = routeToItem(at.project, at.sib, owner, type, payload as Json, { folder: component.component.folder });
    if (!r.commands.length) { warn(`Add a ${LAND_NAME[owner]} item first.`); return false; }
    props.transact(label ?? LAND_NAME[owner], r.commands);
    if (r.created && r.after) routed.current = { base: props.project, project: r.after, sib: { ...at.sib, [owner]: r.created } };
    if (r.created) report(`${LAND_NAME[owner]} added to the workspace and connected.`);
    return true;
  };
  /** Writes to another item that are not the open one's: a run of key repeats or slider ticks is sent once it settles
   *  (one undo step, like a grouped write on the open item). */
  const settle = useRef<{ group: string; timer: ReturnType<typeof setTimeout>; send: () => void } | null>(null);
  useEffect(() => () => { const p = settle.current; if (p) { clearTimeout(p.timer); p.send(); } }, []);
  /** Grouped writes (one undo step for a run of keys or a slider) on the open item; elsewhere a plain write. */
  const writeGrouped = (type: string, payload: Json, group: string, opts?: { label?: string }) => {
    const owner = ownerOf(type, payload, id => gardenIds.has(id));
    if (owner === kind && frame?.dispatchGrouped) { if (ro) { warn(READ_ONLY_TEXT); return; } frame.dispatchGrouped(itemCommand(kind, type) ?? type, payload, group, opts); }
    else {
      const prev = settle.current;
      if (prev) { clearTimeout(prev.timer); if (prev.group !== group) prev.send(); }
      const send = () => { settle.current = null; run(type, payload, opts?.label); };
      settle.current = { group, send, timer: setTimeout(send, 450) };
    }
  };
  const guard = async (what: string, fn: () => Promise<void>) => { setBusy(what); try { await fn(); } catch (e) { warn((e as Error).message); } finally { setBusy(''); } };
  const openPane = (p: 'props' | 'check' | 'list') => frame?.openPane?.(p);
  /** Properties section + optional field to focus (scoped to this editor's frame). */
  const root = useRef<HTMLDivElement>(null);
  const focusField = (f: string) => {
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLInputElement>(`[${FOCUS_ATTR}="${f}"]`);
      if (el) { el.focus(); el.select?.(); return; }
      if (++tries < 10) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  };
  const setTopic = (t: Topic, field?: string) => { setTopicState(t); openPane('props'); if (field && field !== 'balance') focusField(field); };

  // ---------- derived ----------
  const site = useMemo(() => sitePlacement(part, ws, compId, levels), [part, ws, compId, levels]);
  const shaped = useMemo(() => shapedTerrain(part, building?.outline ?? null), [part, building]);
  const terrain = shaped.terrain;
  const feats = useMemo(() => featuresOut(part, ws, compId), [part, ws, compId]);
  const geoRef = part.geo ? geoReference(part.geo) : null;
  const sun = useMemo(() => (geoRef ? sunPosition(geoRef.lonLat[0], geoRef.lonLat[1], part.sun.date, part.sun.time) : null), [geoRef?.lonLat[0], geoRef?.lonLat[1], part.sun.date, part.sun.time]);   // eslint-disable-line react-hooks/exhaustive-deps
  const check = useMemo(() => placementCheck(part, building?.outline, (site.facades as Wall[] | undefined) ?? null), [part, building, site]);
  const pivot: XY = building ? footprintCentre(building.outline) : [0, 0];

  // ---------- selection (URNs: <ws>/<part>#building, #parcel-<id>; honours ?sel= on open) ----------
  const selected = useMemo(() => {
    for (const u of props.selection) {
      const p = parseUrn(u);
      if (p.component && p.component !== compId) continue;
      if (p.element === 'building') return 'building';
      if (p.element?.startsWith('parcel-')) { const id = p.element.slice(7); if (part.parcels.some(x => x.id === id)) return `parcel:${id}`; }
      if (p.element && part.features.some(f => f.id === p.element && gardenKindOf(f))) return `garden:${p.element}`;
    }
    return null;
  }, [props.selection, compId, part.parcels, part.features]);
  const selParcel = selected?.startsWith('parcel:') ? selected.slice(7) : null;
  const selGarden = selected?.startsWith('garden:') ? part.features.find(f => f.id === selected.slice(7)) ?? null : null;
  const selectId = (id: string | null) => props.select(id === 'building' ? [buildingUrn(ws, compId)] : id?.startsWith('parcel:') ? [parcelUrn(ws, compId, id.slice(7))] : id?.startsWith('garden:') ? [`${ws}/${compId}#${id.slice(7)}`] : []);

  const mapData: MapData = useMemo(() => {
    const houseOutline = building && part.geo ? building.outline.map(pcsToView) : undefined;
    const shadows: XY[][] = [];
    if (showShadows && sun && geoRef) {
      const v = shadowVector(sun.azimuth, sun.elevation, geoRef.trueNorthDeg);
      if (v) {
        if (building) shadows.push(...prismShadow(building.outline, building.height_mm, v).map(r => r.map(pcsToView)));
        for (const f of feats.features) if (f.geometry.type === 'polygon' && f.height_mm) shadows.push(...prismShadow(f.geometry.coords as XY[], f.height_mm, v).map(r => r.map(pcsToView)));
      }
    }
    const cstep = (num(contourStep) ?? 0.5) * 1000;
    return {
      crs,
      rasters: showMap ? part.layers.filter(l => l.kind === 'raster' && l.visible && l.sourceId && !l.image).map(l => ({ key: l.id, sourceId: l.sourceId!, ...(l.layer ? { layer: l.layer } : {}), opacity: l.opacity, title: l.title })) : [],
      images: showMap ? part.layers.filter(l => l.visible && l.image).map(l => ({ key: l.id, url: blobUrl(l.image!.blob), corners: l.image!.corners.map(c => toView(l.image!.crs, c)) as [XY, XY, XY], opacity: l.opacity })) : [],
      parcels: part.parcels.map(x => ({ id: x.id, ring: x.outline.map(q => toView(x.crs, q)), own: x.role === 'own', label: plotLabel(x) })),
      setbacks: (site.setbacks.flatMap(s => s.line ?? []) as XY[][]).map(r => r.map(pcsToView)),
      features: part.features.map(f => ({ id: f.id, kind: f.kind, surface: gardenKindOf(f) ?? undefined, type: f.geometry.type, coords: (f.geometry.type === 'point' ? [f.geometry.coords] : f.geometry.coords).map(q => toView(f.crs, q as XY)), ...(f.kind === 'building' && f.height_m ? { label: `${n2(f.height_m, 1)} m` } : f.name ? { label: f.name } : {}) })),
      contours: showContours && part.terrain && part.geo ? contours(terrain, cstep).map(s => ({ a: pcsToView(s.a), b: pcsToView(s.b), major: Math.abs(s.level % (cstep * 5)) < 1 })) : [],
      ...(houseOutline && building ? { house: { walls: building.walls.map(w => w.map(pcsToView)), outline: houseOutline, center: pcsToView(footprintCentre(building.outline)) } } : {}),
      shadows,
      distances: building && part.geo ? check.edges.map(d => ({ a: pcsToView(d.near[0]), b: pcsToView(d.near[1]), text: `${n2(d.distance_mm / 1000)} m`, warn: d.warn })) : [],
      draft, ...(marker ? { marker } : {}),
      grid: !showMap || !part.layers.some(l => l.visible),
      selected: selected === 'building' ? 'building' : selParcel ?? selGarden?.id ?? null,
      ...(tool === 'garden' && GARDEN[gardenKind].geom === 'line' ? { draftOpen: true } : {}),
      trueNorthDeg: part.geo ? -convergenceDeg(crs, toLonLat(crs, [part.geo.origin.e, part.geo.origin.n])) : 0,
    };
  }, [part, building, site, terrain, feats, sun, showShadows, showContours, contourStep, draft, marker, check, showMap, selected, selParcel, selGarden, tool, gardenKind]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- actions ----------
  const pickParcelAt = (p: XY) => guard('Finding the parcel…', async () => {
    const s = firstReady('parcels');
    if (!svc || !s) throw new Error('No parcel source is set up – add one in Settings › Data sources.');
    const rs = await svc.parcels(s.id, { at: p, crs });
    if (!rs.length) { warn('No parcel was found here.'); return; }
    run('site.importParcels', { parcels: parcelsToPayload(rs, crs, !part.parcels.some(x => x.role === 'own')), source: stampFor(s, nowIso(), 'import', rs[0].id) }, `Parcel ${rs[0].number ?? rs[0].id}`);
    report(`Parcel ${rs[0].id} loaded${rs[0].region ? ` (${rs[0].region})` : ''}.`, true);
  });
  const [parcelQuery, setParcelQuery] = useState('');
  const findParcel = () => guard('Finding the parcel…', async () => {
    const q = parcelQuery.trim();
    const s = firstReady('parcels'), gs = firstReady('geocode');
    if (!svc) throw new Error('Map data sources are not available here.');
    const r = await findPlot(q, {
      crs,
      ...(s ? { byId: (x: string) => svc.parcels(s.id, { id: x }), byPoint: (p: XY) => svc.parcels(s.id, { at: p, crs }) } : {}),
      ...(gs && svc.geocode ? { geocode: (x: string) => svc.geocode!(gs.id, { text: x, crs, limit: 5 }) } : {}),
    });
    if (r.point) { setMarker(r.point.at); setView({ cx: r.point.at[0], cy: r.point.at[1], mpp: 0.3 }); }
    if (!r.ok || !s) { warn(r.message); return; }
    const rs = r.parcels;
    run('site.importParcels', { parcels: parcelsToPayload(rs.slice(0, 20), crs, !part.parcels.some(x => x.role === 'own')), source: stampFor(s, nowIso(), 'import', r.via === 'address' ? `${q} → ${rs[0].id}` : q) }, `Parcels found: ${rs.length}`);
    const box = boxOf(rs.flatMap(x => x.outline.map(p => toView(x.crs, p))), 15);
    setView({ cx: (box[0] + box[2]) / 2, cy: (box[1] + box[3]) / 2, mpp: Math.max(0.05, (box[2] - box[0]) / 600) });
    report(r.message, true);
  });
  const groundAt = async (p: XY): Promise<number | null> => {
    const local = part.geo ? terrainHeightAt(terrain, [0, 0]) : null;
    const s = firstReady('elevation');
    if (svc && s) { try { const r = await svc.elevation(s.id, { crs, points: [p] }); if (r.heights[0] !== null) return r.heights[0]; } catch { /* fall back */ } }
    return local !== null && part.geo ? part.geo.origin.h + local / 1000 : null;
  };
  /** Place the building with its footprint centre on `p` – at once, never waiting for the network (CI finding: the terrain
   *  height lookup held the placement back while map services answered slowly). A first placement then asks the terrain
   *  source for the ground height (≤ 4 s) and, if the building has not been moved meanwhile, sets ±0.00 = ground + 0.30 m
   *  in the SAME undo step (frame.dispatchGrouped). */
  /** The building is placed, moved and turned in the Plot (it follows the floor plan's north there); other items show it. */
  const notPlot = () => { if (kind === 'plot') return false; warn('Open the Plot to place, move or turn the building.'); return true; };
  const placeAt = (p: XY) => {
    if (ro) { warn(READ_ONLY_TEXT); return; }
    if (notPlot()) return;
    const first = !part.geo;
    // keep a bearing already set; a first placement follows the plan's north arrow (one project north)
    const rot = part.geo?.rotationDeg ?? rotationForNorth(crs, p, planNorth ?? 0);
    const h = part.geo?.origin.h ?? 100;
    const next = { ...placeCentred(crs, p, rot, pivot, h), source: part.geo?.source ?? 'map click' };
    const group = `site:place:${Date.now()}`;
    if (frame?.dispatchGrouped) writeGrouped('site.setGeo', next as unknown as Json, group, { label: 'Place the building' });
    else run('site.setGeo', next, 'Place the building');
    partRef.current = { ...partRef.current, geo: next };
    setTool('move');
    if (view.mpp > 0.5) setView({ cx: p[0], cy: p[1], mpp: 0.15 });
    selectId('building');
    // the distance remarks follow from the engine check (Check pane) – nothing is computed here and kept
    report('Building placed on the map. Drag it or use the arrows; [ and ] rotate it.', true);
    if (!first || !firstReady('elevation')) return;
    const timeout = new Promise<null>(res => setTimeout(() => res(null), 4000));
    void Promise.race([groundAt(p).catch(() => null), timeout]).then(g => {
      const cur = partRef.current.geo;
      if (g === null || !cur || Math.abs(cur.origin.e - next.origin.e) > 0.01 || Math.abs(cur.origin.n - next.origin.n) > 0.01 || Math.abs(angleDiff(cur.rotationDeg, next.rotationDeg)) > 0.01) return;
      const withH = { ...cur, origin: { ...cur.origin, h: Math.round((g + 0.3) * 100) / 100 }, source: 'terrain height + 0.30 m (verify with the site plan)' };
      if (frame?.dispatchGrouped) writeGrouped('site.setGeo', withH as unknown as Json, group, { label: 'Place the building' });
      else run('site.setGeo', withH, 'Place the building');
    });
  };
  /** Enter on the map: Place building puts the building in the middle of OUR plot when there is one (deterministic –
   *  independent of where the map happens to be centred); other tools pick the centre of the map. */
  const onPickCentre = useStableFn(() => {
    if (tool === 'place') {
      const own = mapData.parcels.find(x => x.own);
      if (own) { placeAt(footprintCentre(own.ring)); return; }
    }
    onPick([view.cx, view.cy]);
  });
  const quickStart = () => {
    const pick = (connector: string) => sources.find(s => s.connector === connector && s.ready);
    const orto = pick('gugik.orto'), kieg = pick('gugik.kieg'), osm = pick('osm.tiles');
    if (orto) addLayer(orto, 'standard'); else if (osm) addLayer(osm);
    if (kieg) addLayer(kieg);
    if (!orto && !osm) { warn('No background map source is set up – add one in Settings › Data sources.'); setTopic('layers'); }
  };
  const infoAt = (p: XY) => guard('Asking for information…', async () => {
    if (!svc) return;
    const visibleSrc = new Set(part.layers.filter(l => l.visible).map(l => l.sourceId));
    const ss = by('featureInfo').filter(s => s.ready && (visibleSrc.has(s.id) || !part.layers.length));
    if (!ss.length) throw new Error('Turn on a local plan, parcel or utilities layer – those answer a click.');
    setMarker(p);
    const res = (await Promise.all(ss.map(async s => { try { return (await svc.featureInfo(s.id, { crs, at: p })).map(r => ({ ...r, source: s })); } catch { return [{ title: s.name, text: 'This source did not answer.', attrs: {}, source: s }]; } }))).flat();
    setInfo(res); setTopic('context');
    if (!res.length) report('Nothing is recorded here.');
  });
  const onPick = useStableFn((p: XY) => {
    if (tool === 'parcel') pickParcelAt(p);
    else if (tool === 'place') placeAt(p);
    else if (tool === 'info') infoAt(p);
    else if (tool === 'draw' || tool === 'garden') {
      const q: XY = [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000], geom = tool === 'garden' ? GARDEN[gardenKind].geom : 'polygon';
      if (geom === 'point') { saveGarden([q]); return; }
      const near = (a: XY) => Math.hypot(p[0] - a[0], p[1] - a[1]) < 12 * view.mpp;
      if (geom === 'polygon' && draft.length >= 3 && near(draft[0])) { finishDraft(); return; }
      if (geom === 'line' && draft.length >= 2 && near(draft[draft.length - 1])) { finishDraft(); return; }   // click the last point again: done
      if (draft.length && near(draft[draft.length - 1])) return;   // a double click / repeated Enter adds no zero-length side
      setDraft(d => [...d, q]);
    }
  });
  const savePlot = (ring: XY[], label: string): boolean => {
    const q = largePlotQuestion(ring);
    if (q && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(q)) { warn('The outline was not saved – draw the plot in metres.'); return false; }
    run('site.drawParcel', { id: newParcelId(part.parcels), crs, outline: ring }, label);
    return true;
  };
  /** A garden element drawn by hand (Land decision 2) – in the map's grid CRS like the plot outline. */
  const saveGarden = (pts: XY[], kind: GardenKind = gardenKind): boolean => {
    const g = GARDEN[kind];
    if (!part.geo && !part.parcels.length) { warn('Draw or find the plot first – the garden is drawn on it.'); return false; }
    if (g.geom === 'polygon' && ringArea(pts) < 0.05) { warn(`${g.label}: the outline has no area – click at least three different corners.`); return false; }
    if (!run('site.drawGarden', { surface: kind, crs, coords: pts }, g.label)) return false;
    report(`${g.label} drawn${g.geom === 'polygon' ? `: ${fmtArea(ringArea(pts))}` : ''}.`, true);
    return true;
  };
  const finishDraft = () => {
    if (tool === 'garden') {
      const need = GARDEN[gardenKind].geom === 'line' ? 2 : 3;
      if (draft.length >= need && !saveGarden(draft)) return;   // refused: the draft stays
      setDraft([]);   // the Garden tool stays armed: draw the next lawn or bed straight away (Esc ends)
      return;
    }
    if (draft.length >= 3 && !savePlot(draft, 'Plot outline')) return; setDraft([]); setTool('pan');
  };
  /** Arm a garden kind. A draft of the same shape carries over (lawn → terrace keeps the corners); otherwise a finished
   *  enough draft is saved first, and only an unfinishable one is dropped. */
  const startGarden = (k: GardenKind) => {
    const was = tool === 'garden' ? GARDEN[gardenKind].geom : tool === 'draw' ? 'polygon' : null;
    if (draft.length && was && was !== GARDEN[k].geom) {
      if (tool === 'garden' && draft.length >= (was === 'line' ? 2 : 3)) saveGarden(draft);
      else if (tool === 'draw' && draft.length >= 3) savePlot(draft, 'Plot outline');
      setDraft([]);
    } else if (tool === 'draw' && draft.length >= 3) { savePlot(draft, 'Plot outline'); setDraft([]); }
    setGardenKind(k); setTool('garden'); setMode('2d');
  };
  /** Any other tool: a drawing in progress cannot be finished there, so it ends. */
  const switchTool = (t: SiteTool) => { if (t !== 'draw' && t !== 'garden') setDraft([]); setTool(t); setMode('2d'); };
  const drawCentre = (): XY => (building && part.geo ? pcsToView(footprintCentre(building.outline)) : [view.cx, view.cy]);
  /** Drawing by hand happens in metres: at country scale (no map yet) the view zooms to a local metric grid centred on
   *  the house – an unplaced house is placed there in a local frame (to be geo-referenced later). */
  const startDraw = () => {
    setTool('draw'); setDraft([]); setMode('2d'); setTopic('plot');
    if (view.mpp <= 2 && (part.geo || !building)) return;
    const c: XY = part.geo ? drawCentre() : [Math.round(view.cx), Math.round(view.cy)];
    if (!part.geo && building) run('site.setGeo', { ...placeCentred(crs, c, 0, pivot, 100), source: 'local frame without a map – to be placed later' }, 'Building in a local frame');
    setView({ cx: c[0], cy: c[1], mpp: LOCAL_MPP });
  };
  const [sideText, setSideText] = useState('');
  const [rectText, setRectText] = useState('25 × 40');
  const typeSides = () => {
    const sides = parseSides(sideText);
    if (!sides) { warn('Type a side length in metres, e.g. 25 (or 25@90 – direction in degrees, 0 = east).'); return; }
    const next = addSides(draft, sides, drawCentre());
    setDraft(next); setSideText('');
    const b = boxOf(next, 0), ext = Math.max(b[2] - b[0], b[3] - b[1]);
    if (ext / view.mpp > 300) setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: ext / 300 });
  };
  const placeRectangle = () => {
    const wd = parseRectangle(rectText);
    if (!wd) { warn('Type the plot size in metres, e.g. 25 × 40.'); return; }
    const c = drawCentre();
    if (view.mpp > 2) setView({ cx: c[0], cy: c[1], mpp: Math.max(LOCAL_MPP, Math.max(...wd) / 500) });
    if (savePlot(rectangle(c, wd[0], wd[1]), `Plot ${rectText} m`)) { setDraft([]); setTool('pan'); report(`Plot ${rectText} m inserted.`, true); }
  };
  /** Keyboard / button moves and turns: consecutive ones merge into ONE undo step. */
  const nudge = (de: number, dn: number, grouped = false) => {
    if (notPlot()) return;
    if (!partRef.current.geo) return;
    flushTurn();
    if (ro) { warn(READ_ONLY_TEXT); return; }
    const payload = { de: Math.round(de * 1000) / 1000, dn: Math.round(dn * 1000) / 1000 };
    if (grouped && frame?.dispatchGrouped) writeGrouped('site.nudgeGeo', payload, 'site:move-building', { label: 'Move building' });
    else run('site.nudgeGeo', payload, 'Move building');
  };
  // every rotation pivots on the footprint centre (the house turns in place instead of swinging round its insertion point)
  const rotate = (d: number, grouped = false) => {
    if (notPlot()) return;
    const g = partRef.current.geo;
    if (!g) return;
    if (ro) { warn(READ_ONLY_TEXT); return; }
    turnTo(rotateKeepingCentre(g, d, pivot), `Rotate building ${n2(d, 1)}°`, grouped);
  };
  const turnQueue = useRef<{ geo: GeoPart; northDeg: number; label: string } | null>(null);
  const turnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Write the queued turn: the placement and the plan north of every connected storey in one changeset. */
  const flushTurn = useStableFn(() => {
    if (turnTimer.current) { clearTimeout(turnTimer.current); turnTimer.current = null; }
    const q = turnQueue.current; turnQueue.current = null;
    if (!q || !props.transact) return;
    const tid = props.transact(q.label, [
      { type: 'site.setGeo', target: sib.plot ?? compId, payload: q.geo as unknown as Json },
      ...planSources.map(id => ({ type: 'core.updateSettings', target: id, payload: { settings: { northDeg: q.northDeg } } })),
    ]);
    setPendingTurn(tid ? { geo: q.geo, northDeg: q.northDeg, committed: true } : null);
  });
  useEffect(() => () => flushTurn(), [flushTurn]);
  /** Turn the building. With a floor plan connected its north arrow IS the project north, so the turn is written to the
   *  plan's north setting (every connected storey) together with the placement, in one undo step. */
  const turnTo = (next: GeoPart, label: string, grouped = false) => {
    if (notPlot()) return;
    if (ro) { warn(READ_ONLY_TEXT); return; }
    if (planNorth !== null) {
      if (!planSources.length || !props.transact) { warn('North comes from the floor plan here – set Plan north in the floor plan.'); return; }
      partRef.current = { ...partRef.current, geo: next };   // fast repeats build on the last turn
      const northDeg = Math.round(geoReference(next).trueNorthDeg * 1000) / 1000;
      const pend = { geo: next, northDeg, label };
      turnQueue.current = pend;
      setPendingTurn({ geo: next, northDeg, committed: false });
      // a run of keyboard turns becomes ONE undo step: it is written once the keys rest
      if (turnTimer.current) clearTimeout(turnTimer.current);
      if (grouped) turnTimer.current = setTimeout(flushTurn, 450); else flushTurn();
      return;
    }
    partRef.current = { ...partRef.current, geo: next };
    if (grouped && frame?.dispatchGrouped) writeGrouped('site.setGeo', next as unknown as Json, 'site:rotate-building', { label: 'Rotate building' });
    else run('site.setGeo', next, label);
  };
  const onMoveHouse = useStableFn((d: XY) => nudge(d[0], d[1]));
  const onRotateHouse = useStableFn((d: number) => rotate(d));
  /** Keyboard moves / turns are announced politely (status bar live region) with the distance to the nearest boundary. */
  const announce = useRef<string | null>(null);
  const onNudge = useStableFn((d: XY, r: number) => { announce.current = r ? 'Building rotated' : 'Building moved'; if (r) rotate(r, true); else nudge(d[0], d[1], true); });
  const onSelectAt = useStableFn((p: XY) => {
    if (mapData.house && pointInPolygon(p, mapData.house.outline)) { selectId('building'); return; }
    const g = gardenAt(mapData.features, p, 8 * view.mpp);
    if (g) { selectId(`garden:${g}`); return; }
    const hit = [...mapData.parcels].sort((a, b) => Number(b.own) - Number(a.own)).find(x => pointInPolygon(p, x.ring));
    selectId(hit ? `parcel:${hit.id}` : null);
  });
  const onEscape = useStableFn(() => {
    if ((tool === 'draw' || tool === 'garden') && draft.length) { setDraft([]); return true; }
    if (tool !== 'pan') { setTool('pan'); return true; }
    if (selected) { selectId(null); return true; }
    return false;
  });
  const onSize = useStableFn((w: number, h: number) => setSize([w, h]));
  const onLayerIssues = useStableFn((i: LayerIssue[]) => setLayerIssues(i));
  const onAttribution = useStableFn((a: string[]) => setAttr(a));
  const onPointer = useStableFn((p: XY | null) => setCursor(p));

  const fetchTerrain = (margin: number) => guard('Fetching terrain heights…', async () => {
    const s = firstReady('elevation');
    if (!svc || !s) throw new Error('No terrain height source is set up – add one in Settings › Data sources.');
    const aoi = areaOfInterest(part, crs, building?.outline ?? [], margin) ?? [view.cx - 50, view.cy - 50, view.cx + 50, view.cy + 50];
    const g = planGrid(aoi, 1681, 1);
    const r = await svc.elevation(s.id, { crs, points: g.nodes });
    run('site.setTerrain', { terrain: terrainFromHeights(crs, g, r.heights, stampFor(s, nowIso(), 'import', `grid ${g.cols}×${g.rows}, step ${g.step} m`)) }, `Terrain from ${s.name}`);
    report(`Terrain: ${g.cols} × ${g.rows} points every ${g.step} m.`, true);
  });
  const fetchFeatures = (sourceId: string, margin: number) => guard('Fetching the surroundings…', async () => {
    const s = sources.find(x => x.id === sourceId);
    if (!svc || !s) return;
    const aoi = areaOfInterest(part, crs, building?.outline ?? [], margin) ?? [view.cx - 150, view.cy - 150, view.cx + 150, view.cy + 150];
    const fs = await svc.features(s.id, { crs, bbox: aoi });
    run('site.importFeatures', { features: featuresToPayload(fs, crs, stampFor(s, nowIso(), 'import')).slice(0, 3000), source: stampFor(s, nowIso(), 'import', aoi.map(v => v.toFixed(0)).join(',')), replaceFrom: s.connector }, `Surroundings from ${s.name}: ${fs.length}`);
    report(`${fs.length} objects loaded.`, true);
  });
  const addLayer = (s: SourceInfo, layer?: string) => {
    const id = `${s.connector.replace(/\W+/g, '-')}${layer ? '-' + layer : ''}`.slice(0, 70);
    run('site.addLayer', { id: part.layers.some(l => l.id === id) ? `${id}-${part.layers.length + 1}` : id, title: layer ? `${s.name} – ${s.layers?.find(l => l.id === layer)?.title ?? layer}` : s.name, kind: s.provides.includes('tiles3d') ? 'tiles3d' : 'raster', sourceId: s.id, connector: s.connector, ...(layer ? { layer } : {}), policy: 'live', visible: true, opacity: s.provides.includes('featureInfo') ? 0.85 : 1, attribution: s.attribution, licence: s.licence.slice(0, 300) }, `Layer: ${s.name}`);
  };

  // files
  const fileRef = useRef<HTMLInputElement>(null);
  const openFile = (name: string, bytes: Uint8Array) => guard('Reading the file…', async () => {
    if (!svc) throw new Error('File import needs the map data sources, which are not available here.');
    const f = await svc.importFile({ name, bytes });
    setPreview({ file: f, crsPick: f.crs === 'unknown' ? '' : f.crs === 'EPSG:4326' ? '4326' : isGridCrs(f.crs) ? f.crs : '' });
    setTopic('files');
  });
  const applyImport = (what: { parcels: boolean; features: boolean; terrain: boolean; image: boolean }) => guard('Importing…', async () => {
    if (!preview) return;
    const fileCrs = preview.crsPick === '4326' ? 'EPSG:4326' : preview.crsPick || 'unknown';
    const file: ImportedFile = { ...preview.file, crs: fileCrs as ImportedFile['crs'], ...(preview.file.dem ? { dem: { ...preview.file.dem, crs: preview.file.dem.crs === 'unknown' ? fileCrs as ImportedFile['crs'] : preview.file.dem.crs } } : {}) };
    const stamp = { connector: 'file.geo', source: preview.file.name, at: nowIso(), policy: 'file' as const };
    const r = importedToPayloads(file, crs, stamp, { box: areaOfInterest(part, crs, building?.outline ?? [], 60), parcelsAsOwn: !part.parcels.some(x => x.role === 'own') });
    if (what.parcels && r.parcels.length) run('site.importParcels', { parcels: r.parcels.slice(0, 50), source: stamp }, `Plots from ${file.name}`);
    if (what.features && r.features.length) run('site.importFeatures', { features: r.features.slice(0, 3000), source: stamp }, `Objects from ${file.name}`);
    if (what.terrain && r.terrain) run('site.setTerrain', { terrain: r.terrain }, `Terrain from ${file.name}`);
    if (what.image && file.image?.corners && host.stageFile) {
      const im = file.image;
      let blob: Blob;
      if (im.mime === 'image/x-raw-rgba' && im.width && im.height) {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(im.bytes), im.width, im.height), 0, 0);
        blob = await new Promise<Blob>(res => c.toBlob(b => res(b!), 'image/png'));
      } else blob = new Blob([im.bytes.slice().buffer], { type: im.mime });
      const staged = await host.stageFile(new File([blob], file.name.replace(/\.\w+$/, '') + '.png', { type: blob.type }));
      run('site.addLayer', { id: `img-${part.layers.length + 1}`, title: file.name, kind: 'raster', connector: 'file.geo', policy: 'file', visible: true, opacity: 0.9, attribution: '', image: { blob: staged.path, crs, corners: im.corners!.map(c => (fileCrs === 'unknown' ? c : transform(fileCrs as GridCrs, crs, c))) } }, 'Map image from a file');
    }
    if (!part.geo && (r.parcels.length || r.features.length)) {
      const pts = [...r.parcels.flatMap(p => p.outline), ...r.features.flatMap(f => (f.geometry.type === 'point' ? [f.geometry.coords] : f.geometry.coords))] as XY[];
      if (pts.length) { const b = boxOf(pts, 20); setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: Math.max(0.05, (b[2] - b[0]) / 600) }); }
    }
    setPreview(null);
    report('File imported.', true);
  });
  const download = (name: string, data: BlobPart, type: string) => { const u = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  const exportKml = (kmz: boolean) => guard('Exporting…', async () => {
    if (!svc) throw new Error('Export needs the map data sources, which are not available here.');
    const doc = kmlDocument(part, component.component.name || 'House', building?.outline ?? null, building?.height_mm ?? 0);
    if (kmz) download(`${compId}.kmz`, (await svc.exportKmz(doc)).slice().buffer, 'application/vnd.google-earth.kmz');
    else download(`${compId}.kml`, svc.exportKml(doc), 'application/vnd.google-earth.kml+xml');
    report(`Exported ${kmz ? 'KMZ' : 'KML'} for Google Earth.`);
  });
  const myLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { warn('This browser does not share its location.'); return; }
    navigator.geolocation.getCurrentPosition(pos => { const p = fromLonLat(crs, [pos.coords.longitude, pos.coords.latitude]); setView({ cx: p[0], cy: p[1], mpp: 0.3 }); setMarker(p); }, () => warn('Your location is not available.'), { enableHighAccuracy: true, timeout: 15000 });
  };
  const [goTo, setGoTo] = useState('');
  const go = () => {
    const v = goTo.split(/[;,\s]+/).map(num).filter((x): x is number => x !== undefined);
    if (v.length < 2) { warn('Type "latitude, longitude" (e.g. 52.2297, 21.0122).'); return; }
    const p: XY = Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180 ? fromLonLat(crs, [v[1], v[0]]) : [v[0], v[1]];
    setView({ cx: p[0], cy: p[1], mpp: 0.3 }); setMarker(p);
  };

  // ---------- view: zoom, fit, reveal ----------
  const fitBox = (pts: XY[], pad = 10) => {
    if (!pts.length) return;
    const b = boxOf(pts, pad), [w, h] = size;
    setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: Math.max(0.02, (b[2] - b[0]) / Math.max(100, w), (b[3] - b[1]) / Math.max(100, h)) });
  };
  const ptsOf = (id: string | null): XY[] => id === 'building' ? mapData.house?.outline ?? [] : id?.startsWith('parcel:') ? mapData.parcels.find(x => x.id === id.slice(7))?.ring ?? []
    : id?.startsWith('garden:') ? (() => { const c = mapData.features.find(f => f.id === id.slice(7))?.coords ?? []; return c.length === 1 ? [[c[0][0] - 3, c[0][1] - 3], [c[0][0] + 3, c[0][1] + 3]] as XY[] : c; })() : [];
  const fitAll = () => {
    const pts = [...mapData.parcels.filter(p => p.own).flatMap(p => p.ring), ...(mapData.house?.outline ?? [])];
    if (pts.length) fitBox(pts); else if (part.geo) setView({ cx: part.geo.origin.e, cy: part.geo.origin.n, mpp: 0.15 });
  };
  const zoomBy = (f: number) => setView(v => ({ ...v, mpp: Math.max(0.02, Math.min(500, v.mpp / f)) }));
  const revealIds = useStableFn((ids: (string | null)[]) => { const pts = ids.flatMap(ptsOf); if (pts.length) { setMode('2d'); fitBox(pts, 12); } });
  useEffect(() => frame?.onReveal?.(urns => {
    const ids = urns.map(u => parseUrn(u)).filter(p => !p.component || p.component === compId).map(p => (p.element === 'building' ? 'building' : p.element?.startsWith('parcel-') ? `parcel:${p.element.slice(7)}` : p.element ? `garden:${p.element}` : null));
    requestAnimationFrame(() => revealIds(ids));
  }), [frame]);   // eslint-disable-line react-hooks/exhaustive-deps

  // on-object toolbar position: the selection's screen box, relative to the host's canvas area
  const lastAnchor = useRef('');
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null, el = root.current?.querySelector('.st-map');
    let a: { x: number; y: number; width: number; height: number } | null = null;
    const pts = mode === '2d' && tool !== 'draw' ? ptsOf(selected) : [];
    if (area && el && pts.length) {
      const [w, h] = size, s = pts.map(p => [(p[0] - view.cx) / view.mpp + w / 2, (view.cy - p[1]) / view.mpp + h / 2] as XY);
      const off = el.getBoundingClientRect(), ar = area.getBoundingClientRect();
      const xs = s.map(p => p[0]), ys = s.map(p => p[1]);
      const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(off.width, Math.max(...xs)), y1 = Math.min(off.height, Math.max(...ys));
      if (x1 > x0 - 1 && y1 > y0 - 1) a = { x: Math.round(off.left - ar.left + x0), y: Math.round(off.top - ar.top + area.scrollTop + y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
    }
    const k = JSON.stringify(a);
    if (k !== lastAnchor.current) { lastAnchor.current = k; frame.setObjectAnchor(a); }
  });

  // ---------- 3D ----------
  const g3dSource = sources.find(s => s.id === g3d && s.ready);
  const drapeLayer = showMap ? part.layers.find(l => l.kind === 'raster' && l.visible && l.sourceId && !l.image) : undefined;
  const house3d = useMemo(() => building ? {
    outline: building.outline, height_mm: building.height_mm,
    walls: levels.flatMap(l => [...l.walls.filter(w => w.kind !== 'partition').map(w => ({ footprint: w.footprint as XY[], z0: l.level.elevation_mm ?? 0, z1: (l.level.elevation_mm ?? 0) + w.z_top_mm })), ...(l.frozen ?? []).map(f => ({ footprint: f.footprint as XY[], z0: l.level.elevation_mm ?? 0, z1: (l.level.elevation_mm ?? 0) + f.z_top_mm }))]),
    openings: levels.flatMap(l => (l.openings ?? []).filter(o => o.type !== 'passage' && Array.isArray(o.footprint) && o.head_mm !== undefined).map(o => ({ footprint: o.footprint as XY[], z0: (l.level.elevation_mm ?? 0) + (o.sill_mm ?? 0), z1: (l.level.elevation_mm ?? 0) + o.head_mm! }))),
  } : undefined, [building, levels]);
  const parcels3d = useMemo(() => site.parcels.map(p => ({ ring: p.outline as XY[], own: p.role === 'own' })), [site]);
  const ownPcs = site.parcels.filter(x => x.role === 'own');
  const focus3d: XY[] = [...(ownPcs.length ? ownPcs : site.parcels).flatMap(x => x.outline as XY[]), ...(building?.outline ?? [])];
  const flatBox = useMemo(() => {
    const b = part.geo ? areaOfInterest(part, crs, building?.outline ?? [], 60) : null;
    if (!b) return null;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, r = Math.max(b[2] - b[0], b[3] - b[1]) / 2;
    const R = Math.ceil(r / 10) * 10, X = Math.round(cx / 10) * 10, Y = Math.round(cy / 10) * 10;
    return [X - R, Y - R, X + R, Y + R] as [number, number, number, number];
  }, [part, building, crs]);
  const buildingsSrc = (['gugik.buildings', 'osm.overpass'] as const).map(c => sources.find(s => s.connector === c && s.ready)).find(Boolean);
  const sun3d = useMemo(() => (sun && geoRef && showShadows ? { ...sun, trueNorthDeg: geoRef.trueNorthDeg } : null), [sun, geoRef?.trueNorthDeg, showShadows]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- pane model ----------
  const [featSrc, setFeatSrc] = useState('');
  const [margin, setMargin] = useState('40');
  const [layerPick, setLayerPick] = useState('');
  const [sbDist, setSbDist] = useState('4');
  const [sbEdges, setSbEdges] = useState<number[]>([]);
  const [sbKind, setSbKind] = useState<'setback' | 'allow15' | 'allow0'>('setback');
  const [geoForm, setGeoForm] = useState<{ e?: string; n?: string; crs?: GridCrs }>({});
  const ownParcel = part.parcels.find(p => p.role === 'own');
  // the own plot for the balance: in PCS once placed; before that its grid outline in mm (same shape and area)
  const ownPcsRing: XY[] | null = check.parcel ? (site.parcels.find(p => p.id === check.parcel)?.outline as XY[] | undefined) ?? null
    : ownPcs[0] ? ownPcs[0].outline as XY[] : ownParcel ? ownParcel.outline.map(q => [q[0] * 1000, q[1] * 1000] as XY) : null;
  const areaOf = (id: string) => site.parcels.find(p => p.id === id)?.area_m2 ?? (() => { const x = part.parcels.find(q => q.id === id); return x ? Math.round(ringArea(x.outline as XY[]) * 100) / 100 : undefined; })();
  const times = geoRef ? sunTimes(geoRef.lonLat[0], geoRef.lonLat[1], part.sun.date) : {};
  const noSvc = !svc;
  const gf = { crs: geoForm.crs ?? part.geo?.crs ?? crs, e: geoForm.e ?? (part.geo ? part.geo.origin.e.toFixed(3) : view.cx.toFixed(2)), n: geoForm.n ?? (part.geo ? part.geo.origin.n.toFixed(3) : view.cy.toFixed(2)) };
  const saveGeo = () => {
    const e = num(gf.e), n = num(gf.n);
    if (e === undefined || n === undefined) { warn('Type E and N as numbers.'); return; }
    let origin: XY = [e, n];
    const untouched = !!part.geo && geoForm.e === undefined && geoForm.n === undefined;
    if (part.geo && gf.crs !== part.geo.crs && untouched) origin = transform(part.geo.crs, gf.crs, origin);
    run('site.setGeo', { crs: gf.crs, origin: { e: origin[0], n: origin[1], h: part.geo?.origin.h ?? 100 }, rotationDeg: part.geo?.rotationDeg ?? rotationForNorth(gf.crs, origin, planNorth ?? 0), source: part.geo?.source ?? 'typed' }, 'Placement (typed)');
    setGeoForm({});
  };
  const tminutes = Number(part.sun.time.slice(0, 2)) * 60 + Number(part.sun.time.slice(3));
  // ---------- Land items: open the others, or add a missing one (created and connected in one undo step) ----------
  const ITEM_TEXT: Record<LandKind, string> = {
    plot: 'the parcels and where the house stands', map: 'base maps: aerial photo, OpenStreetMap, land registry',
    terrain: 'the real shape of the ground', surroundings: 'neighbouring buildings, roads, trees, utilities', garden: 'driveway, terrace, lawn, planting',
  };
  const addItem = (k: LandKind) => {
    if (ro || !props.transact || k === 'plot') return;
    const r = routeToItem(props.project, sib, k, 'site.addLayer', null as never, { folder: component.component.folder });
    const cmds = r.commands.slice(0, -1);   // the item and its connectors, without a write
    if (!cmds.length) return;
    props.transact(`Add ${LAND_NAME[k]}`, cmds);
    if (r.created) props.openComponent?.(r.created);
  };
  const landItems = (['plot', 'map', 'terrain', 'surroundings', 'garden'] as LandKind[]).map(k => ({
    kind: k, name: LAND_NAME[k], text: ITEM_TEXT[k], self: k === kind,
    ...(sib[k] && k !== kind && props.openComponent ? { open: () => props.openComponent!(sib[k]!) } : {}),
    ...(!sib[k] && k !== 'plot' ? { add: () => addItem(k) } : {}),
  }));
  const model: SitePaneModel = {
    home: HOME[kind], items: landItems,
    part, mode: frame?.mode ?? 'basic', readOnly: ro, topic, setTopic: t => setTopicState(t), tool, setTool: switchTool, hasBuilding: !!building, busy, noSvc, sources,
    balance: plotBalance(ownPcsRing, building?.outline ?? null, check.edges, plotNumbers(part), part.limits ?? {}), edges: check.edges, outside: check.outside,
    limits: { builtUpMax_pct: part.limits?.builtUpMax_pct ?? null, greenMin_pct: part.limits?.greenMin_pct ?? null, set: (k, v) => run('site.setLimits', { [k]: v }, k === 'builtUpMax_pct' ? 'Built-up limit' : 'Green area minimum') },
    selectedParcel: selParcel, areaOf,
    parcelQuery, setParcelQuery, findParcel, rectText, setRectText, rectOk: !!parseRectangle(rectText), placeRectangle, startDraw,
    garden: tool === 'garden' ? { label: GARDEN[gardenKind].label, geom: GARDEN[gardenKind].geom, points: draft.length, finish: finishDraft, undoPoint: () => setDraft(d => d.slice(0, -1)),
      summary: draft.length >= 3 && GARDEN[gardenKind].geom === 'polygon' ? `${draft.length} corners, ${fmtArea(ringArea(draft))}` : `${draft.length} point${draft.length === 1 ? '' : 's'}` } : null,
    gardenSel: selGarden ? (() => {
      const k = gardenKindOf(selGarden)!, geom = GARDEN[k].geom, r = selGarden.geometry.type === 'point' ? [] : (selGarden.geometry.coords as XY[]).map(q => toView(selGarden.crs, q));
      const len = r.slice(1).reduce((t, b, i) => t + Math.hypot(b[0] - r[i][0], b[1] - r[i][1]), 0);
      return { label: selGarden.name ?? GARDEN[k].label, kind: k,
        size: geom === 'polygon' ? fmtArea(ringArea(r)) : geom === 'line' ? `${n2(len)} m long` : 'One tree',
        kinds: (Object.keys(GARDEN) as GardenKind[]).filter(x => GARDEN[x].geom === geom).map(x => ({ value: x, label: GARDEN[x].label })),
        setKind: (v: string) => run('site.setGardenKind', { id: selGarden.id, surface: v }, `Now a ${GARDEN[v as GardenKind].label.toLowerCase()}`),
        remove: () => { if (run('site.removeFeatures', { ids: [selGarden.id] }, `Remove ${GARDEN[k].label.toLowerCase()}`)) selectId(null); } };
    })() : null,
    draw: tool === 'draw' ? { sideText, setSideText, typeSides, finish: finishDraft, undoPoint: () => setDraft(d => d.slice(0, -1)), points: draft.length, summary: draft.length ? draftSummary(draft) : '' } : null,
    setRole: (id, role) => run('site.setParcelRole', { id, role }),
    removeParcel: id => run('site.removeParcel', { id }, 'Remove plot'),
    showParcel: id => revealIds([`parcel:${id}`]),
    setbacks: {
      dist: sbDist, setDist: setSbDist, kind: sbKind, setKind: setSbKind, edges: sbEdges, toggleEdge: i => setSbEdges(s => (s.includes(i) ? s.filter(x => x !== i) : [...s, i])), ownEdges: ownParcel?.outline.length ?? 0,
      add: () => {
        if (!ownParcel) return;
        const edges = sbEdges.length ? { edges: sbEdges } : {};
        if (sbKind !== 'setback') { run('site.setSetback', { parcel: ownParcel.id, distance_mm: sbKind === 'allow15' ? 1500 : 0, kind: 'allowance', ...edges, label: sbKind === 'allow15' ? '1.5 m allowed' : 'on the boundary allowed' }, 'Local plan allowance'); return; }
        const d = num(sbDist); if (!d) { warn('Type the setback distance in metres.'); return; }
        run('site.setSetback', { parcel: ownParcel.id, distance_mm: Math.round(d * 1000), ...edges, label: `${sbDist} m` }, 'Setback line');
      },
      remove: id => run('site.removeSetback', { id }),
    },
    goTo: { text: goTo, set: setGoTo, go },
    edgeRoles: ownParcel ? { roles: ownParcel.outline.map((_, i) => (ownParcel.edgeRoles?.[i] === 'road' ? 'road' as const : 'neighbour' as const)), set: (i, role) => run('site.setEdgeRole', { parcel: ownParcel.id, edge: i, role }, `Side ${i + 1}: ${role === 'road' ? 'road' : 'neighbouring plot'}`) } : null,
    rotation: part.geo ? Math.round(part.geo.rotationDeg * 100) / 100 : null,
    setRotation: d => { if (part.geo) turnTo(withRotation(part.geo, d, pivot), `Rotate building to ${n2(d, 2)}°`); },
    level: part.geo ? part.geo.origin.h : null,
    setLevel: h => { if (part.geo) run('site.setGeo', { ...part.geo, origin: { ...part.geo.origin, h } }, 'Ground floor level'); },
    nudge: (de, dn) => nudge(de, dn), rotate: d => rotate(d), clearGeo: () => run('site.clearGeo', {}, 'Remove placement'),
    north: geoRef && planNorth !== null ? { planDeg: planNorth } : null,
    facts: geoRef ? { wgs: `${geoRef.lonLat[1].toFixed(7)}°, ${geoRef.lonLat[0].toFixed(7)}°`, convergence: `${n2(geoRef.convergenceDeg, 4)}°`, trueNorth: `${deg(geoRef.trueNorthDeg)}° from plan up`, zone: CRS_LABEL[pl2000For(geoRef.lonLat[0])], ...(part.geo?.source ? { source: part.geo.source } : {}) } : null,
    geoForm: { ...gf, set: p => setGeoForm(f => ({ ...f, ...p })), save: saveGeo },
    layers: {
      pick: layerPick, setPick: setLayerPick, quickStart,
      options: by('raster').flatMap(s => (s.layers?.length ? s.layers.map(l => ({ s, l: l.id, title: `${s.name} – ${l.title}` })) : [{ s, l: '', title: s.name }])).map(o => ({ value: `${o.s.id}|${o.l}`, label: o.s.ready ? o.title : `${o.title} (no key)`, disabled: !o.s.ready })),
      add: () => { const [sid, l] = layerPick.split('|'); const s = sources.find(x => x.id === sid); if (s) addLayer(s, l || undefined); setLayerPick(''); },
      toggle: (id, on) => run('site.updateLayer', { id, visible: on }),
      opacity: (id, v) => (frame ? writeGrouped('site.updateLayer', { id, opacity: v }, `op-${id}`) : run('site.updateLayer', { id, opacity: v })),
      move: (id, to) => run('site.updateLayer', { id, order: to }), remove: id => run('site.removeLayer', { id }),
      missing: id => { const l = part.layers.find(x => x.id === id); return !!l?.sourceId && !sources.some(s => s.id === l.sourceId); },
      ...(svc?.openManager ? { manage: () => svc.openManager!() } : {}),
    },
    context: {
      source: featSrc, setSource: setFeatSrc, margin, setMargin, fetch: () => fetchFeatures(featSrc, num(margin) ?? 40),
      counts: (['building', 'road', 'tree', 'utility', 'water', 'fence'] as const).map(k => `${({ building: 'buildings', road: 'roads', tree: 'trees', utility: 'utilities', water: 'water', fence: 'fences' })[k]}: ${part.features.filter(f => f.kind === k && !gardenKindOf(f)).length}`).join(' · '),
      connectors: [...new Set(part.features.map(f => f.source?.connector).filter((c): c is string => !!c && c !== 'drawn'))],
      removeFrom: c => run('site.removeFeatures', { connector: c }),
      heights: part.features.filter(f => f.kind === 'building').slice(0, 200).map(f => ({ id: f.id, name: f.name ?? f.id, ...(f.height_m !== undefined ? { height: f.height_m } : {}) })),
      setHeight: (id, h) => run('site.setFeatureHeight', { id, height_m: h }),
      info, saveNote: i => { const r = info[i]; if (r) run('site.addZoning', { title: r.title.slice(0, 200), text: r.text.slice(0, 4000), attrs: Object.fromEntries(Object.entries(r.attrs).slice(0, 30).map(([k, v]) => [k.slice(0, 80), v.slice(0, 500)])), source: stampFor(r.source, nowIso(), 'import', marker ? `${marker[0].toFixed(1)},${marker[1].toFixed(1)}` : undefined) }); },
      removeNote: id => run('site.removeZoning', { id }),
    },
    terrain: {
      pads: {
        canShape: !part.terrain ? 'Fetch the terrain heights first – then the ground can be levelled.' : !part.geo ? 'Place the building on the map first.' : null,
        list: (part.pads ?? []).map(d => ({ id: d.id, on: d.on, z_mm: d.z_mm, margin_mm: d.margin_mm,
          label: d.on === 'building' ? 'Under the house' : `Under ${part.features.find(f => f.id === d.on.slice(8))?.name?.toLowerCase() ?? 'a removed surface'}` })),
        candidates: (part.pads ?? []).length >= MAX_PADS ? [] : [...(building && !(part.pads ?? []).some(d => d.on === 'building') ? [{ on: 'building', label: 'Level under the house', z_mm: -300 }] : []),
          ...part.features.filter(f => f.geometry.type === 'polygon' && (gardenKindOf(f) === 'terrace' || gardenKindOf(f) === 'driveway') && !(part.pads ?? []).some(d => d.on === `feature:${f.id}`))
            .map(f => ({ on: `feature:${f.id}`, label: `Level under ${(f.name ?? 'surface').toLowerCase()}`, z_mm: -150 }))].slice(0, MAX_PADS - (part.pads ?? []).length),
        earthworks: shaped.earthworks,
        set: (on: string, z_mm: number, margin_mm?: number) => run('site.setPad', { on, z_mm, ...(margin_mm !== undefined ? { margin_mm } : {}) }, on === 'building' ? 'Level under the house' : 'Level under the surface'),
        remove: (id: string) => run('site.removePad', { id }, 'Remove level area'),
      },
      canFetch: !firstReady('elevation') ? 'No terrain height source is set up – add one in Settings › Data sources.' : !part.geo && !part.parcels.length ? 'Load a plot or place the building first – terrain is fetched around them.' : null,
      fetch: () => fetchTerrain(num(margin) ?? 40),
      summary: part.terrain ? [
        ['Grid', `${part.terrain.cols} × ${part.terrain.rows}, step ${n2(part.terrain.step_m, 1)} m`],
        ['Heights', `${n2(Math.min(...part.terrain.h.filter((v): v is number => v !== null)))} – ${n2(Math.max(...part.terrain.h.filter((v): v is number => v !== null)))} m above sea level`],
        ['Relative to the ground floor', `${n2(terrain.min_mm / 1000)} … ${n2(terrain.max_mm / 1000)} m`],
        ...(part.terrain.source ? [['Source', `${part.terrain.source.source}, ${part.terrain.source.at.slice(0, 10)}`] as [string, string]] : []),
      ] : null,
      contours: showContours, setContours: setShowContours, step: contourStep, setStep: setContourStep, remove: () => run('site.setTerrain', { terrain: null }, 'Remove terrain'),
      tiles: g3d, setTiles: v => { setG3d(v); if (v) setMode('3d'); }, offset: gOffset, setOffset: setGOffset,
    },
    sun: geoRef && sun ? {
      date: part.sun.date, time: part.sun.time, minutes: tminutes, set: (date, time) => run('site.setSun', { date, time }),
      slide: m => { const tt = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; if (frame) writeGrouped('site.setSun', { date: part.sun.date, time: tt }, 'sun-time'); else run('site.setSun', { date: part.sun.date, time: tt }); },
      azimuth: `${n2(sun.azimuth, 1)}° / ${n2(sun.elevation, 1)}°`, sunrise: `${times.sunrise ?? '—'} – ${times.sunset ?? '—'}`, shadows: showShadows, setShadows: setShowShadows,
    } : null,
    files: {
      pick: () => fileRef.current?.click(),
      fromDocs: inputPayloads<{ files: { blob: string; name: string }[] }>(inputs, 'files').flatMap(fs => fs.files).filter(f => /\.(kml|kmz|geojson|json|tif|tiff|asc|xyz|dxf|gml|shp|zip)$/i.test(f.name))
        .map(f => ({ name: f.name, open: () => guard('Loading the file…', async () => { const r = await fetch(blobUrl(f.blob)); openFile(f.name, new Uint8Array(await r.arrayBuffer())); }) })),
      preview, setPreviewCrs: v => preview && setPreview({ ...preview, crsPick: v as GridCrs | '4326' | '' }),
      apply: all => applyImport(all ? { parcels: true, features: true, terrain: true, image: true } : { parcels: false, features: true, terrain: false, image: false }), cancel: () => setPreview(null),
      exportKml, canExport: !part.geo ? 'Place the building on the map first.' : noSvc ? 'Map data sources are not available here.' : null,
    },
  };

  // ---------- chrome ----------
  const label = (id: string | null): string | undefined => id?.startsWith('garden:') ? part.features.find(f => f.id === id.slice(7))?.name : id === 'building' ? 'Building' : id?.startsWith('parcel:') ? (() => { const x = part.parcels.find(q => q.id === id.slice(7)); return x ? (x.role === 'own' ? (x.number ? `Plot ${x.number}` : plotLabel(x)) : `Neighbour plot ${x.number ?? x.id}`) : undefined; })() : undefined;
  const elementLabel = (u: Urn) => { const p = parseUrn(u); if (p.component && p.component !== compId) return undefined; return label(p.element === 'building' ? 'building' : p.element?.startsWith('parcel-') ? `parcel:${p.element.slice(7)}` : p.element ? `garden:${p.element}` : null); };
  const roCmd = ro ? { disabled: { reason: READ_ONLY_TEXT } } : {};
  const objectToolbar = mode === '2d' && tool !== 'draw' && !busy && selected === 'building' && part.geo ? {
    label: 'Actions for: Building',
    actions: [
      { id: 'site.obj.move', label: 'Move', icon: ICON.move, active: tool === 'move', run: () => { setTool('move'); root.current?.querySelector<HTMLElement>('[data-canvas-focus]')?.focus(); }, ...roCmd },
      { id: 'site.obj.rotL', label: 'Rotate left 1°', icon: ICON.rotL, run: () => rotate(-1, true), ...roCmd },
      { id: 'site.obj.rotR', label: 'Rotate right 1°', icon: ICON.rotR, run: () => rotate(1, true), ...roCmd },
      { id: 'site.obj.position', label: 'Rotation and level', icon: ICON.edit, run: () => setTopic('plot', 'rotation') },
    ],
    more: [
      { id: 'site.obj.clear', label: 'Remove placement', icon: ICON.trash, run: () => run('site.clearGeo', {}, 'Remove placement'), ...roCmd },
    ],
  } : mode === '2d' && tool !== 'draw' && !busy && selParcel ? (() => {
    const x = part.parcels.find(q => q.id === selParcel)!;
    return {
      label: `Actions for: ${label(selected)}`,
      actions: [
        { id: 'site.obj.show', label: 'Show', icon: ICON.fit, run: () => revealIds([selected]) },
        { id: 'site.obj.role', label: x.role === 'own' ? 'Mark as neighbour plot' : 'Mark as our plot', icon: ICON.parcel, run: () => run('site.setParcelRole', { id: x.id, role: x.role === 'own' ? 'neighbour' : 'own' }), ...roCmd },
      ],
      more: [{ id: 'site.obj.delete', label: 'Remove plot', icon: ICON.trash, run: () => { run('site.removeParcel', { id: x.id }, 'Remove plot'); selectId(null); }, ...roCmd }],
    };
  })() : mode === '2d' && tool === 'pan' && !busy && selGarden ? {
    label: `Actions for: ${selGarden.name ?? 'Garden'}`,
    actions: [
      { id: 'site.obj.show', label: 'Show', icon: ICON.fit, run: () => revealIds([selected]) },
      { id: 'site.obj.delete', label: 'Remove', icon: ICON.trash, run: () => { if (run('site.removeFeatures', { ids: [selGarden.id] }, 'Remove from the garden')) selectId(null); }, ...roCmd },
    ],
  } : null;

  const near = check.edges.length ? check.edges.reduce((a, b) => (b.distance_mm < a.distance_mm ? b : a)) : null;
  const worst = check.edges.filter(e => e.warn).reduce<typeof near>((a, b) => (!a || b.shortfall_mm > a.shortfall_mm ? b : a), null);
  const hint = busy ? busy
    : tool === 'move' ? 'Drag the building, or use the arrows (Shift: 1 m); [ and ] rotate it by 1° about its centre. Esc ends.'
    : tool === 'place' ? (part.parcels.some(x => x.role === 'own') ? 'Click where the building should stand, or press Enter to put it in the middle of the plot.' : 'Click where the building should stand (Enter: the centre of the map).')
    : tool === 'parcel' ? 'Click inside your parcel to load its boundary.'
    : tool === 'info' ? 'Click a place to see the local plan, parcels and utilities there.'
    : tool === 'garden' ? `${GARDEN[gardenKind].label}: ${GARDEN[gardenKind].geom === 'point' ? 'click to plant' : GARDEN[gardenKind].geom === 'line' ? 'click the points, click the last one again to finish' : 'click the corners, click the first one again to finish'}. Esc ends.`
    : tool === 'draw' ? 'Click the corners of the plot, or type the sides in metres in Properties. Click the first corner to close.'
    : mode === '3d' ? 'Drag to orbit, wheel to zoom.'
    : selected === 'building' ? 'Building selected. Press M to move it; the on-object toolbar rotates it.'
    : part.geo && building ? 'Drag to pan, + and − zoom. Dashed lines show the distances to the boundaries (red: too close).'
    : 'Drag or use the arrows to pan, + and − zoom. Start with the plot: draw it or find it on the map.';
  useEffect(() => {
    if (!announce.current) return;
    const what = announce.current; announce.current = null;
    if (near) report(`${what}: nearest boundary ${n2(near.distance_mm / 1000)} m${worst ? `; boundary ${worst.edge + 1} too close (at least ${n2(worst.required_mm / 1000)} m)` : ''}.`);
  }, [part.geo]);   // eslint-disable-line react-hooks/exhaustive-deps
  const scale = Math.round((view.mpp * 1000 * 96) / 25.4);
  const facts = [
    { id: 'placed', text: part.geo ? 'On the map' : 'Not on a map yet', tone: part.geo ? 'success' as const : 'neutral' as const },
    { id: 'crs', text: CRS_LABEL[crs], pro: true },
    ...(cursor ? [{ id: 'xy', text: `E ${n2(cursor[0])}  N ${n2(cursor[1])}`, pro: true }] : []),
    ...(mode === '2d' ? [{ id: 'scale', text: `1:${scale}`, pro: true }] : []),
    ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : []),
  ];
  const summary = `Site map: ${part.parcels.length} plot${part.parcels.length === 1 ? '' : 's'}, ${building ? (part.geo ? 'building placed' : 'building not placed') : 'no building connected'}`
    + (near ? `; nearest boundary ${n2(near.distance_mm / 1000)} m` : '') + (worst ? `; boundary ${worst.edge + 1} too close: ${n2(worst.wall_mm / 1000)} m, at least ${n2(worst.required_mm / 1000)} m required` : near ? ', all distances meet the minimum' : '') + '.'
    + (selected ? ` Selected: ${label(selected)}.` : '') + ' The full list is in the List pane.';
  const subtitle = topic !== 'plot' ? TOPIC_TITLE[topic] : selected === 'building' ? 'Building selected on the plot' : selParcel ? 'Plot selected on the map' : TOPIC_TITLE.plot;
  const sourceReason = noSvc ? 'Map data sources are not available here.' : null;

  useEditorChrome(props, () => buildSiteChrome({
    kind, items: landItems.filter(it => !it.self && (it.open || it.add)),
    tool, garden: gardenKind, mode, readOnly: ro, placed: !!part.geo, hasBuilding: !!building,
    noSources: sourceReason,
    noParcelSource: sourceReason ?? (firstReady('parcels') ? null : 'No parcel source is set up – add one in Settings › Data sources.'),
    sunTime: geoRef ? part.sun.time : null,
    view: { map: part.layers.length ? showMap : null, shadows: showShadows },
    zoomPercent: Math.max(1, Math.round((MPP100 / view.mpp) * 100)),
    status: { hint, facts },
    summary,
    objectToolbar,
    panes: {
      props: { subtitle, render: ctx => <div className="mh-editor st-pane"><SiteProps m={{ ...model, mode: ctx.mode, readOnly: ro || ctx.readOnly }} /></div> },
      list: { subtitle: 'Everything on the site', render: () => <div className="st-pane"><SiteList part={part} hasBuilding={!!building} area={areaOf} selected={selected} onSelect={id => {
        if (id === 'building' || id.startsWith('parcel:')) { selectId(id); requestAnimationFrame(() => revealIds([id])); }
        else if (id.startsWith('layer:')) setTopic('layers');
        else if (id.startsWith('kind:')) setTopic('context');
        else setTopic('plot');
      }} onStart={ro ? undefined : startDraw} /></div> },
    },
    elementLabel,
  }, {
    tool: t => { if (t === 'draw') startDraw(); else switchTool(t); root.current?.querySelector<HTMLElement>('[data-canvas-focus]')?.focus(); },
    garden: k => { startGarden(k); setTopic(kind === 'garden' ? 'garden' : 'plot'); root.current?.querySelector<HTMLElement>('[data-canvas-focus]')?.focus(); },
    topic: (t, f) => setTopic(t, f),
    openPane: p => frame?.openPane?.(p),
    background: () => (part.layers.length ? setTopic('layers') : quickStart()),
    pickFile: () => fileRef.current?.click(),
    exportKmz: () => exportKml(true),
    myLocation, clearGeo: () => run('site.clearGeo', {}, 'Remove placement'),
    setMode, toggleMap: setShowMap, toggleShadows: setShowShadows,
    zoomIn: () => zoomBy(1.25), zoomOut: () => zoomBy(0.8), fit: fitAll,
  }));

  const attributionText = [...new Set([...attr, ...(showMap ? part.layers.filter(l => l.visible && l.attribution).map(l => l.attribution) : []), ...(mode === '3d' && attr3d ? [attr3d] : [])])].join(' · ');
  const googleVisible = (showMap && part.layers.some(l => l.visible && l.connector.startsWith('google.'))) || (mode === '3d' && !!g3dSource);
  const liveLayers = showMap && part.layers.some(l => l.visible && l.sourceId);

  return (
    <div className="st" ref={root}>
      {mode === '2d' && liveLayers && (!online || layerIssues.length > 0) && <div className="st-banner" data-testid="st-map-banner">
        <Banner tone="warning" action={<Button size="sm" variant="ghost" onClick={() => setTopic('layers')}>Layers</Button>}>
          {!online ? 'You are offline – the background map cannot load. Your plot and building still work.'
            : layerIssues.map(i => (i.state === 'error' ? `The layer "${i.title}" is not available – its server returned no image.` : `The layer "${i.title}" is loading slowly; the other layers work.`)).join(' ')}
        </Banner>
      </div>}
      {mode === '2d'
        ? <MapView data={mapData} view={view} onView={setView} tool={tool} label="Site map. Arrows pan, plus and minus zoom; with Move building the arrows move the building and [ ] rotate it; Enter picks the centre of the map."
            onPick={onPick} onMoveHouse={onMoveHouse} onRotateHouse={onRotateHouse} onAttribution={onAttribution} onPointer={onPointer} onLayerIssues={onLayerIssues}
            onSelectAt={onSelectAt} onNudge={onNudge} onEscape={onEscape} onSize={onSize} onPickCentre={onPickCentre} />
        : <View3D label="Terrain 3D preview with the building"
            terrain={terrain} parcels={parcels3d} features={feats.features}
            {...(building ? { house: house3d! } : {})} focus={focus3d}
            {...(buildingsSrc ? { buildingsAction: { label: 'Fetch neighbouring buildings', run: () => fetchFeatures(buildingsSrc.id, 60) } } : {})}
            sun={sun3d}
            {...(drapeLayer && !part.terrain && part.geo && flatBox ? { drape: { sourceId: drapeLayer.sourceId!, ...(drapeLayer.layer ? { layer: drapeLayer.layer } : {}), crs, bbox: flatBox, toPcs: (q: XY) => gridToProject(siteFrame(part.geo!), q), flat: true } } : {})}
            {...(drapeLayer && part.terrain && part.geo && part.terrain.crs === crs ? { drape: { sourceId: drapeLayer.sourceId!, ...(drapeLayer.layer ? { layer: drapeLayer.layer } : {}), crs, bbox: [part.terrain.origin[0], part.terrain.origin[1] - (part.terrain.rows - 1) * part.terrain.step_m, part.terrain.origin[0] + (part.terrain.cols - 1) * part.terrain.step_m, part.terrain.origin[1]] as [number, number, number, number], toPcs: (p: XY) => p } } : {})}
            {...(g3dSource && geoRef ? { google: { sourceId: g3dSource.id, anchor: { lon: geoRef.lonLat[0], lat: geoRef.lonLat[1], height_m: geoRef.origin.h + (num(gOffset) ?? 32) }, trueNorthDeg: geoRef.trueNorthDeg } } : {})}
            onAttribution={setAttr3d} />}
      {(attributionText || googleVisible) && <div className="st-attrib" aria-label="Map data sources">
        {googleVisible && <span className="st-glogo">Google Maps</span>}
        <span>{attributionText}</span>
      </div>}
      {busy && <div className="st-busy" role="status">{busy}</div>}
      {kind === 'plot' && mode === '2d' && !part.layers.length && !ro && tool === 'pan' && !part.parcels.length && (
        <div className="st-start" role="note" data-testid="st-start">
          <strong>Start with the plot</strong>
          <span>Draw it in metres, find it on the map, or add a background map. A map is optional.</span>
          <div className="st-row">
            <Button variant="primary" onClick={() => setTopic('plot', 'rect')} data-testid="st-start-size">Plot by size</Button>
            <Button onClick={startDraw}>Draw the plot</Button>
            {!noSvc && <Button onClick={quickStart}>Add background map</Button>}
          </div>
        </div>)}
      <input ref={fileRef} type="file" hidden aria-hidden="true" tabIndex={-1} accept=".kml,.kmz,.geojson,.json,.tif,.tiff,.asc,.xyz,.txt,.dxf,.gml,.xml,.shp,.zip"
        onChange={async e => { const f = e.target.files?.[0]; if (f) openFile(f.name, new Uint8Array(await f.arrayBuffer())); e.target.value = ''; }} />
      <div className="ds-sr" data-st-facts="">Nearest boundary: <span data-testid="st-nearest">{near ? fmtDist(near.distance_mm) : '-'}</span> m; rotation <span data-testid="st-rotation-value">{part.geo ? n2(part.geo.rotationDeg) : '-'}</span>.</div>
    </div>
  );
}
