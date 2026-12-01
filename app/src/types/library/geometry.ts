// Product geometry normalisation (E31-F01-S06), pure and DOM-free so it is unit-tested without three.js:
//   unit guess → metres, Z-up → Y-up, pivot at the floor centre (min y = 0, x/z centred), footprint (convex hull of
//   the plan projection, mm) and a decimated LOD by vertex clustering. The editor feeds it the world-space triangles
//   of the loaded glTF scene and writes the normalised GLB back (GLTFExporter).
import type { Geometry, SymbolDef } from './model';

export type Unit = 'm' | 'cm' | 'mm' | 'in';
export const UNIT_TO_M: Record<Unit, number> = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254 };

export interface Bbox { min: [number, number, number]; max: [number, number, number] }

export function bboxOf(pos: ArrayLike<number>): Bbox {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/** glTF is metres by spec, but many manufacturer exports are in mm or cm. Guess from the largest extent of a
 *  piece of furniture or a fitting (a 40 m wardrobe is a mm file; 0.004 m is not a basin). */
export function guessUnit(b: Bbox): Unit {
  const ext = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  if (ext > 100) return 'mm';
  if (ext > 12) return 'cm';
  return 'm';
}

/** 4×4 column-major transform mapping source coordinates to normalised metres, Y up, pivot at the floor centre. */
export function normalisingMatrix(b: Bbox, unit: Unit, up: 'y' | 'z'): number[] {
  const s = UNIT_TO_M[unit];
  // Z-up → Y-up: (x, y, z) → (x, z, −y)
  const R = up === 'z' ? [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1] : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const corners: [number, number, number][] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) corners.push(apply(R, [x * s, y * s, z * s]));
  const rb = bboxOf(corners.flat());
  const t = [-(rb.min[0] + rb.max[0]) / 2, -rb.min[1], -(rb.min[2] + rb.max[2]) / 2];
  const S = R.map((v, i) => (i < 12 && i % 4 !== 3 ? v * s : v));
  S[12] = t[0]; S[13] = t[1]; S[14] = t[2];
  return S.map(v => (Object.is(v, -0) ? 0 : v));
}
export function apply(m: number[], p: [number, number, number]): [number, number, number] {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}
export function transformPositions(pos: ArrayLike<number>, m: number[]): Float64Array {
  const out = new Float64Array(pos.length);
  for (let i = 0; i + 2 < pos.length; i += 3) { const q = apply(m, [pos[i], pos[i + 1], pos[i + 2]]); out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]; }
  return out;
}

const r1 = (v: number) => { const x = Math.round(v * 10) / 10; return Object.is(x, -0) ? 0 : x; };

/** Plan footprint in mm: convex hull of the vertices projected on the floor (x right, plan y = −z: looking down
 *  with the model's front (+z) at the bottom of the plan). Counter-clockwise, no duplicate end point. */
export function footprint(posM: ArrayLike<number>): [number, number][] {
  const pts: [number, number][] = [];
  const seen = new Set<string>();
  for (let i = 0; i + 2 < posM.length; i += 3) {
    const p: [number, number] = [r1(posM[i] * 1000), r1(-posM[i + 2] * 1000)], k = `${p[0]},${p[1]}`;
    if (!seen.has(k)) { seen.add(k); pts.push(p); }
  }
  return convexHull(pts);
}

export function convexHull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Douglas–Peucker-like reduction of a closed hull to at most `max` vertices (drops the vertex with the smallest
 *  triangle area first) – keeps plan symbols light. */
export function simplifyHull(h: [number, number][], max = 24): [number, number][] {
  const out = [...h];
  const area = (a: [number, number], b: [number, number], c: [number, number]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  while (out.length > Math.max(3, max)) {
    let k = 0, best = Infinity;
    for (let i = 0; i < out.length; i++) { const v = area(out[(i - 1 + out.length) % out.length], out[i], out[(i + 1) % out.length]); if (v < best) { best = v; k = i; } }
    out.splice(k, 1);
  }
  return out;
}

/** Vertex-clustering decimation of an indexed triangle mesh: vertices snapped to a grid of `cell` metres; triangles
 *  that collapse are dropped. Returns new positions + indices (a coarse LOD). */
export function decimate(pos: ArrayLike<number>, index: ArrayLike<number> | null, cell: number): { positions: Float32Array; indices: Uint32Array } {
  const map = new Map<string, number>(), outPos: number[] = [], remap: number[] = [];
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] / cell)},${Math.round(pos[i * 3 + 1] / cell)},${Math.round(pos[i * 3 + 2] / cell)}`;
    let j = map.get(k);
    if (j === undefined) { j = outPos.length / 3; map.set(k, j); outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
    remap.push(j);
  }
  const idx: number[] = [], tri = index ? index.length : n, seenTri = new Set<string>();
  for (let t = 0; t + 2 < tri; t += 3) {
    const a = remap[index ? index[t] : t], b = remap[index ? index[t + 1] : t + 1], c = remap[index ? index[t + 2] : t + 2];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join(',');
    if (seenTri.has(key)) continue;
    seenTri.add(key); idx.push(a, b, c);
  }
  return { positions: new Float32Array(outPos), indices: new Uint32Array(idx) };
}

/** Plan symbol of a product from its geometry footprint (or the bounding box when no footprint). */
export function footprintSymbol(productId: string, name: string, g: Geometry): SymbolDef {
  const fp = g.footprint_mm ?? [[g.bbox_m.min[0] * 1000, -g.bbox_m.max[2] * 1000], [g.bbox_m.max[0] * 1000, -g.bbox_m.max[2] * 1000], [g.bbox_m.max[0] * 1000, -g.bbox_m.min[2] * 1000], [g.bbox_m.min[0] * 1000, -g.bbox_m.min[2] * 1000]] as [number, number][];
  return { id: `sym-${productId}`.slice(0, 64), name, footprint_mm: simplifyHull(fp.map(([x, y]) => [r1(x), r1(y)] as [number, number])), product: productId };
}

/** Everything the editor needs after loading: matrix, normalised bbox, footprint, triangle counts and a LOD. */
export function analyse(pos: ArrayLike<number>, index: ArrayLike<number> | null, opts: { unit?: Unit; up?: 'y' | 'z' } = {}) {
  const raw = bboxOf(pos), unit = opts.unit ?? guessUnit(raw), up = opts.up ?? 'y';
  const matrix = normalisingMatrix(raw, unit, up);
  const p = transformPositions(pos, matrix), bbox = bboxOf(p);
  const triangles = Math.floor((index ? index.length : pos.length / 3) / 3);
  const ext = Math.max(bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]);
  const lod = triangles > 2000 ? decimate(p, index, Math.max(0.005, ext / 40)) : null;
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return {
    unit, up, matrix,
    bbox: { min: bbox.min.map(round) as [number, number, number], max: bbox.max.map(round) as [number, number, number] },
    footprint: simplifyHull(footprint(p)), triangles,
    lod: lod ? { positions: lod.positions, indices: lod.indices, triangles: lod.indices.length / 3 } : null,
  };
}
