// Site context in the building model 3D (G-06 consumer side, R2): the optional inputs `site` (SitePlacement),
// `terrain` (Terrain), `context` (Scene3D of the Site component: parcels, neighbour volumes, trees) and `background`
// (MapBackground – a `tiles3d` layer mounts Google Photorealistic 3D Tiles lazily) are turned into what the viewer
// draws. Pure TS (no three): unit-tested, and the viewer builds meshes from the arrays.
//
// Placement of the house on the plot: the Site component publishes everything in PROJECT coordinates (PCS mm, z rel.
// ±0.00) – the same frame the floor plans and this model use – so the house sits on the plot with an identity
// transform. The geo-reference (origin E/N/H, rotation, true north) only matters for the 3D tiles anchor and the
// north arrow; it is passed through. Terrain cells under the building footprint are dropped so the ground does not
// poke through the ground floor slab.
import { terrainMesh, type GeoReference, type MapLayer, type Terrain } from '../../../contracts/site';
import type { ResolvedInputs } from '../../../sdk';

export type P2 = [number, number];
export interface TerrainGeometry {
  positions: Float32Array;   // project METRES, xyz (z up)
  indices: Uint32Array;
  min: number; max: number;  // metres rel. ±0.00
  kind: 'dtm' | 'dsm';
}
export interface TilesBackdrop {
  layerId: string; sourceId: string; title: string; attribution: string;
  anchor: { lon: number; lat: number; height_m: number }; trueNorthDeg: number;
}
export interface SiteContext {
  terrain: TerrainGeometry | null;
  /** Context Scene3D (site layer) with ids/materials prefixed so they never collide with the building's. */
  scene: { units: 'm'; nodes: Record<string, unknown>[]; materials: Record<string, unknown>[]; status: string } | null;
  parcels: { id: string; outline: P2[]; own: boolean }[];   // project metres
  geo: GeoReference | null;
  tiles: TilesBackdrop | null;
  /** Placement transform of the house on the plot (column-major 4×4, project metres) – identity by contract. */
  placement: number[];
  attributions: string[];
  neighbours: number;
}

/** Quasi-geoid undulation used for the 3D tiles anchor (EVRF2007 normal heights → ellipsoidal), metres (PL ≈ 29–36). */
export const DEFAULT_UNDULATION_M = 33;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const first = <T>(inputs: ResolvedInputs, port: string): T | null => {
  const e = (inputs as Record<string, { payload: unknown }[] | undefined>)[port];
  const p = Array.isArray(e) ? e.find(x => x && x.payload)?.payload : undefined;
  return (p as T) ?? null;
};
const isPt = (v: unknown): v is P2 => Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
const inside = (p: P2, poly: P2[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** Terrain mesh in project metres; triangles whose centroid lies inside any `holes` outline (mm) are left out. */
export function terrainGeometry(t: Terrain, holes: P2[][] = []): TerrainGeometry | null {
  if (!t || !Array.isArray(t.z_mm) || t.z_mm.length !== t.cols * t.rows) return null;
  const m = terrainMesh(t);
  const positions = new Float32Array(m.positions.length);
  for (let k = 0; k < m.positions.length; k++) positions[k] = m.positions[k] / 1000;
  const keep: number[] = [];
  const xy = (k: number): P2 => [m.positions[k * 3], m.positions[k * 3 + 1]];
  for (let k = 0; k < m.indices.length; k += 3) {
    const a = xy(m.indices[k]), b = xy(m.indices[k + 1]), c = xy(m.indices[k + 2]);
    const g: P2 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    if (holes.some(h => h.length >= 3 && inside(g, h))) continue;
    keep.push(m.indices[k], m.indices[k + 1], m.indices[k + 2]);
  }
  if (!keep.length) return null;
  return { positions, indices: Uint32Array.from(keep), min: t.min_mm / 1000, max: t.max_mm / 1000, kind: t.kind ?? 'dtm' };
}

/** The 3D tiles backdrop of a MapBackground (first visible `tiles3d` layer with a source), anchored at the PCS origin. */
export function tilesBackdrop(layers: MapLayer[] | undefined, geo: GeoReference | null | undefined, undulation_m = DEFAULT_UNDULATION_M): TilesBackdrop | null {
  if (!geo) return null;
  const l = (layers ?? []).find(x => x.kind === 'tiles3d' && x.visible !== false && !!x.sourceId);
  if (!l) return null;
  return {
    layerId: l.id, sourceId: l.sourceId!, title: l.title, attribution: l.attribution ?? '',
    anchor: { lon: geo.lonLat[0], lat: geo.lonLat[1], height_m: geo.origin.h + undulation_m }, trueNorthDeg: geo.trueNorthDeg,
  };
}

/** Prefix the Site component's Scene3D so it can be merged with the building scene; nodes go to the 'site' layer. */
export function contextScene(raw: unknown, n = 0): SiteContext['scene'] {
  const s = raw as { nodes?: unknown; materials?: unknown; status?: unknown } | null;
  if (!s || !Array.isArray(s.nodes)) return null;
  // several Land items publish a context scene (Plot, Surroundings, Garden): the second and later keep their ids apart
  const pre = (id: unknown) => (n ? `site${n}:${String(id)}` : `site:${String(id)}`);
  // group nodes (no geometry) are dropped – the viewer draws a flat list, the site layer is the grouping
  const nodes = (s.nodes as Record<string, unknown>[]).filter(n => n && typeof n.id === 'string' && n.geometry).map(({ parent: _p, ...n }) => ({
    ...n, id: pre(n.id),
    ...(typeof n.material === 'string' ? { material: pre(n.material) } : {}), layer: 'site',
    // the Site's own element kind / owner are kept; never routed (category 'site' is read-only in this editor)
  }));
  const materials = (Array.isArray(s.materials) ? s.materials as Record<string, unknown>[] : []).filter(m => m && typeof m.id === 'string').map(m => ({ ...m, id: pre(m.id) }));
  return nodes.length ? { units: 'm', nodes, materials, status: typeof s.status === 'string' ? s.status : 'assumed' } : null;
}

/** The context scenes of the Land items as one (materials of the same look are kept once). */
export function mergeScenes(list: SiteContext['scene'][]): SiteContext['scene'] {
  const xs = list.filter((x): x is NonNullable<SiteContext['scene']> => !!x);
  if (xs.length <= 1) return xs[0] ?? null;
  const mats = new Map<string, Record<string, unknown>>();
  for (const x of xs) for (const m of x.materials as Record<string, unknown>[]) { const k = String(m.id).replace(/^site\d*:/, 'site:'); if (!mats.has(k)) mats.set(k, { ...m, id: k }); }
  const fix = (n: Record<string, unknown>) => (typeof n.material === 'string' ? { ...n, material: n.material.replace(/^site\d*:/, 'site:') } : n);
  return { ...xs[0], nodes: xs.flatMap(x => (x.nodes as Record<string, unknown>[]).map(fix)) as never, materials: [...mats.values()] as never };
}

/** Merge the context scene into the building scene (building first; no-op without context). */
export function withContext<T>(building: T, ctx: SiteContext['scene']): T {
  if (!ctx) return building;
  const b = building as unknown as { nodes?: unknown[]; materials?: unknown[] } | null;
  if (!b || !Array.isArray(b.nodes)) return building;
  return { ...b, nodes: [...b.nodes, ...ctx.nodes], materials: [...(b.materials ?? []), ...ctx.materials] } as unknown as T;
}

/** Everything the 3D editor draws from the optional site inputs. `footprints` (mm) cut the terrain under the house. */
export function siteContextFromInputs(inputs: ResolvedInputs, footprints: P2[][] = [], undulation_m = DEFAULT_UNDULATION_M): SiteContext {
  const site = first<{ geo?: GeoReference; parcels?: { id: string; outline: P2[]; role?: string; source?: { attribution?: string } }[] }>(inputs, 'site');
  const terrain = first<Terrain>(inputs, 'terrain');
  const bg = first<{ layers?: MapLayer[]; geo?: GeoReference }>(inputs, 'background');
  const scene = mergeScenes((inputs.context ?? []).map((x, i) => contextScene(x.payload, i)));
  const geo = site?.geo ?? bg?.geo ?? null;
  const parcels = (site?.parcels ?? []).filter(p => Array.isArray(p.outline) && p.outline.length >= 3 && p.outline.every(isPt))
    .map(p => ({ id: p.id, outline: p.outline.map(q => [q[0] / 1000, q[1] / 1000] as P2), own: (p.role ?? 'own') === 'own' }));
  const tiles = tilesBackdrop(bg?.layers, geo, undulation_m);
  const attributions = [...new Set([
    ...(site?.parcels ?? []).map(p => p.source?.attribution ?? ''),
    (terrain as { source?: { attribution?: string } } | null)?.source?.attribution ?? '',
    ...(tiles ? [] : (bg?.layers ?? []).filter(l => l.kind === 'tiles3d' && l.visible !== false).map(l => l.attribution ?? '')),
  ].filter(Boolean))];
  return {
    terrain: terrain ? terrainGeometry(terrain, footprints) : null,
    scene, parcels, geo, tiles, placement: IDENTITY, attributions,
    neighbours: (scene?.nodes ?? []).filter(n => (n.material as string | undefined) === 'site:site-building').length,
  };
}

export const hasSiteContext = (c: SiteContext) => !!(c.terrain || c.scene || c.parcels.length || c.tiles);
