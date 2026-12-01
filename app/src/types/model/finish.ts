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
import { parseColour, roughnessOf } from './colour';
import { edgeRuns, stripPieces, trimProfile } from './finishgen';

/** Loose product (ProductRef@1 `product` plus the additive fields requested from B: color, finish, size_mm). */
export interface ProductInfo {
  urn: string; sku?: string; name: string; nominal?: string;
  actual_mm?: { w: number; h: number }; thickness_mm?: number;
  assets: { kind: string; blob: string }[];
  color?: string; finish?: string; size_mm?: { w: number; d: number; h: number };
  id?: string; category?: string;
  texture?: { blob: string; size_mm: [number, number] };     // ProductRef 1.1: physical size of one texture repeat
  geometry?: string;                                         // ProductRef 1.1: normalised GLB (m, Y up, pivot floor centre)
}

/** Scene material with the R2 additive fields (textures, tile size, joints, variation). Lengths in metres. */
export interface FinishMaterial extends SceneMaterial {
  metalness?: number;
  kind?: 'tile' | 'board' | 'paint' | 'plaster' | 'panel' | 'joint' | 'product' | 'microcement' | 'wallpaper' | 'slats' | 'carpet' | 'stone' | 'ceiling' | 'led' | 'trim';
  map?: string;                         // blob path of the colour texture (sRGB)
  tile?: [number, number];              // tile size (w, h): UVs are per tile
  texSize?: [number, number];           // physical size of one texture repeat (default = tile)
  joint?: { width: number; color: string };
  variation?: number;                   // 0..1 per-tile brightness variation (seeded)
  product?: string;                     // product URN shown in the inspector
  productName?: string;                 // product name (inspector, render captions)
  pattern?: { kind: 'grid' | 'brick'; offset: number; rotationDeg: number; origin: P2 };   // procedural joints when no pieces
  procedural?: { kind: 'plaster' | 'microcement' | 'stone' | 'carpet' | 'linen' | 'wood'; scale: number; contrast: number };   // shader texture
  relief?: number;                      // pieces extruded by this depth (m): slats, panels
  emissive?: string; emissiveIntensity?: number;                     // LED strips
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
      const tex = p.texture as { blob?: unknown; size_mm?: unknown[] } | undefined, geo = p.geometry as { blob?: unknown; format?: unknown } | undefined;
      const info: ProductInfo = {
        urn: p.urn, name: p.name, ...(typeof p.sku === 'string' ? { sku: p.sku } : {}), ...(typeof p.nominal === 'string' ? { nominal: p.nominal } : {}),
        ...(act && num(act.w) && num(act.h) ? { actual_mm: { w: num(act.w)!, h: num(act.h)! } } : {}),
        ...(num(p.thickness_mm) ? { thickness_mm: num(p.thickness_mm) } : {}),
        assets: Array.isArray(p.assets) ? (p.assets as { kind?: unknown; blob?: unknown }[]).filter(a => typeof a?.kind === 'string' && typeof a?.blob === 'string').map(a => ({ kind: a.kind as string, blob: a.blob as string })) : [],
        ...(parseColour(p.color) ?? parseColour(p.colour) ? { color: (parseColour(p.color) ?? parseColour(p.colour))! } : {}),
        ...(typeof p.finish === 'string' ? { finish: p.finish } : {}),
        ...(typeof p.id === 'string' ? { id: p.id } : {}), ...(typeof p.category === 'string' ? { category: p.category } : {}),
        ...(dims(size) ?? dims(p.dims_mm) ? { size_mm: (dims(size) ?? dims(p.dims_mm))! } : {}),
        ...(tex && typeof tex.blob === 'string' && Array.isArray(tex.size_mm) && num(tex.size_mm[0]) && num(tex.size_mm[1]) ? { texture: { blob: tex.blob, size_mm: [num(tex.size_mm[0])!, num(tex.size_mm[1])!] as [number, number] } } : {}),
        ...(geo && typeof geo.blob === 'string' && (geo.format === undefined || geo.format === 'glb' || geo.format === 'gltf') ? { geometry: geo.blob } : {}),
      };
      for (const k of [info.urn, info.sku, info.id, parseUrn(info.urn).element]) if (k && !idx.has(k)) idx.set(k, info);
    }
  }
  return idx;
}

const dims = (d: unknown) => { const x = d as Record<string, unknown> | undefined; return x && num(x.w) && num(x.d) && num(x.h) ? { w: num(x.w)!, d: num(x.d)!, h: num(x.h)! } : undefined; };
/** Inset a simple polygon by d (mm) – miter offset of every edge towards the inside; null when it collapses. */
export function insetPolygon(poly: P2[], d: number): P2[] | null {
  const n = poly.length, a = area(poly);
  if (n < 3 || !d) return poly;
  const s = a > 0 ? 1 : -1;                                    // inward = left of the edge for a CCW loop
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * s, ny = (dx / l) * s;
    return { p: [p[0] + nx * d, p[1] + ny * d] as P2, dx, dy };
  });
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i + n - 1) % n], L2 = lines[i];
    const den = L1.dx * L2.dy - L1.dy * L2.dx;
    if (Math.abs(den) < 1e-9) { out.push(L2.p); continue; }
    const t = ((L2.p[0] - L1.p[0]) * L2.dy - (L2.p[1] - L1.p[1]) * L2.dx) / den;
    out.push([L1.p[0] + L1.dx * t, L1.p[1] + L1.dy * t]);
  }
  const b = area(out);
  return Math.sign(b) === Math.sign(a) && Math.abs(b) > 4 * d * d ? out : null;
}

/** Pieces published as pitch cells (touching neighbours, the joint inside) get the joint drawn by insetting half a
 *  joint per side; pieces already published with gaps are kept as they are. */
function touching(pieces: { outline: P2[] }[], jw: number): boolean {
  const box = (o: P2[]) => { const xs = o.map(p => p[0]), ys = o.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const bs = pieces.slice(0, 40).map(p => box(p.outline));
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const [a, b] = [bs[i], bs[j]];
    const overlapY = Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1, overlapX = Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1;
    if ((overlapY && (Math.abs(a[2] - b[0]) < jw / 4 || Math.abs(b[2] - a[0]) < jw / 4)) || (overlapX && (Math.abs(a[3] - b[1]) < jw / 4 || Math.abs(b[3] - a[1]) < jw / 4))) return true;
  }
  return false;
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

const roughOf = (finish: string | undefined, d: number) => roughnessOf(finish, d);
const KIND_COLOR: Record<string, string> = { tiles: '#d9d4cb', boards: '#b48a5e', paint: '#f1eee8', plaster: '#e7e0d4', panel: '#d8d2c6', microcement: '#b9b4ac', wallpaper: '#e8e2d6', carpet: '#8c8478', stone: '#d8d3ca', slats: '#a8794e', ceiling: '#f4f3ef' };
const asset = (p: ProductInfo | undefined, ...kinds: string[]) => kinds.map(k => (k === 'texture' && p?.texture ? p.texture.blob : k === 'model' && p?.geometry ? p.geometry : p?.assets.find(a => a.kind === k)?.blob)).find(Boolean);
const texSizeOf = (p: ProductInfo | undefined): [number, number] | undefined => (p?.texture ? [m(p.texture.size_mm[0]), m(p.texture.size_mm[1])] : undefined);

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

/** Additive band fields read loosely (FinishLayout 1.1 proposal, INTERFACE_REQUESTS R2 – E-R11). */
interface BandExtras {
  material?: string;                                     // subtype: 'microcement', 'wallpaper', 'carpet', 'stone', 'slats', 'ceiling'
  color?: string;                                        // '#rrggbb', 'RAL 9010', 'NCS S 1050-Y90R'
  sheen?: string;                                        // 'matt' | 'satin' | 'gloss' …
  repeat_mm?: [number, number];                          // wallpaper / texture repeat
  board?: { length_mm?: number; width_mm?: number; stagger?: number | 'random' };
  slat?: { width_mm?: number; gap_mm?: number; depth_mm?: number; backing?: string };
  ceiling?: { drop_mm?: number; inset_mm?: number; led?: false | { color?: string; intensity?: number; margin_mm?: number } };
}
interface TrimIn { kind: 'skirting' | 'cornice'; height_mm?: number; depth_mm?: number; profile?: string; color?: string; product?: string }
type Kind = 'none' | 'paint' | 'plaster' | 'microcement' | 'wallpaper' | 'carpet' | 'stone' | 'tiles' | 'boards' | 'slats' | 'panel' | 'ceiling';
const KINDS: Kind[] = ['paint', 'plaster', 'microcement', 'wallpaper', 'carpet', 'stone', 'tiles', 'boards', 'slats', 'panel', 'ceiling', 'none'];
/** Band kind: FinishLayout 1.0 kinds, the 1.1 kinds (by name or `material`), product hints (name / category). */
export function bandKind(b: { kind: string } & BandExtras, prod?: ProductInfo): Kind {
  const k = String(b.kind), sub = String(b.material ?? '').toLowerCase(), name = `${prod?.name ?? ''} ${prod?.category ?? ''}`;
  const alias: Record<string, Kind> = { lamele: 'slats', lamella: 'slats', 'ceiling-system': 'ceiling', ceilingsystem: 'ceiling', laminate: 'boards', lvt: 'boards', parquet: 'boards', wood: 'boards', tapeta: 'wallpaper', wykladzina: 'carpet', 'wykładzina': 'carpet', kamien: 'stone', 'kamień': 'stone', mikrocement: 'microcement', beton: 'microcement', concrete: 'microcement' };
  const direct = (KINDS as string[]).includes(k) ? k as Kind : alias[k.toLowerCase()];
  const fromSub = (KINDS as string[]).includes(sub) ? sub as Kind : alias[sub];
  if (fromSub && (direct === 'plaster' || direct === 'panel' || direct === 'paint' || !direct)) return fromSub;
  if (direct === 'plaster' && /mikrocement|microcement|beton|concrete/i.test(name)) return 'microcement';
  if (direct === 'panel' && /lamel|slat/i.test(name)) return 'slats';
  return direct ?? 'paint';
}
const PROCEDURAL: Partial<Record<Kind, FinishMaterial['procedural']>> = {
  plaster: { kind: 'plaster', scale: 2.5, contrast: 0.05 }, microcement: { kind: 'microcement', scale: 1.4, contrast: 0.14 },
  carpet: { kind: 'carpet', scale: 220, contrast: 0.12 }, stone: { kind: 'stone', scale: 1.2, contrast: 0.18 }, wallpaper: { kind: 'linen', scale: 160, contrast: 0.05 },
};
const boxOf = (o: P2[]) => { const xs = o.map(p => p[0]), ys = o.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };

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
      const T = (off: number) => surfaceTransform(s, centre, off);
      const status = f.status ? { status: f.status === 'to_verify' ? 'assumed' as const : f.status } : {};
      const common = { pick: s.urn, element: s.urn, layer: 'finishes' as const, kind: 'other' as const, ...status, option: { group, id: option } };
      const geom = (outline: P2[], holes: P2[][], extra: object = {}) => ({ kind: 'polygon' as const, outline: outline.map(p => [m(p[0]), m(p[1])] as P2), z: 0, ...(holes.length ? { holes: holes.map(h => h.map(p => [m(p[0]), m(p[1])] as P2)) } : {}), ...extra });
      for (const band of f.bands) {
        const b = band as typeof band & BandExtras;
        const kind = bandKind(b, products.get(b.product ?? ''));
        if (kind === 'none') continue;
        const lo = wall ? Math.min(b.from_mm, b.to_mm) : -Infinity, hi = wall ? Math.max(b.from_mm, b.to_mm) : Infinity;
        const region = bandRegion({ outline: f.outline, holes: f.holes ?? [] }, lo, hi, wall);
        if (!region.outline.length) continue;
        const prodId = b.product ?? '', prod = products.get(prodId);
        const id = `fin:${group}:${option}:${s.urn}:${b.id}`;
        const named = { ...(prodId ? { product: prod?.urn ?? prodId, ...(prod ? { productName: prod.name } : {}) } : {}) };
        const colour = parseColour(b.color) ?? prod?.color;
        const tex = asset(prod, 'texture', ...(kind === 'wallpaper' || kind === 'stone' ? ['image'] : []));
        // ── flat finishes: paint, plaster, microcement, wallpaper, carpet, stone (one polygon, material carries the look)
        if (kind === 'paint' || kind === 'plaster' || kind === 'microcement' || kind === 'wallpaper' || kind === 'carpet' || kind === 'stone') {
          const rough = roughOf(b.sheen ?? prod?.finish, ({ paint: 0.82, plaster: 0.9, microcement: 0.6, wallpaper: 0.75, carpet: 1, stone: 0.4 } as Record<string, number>)[kind]);
          const proc = PROCEDURAL[kind];
          const repeat = b.repeat_mm ? [m(b.repeat_mm[0]), m(b.repeat_mm[1])] as [number, number] : texSizeOf(prod);
          const mat = material({
            id: `fin:${kind}:${prodId || 'x'}:${colour ?? KIND_COLOR[kind] ?? ''}:${rough}${repeat ? `:${repeat.join('x')}` : ''}`, kind: kind === 'carpet' ? 'carpet' : kind,
            color: colour ?? KIND_COLOR[kind] ?? '#eeeeee', roughness: rough, ...named,
            ...(tex ? { map: tex, ...(repeat ? { texSize: repeat } : { texSize: [0.53, 0.53] as [number, number] }) } : proc ? { procedural: proc } : {}),
          });
          nodes.push({ id, ...common, material: mat, geometry: geom(region.outline, region.holes), transform: T(kind === 'carpet' ? 4 : PAINT_OFFSET) } as SceneNode);
          continue;
        }
        // ── ceiling systems: a lowered panel (drop) inset from the walls with an LED cove washing the ceiling
        if (kind === 'ceiling') {
          const cs = b.ceiling ?? {}, drop = cs.drop_mm ?? 80, inset = cs.inset_mm ?? 300;
          const panel = insetPolygon(region.outline, inset);
          const pmat = material({ id: `fin:ceiling:${colour ?? '#f4f3ef'}`, kind: 'ceiling', color: colour ?? '#f4f3ef', roughness: 0.88, ...named });
          nodes.push({ id, ...common, material: pmat, geometry: geom(region.outline, region.holes), transform: T(PAINT_OFFSET) } as SceneNode);
          if (panel) {
            nodes.push({ id: `${id}:drop`, ...common, material: pmat, geometry: { kind: 'extrusion', outline: panel.map(p => [m(p[0]), m(p[1])] as P2), z0: 0, z1: m(drop) }, transform: T(PAINT_OFFSET) } as SceneNode);
            if (cs.led !== false) {
              const led = typeof cs.led === 'object' ? cs.led : {};
              const glow = insetPolygon(region.outline, Math.min(inset - 20, led.margin_mm ?? 15));   // the whole cove gap is washed
              if (glow) {
                const lmat = material({ id: `fin:led:${parseColour(led.color) ?? '#ffe7c2'}:${led.intensity ?? 1}`, kind: 'led', color: '#ffffff', roughness: 0.9, emissive: parseColour(led.color) ?? '#ffe7c2', emissiveIntensity: led.intensity ?? 1 });
                nodes.push({ id: `${id}:led`, ...common, material: lmat, geometry: geom(glow, [panel]), transform: T(PAINT_OFFSET + 1) } as SceneNode);
              }
            }
          }
          continue;
        }
        // ── pieces: tiles, boards (generated when not published), slats (generated, with relief), panels
        const size = tileSize(prod, prodId) ?? (kind === 'boards' ? { w: 1200, h: 190 } : { w: 300, h: 300 });
        const jw = b.joint?.width_mm ?? (kind === 'boards' ? 0.6 : kind === 'slats' ? 0 : 2);
        const jc = parseColour(b.joint?.color) ?? b.joint?.color ?? (kind === 'boards' ? '#3a2e24' : '#c9c4bb');
        const inBand = (p: { outline: P2[] }) => { if (!wall) return true; const c = centroid(p.outline); return c[1] >= lo - 0.5 && c[1] <= hi + 0.5; };
        let own = (f.pieces ?? []).filter(p => (p.product === prodId || !prodId) && Array.isArray(p.outline) && p.outline.length >= 3 && inBand(p as { outline: P2[] })) as { id: string; outline: P2[]; seed?: number; rotationDeg?: number }[];
        const seed0 = hash(`${s.urn}|${b.id}`) % 100000;
        const dir = b.direction ?? (wall ? 'v' : 'u');
        if (!own.length && kind === 'boards') {
          const bd = b.board ?? {};
          own = stripPieces(region, { dir, width: bd.width_mm ?? Math.min(size.w, size.h), gap: jw, length: bd.length_mm ?? Math.max(size.w, size.h), stagger: bd.stagger ?? 1 / 3, origin: b.origin as P2 | undefined, seed: seed0 });
        }
        let relief = 0, backing: string | null = null;
        if (kind === 'slats') {
          const sl = b.slat ?? {};
          relief = sl.depth_mm ?? 20; backing = parseColour(sl.backing) ?? '#2b2a28';
          own = stripPieces(region, { dir: b.direction ?? 'v', width: sl.width_mm ?? 30, gap: sl.gap_mm ?? 15, origin: b.origin as P2 | undefined, seed: seed0 });
        }
        const inset = jw > 0 && kind !== 'slats' && touching(own, jw) ? jw / 2 : 0;
        const pieces: FinishPiece[] = own.flatMap(p => {
          const o = inset ? insetPolygon(p.outline, inset) : p.outline;
          return o ? [{ o: o.map(q => [m(q[0]), m(q[1])] as P2), s: p.seed ?? (hash(`${s.urn}|${p.id}`) % 100000), r: r6(p.rotationDeg ?? 0) }] : [];
        });
        const pattern = b.pattern ?? 'grid', brick = /brick/.test(pattern), offset = brick ? (/1\/3|third/.test(pattern) ? 1 / 3 : 0.5) : 0;
        const pkind = kind === 'boards' ? 'board' : kind === 'slats' ? 'slats' : kind === 'panel' ? 'panel' : 'tile';
        const boardTile: [number, number] = kind === 'boards' || kind === 'slats' ? (dir === 'u' ? [m(Math.max(size.w, size.h)), m(Math.min(size.w, size.h))] : [m(Math.min(size.w, size.h)), m(Math.max(size.w, size.h))]) : [m(size.w), m(size.h)];
        const mat = material({
          id: `fin:${pkind}:${prod?.urn ?? prodId}|${jw}|${jc}|${colour ?? ''}${relief ? `|r${relief}` : ''}|${dir}`, kind: pkind, color: colour ?? KIND_COLOR[kind] ?? '#dddddd',
          roughness: roughOf(b.sheen ?? prod?.finish, kind === 'boards' || kind === 'slats' ? 0.6 : 0.45), ...named,
          ...(asset(prod, 'texture', 'image') ? { map: asset(prod, 'texture', 'image') } : kind === 'boards' || kind === 'slats' ? { procedural: { kind: 'wood' as const, scale: dir === 'u' ? 1 : -1, contrast: 0.35 } } : {}),
          tile: boardTile, ...(texSizeOf(prod) ? { texSize: texSizeOf(prod) } : {}), joint: { width: m(jw), color: jc }, variation: kind === 'boards' || kind === 'slats' ? 0.12 : 0.05,
          ...(relief ? { relief: m(relief) } : {}),
        });
        if (pieces.length) {
          const back = backing ?? jc;
          const jointMat = material({ id: `fin:joint:${back}`, kind: 'joint', color: back, roughness: 0.95 });
          nodes.push({ id: `${id}:j`, ...common, material: jointMat, geometry: geom(region.outline, region.holes), transform: T(JOINT_OFFSET) } as SceneNode);
          nodes.push({ id, ...common, material: mat, geometry: geom(region.outline, region.holes, { pieces }), transform: T(TILE_OFFSET) } as SceneNode);
        } else {
          // no pieces published: procedural joints (grid / brick) from the band origin and rotation
          const pmat = material({ ...mats.get(mat)!, id: `${mat}|${pattern}|${b.rotationDeg ?? 0}|${(b.origin ?? [0, 0]).join(',')}`, pattern: { kind: brick ? 'brick' : 'grid', offset, rotationDeg: b.rotationDeg ?? 0, origin: [m(b.origin?.[0] ?? 0), m(b.origin?.[1] ?? 0)] } });
          nodes.push({ id, ...common, material: pmat, geometry: geom(region.outline, region.holes), transform: T(TILE_OFFSET) } as SceneNode);
        }
      }
      // ── trims: skirting / cornice profiles along the wall edges (split at openings reaching the edge)
      const trims = wall ? ((f as typeof f & { trims?: TrimIn[] }).trims ?? []) : [];
      for (const [ti, tr] of trims.entries()) {
        if (tr.kind !== 'skirting' && tr.kind !== 'cornice') continue;
        const h = tr.height_mm ?? (tr.kind === 'skirting' ? 80 : 90), d = tr.depth_mm ?? (tr.kind === 'skirting' ? 16 : 90);
        const prod = products.get(tr.product ?? '');
        const colour = parseColour(tr.color) ?? prod?.color ?? '#f6f5f1';
        const tmat = material({ id: `fin:trim:${colour}`, kind: 'trim', color: colour, roughness: roughOf(prod?.finish, 0.45), ...(tr.product ? { product: prod?.urn ?? tr.product, ...(prod ? { productName: prod.name } : {}) } : {}) });
        const [, y0, , y1] = boxOf(f.outline as P2[]);
        const base = tr.kind === 'skirting' ? y0 : y1 - h;
        const prof = trimProfile(tr.kind, tr.profile, h, d);
        const t0 = T(TILE_OFFSET + 1);
        for (const [k, [a0, a1]] of edgeRuns(f.outline as P2[], (f.holes ?? []) as P2[][], tr.kind === 'skirting' ? 'bottom' : 'top').entries()) {
          // extrusion frame: local x = depth (room normal), y = height (v), z = along the wall (u)
          const u: P3 = [t0[0], t0[1], t0[2]], v: P3 = [t0[4], t0[5], t0[6]], n: P3 = [t0[8], t0[9], t0[10]];
          const o: P3 = [t0[12] + u[0] * m(a0) + v[0] * m(base), t0[13] + u[1] * m(a0) + v[1] * m(base), t0[14] + u[2] * m(a0) + v[2] * m(base)];
          nodes.push({
            id: `fin:${group}:${option}:${s.urn}:T${ti}.${k}`, ...common, material: tmat,
            geometry: { kind: 'extrusion', outline: prof.map(q => [m(q[0]), m(q[1])] as P2), z0: 0, z1: m(a1 - a0) },
            transform: [...n, 0, ...v, 0, ...u, 0, ...o.map(r6), 1].map(r6),
          } as SceneNode);
        }
      }
    }
  }
  return { nodes, materials: [...mats.values()], options, unmatched };
}

// ───────────── furniture ─────────────
export interface PlacementIn {
  urn: string; product: string; room: string; transform: { x_mm: number; y_mm: number; z_mm?: number; rotDeg?: number }; status?: string;
  // PlacementSet 1.1 (D-R2-02, additive): size, plan footprint (absolute mm), category, label
  size_mm?: { w: number; d: number; h: number }; footprint?: P2[]; category?: string; label?: string;
}
/** Placeholder colours by furniture category (furnishing palette). */
const CAT_COLOR: Record<string, string> = { sanitary: '#f6f7f8', kitchen: '#d6c7a1', storage: '#c9b48a', bed: '#b8c4d6', seating: '#94a3b8', table: '#a47d55', appliance: '#e5e7eb', decor: '#be185d', furniture: '#c9b48a', fixture: '#c8cacc', lighting: '#f2e6b8', other: '#c4c7cc' };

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
      const { w, d, h } = dims(pl.size_mm) ?? furnitureSize(prod, pl.product);
      const mid = `prod:${prod?.urn ?? pl.product}`;
      const cat = pl.category ?? prod?.category ?? 'other';
      if (!mats.has(mid)) mats.set(mid, { id: mid, kind: 'product', color: prod?.color ?? CAT_COLOR[cat] ?? CAT_COLOR.other, roughness: roughOf(prod?.finish, cat === 'sanitary' ? 0.15 : 0.45), product: prod?.urn ?? pl.product, ...(prod || pl.label ? { productName: prod?.name ?? pl.label } : {}), ...(asset(prod, 'texture') ? { map: asset(prod, 'texture') } : {}) });
      const a = ((pl.transform.rotDeg ?? 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      const model = asset(prod, 'model');
      const z0 = pl.transform.z_mm ?? 0;
      // a plan footprint (absolute mm) is taken into the placement frame and extruded – exact for L-shaped counters;
      // the placement transform stays (GLB swap, picking, moves)
      const fp = !model && Array.isArray(pl.footprint) && pl.footprint.length >= 3 && pl.footprint.every(q => Array.isArray(q) && num(q[0]) !== undefined && num(q[1]) !== undefined) ? pl.footprint : null;
      const local = fp?.map(([x, y]) => { const dx = x - pl.transform.x_mm, dy = y - pl.transform.y_mm; return [m(c * dx + sn * dy), m(-sn * dx + c * dy)] as P2; });
      nodes.push({
        id: pl.urn, pick: pl.urn, element: pl.urn, layer: 'furniture' as never, material: mid, kind: 'other',
        geometry: local ? { kind: 'extrusion', outline: local, z0: 0, z1: m(h) } : { kind: 'box', min: [m(-w / 2), m(-d / 2), 0], max: [m(w / 2), m(d / 2), m(h)] },
        transform: [c, sn, 0, 0, -sn, c, 0, 0, 0, 0, 1, 0, m(pl.transform.x_mm), m(pl.transform.y_mm), m(z0), 1].map(r6),
        ...(pl.status ? { status: pl.status === 'to_verify' ? 'assumed' : pl.status } : {}),
        ...(model ? { model } : {}), size: [m(w), m(d), m(h)],
      } as SceneNode);
    }
  }
  return { nodes, materials: [...mats.values()] };
}
