// Finishes and furniture in the building model scene (E19-F03-S02, E30-F01-S01, R2 furniture):
//   FinishLayout@1 (cladding, per surface and option) → one `polygon` node per surface band, placed with the
//   SurfaceSet frame3d through a column-major transform; the clipped tile pieces travel inside the node
//   (`geometry.pieces`, surface-frame metres, seed and rotation) so the viewer builds ONE mesh per band – never one
//   mesh per tile – with per-piece UVs and seeded variation. Paint/plaster bands are plain polygons with a material.
//   PlacementSet@1 (furnishing) → one node per placement: a box placeholder (product size and colour) with an
//   optional product GLB (`model`, blob path) the viewer swaps in.
//   ProductRef@1 inputs give sizes, colours and texture/image/model assets (blob paths; resolved by the viewer).
// All node fields beyond Scene3D@1.2 are additive (Scene3D@1.3 proposal – docs/dev/INTERFACE_REQUESTS.md R2 – E).
import type { FinishLayout, SurfaceFinish } from '../../contracts/r2';
import { parseUrn } from '../../sdk';
import type { P2, P3, SceneMaterial, SceneNode, Surface } from './model';

/** Loose product (ProductRef@1 `product` plus the additive fields requested from B: color, finish, size_mm). */
export interface ProductInfo {
  urn: string; sku?: string; name: string; nominal?: string;
  actual_mm?: { w: number; h: number }; thickness_mm?: number;
  assets: { kind: string; blob: string }[];
  color?: string; finish?: string; size_mm?: { w: number; d: number; h: number };
}

/** Scene material with the R2 additive fields (textures, tile size, joints, variation). Lengths in metres. */
export interface FinishMaterial extends SceneMaterial {
  metalness?: number;
  kind?: 'tile' | 'board' | 'paint' | 'plaster' | 'panel' | 'joint' | 'product';
  map?: string;                         // blob path of the colour texture (sRGB)
  tile?: [number, number];              // one texture repeat = one tile (w, h)
  joint?: { width: number; color: string };
  variation?: number;                   // 0..1 per-tile brightness variation (seeded)
  product?: string;                     // product URN shown in the inspector
  productName?: string;                 // product name (inspector, render captions)
  pattern?: { kind: 'grid' | 'brick'; offset: number; rotationDeg: number; origin: P2 };   // procedural joints when no pieces
}

export interface FinishPiece { o: P2[]; s: number; r: number }
export interface OptionGroup { group: string; label: string; options: { id: string; name: string; active: boolean }[] }

const r6 = (v: number) => { const r = Math.round(v * 1e6) / 1e6; return Object.is(r, -0) ? 0 : r; };
const m = (mm: number) => r6(mm / 1000);
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// ───────────── products ─────────────
export function productIndex(raw: unknown[]): Map<string, ProductInfo> {
  const idx = new Map<string, ProductInfo>();
  for (const x of raw) {
    const list = Array.isArray((x as { products?: unknown })?.products) ? (x as { products: unknown[] }).products.map(p => ({ product: p })) : [x];
    for (const y of list) {
      const p = (y as { product?: Record<string, unknown> })?.product;
      if (!p || typeof p.urn !== 'string' || typeof p.name !== 'string') continue;
      const size = p.size_mm as Record<string, unknown> | undefined, act = p.actual_mm as Record<string, unknown> | undefined;
      const info: ProductInfo = {
        urn: p.urn, name: p.name, ...(typeof p.sku === 'string' ? { sku: p.sku } : {}), ...(typeof p.nominal === 'string' ? { nominal: p.nominal } : {}),
        ...(act && num(act.w) && num(act.h) ? { actual_mm: { w: num(act.w)!, h: num(act.h)! } } : {}),
        ...(num(p.thickness_mm) ? { thickness_mm: num(p.thickness_mm) } : {}),
        assets: Array.isArray(p.assets) ? (p.assets as { kind?: unknown; blob?: unknown }[]).filter(a => typeof a?.kind === 'string' && typeof a?.blob === 'string').map(a => ({ kind: a.kind as string, blob: a.blob as string })) : [],
        ...(typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? { color: p.color } : {}),
        ...(typeof p.finish === 'string' ? { finish: p.finish } : {}),
        ...(size && num(size.w) && num(size.d) && num(size.h) ? { size_mm: { w: num(size.w)!, d: num(size.d)!, h: num(size.h)! } } : {}),
      };
      for (const k of [info.urn, info.sku, parseUrn(info.urn).element]) if (k && !idx.has(k)) idx.set(k, info);
    }
  }
  return idx;
}

/** '60×120' / '60x120' (cm) → mm. */
export function nominalSize(n: string | undefined): { w: number; h: number } | null {
  const mt = n?.match(/(\d+(?:[.,]\d+)?)\s*[×x*]\s*(\d+(?:[.,]\d+)?)/);
  if (!mt) return null;
  const a = parseFloat(mt[1].replace(',', '.')), b = parseFloat(mt[2].replace(',', '.'));
  const f = Math.max(a, b) > 300 ? 1 : 10;            // values above 300 are already mm
  return { w: a * f, h: b * f };
}
/** Tile size from the product, else from the product id ('tile-600x300'), else from the pieces. */
export function tileSize(p: ProductInfo | undefined, productId: string): { w: number; h: number } | null {
  if (p?.actual_mm) return p.actual_mm;
  return nominalSize(p?.nominal) ?? nominalSize(productId.replace(/^\D+/, ''));
}

const ROUGH: Record<string, number> = { polished: 0.08, gloss: 0.14, glossy: 0.14, satin: 0.4, lappato: 0.3, semi: 0.4, matt: 0.72, matte: 0.72, structured: 0.85, natural: 0.8 };
const KIND_COLOR: Record<string, string> = { tiles: '#d9d4cb', boards: '#b48a5e', paint: '#f1eee8', plaster: '#e7e0d4', panel: '#d8d2c6' };
const asset = (p: ProductInfo | undefined, ...kinds: string[]) => kinds.map(k => p?.assets.find(a => a.kind === k)?.blob).find(Boolean);

// ───────────── geometry helpers (surface frame, mm) ─────────────
const area = (p: P2[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const centroid = (p: P2[]): P2 => { const n = p.length || 1; return [p.reduce((a, q) => a + q[0], 0) / n, p.reduce((a, q) => a + q[1], 0) / n]; };
/** Sutherland–Hodgman clip of a polygon to lo ≤ v ≤ hi (axis 1 = v, 0 = u). */
export function clipStrip(poly: P2[], axis: 0 | 1, lo: number, hi: number): P2[] {
  const clip = (pts: P2[], keep: (p: P2) => boolean, cut: (a: P2, b: P2) => P2) => {
    const out: P2[] = [];
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], ka = keep(a), kb = keep(b); if (ka) out.push(a); if (ka !== kb) out.push(cut(a, b)); });
    return out;
  };
  const at = (lim: number) => (a: P2, b: P2): P2 => { const t = (lim - a[axis]) / (b[axis] - a[axis]); return axis === 1 ? [a[0] + (b[0] - a[0]) * t, lim] : [lim, a[1] + (b[1] - a[1]) * t]; };
  let out = clip(poly, p => p[axis] >= lo - 1e-9, at(lo));
  if (out.length) out = clip(out, p => p[axis] <= hi + 1e-9, at(hi));
  return out.length >= 3 && Math.abs(area(out)) > 1 ? out : [];
}

/** Band region of a surface: outline clipped to the band; holes clipped and inset 0.5 mm from the band limits so
 *  they stay strictly inside (a door spanning the whole band leaves an invisible bridge instead of a broken mesh). */
export function bandRegion(f: Pick<SurfaceFinish, 'outline' | 'holes'>, from: number, to: number, wall: boolean): { outline: P2[]; holes: P2[][] } {
  const outline = wall ? clipStrip(f.outline as P2[], 1, from, to) : (f.outline as P2[]);
  if (!outline.length) return { outline: [], holes: [] };
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) + 0.5, Math.max(...xs) - 0.5, Math.min(...ys) + 0.5, Math.max(...ys) - 0.5];
  const holes = (f.holes as P2[][]).map(h => clipStrip(clipStrip(h, 1, y0, y1), 0, x0, x1)).filter(h => h.length >= 3);
  return { outline, holes };
}

// ───────────── placement ─────────────
const sub3 = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Room centres (mm, project) from the floor and ceiling surfaces – the side a finish faces. */
export function roomCentres(surfaces: Surface[]): Map<string, P3> {
  const out = new Map<string, P3>();
  for (const f of surfaces) if (f.kind === 'floor') {
    const c = centroid(f.polygon2d), o = f.frame3d.origin, u = f.frame3d.u, v = f.frame3d.v;
    const ceil = surfaces.find(s => s.kind === 'ceiling' && s.room === f.room);
    const h = ceil ? ceil.frame3d.origin[2] - o[2] : 2500;
    out.set(f.room, [o[0] + u[0] * c[0] + v[0] * c[1], o[1] + u[1] * c[0] + v[1] * c[1], o[2] + h / 2]);
  }
  return out;
}

/** Column-major transform (metres) of the surface frame, pushed `offset` mm towards the room. */
export function surfaceTransform(s: Surface, centre: P3 | undefined, offset: number): number[] {
  const { origin, u, v } = s.frame3d;
  let n = unit3(cross3(u, v));
  const toward: P3 = centre ? sub3(centre, origin) : s.kind === 'ceiling' ? [0, 0, -1] : [0, 0, 1];
  if (s.kind === 'floor') n = n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
  else if (s.kind === 'ceiling') n = n[2] > 0 ? [-n[0], -n[1], -n[2]] : n;
  else if (dot3(toward, n) < 0) n = [-n[0], -n[1], -n[2]];
  const o: P3 = [origin[0] + n[0] * offset, origin[1] + n[1] * offset, origin[2] + n[2] * offset];
  return [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, m(o[0]), m(o[1]), m(o[2]), 1].map(r6);
}

/** Surface by URN; a finish produced from another workspace prefix or a bare 'component#element' still matches. */
function surfaceLookup(surfaces: Surface[]) {
  const exact = new Map(surfaces.map(s => [s.urn, s]));
  const tail = new Map<string, Surface>(), el = new Map<string, Surface[]>();
  for (const s of surfaces) {
    const p = parseUrn(s.urn);
    tail.set(`${p.component}#${p.element}`, s);
    el.set(p.element, [...(el.get(p.element) ?? []), s]);
  }
  return (urn: string) => {
    const p = parseUrn(urn);
    return exact.get(urn) ?? tail.get(`${p.component}#${p.element}`) ?? (el.get(p.element)?.length === 1 ? el.get(p.element)![0] : undefined);
  };
}

// ───────────── finishes ─────────────
export interface FinishScene { nodes: SceneNode[]; materials: FinishMaterial[]; options: OptionGroup[]; unmatched: string[] }

const TILE_OFFSET = 3, JOINT_OFFSET = 2, PAINT_OFFSET = 1.5;     // mm in front of the surface

export function finishScene(surfaces: Surface[], layouts: { connectorId: string; payload: FinishLayout }[], products: Map<string, ProductInfo>, roomName: (urn: string) => string | undefined): FinishScene {
  const find = surfaceLookup(surfaces), centres = roomCentres(surfaces);
  const nodes: SceneNode[] = [], mats = new Map<string, FinishMaterial>(), options: OptionGroup[] = [], unmatched: string[] = [];
  const material = (mt: FinishMaterial) => { if (!mats.has(mt.id)) mats.set(mt.id, mt); return mt.id; };
  for (const { connectorId, payload } of layouts) {
    if (!payload || !Array.isArray(payload.finishes)) continue;
    const group = connectorId;
    const opts = (Array.isArray(payload.options) && payload.options.length ? payload.options : [{ id: 'A', name: 'A', active: true }]).map(o => ({ id: String(o.id), name: String(o.name ?? o.id), active: !!o.active }));
    for (const f of payload.finishes) if (!opts.some(o => o.id === (f.option ?? 'A'))) opts.push({ id: f.option ?? 'A', name: f.option ?? 'A', active: false });
    if (opts.length && !opts.some(o => o.active)) opts[0].active = true;
    const rooms = [...new Set(payload.finishes.map(f => roomName(f.room) ?? parseUrn(f.room).element))];
    options.push({ group, label: rooms.slice(0, 3).join(', ') + (rooms.length > 3 ? '…' : ''), options: opts });
    for (const f of payload.finishes) {
      const s = find(f.surface);
      if (!s || !Array.isArray(f.bands) || !Array.isArray(f.outline) || f.outline.length < 3) { unmatched.push(f.surface); continue; }
      const option = f.option ?? 'A', wall = s.kind !== 'floor' && s.kind !== 'ceiling';
      const centre = centres.get(s.room);
      for (const b of f.bands) {
        if (b.kind === 'none') continue;
        const lo = wall ? Math.min(b.from_mm, b.to_mm) : -Infinity, hi = wall ? Math.max(b.from_mm, b.to_mm) : Infinity;
        const region = bandRegion({ outline: f.outline, holes: f.holes ?? [] }, lo, hi, wall);
        if (!region.outline.length) continue;
        const prodId = b.product ?? '', prod = products.get(prodId);
        const tiled = b.kind === 'tiles' || b.kind === 'boards' || b.kind === 'panel';
        const id = `fin:${group}:${option}:${s.urn}:${b.id}`;
        const common = { pick: s.urn, element: s.urn, layer: 'finishes' as const, kind: 'other' as const, ...(f.status ? { status: f.status === 'to_verify' ? 'assumed' as const : f.status } : {}), option: { group, id: option } };
        const geom = (outline: P2[], holes: P2[][], extra: object = {}) => ({ kind: 'polygon' as const, outline: outline.map(p => [m(p[0]), m(p[1])] as P2), z: 0, ...(holes.length ? { holes: holes.map(h => h.map(p => [m(p[0]), m(p[1])] as P2)) } : {}), ...extra });
        if (!tiled) {
          const mat = material({ id: `fin:${b.kind}:${prodId || 'default'}`, kind: b.kind === 'paint' ? 'paint' : 'plaster', color: prod?.color ?? KIND_COLOR[b.kind], roughness: b.kind === 'paint' ? 0.85 : 0.92, ...(prodId ? { product: prod?.urn ?? prodId, ...(prod ? { productName: prod.name } : {}) } : {}), ...(asset(prod, 'texture') ? { map: asset(prod, 'texture') } : {}) });
          nodes.push({ id, ...common, material: mat, geometry: geom(region.outline, region.holes), transform: surfaceTransform(s, centre, PAINT_OFFSET) } as SceneNode);
          continue;
        }
        const size = tileSize(prod, prodId) ?? { w: 300, h: 300 };
        const jw = b.joint?.width_mm ?? 2, jc = b.joint?.color ?? '#c9c4bb';
        const inBand = (p: { outline: P2[] }) => { if (!wall) return true; const c = centroid(p.outline); return c[1] >= lo - 0.5 && c[1] <= hi + 0.5; };
        const pieces: FinishPiece[] = (f.pieces ?? []).filter(p => (p.product === prodId || !prodId) && Array.isArray(p.outline) && p.outline.length >= 3 && inBand(p as { outline: P2[] }))
          .map(p => ({ o: (p.outline as P2[]).map(q => [m(q[0]), m(q[1])] as P2), s: p.seed ?? (hash(`${s.urn}|${p.id}`) % 100000), r: r6((p.rotationDeg ?? 0) + 0) }));
        const pattern = b.pattern ?? 'grid', brick = /brick/.test(pattern), offset = brick ? (/1\/3|third/.test(pattern) ? 1 / 3 : 0.5) : 0;
        const mat = material({
          id: `fin:tile:${prod?.urn ?? prodId}|${jw}|${jc}`, kind: b.kind === 'boards' ? 'board' : b.kind === 'panel' ? 'panel' : 'tile', color: prod?.color ?? KIND_COLOR[b.kind] ?? '#dddddd',
          roughness: ROUGH[(prod?.finish ?? '').toLowerCase()] ?? (b.kind === 'boards' ? 0.6 : 0.45), product: prod?.urn ?? prodId, ...(prod ? { productName: prod.name } : {}),
          ...(asset(prod, 'texture', 'image') ? { map: asset(prod, 'texture', 'image') } : {}),
          tile: [m(size.w), m(size.h)], joint: { width: m(jw), color: jc }, variation: b.kind === 'boards' ? 0.1 : 0.05,
        });
        const jointMat = material({ id: `fin:joint:${jc}`, kind: 'joint', color: jc, roughness: 0.95 });
        if (pieces.length) {
          nodes.push({ id: `${id}:j`, ...common, material: jointMat, geometry: geom(region.outline, region.holes), transform: surfaceTransform(s, centre, JOINT_OFFSET) } as SceneNode);
          nodes.push({ id, ...common, material: mat, geometry: geom(region.outline, region.holes, { pieces }), transform: surfaceTransform(s, centre, TILE_OFFSET) } as SceneNode);
        } else {
          // no pieces published: procedural joints (grid / brick) from the band origin and rotation
          const pmat = material({ ...mats.get(mat)!, id: `${mat}|${pattern}|${b.rotationDeg ?? 0}|${(b.origin ?? [0, 0]).join(',')}`, pattern: { kind: brick ? 'brick' : 'grid', offset, rotationDeg: b.rotationDeg ?? 0, origin: [m(b.origin?.[0] ?? 0), m(b.origin?.[1] ?? 0)] } });
          nodes.push({ id, ...common, material: pmat, geometry: geom(region.outline, region.holes), transform: surfaceTransform(s, centre, TILE_OFFSET) } as SceneNode);
        }
      }
    }
  }
  return { nodes, materials: [...mats.values()], options, unmatched };
}

// ───────────── furniture ─────────────
export interface PlacementIn { urn: string; product: string; room: string; transform: { x_mm: number; y_mm: number; z_mm?: number; rotDeg?: number }; status?: string }

/** Default sizes (mm) when the product has none – by name keyword (synthetic, conservative). */
const DEFAULT_SIZE: [RegExp, { w: number; d: number; h: number }][] = [
  [/wc|toalet|miska/i, { w: 380, d: 560, h: 400 }], [/umyw|basin|sink/i, { w: 600, d: 460, h: 180 }], [/wanna|bath/i, { w: 1700, d: 750, h: 560 }],
  [/prysznic|shower/i, { w: 900, d: 900, h: 2000 }], [/szafk|cabinet/i, { w: 600, d: 450, h: 500 }], [/lustr|mirror/i, { w: 800, d: 30, h: 700 }],
  [/łóżk|bed/i, { w: 1600, d: 2000, h: 450 }], [/sofa|kanap/i, { w: 2000, d: 900, h: 800 }], [/stół|table/i, { w: 1400, d: 800, h: 750 }],
];
export function furnitureSize(p: ProductInfo | undefined, productUrn: string): { w: number; d: number; h: number } {
  if (p?.size_mm) return p.size_mm;
  const name = `${p?.name ?? ''} ${productUrn}`;
  return DEFAULT_SIZE.find(([re]) => re.test(name))?.[1] ?? { w: 600, d: 600, h: 800 };
}

export function furnitureScene(sets: unknown[], products: Map<string, ProductInfo>): { nodes: SceneNode[]; materials: FinishMaterial[] } {
  const nodes: SceneNode[] = [], mats = new Map<string, FinishMaterial>(), seen = new Set<string>();
  for (const set of sets) {
    const list = Array.isArray((set as { placements?: unknown })?.placements) ? (set as { placements: PlacementIn[] }).placements : [];
    for (const pl of list) {
      if (!pl || typeof pl.urn !== 'string' || seen.has(pl.urn) || !pl.transform || num(pl.transform.x_mm) === undefined || num(pl.transform.y_mm) === undefined) continue;
      seen.add(pl.urn);
      const prod = products.get(pl.product) ?? products.get(parseUrn(pl.product).element);
      const { w, d, h } = furnitureSize(prod, pl.product);
      const mid = `prod:${prod?.urn ?? pl.product}`;
      if (!mats.has(mid)) mats.set(mid, { id: mid, kind: 'product', color: prod?.color ?? '#f4f2ee', roughness: ROUGH[(prod?.finish ?? '').toLowerCase()] ?? 0.35, product: prod?.urn ?? pl.product, ...(prod ? { productName: prod.name } : {}), ...(asset(prod, 'texture') ? { map: asset(prod, 'texture') } : {}) });
      const a = ((pl.transform.rotDeg ?? 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      const model = asset(prod, 'model');
      nodes.push({
        id: pl.urn, pick: pl.urn, element: pl.urn, layer: 'furniture' as never, material: mid, kind: 'other',
        geometry: { kind: 'box', min: [m(-w / 2), m(-d / 2), 0], max: [m(w / 2), m(d / 2), m(h)] },
        transform: [c, sn, 0, 0, -sn, c, 0, 0, 0, 0, 1, 0, m(pl.transform.x_mm), m(pl.transform.y_mm), m(pl.transform.z_mm ?? 0), 1].map(r6),
        ...(pl.status ? { status: pl.status === 'to_verify' ? 'assumed' : pl.status } : {}),
        ...(model ? { model } : {}), size: [m(w), m(d), m(h)],
      } as SceneNode);
    }
  }
  return { nodes, materials: [...mats.values()] };
}
