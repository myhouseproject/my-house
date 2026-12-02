// Site context editor (Otoczenie działki) – map first. Left: the map (2D canvas with live layers, or the terrain 3D
// preview); right (below on phones): panels Działka · Położenie · Warstwy · Otoczenie · Teren · Słońce · Pliki.
// Data arrives through the external sources port (contracts/external.ts) – Import writes snapshots via commands,
// Live layers are drawn at display time. Every drag has a typed alternative (placement fields, nudge buttons,
// parcel id search, Enter on the map crosshair).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, inputPayloads } from '../../sdk';
import { L, useIsPhone } from '../../sdk/ui';
import { externalSources, type FeatureInfo, type ImportedFile, type SourceInfo } from '../../contracts/external';
import {
  CRS_LABEL, GRID_CRS, convergenceDeg, fromLonLat, gridToProject, isGridCrs, pl2000For, projectToGrid, toLonLat, transform, type GridCrs, type XY,
} from '../../contracts/geo';
import { terrainHeightAt } from '../../contracts/site';
import { buildingOf, featuresOut, frameOf as siteFrame, geoReference, sitePart, sitePlacement, terrainOut } from './compute';
import type { LevelInput, SitePart } from './model';
import { MapView, type LayerIssue, type MapData, type Tool, type View } from './MapView';
import { View3D } from './View3D';
import { areaOfInterest, boxOf, contours, featuresToPayload, importedToPayloads, kmlDocument, parcelsToPayload, planGrid, stampFor, terrainFromHeights } from './plan';
import { findPlot } from './search';
import { angleDiff, footprintCentre, placeCentred, placementCheck, planNorthOf, rotateKeepingCentre, rotationForNorth, withRotation } from './placement';
import { prismShadow, shadowVector, sunPosition, sunTimes } from './sun';
import { addSides, draftSummary, largePlotQuestion, LOCAL_MPP, parseRectangle, parseSides, rectangle } from './manual';
import './site.css';

type Tab = 'parcel' | 'place' | 'layers' | 'context' | 'terrain' | 'sun' | 'files';
const POLAND: View = { cx: 500000, cy: 500000, mpp: 400 };
const nowIso = () => new Date().toISOString();
const fmt = (v: number, d = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDeg = (v: number, d = 2) => fmt((Math.round(v * 10 ** d) / 10 ** d) % 360, d);
const num = (s: string) => { const v = Number(s.replace(',', '.').trim()); return Number.isFinite(v) ? v : undefined; };
const ICONS = {
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  place: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  parcel: 'M4 5l7-2 9 4-2 12-12 1zM4 5l2 15',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
  draw: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  pan: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.6-1.5L8 13',
  view3d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
};

export default function SiteEditor(props: EditorProps) {
  const { component, locale, dispatch, inputs, blobUrl } = props;
  const t = L(locale);
  const frame = frameOf(props), host = hostExtras(props);
  const phone = useIsPhone();
  const ro = !!frame?.readOnly;
  const part: SitePart = useMemo(() => { try { return sitePart(component.parts); } catch { return sitePart({}); } }, [component.parts]);
  const levels = inputPayloads<LevelInput>(inputs, 'plan').filter(l => Array.isArray(l?.walls));
  const building = useMemo(() => buildingOf(levels), [inputs]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** One project north: the floor plan's north arrow (Geometry.Level@1.4 northDeg); null without a connected plan. */
  const planNorth = planNorthOf(levels);
  /** Floor plan components behind the 'plan' input (same workspace) – "Przyjmij do rzutu" writes their north. */
  const planSources = component.component.connectors.filter(k => k.target.port === 'plan' && typeof k.source.component === 'string').map(k => k.source.component as string);
  const svc = externalSources();
  const [rev, setRev] = useState(0);
  useEffect(() => svc?.subscribe(() => setRev(r => r + 1)), [svc]);
  const sources = useMemo(() => svc?.list() ?? [], [svc, rev]);   // eslint-disable-line react-hooks/exhaustive-deps
  const by = (cap: SourceInfo['provides'][number]) => sources.filter(s => s.provides.includes(cap));

  const crs: GridCrs = part.geo?.crs ?? 'EPSG:2180';
  const toView = (c: GridCrs, p: XY): XY => (c === crs ? p : transform(c, crs, p));
  const pcsToView = (p: XY): XY => (part.geo ? projectToGrid(siteFrame(part.geo), p) : p);

  const initialView = (): View => {
    const r = frame?.restored as { view?: View } | undefined;
    if (r?.view) return r.view;
    if (part.geo) return { cx: part.geo.origin.e, cy: part.geo.origin.n, mpp: 0.15 };
    const aoi = areaOfInterest(part, crs);
    if (aoi) return { cx: (aoi[0] + aoi[2]) / 2, cy: (aoi[1] + aoi[3]) / 2, mpp: Math.max(0.05, (aoi[2] - aoi[0]) / 700) };
    return POLAND;
  };
  const [view, setView] = useState<View>(initialView);
  const [tool, setTool] = useState<Tool>('pan');
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [tab, setTab] = useState<Tab>(part.geo ? 'layers' : 'parcel');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'error' | 'ok' } | null>(null);
  const [cursor, setCursor] = useState<XY | null>(null);
  const [marker, setMarker] = useState<XY | undefined>();
  const [draft, setDraft] = useState<XY[]>([]);
  const [info, setInfo] = useState<(FeatureInfo & { source: SourceInfo })[]>([]);
  const [attr, setAttr] = useState<string[]>([]);
  const [layerIssues, setLayerIssues] = useState<LayerIssue[]>([]);
  const [attr3d, setAttr3d] = useState('');
  const [showShadows, setShowShadows] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [contourStep, setContourStep] = useState('0,5');
  const [g3d, setG3d] = useState('');
  const [gOffset, setGOffset] = useState('32');
  const [preview, setPreview] = useState<{ file: ImportedFile; crsPick: GridCrs | '4326' | '' } | null>(null);

  useEffect(() => frame?.registerLifecycle({ onDeactivate: () => ({ view } as unknown as Json) }), [frame, view]);

  const say = (text: string, tone: 'info' | 'error' | 'ok' = 'info') => { setMsg({ text, tone }); frame?.notify(text, tone === 'error' ? 'danger' : tone === 'ok' ? 'success' : 'neutral'); };
  const run = (type: string, payload: unknown, label?: string) => { if (ro) return; dispatch(type, payload as Json, label ? { label } : undefined); };
  const guard = async (what: string, fn: () => Promise<void>) => { setBusy(what); try { await fn(); } catch (e) { say((e as Error).message, 'error'); } finally { setBusy(''); } };

  // ---------- derived drawing data ----------
  const site = useMemo(() => sitePlacement(part, component.component.workspace, component.component.id, levels), [part, inputs]);   // eslint-disable-line react-hooks/exhaustive-deps
  const terrain = useMemo(() => terrainOut(part, levels), [part, inputs]);   // eslint-disable-line react-hooks/exhaustive-deps
  const feats = useMemo(() => featuresOut(part, component.component.workspace, component.component.id), [part]);   // eslint-disable-line react-hooks/exhaustive-deps
  const geoRef = part.geo ? geoReference(part.geo) : null;
  const sun = useMemo(() => (geoRef ? sunPosition(geoRef.lonLat[0], geoRef.lonLat[1], part.sun.date, part.sun.time) : null), [geoRef?.lonLat[0], geoRef?.lonLat[1], part.sun.date, part.sun.time]);   // eslint-disable-line react-hooks/exhaustive-deps
  const openings = useMemo(() => (levels.some(l => Array.isArray(l.openings)) ? levels.flatMap(l => (l.openings ?? []).filter(o => Array.isArray(o?.footprint)).map(o => ({ type: o.type, footprint: o.footprint as XY[] }))) : null), [inputs]);   // eslint-disable-line react-hooks/exhaustive-deps
  const check = useMemo(() => placementCheck(part, building?.outline, openings), [part, building, openings]);
  const distances = check.edges;
  const pivot: XY = building ? footprintCentre(building.outline) : [0, 0];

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
      rasters: part.layers.filter(l => l.kind === 'raster' && l.visible && l.sourceId && !l.image).map(l => ({ key: l.id, sourceId: l.sourceId!, ...(l.layer ? { layer: l.layer } : {}), opacity: l.opacity, title: l.title })),
      images: part.layers.filter(l => l.visible && l.image).map(l => ({ key: l.id, url: blobUrl(l.image!.blob), corners: l.image!.corners.map(c => toView(l.image!.crs, c)) as [XY, XY, XY], opacity: l.opacity })),
      parcels: part.parcels.map(x => ({ id: x.id, ring: x.outline.map(q => toView(x.crs, q)), own: x.role === 'own', label: x.number ?? x.id })),
      setbacks: (site.setbacks.flatMap(s => s.line ?? []) as XY[][]).map(r => r.map(pcsToView)),
      features: part.features.map(f => ({ id: f.id, kind: f.kind, type: f.geometry.type, coords: (f.geometry.type === 'point' ? [f.geometry.coords] : f.geometry.coords).map(q => toView(f.crs, q as XY)), ...(f.kind === 'building' && f.height_m ? { label: `${fmt(f.height_m, 1)} m` } : f.name ? { label: f.name } : {}) })),
      contours: showContours && part.terrain && part.geo ? contours(terrain, cstep).map(s => ({ a: pcsToView(s.a), b: pcsToView(s.b), major: Math.abs(s.level % (cstep * 5)) < 1 })) : [],
      ...(houseOutline && building ? { house: { walls: building.walls.map(w => w.map(pcsToView)), outline: houseOutline, center: pcsToView(footprintCentre(building.outline)) } } : {}),
      shadows,
      distances: building && part.geo ? distances.map(d => {
        const par = site.parcels.find(p => p.id === d.parcel)!, a = par.outline[d.edge] as XY, b = par.outline[(d.edge + 1) % par.outline.length] as XY;
        let best: XY = building.outline[0], bd = Infinity, foot: XY = a;
        for (const q of building.outline) {
          const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, tt = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2));
          const f: XY = [a[0] + tt * dx, a[1] + tt * dy], dd = Math.hypot(q[0] - f[0], q[1] - f[1]);
          if (dd < bd) { bd = dd; best = q; foot = f; }
        }
        return { a: pcsToView(best), b: pcsToView(foot), text: `${fmt(d.distance_mm / 1000)} m`, warn: d.warn };
      }) : [],
      draft, ...(marker ? { marker } : {}),
      // no background map: a metric grid so a hand-drawn plot has a scale
      grid: !part.layers.some(l => l.visible),
      trueNorthDeg: part.geo ? -convergenceDeg(crs, toLonLat(crs, [part.geo.origin.e, part.geo.origin.n])) : 0,
    };
  }, [part, building, site, terrain, feats, sun, showShadows, showContours, contourStep, draft, marker, distances]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- actions ----------
  const firstReady = (cap: SourceInfo['provides'][number]) => by(cap).find(s => s.ready);
  const pickParcelAt = (p: XY) => guard(t('Szukam działki…', 'Finding parcel…'), async () => {
    const s = firstReady('parcels');
    if (!svc || !s) throw new Error(t('Brak źródła działek (ULDK) – dodaj je w „Źródła danych”.', 'No parcel source configured.'));
    const rs = await svc.parcels(s.id, { at: p, crs });
    if (!rs.length) { say(t('W tym miejscu nie znaleziono działki.', 'No parcel here.')); return; }
    run('site.importParcels', { parcels: parcelsToPayload(rs, crs, !part.parcels.some(x => x.role === 'own')), source: stampFor(s, nowIso(), 'import', rs[0].id) }, t(`Działka ${rs[0].number ?? rs[0].id} z ULDK`, `Parcel ${rs[0].id}`));
    say(t(`Wczytano działkę ${rs[0].id}${rs[0].region ? ` (${rs[0].region})` : ''}.`, `Parcel ${rs[0].id} imported.`), 'ok');
  });
  const [parcelQuery, setParcelQuery] = useState('');
  const findParcel = () => guard(t('Szukam działki…', 'Finding parcel…'), async () => {
    const q = parcelQuery.trim();
    const s = firstReady('parcels'), gs = firstReady('geocode');
    if (!svc) throw new Error(t('Brak modułu źródeł danych.', 'No sources module.'));
    const r = await findPlot(q, {
      crs,
      ...(s ? { byId: (x: string) => svc.parcels(s.id, { id: x }), byPoint: (p: XY) => svc.parcels(s.id, { at: p, crs }) } : {}),
      ...(gs && svc.geocode ? { geocode: (x: string) => svc.geocode!(gs.id, { text: x, crs, limit: 5 }) } : {}),
    });
    if (r.point) { setMarker(r.point.at); setView({ cx: r.point.at[0], cy: r.point.at[1], mpp: 0.3 }); }
    if (!r.ok || !s) { say(r.message, 'error'); return; }
    const rs = r.parcels;
    const own = !part.parcels.some(x => x.role === 'own');
    run('site.importParcels', { parcels: parcelsToPayload(rs.slice(0, 20), crs, own), source: stampFor(s, nowIso(), 'import', r.via === 'address' ? `${q} → ${rs[0].id}` : q) }, t(`Działki z ULDK: ${rs.length}`, `Parcels: ${rs.length}`));
    const box = boxOf(rs.flatMap(x => x.outline.map(p => toView(x.crs, p))), 15);
    setView({ cx: (box[0] + box[2]) / 2, cy: (box[1] + box[3]) / 2, mpp: Math.max(0.05, (box[2] - box[0]) / 600) });
    say(r.message, 'ok');
  });
  const groundAt = async (p: XY): Promise<number | null> => {
    const local = part.geo ? terrainHeightAt(terrain, [0, 0]) : null;
    const s = firstReady('elevation');
    if (svc && s) { try { const r = await svc.elevation(s.id, { crs, points: [p] }); if (r.heights[0] !== null) return r.heights[0]; } catch { /* fall back */ } }
    return local !== null && part.geo ? part.geo.origin.h + local / 1000 : null;
  };
  const placeAt = (p: XY) => guard(t('Osadzam budynek…', 'Placing…'), async () => {
    // keep a bearing already set; a first placement follows the plan's north arrow (one project north)
    const rot = part.geo?.rotationDeg ?? rotationForNorth(crs, p, planNorth ?? 0);
    const g = part.geo ? null : await groundAt(p);
    const h = part.geo?.origin.h ?? (g !== null ? Math.round((g + 0.3) * 100) / 100 : 100);
    const next = placeCentred(crs, p, rot, pivot, h);   // footprint centre on the clicked point
    run('site.setGeo', { ...next, source: part.geo?.source ?? (g !== null ? t('teren z NMT + 0,30 m (do weryfikacji z PZT)', 'DTM + 0.30 m (verify)') : t('kliknięcie na mapie', 'map click')) }, t('Osadzenie budynku na mapie', 'Place building'));
    setTool('move'); setTab('place');
    if (view.mpp > 0.5) setView({ cx: p[0], cy: p[1], mpp: 0.15 });
    const c = placementCheck({ ...part, geo: { ...next, ...(part.geo?.source ? { source: part.geo.source } : {}) } }, building?.outline, openings);
    if (c.warnings.length) say(c.warnings.join(' '), 'error');
  });
  const quickStart = () => {
    const pick = (connector: string) => sources.find(s => s.connector === connector && s.ready);
    const orto = pick('gugik.orto'), kieg = pick('gugik.kieg'), osm = pick('osm.tiles');
    if (orto) addLayer(orto, 'standard'); else if (osm) addLayer(osm);
    if (kieg) addLayer(kieg);
    if (!orto && !osm) say(t('Brak źródeł podkładu – dodaj je w „Źródła danych”.', 'No background sources.'), 'error');
  };
  const infoAt = (p: XY) => guard(t('Pobieram informacje…', 'Querying…'), async () => {
    if (!svc) return;
    const visibleSrc = new Set(part.layers.filter(l => l.visible).map(l => l.sourceId));
    const ss = by('featureInfo').filter(s => s.ready && (visibleSrc.has(s.id) || !part.layers.length));
    if (!ss.length) throw new Error(t('Włącz warstwę MPZP, działek lub uzbrojenia – one odpowiadają na kliknięcie.', 'Turn on a queryable layer.'));
    setMarker(p);
    const res = (await Promise.all(ss.map(async s => { try { return (await svc.featureInfo(s.id, { crs, at: p })).map(r => ({ ...r, source: s })); } catch (e) { return [{ title: s.name, text: (e as Error).message, attrs: {}, source: s }]; } }))).flat();
    setInfo(res); setTab('context');
    if (!res.length) say(t('Brak informacji w tym miejscu.', 'Nothing here.'));
  });
  const onPick = (p: XY) => {
    if (tool === 'parcel') pickParcelAt(p);
    else if (tool === 'place') placeAt(p);
    else if (tool === 'info') infoAt(p);
    else if (tool === 'draw') {
      if (draft.length >= 3) { const s0 = draft[0]; if (Math.hypot(p[0] - s0[0], p[1] - s0[1]) < 12 * view.mpp) { finishDraft(); return; } }
      setDraft(d => [...d, [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]]);
    }
  };
  // a plot outline is saved only after the > 5 ha sanity check (a hand-drawn ring at country scale is a scale mistake)
  const savePlot = (ring: XY[], label: string): boolean => {
    const q = largePlotQuestion(ring);
    if (q && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(q)) { say(t('Obrys nie został zapisany – narysuj działkę w metrach.', 'Outline not saved.'), 'error'); return false; }
    run('site.drawParcel', { crs, outline: ring }, label);
    return true;
  };
  const finishDraft = () => { if (draft.length >= 3 && !savePlot(draft, t('Obrys działki', 'Parcel outline'))) return; setDraft([]); setTool('pan'); };
  // where typed sides and the rectangle start: the house (placed) or the middle of the view
  const drawCentre = (): XY => (building && part.geo ? pcsToView(footprintCentre(building.outline)) : [view.cx, view.cy]);
  /** Drawing by hand happens in metres: at country scale (no map yet) the view zooms to a local metric grid centred on
   *  the house – an unplaced house is placed there in a local frame (to be geo-referenced later). */
  const startDraw = () => {
    setTool('draw'); setDraft([]); setMode('2d'); setTab('parcel');
    if (view.mpp <= 2) return;
    const c: XY = part.geo ? drawCentre() : [Math.round(view.cx), Math.round(view.cy)];
    if (!part.geo && building) run('site.setGeo', { ...placeCentred(crs, c, 0, pivot, 100), source: t('układ lokalny bez mapy – do georeferencji', 'local frame without a map – to geo-reference') }, t('Budynek w układzie lokalnym', 'Building in a local frame'));
    setView({ cx: c[0], cy: c[1], mpp: LOCAL_MPP });
  };
  const [sideText, setSideText] = useState('');
  const [rectText, setRectText] = useState('25 × 40');
  const typeSides = () => {
    const sides = parseSides(sideText);
    if (!sides) { say(t('Wpisz długość boku w metrach, np. 25 (albo 25@90 – kierunek w stopniach, 0 = wschód).', 'Type a side length in metres, e.g. 25 (or 25@90).'), 'error'); return; }
    const next = addSides(draft, sides, drawCentre());
    setDraft(next); setSideText('');
    // keep the whole outline in view (zoom out only, centred on the outline)
    const b = boxOf(next, 0), ext = Math.max(b[2] - b[0], b[3] - b[1]);
    if (ext / view.mpp > 300) setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: ext / 300 });
  };
  const placeRectangle = () => {
    const wd = parseRectangle(rectText);
    if (!wd) { say(t('Podaj wymiary prostokąta w metrach, np. 25 × 40.', 'Enter the rectangle in metres, e.g. 25 × 40.'), 'error'); return; }
    const c = drawCentre();
    if (view.mpp > 2) setView({ cx: c[0], cy: c[1], mpp: Math.max(LOCAL_MPP, Math.max(...wd) / 500) });
    if (savePlot(rectangle(c, wd[0], wd[1]), t(`Działka – prostokąt ${rectText}`, `Plot – rectangle ${rectText}`))) { setDraft([]); setTool('pan'); }
  };
  const moveHouse = (d: XY) => run('site.nudgeGeo', { de: d[0], dn: d[1] }, t('Przesunięcie budynku', 'Move building'));
  // every rotation pivots on the footprint centre (the house turns in place instead of swinging round its insertion point)
  const rotateHouse = (deg: number) => { if (part.geo) run('site.setGeo', rotateKeepingCentre(part.geo, deg, pivot), t(`Obrót budynku ${fmt(deg, 1)}°`, `Rotate ${deg}°`)); };

  const fetchTerrain = (margin: number) => guard(t('Pobieram wysokości terenu…', 'Fetching terrain…'), async () => {
    const s = firstReady('elevation');
    if (!svc || !s) throw new Error(t('Brak źródła wysokości (NMT).', 'No elevation source.'));
    const aoi = areaOfInterest(part, crs, building?.outline ?? [], margin) ?? [view.cx - 50, view.cy - 50, view.cx + 50, view.cy + 50];
    const g = planGrid(aoi, 1681, 1);
    const r = await svc.elevation(s.id, { crs, points: g.nodes });
    run('site.setTerrain', { terrain: terrainFromHeights(crs, g, r.heights, stampFor(s, nowIso(), 'import', `siatka ${g.cols}×${g.rows}, krok ${g.step} m`)) }, t(`Teren z ${s.name}`, 'Terrain'));
    say(t(`Teren: ${g.cols}×${g.rows} punktów co ${g.step} m.`, `Terrain ${g.cols}×${g.rows}.`), 'ok');
  });
  const fetchFeatures = (sourceId: string, margin: number) => guard(t('Pobieram obiekty otoczenia…', 'Fetching context…'), async () => {
    const s = sources.find(x => x.id === sourceId);
    if (!svc || !s) return;
    const aoi = areaOfInterest(part, crs, building?.outline ?? [], margin) ?? [view.cx - 150, view.cy - 150, view.cx + 150, view.cy + 150];
    const fs = await svc.features(s.id, { crs, bbox: aoi });
    run('site.importFeatures', { features: featuresToPayload(fs, crs, stampFor(s, nowIso(), 'import')).slice(0, 3000), source: stampFor(s, nowIso(), 'import', aoi.map(v => v.toFixed(0)).join(',')), replaceFrom: s.connector }, t(`Otoczenie z ${s.name}: ${fs.length}`, `Context: ${fs.length}`));
    say(t(`Wczytano ${fs.length} obiektów.`, `${fs.length} features.`), 'ok');
  });
  const addLayer = (s: SourceInfo, layer?: string) => {
    const id = `${s.connector.replace(/\W+/g, '-')}${layer ? '-' + layer : ''}`.slice(0, 70);
    run('site.addLayer', { id: part.layers.some(l => l.id === id) ? `${id}-${part.layers.length + 1}` : id, title: layer ? `${s.name} – ${s.layers?.find(l => l.id === layer)?.title ?? layer}` : s.name, kind: s.provides.includes('tiles3d') ? 'tiles3d' : 'raster', sourceId: s.id, connector: s.connector, ...(layer ? { layer } : {}), policy: 'live', visible: true, opacity: s.provides.includes('featureInfo') ? 0.85 : 1, attribution: s.attribution, licence: s.licence.slice(0, 300) }, t(`Warstwa: ${s.name}`, `Layer ${s.name}`));
  };

  // files
  const fileRef = useRef<HTMLInputElement>(null);
  const openFile = (name: string, bytes: Uint8Array) => guard(t('Czytam plik…', 'Reading file…'), async () => {
    if (!svc) throw new Error(t('Import plików wymaga modułu źródeł danych.', 'Sources module not installed.'));
    const f = await svc.importFile({ name, bytes });
    setPreview({ file: f, crsPick: f.crs === 'unknown' ? '' : f.crs === 'EPSG:4326' ? '4326' : isGridCrs(f.crs) ? f.crs : '' });
    setTab('files');
  });
  const applyImport = (what: { parcels: boolean; features: boolean; terrain: boolean; image: boolean }) => guard(t('Importuję…', 'Importing…'), async () => {
    if (!preview) return;
    const fileCrs = preview.crsPick === '4326' ? 'EPSG:4326' : preview.crsPick || 'unknown';
    const file: ImportedFile = { ...preview.file, crs: fileCrs as ImportedFile['crs'], ...(preview.file.dem ? { dem: { ...preview.file.dem, crs: preview.file.dem.crs === 'unknown' ? fileCrs as ImportedFile['crs'] : preview.file.dem.crs } } : {}) };
    const stamp = { connector: 'file.geo', source: preview.file.name, at: nowIso(), policy: 'file' as const };
    const r = importedToPayloads(file, crs, stamp, { box: areaOfInterest(part, crs, building?.outline ?? [], 60), parcelsAsOwn: !part.parcels.some(x => x.role === 'own') });
    if (what.parcels && r.parcels.length) run('site.importParcels', { parcels: r.parcels.slice(0, 50), source: stamp }, t(`Działki z pliku ${file.name}`, 'Parcels from file'));
    if (what.features && r.features.length) run('site.importFeatures', { features: r.features.slice(0, 3000), source: stamp }, t(`Obiekty z pliku ${file.name}`, 'Features from file'));
    if (what.terrain && r.terrain) run('site.setTerrain', { terrain: r.terrain }, t(`Teren z pliku ${file.name}`, 'Terrain from file'));
    if (what.image && file.image?.corners && host.stageFile) {
      const im = file.image;
      let blob: Blob;
      if (im.mime === 'image/x-raw-rgba' && im.width && im.height) {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(im.bytes), im.width, im.height), 0, 0);
        blob = await new Promise<Blob>(res => c.toBlob(b => res(b!), 'image/png'));
      } else blob = new Blob([im.bytes.slice().buffer], { type: im.mime });
      const staged = await host.stageFile(new File([blob], file.name.replace(/\.\w+$/, '') + '.png', { type: blob.type }));
      run('site.addLayer', { id: `img-${part.layers.length + 1}`, title: file.name, kind: 'raster', connector: 'file.geo', policy: 'file', visible: true, opacity: 0.9, attribution: '', image: { blob: staged.path, crs, corners: im.corners!.map(c => (fileCrs === 'unknown' ? c : transform(fileCrs as GridCrs, crs, c))) } }, t('Obraz z pliku jako podkład', 'Image layer'));
    }
    if (!part.geo && (r.parcels.length || r.features.length)) {
      const pts = [...r.parcels.flatMap(p => p.outline), ...r.features.flatMap(f => (f.geometry.type === 'point' ? [f.geometry.coords] : f.geometry.coords))] as XY[];
      if (pts.length) { const b = boxOf(pts, 20); setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: Math.max(0.05, (b[2] - b[0]) / 600) }); }
    }
    setPreview(null);
    say(t('Zaimportowano dane z pliku.', 'File imported.'), 'ok');
  });
  const download = (name: string, data: BlobPart, type: string) => { const u = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  const exportKml = (kmz: boolean) => guard(t('Eksport…', 'Export…'), async () => {
    if (!svc) throw new Error(t('Eksport wymaga modułu źródeł danych.', 'Sources module not installed.'));
    const doc = kmlDocument(part, component.component.name || t('Dom', 'House'), building?.outline ?? null, building?.height_mm ?? 0);
    if (kmz) download(`${component.component.id}.kmz`, (await svc.exportKmz(doc)).slice().buffer, 'application/vnd.google-earth.kmz');
    else download(`${component.component.id}.kml`, svc.exportKml(doc), 'application/vnd.google-earth.kml+xml');
  });
  const myLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { say(t('Przeglądarka nie udostępnia lokalizacji.', 'No geolocation.'), 'error'); return; }
    navigator.geolocation.getCurrentPosition(pos => { const p = fromLonLat(crs, [pos.coords.longitude, pos.coords.latitude]); setView({ cx: p[0], cy: p[1], mpp: 0.3 }); setMarker(p); }, e => say(e.message, 'error'), { enableHighAccuracy: true, timeout: 15000 });
  };
  const [goTo, setGoTo] = useState('');
  const go = () => {
    const v = goTo.split(/[;,\s]+/).map(num).filter((x): x is number => x !== undefined);
    if (v.length < 2) { say(t('Podaj „szerokość, długość” (np. 52.2297, 21.0122) albo E N w układzie mapy.', 'Enter lat, lon or E N.'), 'error'); return; }
    const p: XY = Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180 ? fromLonLat(crs, [v[1], v[0]]) : [v[0], v[1]];
    setView({ cx: p[0], cy: p[1], mpp: 0.3 }); setMarker(p);
  };

  // ribbon + status
  useEffect(() => {
    frame?.setRibbon([{ id: 'site', label: t('Działka', 'Site'), groups: [
      { id: 'tools', label: t('Narzędzia', 'Tools'), commands: ([['pan', t('Przesuń widok', 'Pan')], ['move', t('Przesuń budynek', 'Move building')], ['place', t('Osadź budynek', 'Place building')], ['parcel', t('Wskaż działkę', 'Pick parcel')], ['info', t('Informacja', 'Info')], ['draw', t('Obrysuj działkę', 'Draw parcel')]] as [Tool, string][]).map(([id, label]) => ({ id, label, icon: ICONS[id], active: tool === id, disabled: ro && id !== 'pan' && id !== 'info', onClick: () => { if (id === 'draw') startDraw(); else { setTool(id); setMode('2d'); } } })) },
      { id: 'view', label: t('Widok', 'View'), commands: [{ id: 'view3d', label: mode === '3d' ? t('Mapa 2D', '2D map') : t('Widok 3D', '3D view'), icon: ICONS.view3d, active: mode === '3d', onClick: () => setMode(m => (m === '3d' ? '2d' : '3d')) }] },
    ] }]);
  }, [frame, tool, mode, ro]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const items: { id: string; text: string; tone?: 'neutral' | 'warning' | 'success' }[] = [{ id: 'crs', text: CRS_LABEL[crs] }];
    if (cursor) { const ll = toLonLat(crs, cursor); items.push({ id: 'xy', text: `E ${fmt(cursor[0])}  N ${fmt(cursor[1])}  (${ll[1].toFixed(6)}°, ${ll[0].toFixed(6)}°)` }); }
    items.push({ id: 'placed', text: part.geo ? t('Osadzony na mapie', 'Geo-referenced') : t('Czysty arkusz (bez osadzenia)', 'Not placed on a map'), tone: part.geo ? 'success' : 'neutral' });
    frame?.setStatus(items);
  }, [frame, cursor, crs, part.geo]);   // eslint-disable-line react-hooks/exhaustive-deps

  // 3D inputs
  const g3dSource = sources.find(s => s.id === g3d && s.ready);
  const drapeLayer = part.layers.find(l => l.kind === 'raster' && l.visible && l.sourceId && !l.image);
  // 3D: real walls and openings from the connected plan (z from ±0), the own parcel + house to frame, a square
  // map-image box around them for the flat drape, and the fetch action for neighbour buildings
  const house3d = useMemo(() => building ? {
    outline: building.outline, height_mm: building.height_mm,
    walls: levels.flatMap(l => [...l.walls.filter(w => w.kind !== 'partition').map(w => ({ footprint: w.footprint as XY[], z0: l.level.elevation_mm ?? 0, z1: (l.level.elevation_mm ?? 0) + w.z_top_mm })), ...(l.frozen ?? []).map(f => ({ footprint: f.footprint as XY[], z0: l.level.elevation_mm ?? 0, z1: (l.level.elevation_mm ?? 0) + f.z_top_mm }))]),
    openings: levels.flatMap(l => (l.openings ?? []).filter(o => o.type !== 'passage' && Array.isArray(o.footprint) && o.head_mm !== undefined).map(o => ({ footprint: o.footprint as XY[], z0: (l.level.elevation_mm ?? 0) + (o.sill_mm ?? 0), z1: (l.level.elevation_mm ?? 0) + o.head_mm! }))),
  } : undefined, [building, inputs]);   // eslint-disable-line react-hooks/exhaustive-deps
  const parcels3d = useMemo(() => site.parcels.map(p => ({ ring: p.outline as XY[], own: p.role === 'own' })), [site]);
  const ownPcs = site.parcels.filter(x => x.role === 'own');
  const focus3d: XY[] = [...(ownPcs.length ? ownPcs : site.parcels).flatMap(x => x.outline as XY[]), ...(building?.outline ?? [])];
  const flatBox = useMemo(() => {
    const b = part.geo ? areaOfInterest(part, crs, building?.outline ?? [], 60) : null;
    if (!b) return null;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, r = Math.max(b[2] - b[0], b[3] - b[1]) / 2;
    // snapped to 10 m so small moves of the house do not refetch the map image
    const R = Math.ceil(r / 10) * 10, X = Math.round(cx / 10) * 10, Y = Math.round(cy / 10) * 10;
    return [X - R, Y - R, X + R, Y + R] as [number, number, number, number];
  }, [part, building, crs]);
  const buildingsSrc = (['gugik.buildings', 'osm.overpass'] as const).map(c => sources.find(s => s.connector === c && s.ready)).find(Boolean);
  const sun3d = useMemo(() => (sun && geoRef && showShadows ? { ...sun, trueNorthDeg: geoRef.trueNorthDeg } : null), [sun, geoRef?.trueNorthDeg, showShadows]);   // eslint-disable-line react-hooks/exhaustive-deps
  const v3d = mode === '3d' ? (
    <View3D label={t('Podgląd terenu 3D z budynkiem', '3D terrain preview with the building')}
      terrain={terrain} parcels={parcels3d} features={feats.features}
      {...(building ? { house: house3d! } : {})} focus={focus3d}
      {...(buildingsSrc ? { buildingsAction: { label: t(`Pobierz budynki sąsiednie (${buildingsSrc.name})`, 'Fetch neighbouring buildings'), run: () => fetchFeatures(buildingsSrc.id, 60) } } : {})}
      sun={sun3d}
      {...(drapeLayer && !part.terrain && part.geo && flatBox ? { drape: { sourceId: drapeLayer.sourceId!, ...(drapeLayer.layer ? { layer: drapeLayer.layer } : {}), crs, bbox: flatBox, toPcs: (q: XY) => gridToProject(siteFrame(part.geo!), q), flat: true } } : {})}
      {...(drapeLayer && part.terrain && part.geo && part.terrain.crs === crs ? { drape: { sourceId: drapeLayer.sourceId!, ...(drapeLayer.layer ? { layer: drapeLayer.layer } : {}), crs, bbox: [part.terrain.origin[0], part.terrain.origin[1] - (part.terrain.rows - 1) * part.terrain.step_m, part.terrain.origin[0] + (part.terrain.cols - 1) * part.terrain.step_m, part.terrain.origin[1]] as [number, number, number, number], toPcs: (p: XY) => p } } : {})}
      {...(g3dSource && geoRef ? { google: { sourceId: g3dSource.id, anchor: { lon: geoRef.lonLat[0], lat: geoRef.lonLat[1], height_m: geoRef.origin.h + (num(gOffset) ?? 32) }, trueNorthDeg: geoRef.trueNorthDeg } } : {})}
      onAttribution={setAttr3d} />
  ) : null;

  const attributionText = [...new Set([...attr, ...part.layers.filter(l => l.visible && l.attribution).map(l => l.attribution), ...(mode === '3d' && attr3d ? [attr3d] : [])])].join(' · ');
  const googleVisible = part.layers.some(l => l.visible && l.connector.startsWith('google.')) || (mode === '3d' && !!g3dSource);

  // ---------- panels ----------
  const SourceSelect = ({ cap, value, onChange, label }: { cap: SourceInfo['provides'][number]; value: string; onChange(v: string): void; label: string }) => (
    <label>{label}<select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{t('— wybierz —', '— choose —')}</option>
      {by(cap).map(s => <option key={s.id} value={s.id} disabled={!s.ready}>{s.name}{s.ready ? '' : t(' (brak klucza)', ' (no key)')}</option>)}
    </select></label>
  );
  const [featSrc, setFeatSrc] = useState('');
  const [margin, setMargin] = useState('40');
  const [layerPick, setLayerPick] = useState('');
  const [sbDist, setSbDist] = useState('4');
  const [sbEdges, setSbEdges] = useState<number[]>([]);
  const ownParcel = part.parcels.find(p => p.role === 'own');
  const [geoForm, setGeoForm] = useState<{ e: string; n: string; h: string; rot: string; crs: GridCrs } | null>(null);
  const gf = geoForm ?? (part.geo ? { e: part.geo.origin.e.toFixed(3), n: part.geo.origin.n.toFixed(3), h: part.geo.origin.h.toFixed(2), rot: part.geo.rotationDeg.toFixed(2), crs: part.geo.crs } : { e: view.cx.toFixed(2), n: view.cy.toFixed(2), h: '100', rot: rotationForNorth(crs, [view.cx, view.cy], planNorth ?? 0).toFixed(2), crs });
  const saveGeo = () => {
    const e = num(gf.e), n = num(gf.n), h = num(gf.h), r = num(gf.rot);
    if ([e, n, h, r].some(v => v === undefined)) { say(t('Uzupełnij E, N, rzędną i obrót liczbami.', 'Fill numbers.'), 'error'); return; }
    let origin: XY = [e!, n!];
    const untouchedEN = !!part.geo && gf.e === part.geo.origin.e.toFixed(3) && gf.n === part.geo.origin.n.toFixed(3);
    if (part.geo && gf.crs !== part.geo.crs && untouchedEN) origin = transform(part.geo.crs, gf.crs, origin);
    const src = part.geo?.source ? { source: part.geo.source } : { source: t('wpisane ręcznie', 'typed') };
    // only the bearing was typed: turn about the footprint centre, as the ±° buttons and the handle do
    if (part.geo && untouchedEN && gf.crs === part.geo.crs && Math.abs(r! - part.geo.rotationDeg) > 1e-9) run('site.setGeo', { ...withRotation({ ...part.geo, origin: { ...part.geo.origin, h: h! } }, r!, pivot), ...src }, t(`Obrót budynku ${fmt(r!, 2)}°`, `Rotate to ${r}°`));
    else run('site.setGeo', { crs: gf.crs, origin: { e: origin[0], n: origin[1], h: h! }, rotationDeg: r!, ...src }, t('Położenie budynku (wpisane)', 'Placement (typed)'));
    setGeoForm(null);
  };
  const nudge = (de: number, dn: number) => run('site.nudgeGeo', { de, dn }, t('Przesunięcie budynku', 'Move building'));
  const times = geoRef ? sunTimes(geoRef.lonLat[0], geoRef.lonLat[1], part.sun.date) : {};
  const tminutes = Number(part.sun.time.slice(0, 2)) * 60 + Number(part.sun.time.slice(3));
  const noSvc = !svc;

  const panels: Record<Tab, JSX.Element> = {
    parcel: (
      <section aria-label={t('Działka', 'Parcel')}>
        <h3>{t('Znajdź działkę', 'Find parcel')}</h3>
        <div className="st-row">
          <input aria-label={t('Adres, numer działki lub obręb i numer', 'Address, parcel id or region + number')} placeholder={t('Adres, nr działki lub obręb i numer', 'Address, parcel id or region + number')} title={t('Pełny identyfikator działki (WWPPGG_R.OOOO.NR), nazwa obrębu i numer działki albo adres / miejscowość', 'Full parcel id, region + number, or an address / place')} value={parcelQuery} onChange={e => setParcelQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && parcelQuery.trim()) findParcel(); }} disabled={ro || noSvc} />
          <button className="st-btn primary" onClick={findParcel} disabled={ro || noSvc || !parcelQuery.trim()}>{t('Znajdź', 'Find')}</button>
        </div>
        <div className="st-row">
          <button className="st-btn" aria-pressed={tool === 'parcel'} onClick={() => { setTool('parcel'); setMode('2d'); }} disabled={ro}>{t('Wskaż na mapie', 'Pick on map')}</button>
          <button className="st-btn" aria-pressed={tool === 'draw'} onClick={startDraw} disabled={ro} data-draw-plot>{t('Obrysuj ręcznie (w metrach)', 'Draw by hand (metres)')}</button>
        </div>
        <div className="st-row">
          <label className="st-meta" htmlFor="st-rect">{t('Prostokąt', 'Rectangle')}</label>
          <input id="st-rect" aria-label={t('Prostokąt: szerokość × głębokość w metrach', 'Rectangle: width × depth in metres')} value={rectText} onChange={e => setRectText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') placeRectangle(); }} disabled={ro} style={{ width: '7em' }} data-plot-rect />
          <span className="st-meta">m</span>
          <button className="st-btn" onClick={placeRectangle} disabled={ro || !parseRectangle(rectText)}>{t('Wstaw działkę', 'Insert plot')}</button>
        </div>
        {tool === 'draw' && <>
          <div className="st-row">
            <input aria-label={t('Długość boku w metrach (Enter dodaje bok)', 'Side length in metres (Enter adds a side)')} placeholder={t('bok [m], np. 25 ⏎', 'side [m], e.g. 25 ⏎')} value={sideText} onChange={e => setSideText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (sideText.trim()) typeSides(); else if (draft.length >= 3) finishDraft(); } }} disabled={ro} style={{ width: '9em' }} data-plot-side autoFocus />
            <button className="st-btn" onClick={finishDraft} disabled={draft.length < 3}>{t('Zakończ', 'Finish')}</button>
            <button className="st-btn" onClick={() => setDraft(d => d.slice(0, -1))} disabled={!draft.length}>{t('Cofnij punkt', 'Undo point')}</button>
          </div>
          <p className="st-meta" data-plot-summary>{draft.length ? draftSummary(draft) : t('Klikaj wierzchołki na siatce albo wpisuj boki w metrach: 25 ⏎ 40 ⏎ 25 ⏎ (każdy bok skręca o 90°; 25@90 – kierunek w stopniach). Pusty Enter zamyka obrys.', 'Click corners on the grid or type sides in metres: 25 ⏎ 40 ⏎ 25 ⏎ (each side turns 90°; 25@90 sets the direction). An empty Enter closes the outline.')}</p>
        </>}
        <h3>{t('Działki', 'Parcels')} ({part.parcels.length})</h3>
        {!part.parcels.length && <p className="st-empty">{t('Brak działek. Wyszukaj po adresie lub numerze, wskaż na mapie, obrysuj albo zaimportuj plik (GML, DXF, KML, SHP).', 'No parcels yet.')}</p>}
        <ul className="st-list">{part.parcels.map(x => {
          const out = site.parcels.find(p => p.id === x.id);
          return (<li key={x.id}>
            <div><strong>{x.number ? `${t('Dz.', 'Plot')} ${x.number}` : x.id}</strong> <span className="st-meta">{x.id}{x.region ? ` · ${x.region}` : ''}{out ? ` · ${fmt(out.area_m2, 0)} m²` : ''}</span></div>
            <div className="st-meta">{x.source ? `${x.source.source}, ${x.source.at.slice(0, 10)}` : ''}{x.status === 'to_verify' ? t(' · do weryfikacji', ' · to verify') : ''}</div>
            <div className="st-row">
              <select aria-label={t('Rola działki', 'Parcel role')} value={x.role} onChange={e => run('site.setParcelRole', { id: x.id, role: e.target.value })} disabled={ro}><option value="own">{t('działka inwestora', 'own')}</option><option value="neighbour">{t('sąsiednia', 'neighbour')}</option></select>
              <button className="st-link" onClick={() => { const b = boxOf(x.outline.map(q => toView(x.crs, q)), 10); setView({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, mpp: Math.max(0.05, (b[2] - b[0]) / 600) }); }}>{t('pokaż', 'show')}</button>
              <button className="st-link danger" onClick={() => run('site.removeParcel', { id: x.id })} disabled={ro}>{t('usuń', 'remove')}</button>
            </div>
          </li>);
        })}</ul>
        {ownParcel && <>
          <h3>{t('Linie odsunięcia od granic', 'Setbacks')}</h3>
          <div className="st-row"><label>{t('Odległość (m)', 'Distance (m)')}<input inputMode="decimal" value={sbDist} onChange={e => setSbDist(e.target.value)} /></label></div>
          <fieldset className="st-edges"><legend>{t('Boki (puste = wszystkie)', 'Edges (none = all)')}</legend>
            {ownParcel.outline.map((_, i) => <label key={i}><input type="checkbox" checked={sbEdges.includes(i)} onChange={e => setSbEdges(s => (e.target.checked ? [...s, i] : s.filter(x => x !== i)))} />{i + 1}</label>)}
          </fieldset>
          <button className="st-btn" disabled={ro || !num(sbDist)} onClick={() => run('site.setSetback', { parcel: ownParcel.id, distance_mm: Math.round((num(sbDist) ?? 4) * 1000), ...(sbEdges.length ? { edges: sbEdges } : {}), label: `${sbDist} m` })}>{t('Dodaj linię odsunięcia', 'Add setback')}</button>
          <ul className="st-list">{part.setbacks.map(s => <li key={s.id}><span>{fmt(s.distance_mm / 1000, 1)} m {s.edges ? t(`(boki ${s.edges.map(e => e + 1).join(', ')})`, `(edges ${s.edges.join(',')})`) : t('(wszystkie boki)', '(all edges)')}</span> <button className="st-link danger" onClick={() => run('site.removeSetback', { id: s.id })} disabled={ro}>{t('usuń', 'remove')}</button></li>)}</ul>
        </>}
      </section>
    ),
    place: (
      <section aria-label={t('Położenie', 'Placement')}>
        <p className="st-meta">{part.geo ? t('Budynek osadzony na mapie. Przeciągnij go narzędziem „Przesuń budynek”, obracaj uchwytem ⟳ lub wpisz wartości.', 'Placed. Drag, rotate or type.') : t('Czysty arkusz: budynek nie jest jeszcze osadzony. Kliknij „Osadź budynek” i wskaż miejsce na mapie albo wpisz współrzędne.', 'Not placed on a map yet.')}</p>
        <div className="st-row">
          <button className="st-btn primary" aria-pressed={tool === 'place'} onClick={() => { setTool('place'); setMode('2d'); }} disabled={ro}>{t('Osadź budynek kliknięciem', 'Place by click')}</button>
          <button className="st-btn" aria-pressed={tool === 'move'} onClick={() => { setTool('move'); setMode('2d'); }} disabled={ro || !part.geo}>{t('Przesuń budynek', 'Move building')}</button>
        </div>
        {!building && <p className="st-empty">{t('Połącz rzut (wejście „Rzut”), aby zobaczyć obrys budynku na działce.', 'Connect a plan to see the footprint.')}</p>}
        <div className="st-grid2">
          <label>{t('Układ', 'CRS')}<select value={gf.crs} onChange={e => setGeoForm({ ...gf, crs: e.target.value as GridCrs })} disabled={ro}>{GRID_CRS.map(c => <option key={c} value={c}>{CRS_LABEL[c]}</option>)}</select></label>
          <label>{t('Obrót osi x (° od północy siatki)', 'x-axis bearing (°)')}<input inputMode="decimal" value={gf.rot} onChange={e => setGeoForm({ ...gf, rot: e.target.value })} disabled={ro} /></label>
          <label>E (m)<input inputMode="decimal" value={gf.e} onChange={e => setGeoForm({ ...gf, e: e.target.value })} disabled={ro} /></label>
          <label>N (m)<input inputMode="decimal" value={gf.n} onChange={e => setGeoForm({ ...gf, n: e.target.value })} disabled={ro} /></label>
          <label>{t('Rzędna ±0,00 (m n.p.m., EVRF2007)', '±0.00 elevation (m, EVRF2007)')}<input inputMode="decimal" value={gf.h} onChange={e => setGeoForm({ ...gf, h: e.target.value })} disabled={ro} /></label>
          <div className="st-row end"><button className="st-btn" onClick={saveGeo} disabled={ro}>{t('Zapisz położenie', 'Save placement')}</button></div>
        </div>
        {part.geo && <>
          <div className="st-nudge" role="group" aria-label={t('Przesuń i obróć budynek', 'Nudge building')}>
            <button className="st-btn" onClick={() => nudge(0, 0.1)} aria-label={t('Na północ 10 cm', 'North 10 cm')}>↑</button>
            <button className="st-btn" onClick={() => nudge(-0.1, 0)} aria-label={t('Na zachód 10 cm', 'West 10 cm')}>←</button>
            <button className="st-btn" onClick={() => nudge(0.1, 0)} aria-label={t('Na wschód 10 cm', 'East 10 cm')}>→</button>
            <button className="st-btn" onClick={() => nudge(0, -0.1)} aria-label={t('Na południe 10 cm', 'South 10 cm')}>↓</button>
            <button className="st-btn" onClick={() => rotateHouse(-1)} aria-label={t('Obróć w lewo 1°', 'Rotate left 1°')}>⟲ 1°</button>
            <button className="st-btn" onClick={() => rotateHouse(1)} aria-label={t('Obróć w prawo 1°', 'Rotate right 1°')}>⟳ 1°</button>
            <button className="st-btn" onClick={() => rotateHouse(-0.1)} aria-label={t('Obróć w lewo 0,1°', 'Rotate left 0.1°')}>⟲ 0,1°</button>
            <button className="st-btn" onClick={() => rotateHouse(0.1)} aria-label={t('Obróć w prawo 0,1°', 'Rotate right 0.1°')}>⟳ 0,1°</button>
          </div>
          <dl className="st-dl">
            <dt>WGS84</dt><dd>{geoRef!.lonLat[1].toFixed(7)}°, {geoRef!.lonLat[0].toFixed(7)}°</dd>
            <dt>{t('Zbieżność południków', 'Grid convergence')}</dt><dd>{fmt(geoRef!.convergenceDeg, 4)}°</dd>
            <dt>{t('Północ na rzucie', 'True north on plan')}</dt><dd data-site-north>{fmtDeg(geoRef!.trueNorthDeg, 2)}° {t('od góry rysunku', 'from plan up')}{planNorth !== null && Math.abs(angleDiff(geoRef!.trueNorthDeg, planNorth)) <= 0.05 ? t(' – zgodnie z rzutem', ' – as in the plan') : ''}</dd>
            <dt>{t('Sugerowana strefa PL-2000', 'Suggested PL-2000 zone')}</dt><dd>{CRS_LABEL[pl2000For(geoRef!.lonLat[0])]}</dd>
            {part.geo.source && <><dt>{t('Źródło rzędnej', 'Elevation source')}</dt><dd>{part.geo.source}</dd></>}
          </dl>
          {planNorth !== null && Math.abs(angleDiff(geoRef!.trueNorthDeg, planNorth)) > 0.05 && <div className="st-warn" role="alert" data-north-mismatch>
            <strong>{t('Północ na mapie różni się od rzutu', 'North on the map differs from the plan')}</strong>
            <p className="st-meta">{t(`Strzałka północy na rzucie: ${fmtDeg(planNorth, 1)}°, budynek na mapie: ${fmtDeg(geoRef!.trueNorthDeg, 1)}° (różnica ${fmtDeg(angleDiff(geoRef!.trueNorthDeg, planNorth), 1)}°). Nazwy elewacji i nasłonecznienie wynikają z rzutu – obróć budynek albo przyjmij ten kierunek do rzutu.`, `Plan north arrow ${fmtDeg(planNorth, 1)}°, building on the map ${fmtDeg(geoRef!.trueNorthDeg, 1)}°. Elevation names follow the plan – rotate the building or take this north into the plan.`)}</p>
            <div className="st-row">
              <button className="st-btn" disabled={ro} data-north-rotate onClick={() => run('site.setGeo', { ...withRotation(part.geo!, rotationForNorth(part.geo!.crs, [part.geo!.origin.e, part.geo!.origin.n], planNorth), pivot), ...(part.geo!.source ? { source: part.geo!.source } : {}) }, t('Obrót budynku zgodnie z północą rzutu', 'Rotate to the plan north'))}>{t('Obróć budynek zgodnie z rzutem', 'Rotate the building to the plan')}</button>
              {planSources.length > 0 && props.transact && <button className="st-btn" disabled={ro} data-north-adopt onClick={() => props.transact!(t(`Północ rzutu ${fmtDeg(geoRef!.trueNorthDeg, 1)}° (z działki)`, 'Plan north from the site'), planSources.map(id => ({ type: 'core.updateSettings', target: id, payload: { settings: { northDeg: Math.round(geoRef!.trueNorthDeg * 100) / 100 } } })))}>{t('Przyjmij do rzutu', 'Use in the plan')}</button>}
            </div>
          </div>}
          {!!check.warnings.length && <div className="st-warn" role="alert"><strong>{t('Sprawdź położenie budynku', 'Check the placement')}</strong><ul>{check.warnings.map(w => <li key={w}>{w}</li>)}</ul>
            <span className="st-meta">{t('WT 2026 § 11 ust. 1–2 (dawniej WT 2002 § 12): 4 m od granicy dla ściany z oknami lub drzwiami, 3 m dla ściany bez otworów (wyjątki § 11 ust. 3: plan miejscowy, zabudowa przy granicy). Od strony drogi obowiązuje linia zabudowy.', 'WT 2026 § 11 ust. 1–2 (formerly WT 2002 § 12): 4 m to a boundary for a wall with windows/doors, 3 m for a blank wall.')}</span></div>}
          {!!distances.length && <><h3>{t('Odległości od granic', 'Distances to boundaries')}</h3>
            <ul className="st-list">{distances.map(d => <li key={`${d.parcel}-${d.edge}`} className={d.warn ? 'warn' : ''}>{t('Bok', 'Edge')} {d.edge + 1}: <strong>{fmt(d.distance_mm / 1000)} m</strong> ({t('min.', 'min')} {fmt(d.required_mm / 1000, 1)} m{d.openings === null ? t(', przyjęto ścianę z otworami', ', openings assumed') : d.openings ? t(', ściana z otworami', ', wall with openings') : t(', ściana bez otworów', ', blank wall')})</li>)}</ul></>}
          <button className="st-link danger" onClick={() => run('site.clearGeo', {})} disabled={ro}>{t('Usuń osadzenie (wróć do czystego arkusza)', 'Remove placement')}</button>
        </>}
      </section>
    ),
    layers: (
      <section aria-label={t('Warstwy', 'Layers')}>
        <h3>{t('Podkład mapowy', 'Background')}</h3>
        <ul className="st-list">{part.layers.map((l, i) => (
          <li key={l.id}>
            <label className="st-check"><input type="checkbox" checked={l.visible} onChange={e => run('site.updateLayer', { id: l.id, visible: e.target.checked })} disabled={ro} />{l.title}</label>
            <div className="st-row">
              <label className="st-meta">{t('Krycie', 'Opacity')}<input type="range" min={0} max={1} step={0.05} value={l.opacity} onChange={e => frame ? frame.dispatchGrouped('site.updateLayer', { id: l.id, opacity: Number(e.target.value) }, `op-${l.id}`) : run('site.updateLayer', { id: l.id, opacity: Number(e.target.value) })} disabled={ro} /></label>
              <button className="st-link" onClick={() => run('site.updateLayer', { id: l.id, order: Math.max(0, i - 1) })} disabled={ro || i === 0} aria-label={t('Niżej', 'Down')}>▼</button>
              <button className="st-link" onClick={() => run('site.updateLayer', { id: l.id, order: i + 1 })} disabled={ro || i === part.layers.length - 1} aria-label={t('Wyżej', 'Up')}>▲</button>
              <button className="st-link danger" onClick={() => run('site.removeLayer', { id: l.id })} disabled={ro}>{t('usuń', 'remove')}</button>
            </div>
            {l.sourceId && !sources.some(s => s.id === l.sourceId) && <div className="st-meta warn">{t('Źródła tej warstwy nie ma w tej przeglądarce – dodaj je w „Źródła danych”.', 'Source missing in this browser.')}</div>}
          </li>))}</ul>
        <div className="st-row">
          <select aria-label={t('Dodaj warstwę ze źródła', 'Add layer from source')} value={layerPick} onChange={e => setLayerPick(e.target.value)} disabled={ro || noSvc}>
            <option value="">{t('— dodaj warstwę —', '— add layer —')}</option>
            {by('raster').flatMap(s => (s.layers?.length ? s.layers.map(l => ({ s, l: l.id, title: `${s.name} – ${l.title}` })) : [{ s, l: '', title: s.name }])).map(o => <option key={`${o.s.id}|${o.l}`} value={`${o.s.id}|${o.l}`} disabled={!o.s.ready}>{o.title}{o.s.ready ? '' : t(' (brak klucza)', ' (no key)')}</option>)}
          </select>
          <button className="st-btn" disabled={ro || !layerPick} onClick={() => { const [sid, l] = layerPick.split('|'); const s = sources.find(x => x.id === sid); if (s) addLayer(s, l || undefined); setLayerPick(''); }}>{t('Dodaj', 'Add')}</button>
        </div>
        <button className="st-link" onClick={() => svc?.openManager?.()} disabled={!svc?.openManager}>{t('Zarządzaj źródłami danych…', 'Manage data sources…')}</button>
        {noSvc && <p className="st-empty">{t('Moduł „Źródła danych” nie jest dostępny w tym widoku – warstwy na żywo i import są wyłączone.', 'Data sources module not available.')}</p>}
      </section>
    ),
    context: (
      <section aria-label={t('Otoczenie', 'Context')}>
        <h3>{t('Budynki, drogi, drzewa wokół', 'Buildings, roads, trees around')}</h3>
        <SourceSelect cap="features" value={featSrc} onChange={setFeatSrc} label={t('Źródło', 'Source')} />
        <div className="st-row"><label>{t('Zasięg wokół działki (m)', 'Margin (m)')}<input inputMode="numeric" value={margin} onChange={e => setMargin(e.target.value)} /></label>
          <button className="st-btn" disabled={ro || !featSrc} onClick={() => fetchFeatures(featSrc, num(margin) ?? 40)}>{t('Pobierz', 'Fetch')}</button></div>
        <p className="st-meta">{(['building', 'road', 'tree', 'utility', 'water', 'fence'] as const).map(k => `${({ building: t('budynki', 'buildings'), road: t('drogi', 'roads'), tree: t('drzewa', 'trees'), utility: t('sieci', 'utilities'), water: t('wody', 'water'), fence: t('ogrodzenia', 'fences') })[k]}: ${part.features.filter(f => f.kind === k).length}`).join(' · ')}</p>
        {[...new Set(part.features.map(f => f.source?.connector).filter(Boolean))].map(c => <button key={c} className="st-link danger" onClick={() => run('site.removeFeatures', { connector: c })} disabled={ro}>{t(`usuń obiekty z ${c}`, `remove ${c}`)}</button>)}
        {part.features.some(f => f.kind === 'building') && <details><summary>{t('Wysokości budynków sąsiednich', 'Neighbour heights')}</summary>
          <ul className="st-list">{part.features.filter(f => f.kind === 'building').slice(0, 200).map(f => <li key={f.id} className="st-row"><span className="st-grow">{f.name ?? f.id}</span><input aria-label={t(`Wysokość ${f.id} (m)`, `Height ${f.id}`)} inputMode="decimal" defaultValue={f.height_m ?? ''} placeholder={t('6 (założ.)', '6 (assumed)')} onBlur={e => { const v = num(e.target.value); if (v !== f.height_m) run('site.setFeatureHeight', { id: f.id, height_m: v ?? null }); }} disabled={ro} /> m</li>)}</ul></details>}
        <h3>{t('Informacja o miejscu (MPZP, działki, uzbrojenie)', 'Place info')}</h3>
        <button className="st-btn" aria-pressed={tool === 'info'} onClick={() => { setTool('info'); setMode('2d'); }}>{t('Kliknij na mapie…', 'Click on the map…')}</button>
        <ul className="st-list">{info.map((r, i) => <li key={i}><strong>{r.title}</strong> <span className="st-meta">{r.source.name}</span><pre className="st-pre">{r.text.slice(0, 1200)}</pre>
          <button className="st-link" disabled={ro} onClick={() => run('site.addZoning', { title: r.title.slice(0, 200), text: r.text.slice(0, 4000), attrs: Object.fromEntries(Object.entries(r.attrs).slice(0, 30).map(([k, v]) => [k.slice(0, 80), v.slice(0, 500)])), source: stampFor(r.source, nowIso(), 'import', marker ? `${marker[0].toFixed(1)},${marker[1].toFixed(1)}` : undefined) })}>{t('zapisz w ustaleniach', 'save as note')}</button></li>)}</ul>
        {!!part.zoning.length && <><h3>{t('Ustalenia (MPZP i inne)', 'Zoning notes')}</h3><ul className="st-list">{part.zoning.map(z => <li key={z.id}><strong>{z.title}</strong><pre className="st-pre">{z.text}</pre><span className="st-meta">{z.source ? `${z.source.source}, ${z.source.at.slice(0, 10)}` : ''}</span> <button className="st-link danger" onClick={() => run('site.removeZoning', { id: z.id })} disabled={ro}>{t('usuń', 'remove')}</button></li>)}</ul></>}
      </section>
    ),
    terrain: (
      <section aria-label={t('Teren', 'Terrain')}>
        <h3>{t('Teren z NMT (LIDAR)', 'Terrain from DTM')}</h3>
        <div className="st-row"><label>{t('Zasięg wokół działki (m)', 'Margin (m)')}<input inputMode="numeric" value={margin} onChange={e => setMargin(e.target.value)} /></label>
          <button className="st-btn primary" disabled={ro || !firstReady('elevation') || (!part.geo && !part.parcels.length)} onClick={() => fetchTerrain(num(margin) ?? 40)}>{t('Pobierz siatkę wysokości', 'Fetch height grid')}</button></div>
        {!part.geo && !part.parcels.length && <p className="st-empty">{t('Najpierw wczytaj działkę lub osadź budynek – teren pobieramy wokół nich.', 'Load a parcel or place the building first.')}</p>}
        <p className="st-meta">{t('Albo zaimportuj plik NMT (GeoTIFF, ASC, XYZ) w zakładce „Pliki”.', 'Or import a DEM file in “Files”.')}</p>
        {part.terrain ? <dl className="st-dl">
          <dt>{t('Siatka', 'Grid')}</dt><dd>{part.terrain.cols}×{part.terrain.rows}, {t('krok', 'step')} {fmt(part.terrain.step_m, 1)} m ({part.terrain.crs})</dd>
          <dt>{t('Wysokości', 'Heights')}</dt><dd>{fmt(Math.min(...part.terrain.h.filter((v): v is number => v !== null)))} – {fmt(Math.max(...part.terrain.h.filter((v): v is number => v !== null)))} m n.p.m.</dd>
          <dt>{t('Względem ±0,00', 'Relative to ±0.00')}</dt><dd>{fmt(terrain.min_mm / 1000)} … {fmt(terrain.max_mm / 1000)} m</dd>
          {part.terrain.source && <><dt>{t('Źródło', 'Source')}</dt><dd>{part.terrain.source.source}, {part.terrain.source.at.slice(0, 10)}</dd></>}
        </dl> : <p className="st-empty">{t('Brak terenu – składnik publikuje teren płaski (założony).', 'No terrain – a flat assumed ground is published.')}</p>}
        <div className="st-row"><label className="st-check"><input type="checkbox" checked={showContours} onChange={e => setShowContours(e.target.checked)} />{t('Warstwice co', 'Contours every')}</label><input aria-label={t('Cięcie warstwic (m)', 'Contour interval (m)')} className="st-short" inputMode="decimal" value={contourStep} onChange={e => setContourStep(e.target.value)} /> m</div>
        {part.terrain && <button className="st-link danger" onClick={() => run('site.setTerrain', { terrain: null })} disabled={ro}>{t('usuń teren', 'remove terrain')}</button>}
        <h3>{t('Otoczenie 3D', '3D context')}</h3>
        <SourceSelect cap="tiles3d" value={g3d} onChange={v => { setG3d(v); if (v) setMode('3d'); }} label={t('Fotorealistyczne kafelki 3D (podgląd)', 'Photorealistic 3D tiles (preview)')} />
        {g3d && <label>{t('Undulacja geoidy – różnica wysokości elipsoidalnej i normalnej (m)', 'Geoid undulation (m)')}<input inputMode="decimal" value={gOffset} onChange={e => setGOffset(e.target.value)} /></label>}
        {g3d && <p className="st-meta">{t('Kafelki Google używają wysokości elipsoidalnych; w Polsce quasi-geoida leży ok. 29–36 m nad elipsoidą. Dopasuj wartość, aż teren Google zgra się z budynkiem.', 'Google tiles use ellipsoidal heights; adjust until the ground matches.')}</p>}
      </section>
    ),
    sun: (
      <section aria-label={t('Słońce', 'Sun')}>
        {!geoRef ? <p className="st-empty">{t('Studium nasłonecznienia wymaga osadzenia budynku na mapie (szerokość geograficzna i północ).', 'Place the building first.')}</p> : <>
          <div className="st-grid2">
            <label>{t('Data', 'Date')}<input type="date" value={part.sun.date} onChange={e => e.target.value && run('site.setSun', { date: e.target.value, time: part.sun.time })} disabled={ro} /></label>
            <label>{t('Godzina (czas polski)', 'Time (Polish)')}<input type="time" value={part.sun.time} onChange={e => e.target.value && run('site.setSun', { date: part.sun.date, time: e.target.value })} disabled={ro} /></label>
          </div>
          <label>{t('Pora dnia', 'Time of day')}<input type="range" min={240} max={1320} step={15} value={tminutes} disabled={ro}
            onChange={e => { const m = Number(e.target.value), tt = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; frame ? frame.dispatchGrouped('site.setSun', { date: part.sun.date, time: tt }, 'sun-time') : run('site.setSun', { date: part.sun.date, time: tt }); }} /></label>
          <div className="st-row">{[['03-21', t('równonoc wiosenna', 'March equinox')], ['06-21', t('przesilenie letnie', 'June solstice')], ['12-21', t('przesilenie zimowe', 'December solstice')]].map(([d, l]) => <button key={d} className="st-btn" onClick={() => run('site.setSun', { date: `${part.sun.date.slice(0, 4)}-${d}`, time: part.sun.time })} disabled={ro}>{l}</button>)}</div>
          <dl className="st-dl">
            <dt>{t('Azymut / wysokość słońca', 'Azimuth / elevation')}</dt><dd>{fmt(sun!.azimuth, 1)}° / {fmt(sun!.elevation, 1)}°</dd>
            <dt>{t('Wschód – zachód', 'Sunrise – sunset')}</dt><dd>{times.sunrise ?? '—'} – {times.sunset ?? '—'}</dd>
          </dl>
          <label className="st-check"><input type="checkbox" checked={showShadows} onChange={e => setShowShadows(e.target.checked)} />{t('Pokaż cienie (budynek i sąsiedzi)', 'Show shadows')}</label>
        </>}
      </section>
    ),
    files: (
      <section aria-label={t('Pliki', 'Files')}>
        <h3>{t('Import z pliku', 'Import from file')}</h3>
        <p className="st-meta">KML/KMZ (Google Earth), GeoJSON, GeoTIFF (NMT, ortofotomapa), ASC/XYZ (NMT z Geoportalu), DXF, GML ({t('geodezja, EGiB, BDOT10k', 'surveys')}), SHP, ZIP.</p>
        <input ref={fileRef} type="file" hidden accept=".kml,.kmz,.geojson,.json,.tif,.tiff,.asc,.xyz,.txt,.dxf,.gml,.xml,.shp,.zip" onChange={async e => { const f = e.target.files?.[0]; if (f) openFile(f.name, new Uint8Array(await f.arrayBuffer())); e.target.value = ''; }} />
        <button className="st-btn primary" onClick={() => fileRef.current?.click()} disabled={ro || noSvc}>{t('Wybierz plik…', 'Choose file…')}</button>
        {inputPayloads<{ files: { blob: string; name: string }[] }>(inputs, 'files').flatMap(fs => fs.files).filter(f => /\.(kml|kmz|geojson|json|tif|tiff|asc|xyz|dxf|gml|shp|zip)$/i.test(f.name)).map(f =>
          <button key={f.blob} className="st-link" disabled={ro || noSvc} onClick={() => guard(t('Pobieram plik…', 'Loading…'), async () => { const r = await fetch(blobUrl(f.blob)); openFile(f.name, new Uint8Array(await r.arrayBuffer())); })}>{t('z Dokumentów:', 'from Documents:')} {f.name}</button>)}
        {preview && <div className="st-preview" role="dialog" aria-label={t('Podgląd importu', 'Import preview')}>
          <strong>{preview.file.name}</strong> <span className="st-meta">{preview.file.format.toUpperCase()}</span>
          <label>{t('Układ współrzędnych pliku', 'File CRS')}<select value={preview.crsPick} onChange={e => setPreview({ ...preview, crsPick: e.target.value as GridCrs | '4326' | '' })}>
            <option value="">{t('— wybierz —', '— choose —')}</option><option value="4326">{CRS_LABEL['EPSG:4326']}</option>{GRID_CRS.map(c => <option key={c} value={c}>{CRS_LABEL[c]}</option>)}</select></label>
          <ul className="st-meta">
            <li>{t('Działki', 'Parcels')}: {preview.file.features.filter(f => f.kind === 'parcel' && f.geometry.type === 'polygon').length}</li>
            <li>{t('Obiekty', 'Features')}: {preview.file.features.filter(f => f.kind !== 'parcel').length}</li>
            {preview.file.dem && <li>NMT: {preview.file.dem.cols}×{preview.file.dem.rows}, {fmt(preview.file.dem.dx, 2)} m</li>}
            {preview.file.image?.corners && <li>{t('Obraz georeferencyjny', 'Georeferenced image')}</li>}
            {preview.file.warnings.map((w, i) => <li key={i} className="warn">{w}</li>)}
          </ul>
          <div className="st-row">
            <button className="st-btn primary" disabled={!preview.crsPick} onClick={() => applyImport({ parcels: true, features: true, terrain: true, image: true })}>{t('Importuj wszystko', 'Import all')}</button>
            <button className="st-btn" disabled={!preview.crsPick} onClick={() => applyImport({ parcels: false, features: true, terrain: false, image: false })}>{t('Tylko obiekty jako otoczenie', 'Features only')}</button>
            <button className="st-btn" onClick={() => setPreview(null)}>{t('Anuluj', 'Cancel')}</button>
          </div>
        </div>}
        <h3>{t('Eksport do Google Earth', 'Export to Google Earth')}</h3>
        <div className="st-row">
          <button className="st-btn" onClick={() => exportKml(true)} disabled={!part.geo || noSvc}>KMZ</button>
          <button className="st-btn" onClick={() => exportKml(false)} disabled={!part.geo || noSvc}>KML</button>
        </div>
        <p className="st-meta">{t('Działki, bryła budynku (wyciągnięta na wysokość z rzutu) i budynki sąsiednie, położone względem terenu.', 'Parcels, extruded building and neighbours, clamped to ground.')}</p>
      </section>
    ),
  };
  const TABS: [Tab, string][] = [['parcel', t('Działka', 'Parcel')], ['place', t('Położenie', 'Placement')], ['layers', t('Warstwy', 'Layers')], ['context', t('Otoczenie', 'Context')], ['terrain', t('Teren', 'Terrain')], ['sun', t('Słońce', 'Sun')], ['files', t('Pliki', 'Files')]];

  return (
    <div className="st">
      <div className="st-main">
        <div className="st-toolbar" role="toolbar" aria-label={t('Narzędzia mapy', 'Map tools')}>
          {/* the host ribbon shows the same tools (setRibbon above): no second icon row on desktop (wave-2 m-n) */}
          {(!frame || phone) && (['pan', 'move', 'place', 'parcel', 'info', 'draw'] as Tool[]).map(id => (
            <button key={id} className="st-tool" aria-pressed={tool === id && mode === '2d'} disabled={ro && id !== 'pan' && id !== 'info'} title={({ pan: t('Przesuń widok', 'Pan'), move: t('Przesuń budynek', 'Move building'), place: t('Osadź budynek', 'Place building'), parcel: t('Wskaż działkę (ULDK)', 'Pick parcel'), info: t('Informacja (MPZP, działka, uzbrojenie)', 'Info'), draw: t('Obrysuj działkę', 'Draw parcel') })[id]}
              aria-label={({ pan: t('Przesuń widok', 'Pan'), move: t('Przesuń budynek', 'Move building'), place: t('Osadź budynek', 'Place building'), parcel: t('Wskaż działkę', 'Pick parcel'), info: t('Informacja', 'Info'), draw: t('Obrysuj działkę', 'Draw parcel') })[id]}
              onClick={() => { if (id === 'draw') startDraw(); else { setTool(id); setMode('2d'); } }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[id]} /></svg></button>))}
          {(!frame || phone) && <button className="st-tool" aria-pressed={mode === '3d'} onClick={() => setMode(m => (m === '3d' ? '2d' : '3d'))} aria-label={t('Widok 3D', '3D view')} title={t('Widok 3D', '3D view')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS.view3d} /></svg></button>}
          <span className="st-grow" />
          <input className="st-goto" aria-label={t('Idź do: szerokość, długość lub E N', 'Go to: lat, lon or E N')} placeholder={t('Idź do: 52.2297, 21.0122', 'Go to: lat, lon')} value={goTo} onChange={e => setGoTo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go(); }} />
          <button className="st-tool" onClick={myLocation} aria-label={t('Moja lokalizacja', 'My location')} title={t('Moja lokalizacja', 'My location')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v3M12 19v3M2 12h3M19 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" /></svg></button>
        </div>
        {mode === '2d'
          ? <MapView data={mapData} view={view} onView={setView} tool={tool} label={t('Mapa otoczenia działki. Strzałki przesuwają widok, plus i minus zmieniają skalę, Enter wskazuje punkt w środku mapy.', 'Site map')}
              onPick={onPick} onMoveHouse={moveHouse} onRotateHouse={rotateHouse} onAttribution={setAttr} onPointer={setCursor} onLayerIssues={setLayerIssues} />
          : v3d}
        <div className="st-attrib" aria-label={t('Źródła danych na mapie', 'Map data attribution')}>
          {googleVisible && <span className="st-glogo">Google Maps</span>}
          <span>{attributionText || t('Brak warstw podkładu – dodaj w zakładce „Warstwy”.', 'No background layers.')}</span>
        </div>
        {mode === '2d' && layerIssues.length > 0 && <div className="st-layer-issues" role="status">
          {layerIssues.map(i => <span key={i.key}>{i.state === 'error' ? t(`Warstwa „${i.title}” niedostępna – serwer nie zwrócił obrazu.`, `Layer "${i.title}" unavailable.`) : t(`Warstwa „${i.title}” wczytuje się wolno – serwer odpowiada z opóźnieniem; pozostałe warstwy działają.`, `Layer "${i.title}" is slow.`)}</span>)}
          <button className="st-link" onClick={() => setTab('layers')}>{t('Warstwy', 'Layers')}</button>
        </div>}
        {busy && <div className="st-busy" role="status">{busy}</div>}
        {mode === '2d' && !part.layers.length && !ro && tool !== 'draw' && !part.parcels.length && (
          <div className="st-start" role="note">
            <strong>{t('Zacznij od mapy', 'Start with a map')}</strong>
            <span>{t('Dodaj podkład (ortofotomapa + działki z Geoportalu), znajdź działkę po numerze, wpisz współrzędne albo użyj swojej lokalizacji. Bez podkładu też możesz pracować – osadzenie jest opcjonalne.', 'Add a background, find a parcel, or use your location. Site context is optional.')}</span>
            <div className="st-row"><button className="st-btn primary" onClick={quickStart} disabled={noSvc}>{t('Dodaj podkład', 'Add background')}</button><button className="st-btn" onClick={() => setTab('parcel')}>{t('Znajdź działkę', 'Find parcel')}</button><button className="st-btn" onClick={startDraw}>{t('Narysuj działkę w metrach', 'Draw the plot in metres')}</button><button className="st-btn" onClick={myLocation}>{t('Moja lokalizacja', 'My location')}</button></div>
          </div>)}
      </div>
      <aside className="st-side">
        <div className="st-tabs" role="tablist">{TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className="st-tab" onClick={() => setTab(id)}>{label}</button>)}</div>
        <div role="tabpanel" className="st-panel">{panels[tab]}</div>
        <div aria-live="polite" className={`st-msg ${msg?.tone ?? ''}`}>{msg?.text}</div>
      </aside>
    </div>
  );
}
