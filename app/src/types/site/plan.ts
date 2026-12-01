// Pure helpers for the site editor: terrain grid planning (service sampling, DEM files), mapping imported files and
// connector results onto Site commands, contour lines, KML export document. Tested in site.test.ts.
import type { DemGrid, GeoFeature, ImportedFile, KmlExport, ParcelRecord, SourceInfo } from '../../contracts/external';
import { isGridCrs, projectToGrid, toLonLat, transform, type Crs, type GridCrs, type XY } from '../../contracts/geo';
import type { SourceStamp, Terrain } from '../../contracts/site';
import { terrainNode } from '../../contracts/site';
import { frameOf } from './compute';
import type { FeaturePart, GeoPart, ParcelPart, SitePart, TerrainPart } from './model';

export type Box = [number, number, number, number];

export function boxOf(pts: XY[], pad = 0): Box {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** Area of interest in `crs`: parcels + placed footprint (+ margin), else around the placement origin. */
export function areaOfInterest(p: SitePart, crs: GridCrs, footprintPcs: XY[] = [], margin = 40): Box | null {
  const pts: XY[] = [...p.parcels.flatMap(x => x.outline.map(q => (x.crs === crs ? q : transform(x.crs, crs, q))))];
  if (p.geo) pts.push(...footprintPcs.map(q => transform(p.geo!.crs, crs, projectToGrid(frameOf(p.geo!), q))), transform(p.geo.crs, crs, [p.geo.origin.e, p.geo.origin.n]));
  return pts.length ? boxOf(pts, margin) : null;
}

/** Grid of nodes over a box: north-west origin, rows going south; at most maxNodes nodes, step ≥ minStep. */
export function planGrid(box: Box, maxNodes = 1681, minStep = 1): { origin: XY; step: number; cols: number; rows: number; nodes: XY[] } {
  const w = box[2] - box[0], h = box[3] - box[1];
  let step = Math.max(minStep, Math.sqrt((w * h) / maxNodes));
  step = step < 5 ? Math.ceil(step) : Math.ceil(step / 5) * 5;
  let cols = Math.floor(w / step) + 2, rows = Math.floor(h / step) + 2;
  while (cols * rows > maxNodes || cols > 129 || rows > 129) { step = step < 5 ? step + 1 : step + 5; cols = Math.floor(w / step) + 2; rows = Math.floor(h / step) + 2; }
  const origin: XY = [Math.floor(box[0] / step) * step, Math.ceil(box[3] / step) * step];
  const nodes: XY[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) nodes.push([origin[0] + i * step, origin[1] - j * step]);
  return { origin, step, cols, rows, nodes };
}

export function terrainFromHeights(crs: GridCrs, g: ReturnType<typeof planGrid>, heights: (number | null)[], source?: SourceStamp, kind: 'dtm' | 'dsm' = 'dtm'): TerrainPart {
  const h = heights.map(v => (v === null || !Number.isFinite(v) || v < -100 || v > 3000 ? null : Math.round(v * 1000) / 1000));
  if (h.every(v => v === null)) throw new Error('Brak wysokości w obszarze – źródło nie ma danych dla tego miejsca.');
  return { crs, origin: g.origin, step_m: g.step, cols: g.cols, rows: g.rows, h, kind, status: 'measured', ...(source ? { source } : {}) };
}

/** Bilinear DEM sample at a point given in `crs` (transformed into the DEM's CRS). */
export function sampleDemAt(dem: DemGrid, crs: GridCrs, p: XY): number | null {
  const q = dem.crs === 'unknown' || dem.crs === crs ? p : transform(crs, dem.crs as Crs, p);
  const u = (q[0] - dem.x0) / dem.dx, v = (dem.y0 - q[1]) / dem.dy;
  if (u < 0 || v < 0 || u > dem.cols - 1 || v > dem.rows - 1) return null;
  const i = Math.min(dem.cols - 2, Math.floor(u)), j = Math.min(dem.rows - 2, Math.floor(v)), fu = u - i, fv = v - j;
  const at = (a: number, b: number) => { const z = dem.z[b * dem.cols + a]; return (dem.nodata !== undefined && z === dem.nodata) || !Number.isFinite(z) || z < -1000 ? null : z; };
  const c = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
  if (c.some(z => z === null)) return at(Math.round(u), Math.round(v));
  const [a, b, cc, d] = c as number[];
  return a * (1 - fu) * (1 - fv) + b * fu * (1 - fv) + cc * (1 - fu) * fv + d * fu * fv;
}

/** Resample a DEM file onto a site grid (in `crs`) covering `box` – or the whole DEM when no box is given. */
export function demToTerrain(dem: DemGrid, crs: GridCrs, box: Box | null, source: SourceStamp, maxNodes = 4225): TerrainPart {
  let b = box;
  if (!b) {
    const c = dem.crs === 'unknown' ? crs : dem.crs as Crs;
    const corners: XY[] = [[dem.x0, dem.y0], [dem.x0 + (dem.cols - 1) * dem.dx, dem.y0 - (dem.rows - 1) * dem.dy]];
    b = boxOf(corners.map(p => (c === crs ? p : transform(c, crs, p))));
  }
  const g = planGrid(b, maxNodes, Math.max(1, Math.min(dem.dx, dem.dy)));
  return terrainFromHeights(crs, g, g.nodes.map(n => sampleDemAt(dem, crs, n)), source);
}

const toCrs = (from: Crs | 'unknown', to: GridCrs) => (p: XY): XY => (from === 'unknown' || from === to ? p : transform(from, to, p));

/** Map an imported file onto Site command payloads (parcels, context features, terrain). Points stay in `crs`. */
export function importedToPayloads(f: ImportedFile, crs: GridCrs, stamp: SourceStamp, opts: { box?: Box | null; parcelsAsOwn?: boolean } = {}) {
  if (f.crs === 'unknown') throw new Error('Nieznany układ współrzędnych pliku – wybierz go przed importem.');
  const T = toCrs(f.crs, crs);
  const parcels: ParcelPart[] = [], features: FeaturePart[] = [];
  const used = new Set<string>();
  const uid = (id: string) => { let s = id.replace(/[^A-Za-z0-9_.\-/ ]/g, '_').slice(0, 70) || 'f'; let k = 1; const b = s; while (used.has(s)) s = `${b}-${++k}`; used.add(s); return s; };
  for (const x of f.features) {
    const g = x.geometry;
    if (x.kind === 'parcel' && g.type === 'polygon') {
      const id = uid(x.attrs.ID_DZIALKI ?? x.attrs.id_dzialki ?? x.attrs.idDzialki ?? x.name ?? x.id);
      parcels.push({ id, crs, outline: g.coords.map(T), ...(g.holes?.length ? { holes: g.holes.map(h => h.map(T)) } : {}), ...(x.attrs.numerDzialki || x.name ? { number: (x.attrs.numerDzialki ?? x.name)!.slice(0, 40) } : {}), role: opts.parcelsAsOwn === false ? 'neighbour' : 'own', source: stamp, status: 'measured' });
      continue;
    }
    const kind = x.kind === 'parcel' ? 'other' : x.kind;
    const geometry = g.type === 'point' ? { type: 'point' as const, coords: T(g.coords) } : g.type === 'line' ? { type: 'line' as const, coords: g.coords.map(T) } : { type: 'polygon' as const, coords: g.coords.map(T), ...(g.holes?.length ? { holes: g.holes.map(h => h.map(T)) } : {}) };
    features.push({ id: uid(x.id), kind, crs, geometry, ...(x.height_m !== undefined ? { height_m: Math.min(300, x.height_m) } : x.levels ? { height_m: Math.min(300, x.levels * 3 + 1.5) } : {}), ...(x.name ? { name: x.name.slice(0, 200) } : {}), attrs: Object.fromEntries(Object.entries(x.attrs).slice(0, 20).map(([k, v]) => [k.slice(0, 60), String(v).slice(0, 500)])), source: stamp, status: x.height_m !== undefined ? 'measured' : 'assumed' });
  }
  const terrain = f.dem ? demToTerrain({ ...f.dem, crs: f.dem.crs === 'unknown' ? f.crs : f.dem.crs }, crs, opts.box ?? null, stamp) : null;
  return { parcels, features, terrain };
}

export function parcelsToPayload(rs: ParcelRecord[], crs: GridCrs, own = true): ParcelPart[] {
  return rs.map(r => ({ id: r.id.replace(/[^A-Za-z0-9_.\-/ ]/g, '_').slice(0, 80), crs, outline: r.outline.map(toCrs(r.crs, crs)), ...(r.holes?.length ? { holes: r.holes.map(h => h.map(toCrs(r.crs, crs))) } : {}),
    ...(r.number ? { number: r.number } : {}), ...(r.region ? { region: r.region } : {}), ...(r.commune ? { commune: r.commune } : {}), ...(r.county ? { county: r.county } : {}),
    ...(r.voivodeship ? { voivodeship: r.voivodeship } : {}), ...(r.teryt ? { teryt: r.teryt } : {}), role: own ? 'own' as const : 'neighbour' as const, status: 'measured' as const }));
}

export function featuresToPayload(fs: GeoFeature[], crs: GridCrs, stamp: SourceStamp): FeaturePart[] {
  return importedToPayloads({ name: stamp.source, format: 'geojson', crs, features: fs.filter(f => f.kind !== 'parcel'), warnings: [] }, crs, stamp).features;
}

export const stampFor = (s: Pick<SourceInfo, 'connector' | 'name' | 'attribution' | 'licence'>, at: string, policy: SourceStamp['policy'], request?: string): SourceStamp =>
  ({ connector: s.connector, source: s.name, at, policy, ...(s.attribution ? { attribution: s.attribution } : {}), ...(s.licence ? { licence: s.licence.slice(0, 300) } : {}), ...(request ? { request: request.slice(0, 300) } : {}) });

/** Contour segments (PCS mm) every `interval_mm` from a Terrain (marching squares). */
export function contours(t: Terrain, interval_mm = 500): { level: number; a: XY; b: XY }[] {
  const out: { level: number; a: XY; b: XY }[] = [];
  if (t.max_mm - t.min_mm < 1 || interval_mm <= 0) return out;
  const z = (i: number, j: number) => t.z_mm[j * t.cols + i];
  const lo = Math.ceil(t.min_mm / interval_mm) * interval_mm;
  for (let lv = lo; lv <= t.max_mm; lv += interval_mm) {
    for (let j = 0; j < t.rows - 1; j++) for (let i = 0; i < t.cols - 1; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as [number, number][];
      const v = c.map(([a, b]) => z(a, b));
      if (v.some(x => x === null)) continue;
      const pts: XY[] = [];
      for (let k = 0; k < 4; k++) {
        const a = v[k]!, b = v[(k + 1) % 4]!;
        if ((a < lv) !== (b < lv)) {
          const f = (lv - a) / (b - a), pa = terrainNode(t, ...c[k]), pb = terrainNode(t, ...c[(k + 1) % 4]);
          pts.push([pa[0] + (pb[0] - pa[0]) * f, pa[1] + (pb[1] - pa[1]) * f]);
        }
      }
      if (pts.length >= 2) out.push({ level: lv, a: pts[0], b: pts[1] });
      if (pts.length === 4) out.push({ level: lv, a: pts[2], b: pts[3] });
    }
  }
  return out;
}

/** KML document (Google Earth) for the site: parcels, the placed building footprint extruded, context buildings. */
export function kmlDocument(p: SitePart, name: string, footprintPcs: XY[] | null, height_mm: number): KmlExport {
  if (!p.geo) throw new Error('Najpierw osadź budynek na mapie – eksport do Google Earth potrzebuje położenia.');
  const g = p.geo, ll = (crs: GridCrs, q: XY) => { const r = toLonLat(crs, q); return [Math.round(r[0] * 1e8) / 1e8, Math.round(r[1] * 1e8) / 1e8] as XY; };
  const placemarks: KmlExport['placemarks'] = [];
  for (const x of p.parcels) placemarks.push({ name: `Działka ${x.number ?? x.id}`, geometry: { type: 'polygon', coords: x.outline.map(q => ll(x.crs, q)) }, color: x.role === 'own' ? '#f59e0b' : '#9ca3af', description: x.source ? `Źródło: ${x.source.source} (${x.source.at.slice(0, 10)})` : 'obrys' });
  if (footprintPcs && footprintPcs.length >= 3) placemarks.push({ name, geometry: { type: 'polygon', coords: footprintPcs.map(q => ll(g.crs, projectToGrid(frameOf(g), q))) }, extrude_m: Math.round(height_mm) / 1000, color: '#2563eb', description: `±0,00 = ${g.origin.h.toFixed(2)} m n.p.m. (PL-EVRF2007-NH)` });
  for (const f of p.features.filter(f => f.kind === 'building' && f.geometry.type === 'polygon')) placemarks.push({ name: f.name ?? 'Budynek sąsiedni', geometry: { type: 'polygon', coords: (f.geometry.coords as XY[]).map(q => ll(f.crs, q)) }, extrude_m: f.height_m ?? 6, color: '#d6d3d1' });
  const o = ll(g.crs, [g.origin.e, g.origin.n]);
  return { name, placemarks, lookAt: { lon: o[0], lat: o[1], range_m: 120, tilt_deg: 55 } };
}

export const isPlanCrs = (c: string): c is GridCrs => isGridCrs(c);
