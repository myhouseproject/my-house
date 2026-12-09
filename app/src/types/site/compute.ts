// Site context outputs – pure and deterministic (no network: Live layers are published as references that viewers
// resolve through the external sources service at display time).
//   site        SitePlacement@1.1.0 – geo-reference, parcels, setbacks (+ offset lines), zoning, placed footprint, facades
//   terrain     Terrain@1.0.0       – imported height grid in PCS, or a flat 'assumed' ground around the plot
//   background  MapBackground@1.0.0 – background layers (live source refs, imported images) with attribution
//   features    SiteFeatures@1.0.0  – neighbour buildings (with heights), roads, trees, utilities in PCS
//   scene       Scene3D@1.2.0       – parcels, neighbour volumes and trees for the building model 3D
import { shapeTerrain, type Earthworks, type PadShape } from './pads';
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import {
  convergenceDeg, gridToProject, pointInPolygon, polygonArea, distToSegment, toLonLat, transform, trueNorthOnPlanDeg,
  type GridCrs, type SiteFrame, type XY,
} from '../../contracts/geo';
import type { GeoReference, MapBackground, SiteFeatures, SitePlacement, Terrain } from '../../contracts/site';
import { terrainHeightAt } from '../../contracts/site';
import { buildArrangement } from '../../kernel/arrangement';
import { simplifyLoop } from '../../kernel/geom';
import { SITE, SitePartSchema, plotLabel, type FeaturePart, type GeoPart, type LevelInput, type SitePart, type TerrainPart } from './model';
import { followPlanNorth, footprintCentre, planNorthOf } from './north';

export const sitePart = (parts: Readonly<Parts>): SitePart => SitePartSchema.parse(readPart<SitePart>(parts, SITE) ?? {});
const r1 = (v: number) => Math.round(v * 10) / 10 + 0;
const rxy = (p: XY): XY => [r1(p[0]), r1(p[1])];

export const frameOf = (g: GeoPart): SiteFrame => ({ crs: g.crs, origin: g.origin, rotationDeg: g.rotationDeg });
/** A point in `crs` → PCS mm through the placement. */
export const toPcs = (g: GeoPart, crs: GridCrs, p: XY): XY => gridToProject(frameOf(g), crs === g.crs ? p : transform(crs, g.crs, p));

export function geoReference(g: GeoPart): GeoReference {
  const ll = toLonLat(g.crs, [g.origin.e, g.origin.n]);
  return {
    crs: g.crs, heightDatum: 'PL-EVRF2007-NH', origin: { ...g.origin }, rotationDeg: g.rotationDeg,
    lonLat: [Math.round(ll[0] * 1e8) / 1e8, Math.round(ll[1] * 1e8) / 1e8],
    convergenceDeg: Math.round(convergenceDeg(g.crs, ll) * 1e6) / 1e6, trueNorthDeg: (Math.round(trueNorthOnPlanDeg(frameOf(g)) * 1e6) / 1e6) % 360,
    ...(g.source ? { source: g.source } : {}),
  };
}

// ---------- footprint from the connected plan ----------
function hull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: XY[] = [], up: XY[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}
/** Outer contour of the union of the outer walls (exact, so an L- or U-shaped house keeps its notches): the largest
 *  outside boundary of their planar arrangement, counter-clockwise, collinear points removed. null when the walls do
 *  not enclose a space as one connected outline (then the caller falls back to the convex hull). */
export function wallOutline(walls: XY[][]): XY[] | null {
  const polys = walls.filter(w => w.length >= 3).map((w, i) => ({ id: `w${i}`, pts: w.map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)] as [number, number]) }));
  if (!polys.length) return null;
  const arr = buildArrangement(polys, []);
  // the walls must enclose something (a bounded face that is not wall material), else a C of walls would shrink the
  // footprint to the walls themselves
  if (!arr.faces.some(f => !f.solid)) return null;
  const outs = arr.unbounded.filter(c => Math.abs(c.area2) / 200 > 1e6);   // > 1 m²
  if (outs.length !== 1) return null;
  const ring = simplifyLoop([...outs[0].pts].reverse()).map(([x, y]) => [x / 10, y / 10] as XY);
  return ring.length >= 3 ? ring : null;
}
/** Building footprint (outer contour of the outer walls of all connected levels; convex hull when they do not close)
 *  and height. */
export function buildingOf(levels: LevelInput[]): { outline: XY[]; height_mm: number; walls: XY[][] } | null {
  const walls = levels.flatMap(l => [...l.walls.filter(w => w.kind !== 'partition').map(w => w.footprint), ...(l.frozen ?? []).map(f => f.footprint)]) as XY[][];
  const pts = walls.flat();
  if (pts.length < 3) return null;
  const outline = wallOutline(walls) ?? hull(pts);
  if (outline.length < 3 || Math.abs(polygonArea(outline)) < 1) return null;
  const height_mm = Math.max(3000, ...levels.flatMap(l => [...l.walls.map(w => (l.level.elevation_mm ?? 0) + w.z_top_mm), ...(l.frozen ?? []).map(f => (l.level.elevation_mm ?? 0) + f.z_top_mm)]));
  return { outline: outline.map(rxy), height_mm, walls };
}

// ---------- setbacks ----------
/** Inward offset of a simple polygon; `dist(i)` = offset of edge i (outline[i] → outline[i+1]). Miter joins. */
export function offsetPolygon(poly: XY[], dist: (i: number) => number): XY[] {
  const n = poly.length, ccw = polygonArea(poly) > 0;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const nx = (ccw ? -dy : dy) / L, ny = (ccw ? dx : -dx) / L, d = dist(i);   // inward normal
    return { p: [a[0] + nx * d, a[1] + ny * d] as XY, v: [dx, dy] as XY };
  });
  return lines.map((l, i) => {
    const m = lines[(i + n - 1) % n];
    const den = m.v[0] * l.v[1] - m.v[1] * l.v[0];
    if (Math.abs(den) < 1e-9) return l.p;
    const t = ((l.p[0] - m.p[0]) * l.v[1] - (l.p[1] - m.p[1]) * l.v[0]) / den;
    return rxy([m.p[0] + m.v[0] * t, m.p[1] + m.v[1] * t]);
  });
}

// ---------- outputs ----------
export const ownParcelsPcs = (p: SitePart) => (p.geo ? p.parcels.map(x => ({ x, outline: x.outline.map(q => rxy(toPcs(p.geo!, x.crs, q))) })) : []);

/** Outside walls of the connected plan (exterior walls and frozen walls, PCS mm) with an openings flag – SitePlacement 1.1
 *  `facades`. An opening belongs to its host wall (Geometry.Level `host` urn), else to the wall whose footprint holds its
 *  centre – never to a direction guessed from the opening's own outline. `openings: null` = the plan gives no openings
 *  list (unknown); a flag per wall, so moving a window along its wall does not change the payload. */
export function facadesOf(levels: LevelInput[]): { urn?: string; footprint: XY[]; openings: boolean | null }[] {
  const out: { urn?: string; footprint: XY[]; openings: boolean | null }[] = [];
  for (const l of levels) {
    const known = Array.isArray(l.openings);
    const ops = (l.openings ?? []).filter(o => o.type !== 'passage' && Array.isArray(o.footprint) && o.footprint.length >= 2);
    const walls = [...l.walls.filter(w => w.kind !== 'partition').map(w => ({ urn: w.urn as string | undefined, footprint: w.footprint as XY[] })), ...(l.frozen ?? []).map(f => ({ urn: undefined, footprint: f.footprint as XY[] }))];
    const centre = (pts: XY[]): XY => [pts.reduce((t, q) => t + q[0], 0) / pts.length, pts.reduce((t, q) => t + q[1], 0) / pts.length];
    const hosted = new Set<number>();
    ops.forEach(o => {
      let k = o.host ? walls.findIndex(w => w.urn === o.host) : -1;
      if (k < 0) { const c = centre(o.footprint as XY[]); k = walls.findIndex(w => w.footprint.length >= 3 && (pointInPolygon(c, w.footprint) || w.footprint.some((q, i) => distToSegment(c, q, w.footprint[(i + 1) % w.footprint.length]) <= 50))); }
      if (k >= 0) hosted.add(k);
    });
    walls.forEach((w, k) => { if (w.footprint.length >= 3) out.push({ ...(w.urn ? { urn: w.urn } : {}), footprint: w.footprint.map(rxy), openings: known ? hosted.has(k) : null }); });
  }
  return out;
}

export function sitePlacement(p: SitePart, ws: string, comp: string, levels: LevelInput[]): SitePlacement {
  const b = buildingOf(levels);
  const facades = b ? facadesOf(levels) : [];
  const parcels = ownParcelsPcs(p);
  return {
    ...(p.geo ? { geo: geoReference(p.geo) } : {}),
    parcels: parcels.map(({ x, outline }) => ({
      id: x.id, urn: `${ws}/${comp}#parcel-${x.id}`, outline,
      ...(x.holes?.length && p.geo ? { holes: x.holes.map(h => h.map(q => rxy(toPcs(p.geo!, x.crs, q)))) } : {}),
      area_m2: Math.round(Math.abs(polygonArea(outline)) / 1e4) / 100, role: x.role,
      ...(x.number ? { number: x.number } : {}), ...(x.region ? { region: x.region } : {}), ...(x.commune ? { commune: x.commune } : {}),
      ...(x.county ? { county: x.county } : {}), ...(x.voivodeship ? { voivodeship: x.voivodeship } : {}),
      ...(x.source ? { source: x.source } : {}), status: x.status,
    })),
    setbacks: p.setbacks.filter(s => s.kind !== 'allowance').map(s => {
      const par = parcels.find(q => q.x.id === s.parcel);
      const line = par ? [offsetPolygon(par.outline, i => (!s.edges || s.edges.includes(i) ? s.distance_mm : 0))] : undefined;
      return { id: s.id, parcel: s.parcel, distance_mm: s.distance_mm, ...(s.edges ? { edges: [...s.edges] } : {}), ...(s.label ? { label: s.label } : {}), ...(line && line[0].length >= 3 ? { line } : {}) };
    }),
    zoning: p.zoning.map(z => ({ id: z.id, title: z.title, text: z.text, attrs: { ...z.attrs }, ...(z.source ? { source: z.source } : {}) })),
    ...(b ? { footprint: b.outline } : {}),
    ...(facades.length ? { facades } : {}),
    ...(p.parcels.length ? { status: p.parcels.some(x => x.status === 'to_verify') ? 'to_verify' as const : p.parcels.some(x => x.status === 'assumed') ? 'assumed' as const : 'measured' as const } : { status: 'assumed' as const }),
  };
}

function flatTerrain(p: SitePart, levels: LevelInput[]): Terrain {
  const pts: XY[] = [...ownParcelsPcs(p).flatMap(x => x.outline), ...(buildingOf(levels)?.outline ?? [])];
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const [x0, y0, x1, y1] = pts.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 20000, 20000];
  const pad = 20000, size = Math.max(x1 - x0, y1 - y0) + 2 * pad;
  return { origin: [r1(x0 - pad), r1(y0 - pad)], colDir: [1, 0], rowDir: [0, 1], step_mm: r1(size), cols: 2, rows: 2, z_mm: [0, 0, 0, 0], min_mm: 0, max_mm: 0, datum: 'PL-EVRF2007-NH', kind: 'dtm', status: 'assumed' };
}

export function terrainOut(p: SitePart, levels: LevelInput[]): Terrain {
  return shapedTerrain(p, levels).terrain;
}
/** Land decision 3: the pads in project coordinates – the building's footprint or a garden feature's outline. */
export function padShapes(p: SitePart, levels: LevelInput[]): PadShape[] {
  if (!p.geo || !p.pads?.length) return [];
  const house = buildingOf(levels);
  return p.pads.flatMap(d => {
    let ring: XY[] | undefined;
    if (d.on === 'building') ring = house?.outline;
    else { const f = p.features.find(x => x.id === d.on.slice(8)); const g = f && geomPcs(p.geo!, f); ring = g && g.type === 'polygon' ? g.coords as XY[] : undefined; }
    return ring && ring.length >= 3 ? [{ id: d.id, ring, margin_mm: d.margin_mm, z_mm: d.z_mm, slope: d.slope }] : [];
  });
}
/** The terrain in force (pads applied; flat without fetched heights) and the cut / fill of the pads. */
export function shapedTerrain(p: SitePart, levels: LevelInput[]): { terrain: Terrain; earthworks: Earthworks } {
  const t = p.terrain;
  if (!p.geo || !t) return { terrain: flatTerrain(p, levels), earthworks: { cut_m3: 0, fill_m3: 0 } };
  return shapeTerrain(terrainToPcs(p.geo, t), padShapes(p, levels));
}
export function terrainToPcs(g: GeoPart, t: TerrainPart): Terrain {
  const o = toPcs(g, t.crs, t.origin), e = toPcs(g, t.crs, [t.origin[0] + t.step_m, t.origin[1]]), s = toPcs(g, t.crs, [t.origin[0], t.origin[1] - t.step_m]);
  const len = (v: XY) => Math.hypot(v[0], v[1]) || 1;
  const cd: XY = [e[0] - o[0], e[1] - o[1]], rd: XY = [s[0] - o[0], s[1] - o[1]];
  const z = t.h.map(h => (h === null ? null : Math.round((h - g.origin.h) * 10000) / 10));
  const valid = z.filter((v): v is number => v !== null);
  const q = (v: number) => Math.round(v * 1e9) / 1e9 + 0;
  return {
    origin: rxy(o), colDir: [q(cd[0] / len(cd)), q(cd[1] / len(cd))], rowDir: [q(rd[0] / len(rd)), q(rd[1] / len(rd))], step_mm: r1(len(cd)),
    cols: t.cols, rows: t.rows, z_mm: z, min_mm: valid.length ? Math.min(...valid) : 0, max_mm: valid.length ? Math.max(...valid) : 0,
    datum: 'PL-EVRF2007-NH', kind: t.kind, ...(t.source ? { source: t.source } : {}), status: t.status,
  };
}

export function background(p: SitePart): MapBackground {
  return {
    layers: p.layers.map(l => ({
      id: l.id, title: l.title, kind: l.kind, connector: l.connector, policy: l.policy, visible: l.visible, opacity: l.opacity, attribution: l.attribution,
      ...(l.sourceId ? { sourceId: l.sourceId } : {}), ...(l.licence ? { licence: l.licence } : {}),
      ...(l.image && p.geo ? { image: { blob: l.image.blob, corners: l.image.corners.map(c => rxy(toPcs(p.geo!, l.image!.crs, c))) as [XY, XY, XY] } } : {}),
    })),
    ...(p.geo ? { geo: geoReference(p.geo) } : {}),
  };
}

export const geomPcs = (g: GeoPart, f: FeaturePart) => {
  const t = (q: XY) => rxy(toPcs(g, f.crs, q));
  const G = f.geometry;
  return G.type === 'point' ? { type: 'point' as const, coords: t(G.coords) }
    : G.type === 'line' ? { type: 'line' as const, coords: G.coords.map(t) }
      : { type: 'polygon' as const, coords: G.coords.map(t), ...(G.holes ? { holes: G.holes.map(h => h.map(t)) } : {}) };
};
const centroid = (pts: XY[]): XY => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

export function featuresOut(p: SitePart, ws: string, comp: string): SiteFeatures {
  if (!p.geo) return { features: [], status: 'assumed' };
  const terrain = p.terrain ? terrainToPcs(p.geo, p.terrain) : null;
  return {
    features: p.features.map(f => {
      const geometry = geomPcs(p.geo!, f);
      const at = geometry.type === 'point' ? geometry.coords : centroid(geometry.coords);
      const base = f.base_m !== undefined ? Math.round((f.base_m - p.geo!.origin.h) * 1000) : terrain ? terrainHeightAt(terrain, at) : null;
      const height = f.height_m ?? (f.kind === 'building' ? 6 : f.kind === 'tree' ? 8 : undefined);
      return {
        id: f.id, urn: `${ws}/${comp}#${f.id}`, kind: f.kind, geometry, attrs: { ...f.attrs },
        ...(base !== null && base !== undefined ? { base_mm: r1(base) } : {}), ...(height !== undefined ? { height_mm: Math.round(height * 1000) } : {}),
        ...(f.name ? { name: f.name } : {}), ...(f.source ? { source: f.source } : {}),
        status: f.height_m === undefined && (f.kind === 'building' || f.kind === 'tree') ? 'assumed' as const : f.status,
      };
    }),
  };
}

export function sceneOut(p: SitePart, ws: string, comp: string, levels: LevelInput[]) {
  const nodes: Record<string, unknown>[] = [{ id: 'site', name: 'Otoczenie działki', layer: 'site' }];
  const m = (v: number) => Math.round(v) / 1000;
  const terrain = terrainOut(p, levels);
  const zAt = (q: XY) => terrainHeightAt(terrain, q) ?? 0;
  for (const { x, outline } of ownParcelsPcs(p)) {
    const z = zAt(centroid(outline));
    nodes.push({ id: `parcel-${x.id}`, parent: 'site', name: x.number ? `Plot ${x.number}` : plotLabel(x), layer: 'site', kind: 'other', material: x.role === 'own' ? 'site-parcel' : 'site-parcel-neighbour', pick: `${ws}/${comp}#parcel-${x.id}`, status: x.status, geometry: { kind: 'polygon', outline: outline.map(q => [m(q[0]), m(q[1])]), z: m(z + 20) } });
  }
  for (const f of featuresOut(p, ws, comp).features) {
    const base = m(f.base_mm ?? 0), h = m(f.height_mm ?? 0);
    if (f.kind === 'building' && f.geometry.type === 'polygon' && h > 0)
      nodes.push({ id: f.id, parent: 'site', name: f.name ?? 'Budynek sąsiedni', layer: 'site', kind: 'other', material: 'site-building', pick: f.urn, ...(f.status ? { status: f.status } : {}), geometry: { kind: 'extrusion', outline: f.geometry.coords.map(q => [m(q[0]), m(q[1])]), z0: base, z1: Math.round((base + h) * 1000) / 1000 } });
    else if (f.kind === 'tree' && f.geometry.type === 'point') {
      const [cx, cy] = f.geometry.coords, r = Math.max(1500, (f.height_mm ?? 8000) * 0.3);
      const oct = Array.from({ length: 8 }, (_, i) => [m(cx + r * Math.cos((i * Math.PI) / 4)), m(cy + r * Math.sin((i * Math.PI) / 4))]);
      nodes.push({ id: f.id, parent: 'site', name: f.name ?? 'Drzewo', layer: 'site', kind: 'other', material: 'site-tree', pick: f.urn, status: f.status ?? 'assumed', geometry: { kind: 'extrusion', outline: oct, z0: Math.round((base + h * 0.3) * 1000) / 1000, z1: Math.round((base + h) * 1000) / 1000 } });
    }
  }
  return {
    units: 'm' as const, nodes,
    materials: [
      { id: 'site-parcel', color: '#d97706', opacity: 0.25 }, { id: 'site-parcel-neighbour', color: '#9ca3af', opacity: 0.15 },
      { id: 'site-building', color: '#e5e1d8', roughness: 0.9 }, { id: 'site-tree', color: '#4d7c3a', roughness: 1 },
    ],
    status: 'assumed' as const,
  };
}

export const levelsOf = (inputs: Record<string, { payload: unknown }[]>) => (inputs.plan ?? []).map(x => x.payload as LevelInput).filter(x => x && Array.isArray(x.walls));

/** The site with the placement in force (./north followPlanNorth): with a floor plan connected the plan's north arrow is
 *  the one project north and the building is turned to it about its footprint centre. Every output reads this. */
export function siteInForce(p: SitePart, levels: LevelInput[]): SitePart {
  if (!p.geo) return p;
  const b = buildingOf(levels);
  const geo = followPlanNorth(p.geo, planNorthOf(levels), b ? footprintCentre(b.outline) : [0, 0]);
  return geo === p.geo ? p : { ...p, geo };
}
const siteOf = (parts: Readonly<Parts>, inputs: Record<string, { payload: unknown }[]>) => siteInForce(sitePart(parts), levelsOf(inputs));

export const outputs: Record<string, OutputDef> = {
  site: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (ctx, parts, inputs) => sitePlacement(siteOf(parts, inputs), ctx.workspace, ctx.componentId, levelsOf(inputs)) },
  terrain: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (_ctx, parts, inputs) => terrainOut(siteOf(parts, inputs), levelsOf(inputs)) },
  // background and features are in plan coordinates too, so they follow the plan north as well
  background: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (_ctx, parts, inputs) => background(siteOf(parts, inputs)) },
  features: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (ctx, parts, inputs) => featuresOut(siteOf(parts, inputs), ctx.workspace, ctx.componentId) },
  scene: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (ctx, parts, inputs) => sceneOut(siteOf(parts, inputs), ctx.workspace, ctx.componentId, levelsOf(inputs)) },
};

/** Live distances from the footprint to each boundary edge of the containing own parcel (mm), for the editor. */
export function boundaryDistances(p: SitePart, levels: LevelInput[]): { parcel: string; edge: number; distance_mm: number }[] {
  const b = buildingOf(levels);
  if (!b) return [];
  const out: { parcel: string; edge: number; distance_mm: number }[] = [];
  const own = ownParcelsPcs(p).filter(q => q.x.role === 'own');
  const containing = own.filter(q => b.outline.some(pt => pointInPolygon(pt, q.outline)));
  for (const { x, outline } of containing.length ? containing : own) {
    outline.forEach((a, i) => {
      const c = outline[(i + 1) % outline.length];
      out.push({ parcel: x.id, edge: i, distance_mm: Math.round(Math.min(...b.outline.map(q => distToSegment(q, a, c)))) });
    });
  }
  return out;
}
