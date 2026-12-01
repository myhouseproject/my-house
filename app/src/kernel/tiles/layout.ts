// Tile layout engine (E19-F01-S01) – replaces the legacy tile_layout.py. Pure and deterministic.
//
// Conventions (kept from the legacy engine so quantities and cut lists agree):
//   • the lattice is laid with the tile PITCH (tile size + joint): a cell = tile + half a joint on each side, so the
//     clipped cells of a surface sum exactly to its net area; the visible tile is the cell shrunk by half a joint;
//   • the grid origin is the corner of cell r0c0, in the surface frame (u right, v up, mm), rotation about it;
//   • a cell is FULL when its clipped area ≥ fullRatio × cell area (legacy 0.995), otherwise it is cut;
//   • cut dimensions are measured in the tile frame (length along the tile's long side first).
// Additions over the legacy engine: arbitrary outlines with holes (also touching the outline), separate parts of a
// cell that straddles a narrow pier (one tile, two cut parts), net cut sizes (what the tiler actually cuts), cut kind,
// minimum-cut rule, bands per height, chevron and custom repeat units, stable ids and C1… labels.
import type { Affine, Box, P, Ring, Shape } from './geom';
import { EdgeIndex, apply, bboxOf, boxesOverlap, cleanRing, difference, intersectRing, invert, keyhole, rect, rotationAbout, shapeArea, signedArea } from './geom';
import type { PatternDef } from './patterns';
import { findPattern, latticeFor, patternRotation } from './patterns';

export type BandKind = 'tiles' | 'boards' | 'paint' | 'plaster' | 'panel' | 'none' | 'wallpaper' | 'slats' | 'carpet' | 'resin' | 'ceiling' | 'veneer';
/** Kinds laid as discrete pieces by the lattice engine (the rest are area / analytic quantities). */
export const PIECE_KINDS: readonly BandKind[] = ['tiles', 'boards', 'panel', 'veneer'];

export interface MinCutRule { fraction?: number; mm?: number }
export const DEFAULT_MIN_CUT: Required<MinCutRule> = { fraction: 1 / 3, mm: 200 };
/** Minimum acceptable cut for a tile side of `side` mm: the smaller of the given limits (default ⅓ tile or 200 mm). */
export function minCutFor(side: number, rule: MinCutRule = DEFAULT_MIN_CUT): number {
  const lim: number[] = [];
  if (rule.fraction !== undefined && rule.fraction > 0) lim.push(side * rule.fraction);
  if (rule.mm !== undefined && rule.mm > 0) lim.push(rule.mm);
  return lim.length ? Math.min(...lim) : 0;
}

export interface BandSpec {
  id: string;
  kind: BandKind;
  product?: string;
  from_mm: number;
  to_mm: number;
  /** tile size (actual, mm): length along u for a horizontal tile at rotation 0, width along v. */
  tile?: { length_mm: number; width_mm: number };
  pattern?: string;
  origin?: P;
  rotationDeg?: number;
  orientation?: 'horizontal' | 'vertical';
  joint_mm?: number;
}

export interface LayoutOptions {
  minCut?: MinCutRule;
  fullRatio?: number;          // default 0.995 (legacy FULL_TILE_RATIO)
  patterns?: readonly PatternDef[];
  /** Skip piece outlines (counts and dimensions only) – used by the optimiser. */
  countsOnly?: boolean;
}

export type CutKind = 'straight' | 'L' | 'notch' | 'diagonal' | 'complex';
export interface Piece {
  id: string;                  // 'r3c7' (+ '~2' for a further part of the same tile)
  cell: string;                // lattice cell id
  band: string;
  product: string;
  shape: Shape;                // clipped cell part in the surface frame
  area_mm2: number;
  full: boolean;
  rotated: boolean;
  /** Cell extent in the tile frame (pitch geometry, legacy cut size) – for the whole cell over all its parts. */
  cellDims: [number, number];
  /** What the tiler cuts: extent of this part of the visible tile (joint excluded). */
  cutDims: [number, number];
  cutAxes: [boolean, boolean];
  minDim: number;
  small: boolean;
  kind: CutKind;
  part: number;                // 1 = first part of the tile
  parts: number;
  reuseOf?: string;
  label?: string;              // C1, C2 … for cut pieces (per surface, reading order)
  rotationDeg: number;
  /** Surface → tile frame (cell = [0, L'] × [0, W']). */
  toTile: Affine;
}

export interface BandLayout {
  band: BandSpec;
  region: Shape[];
  area_mm2: number;
  pieces: Piece[];
  pitch?: [number, number];
  pattern?: PatternDef;
  cellArea?: number;
  /** cells (tiles) touched: full + cut */
  fullCells: number;
  cutCells: number;
}

export interface SurfaceInput { id: string; kind?: 'floor' | 'wall' | 'ceiling' | 'reveal'; outline: Ring; holes?: Ring[] }
export interface SurfaceLayout { surface: string; region: Shape[]; area_mm2: number; bands: BandLayout[] }

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Net region of a surface: outline minus holes (normalised: holes touching or crossing the outline are fine). */
export function surfaceRegion(s: Pick<SurfaceInput, 'outline' | 'holes'>): Shape[] {
  return difference(s.outline, s.holes ?? []);
}

/** The part of a region inside the height band [from, to] (v axis). */
export function bandRegion(region: readonly Shape[], from: number, to: number): Shape[] {
  if (!region.length) return [];
  const b = region.map(s => bboxOf(s.outer)).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])] as Box);
  if (from <= b[1] && to >= b[3]) return [...region];
  const lo = Math.max(from, b[1] - 1), hi = Math.min(to, b[3] + 1);
  if (hi <= lo) return [];
  return intersectRing(region, rect(b[0] - 1, lo, b[2] + 1, hi));
}

/** Lay one band of tiles/boards over a region. Paint and plaster bands carry area only. */
export function layoutBand(region: readonly Shape[], band: BandSpec, opts: LayoutOptions = {}): BandLayout {
  const area = region.reduce((a, s) => a + shapeArea(s), 0);
  const base: BandLayout = { band, region: [...region], area_mm2: area, pieces: [], fullCells: 0, cutCells: 0 };
  if (!PIECE_KINDS.includes(band.kind) || !band.tile || !region.length) return base;
  const pat = findPattern(band.pattern ?? 'grid', opts.patterns) ?? findPattern('grid')!;
  const joint = Math.max(0, band.joint_mm ?? 0);
  const Lp = band.tile.length_mm + joint, Wp = band.tile.width_mm + joint;
  if (!(Lp > 0 && Wp > 0)) return base;
  // orientation applies to grid/brick rows only; the diagonal is defined by its 45° rotation (legacy semantics)
  const lat = latticeFor(pat, Lp, Wp, pat.id === 'diagonal' ? 'horizontal' : band.orientation ?? 'horizontal');
  const origin: P = band.origin ?? [0, 0];
  const rot = (band.rotationDeg ?? 0) + patternRotation(pat);
  const M = rotationAbout(rot, [0, 0]);
  const toSurface: Affine = { ...M, e: origin[0], f: origin[1] };          // pattern → surface
  const toPattern = invert(toSurface);
  const fullRatio = opts.fullRatio ?? 0.995;
  const rule = opts.minCut ?? DEFAULT_MIN_CUT;
  const product = band.product ?? '';

  // region bbox in the pattern frame
  const rb = region.map(s => bboxOf(s.outer)).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])] as Box);
  const pc = ([[rb[0], rb[1]], [rb[2], rb[1]], [rb[2], rb[3]], [rb[0], rb[3]]] as P[]).map(p => apply(toPattern, p));
  const pb = bboxOf(pc);
  const mb = bboxOf(lat.motif.flatMap(m => m.ring));
  // lattice points P with P + motif ∩ pb ≠ ∅  ⇔  P ∈ [pb.min − mb.max, pb.max − mb.min]
  const lo: P = [pb[0] - mb[2], pb[1] - mb[3]], hi: P = [pb[2] - mb[0], pb[3] - mb[1]];
  const det = lat.a[0] * lat.b[1] - lat.a[1] * lat.b[0];
  const toMN = (p: P): P => [(p[0] * lat.b[1] - p[1] * lat.b[0]) / det, (lat.a[0] * p[1] - lat.a[1] * p[0]) / det];
  const mn = ([[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]] as P[]).map(toMN);
  const m0 = Math.floor(Math.min(...mn.map(p => p[0]))) - 1, m1 = Math.ceil(Math.max(...mn.map(p => p[0]))) + 1;
  const n0 = Math.floor(Math.min(...mn.map(p => p[1]))) - 1, n1 = Math.ceil(Math.max(...mn.map(p => p[1]))) + 1;

  const index = new EdgeIndex(region, Math.max(200, Math.min(Lp, Wp)));
  const cellArea = lat.motif.map(m => Math.abs(signedArea(m.ring)));
  const out: Piece[] = [];
  let fullCells = 0, cutCells = 0;
  for (let n = n0; n <= n1; n++) {
    for (let m = m0; m <= m1; m++) {
      const L: P = [m * lat.a[0] + n * lat.b[0], m * lat.a[1] + n * lat.b[1]];
      for (let k = 0; k < lat.motif.length; k++) {
        const mt = lat.motif[k];
        const ring = mt.ring.map(p => apply(toSurface, [p[0] + L[0], p[1] + L[1]]));
        const cb = bboxOf(ring);
        if (!boxesOverlap(cb, rb)) continue;
        const id = lat.rowBased ? `r${n}c${m + Math.floor(n * lat.offset + 1e-9)}` : `r${n}c${m}${mt.tag}`;
        // surface → tile frame: toTile ∘ (−L) ∘ toPattern
        const toTile = composeToTile(mt.toTile, L, toPattern);
        let parts: Shape[];
        if (!index.touches(cb)) {
          const c = apply(toSurface, centroidOf(mt.ring, L));
          if (!index.inside(c)) continue;
          parts = [{ outer: ring, holes: [] }];
        } else {
          parts = intersectRing(region, ring).filter(s => shapeArea(s) >= 1);
        }
        if (!parts.length) continue;
        const total = parts.reduce((a, s) => a + shapeArea(s), 0);
        if (total < 1) continue;
        const full = parts.length === 1 && total >= cellArea[k] * fullRatio;
        if (full) fullCells++; else cutCells++;
        // cell extent in the tile frame over all parts (legacy cut size)
        const tb = bboxOf(parts.flatMap(s => s.outer.map(p => apply(toTile, p))));
        const cellDims: [number, number] = [tb[2] - tb[0], tb[3] - tb[1]];
        parts.forEach((shape, i) => {
          const pid = i === 0 ? id : `${id}~${i + 1}`;
          const tr = shape.outer.map(p => apply(toTile, p));
          const b = bboxOf(tr);
          const fx = mt.full[0], fy = mt.full[1], hj = joint / 2;
          const net: [number, number] = [Math.max(0, Math.min(b[2], fx - hj) - Math.max(b[0], hj)), Math.max(0, Math.min(b[3], fy - hj) - Math.max(b[1], hj))];
          const tol = hj + 0.5;
          let axes: [boolean, boolean] = [b[2] - b[0] < fx - tol, b[3] - b[1] < fy - tol];
          if (!full && !axes[0] && !axes[1]) axes = (fx - (b[2] - b[0])) / fx >= (fy - (b[3] - b[1])) / fy ? [true, false] : [false, true];
          const fullTile: [number, number] = [fx - joint, fy - joint];
          let minDim = Infinity, small = false;
          if (!full) for (const ax of [0, 1] as const) if (axes[ax]) {
            minDim = Math.min(minDim, net[ax]);
            if (net[ax] < minCutFor(fullTile[ax], rule)) small = true;
          }
          out.push({
            id: pid, cell: id, band: band.id, product, shape: opts.countsOnly ? { outer: [], holes: [] } : shape, area_mm2: shapeArea(shape), full,
            rotated: mt.rotated, cellDims, cutDims: net, cutAxes: full ? [false, false] : axes, minDim: full ? 0 : r1(minDim === Infinity ? 0 : minDim), small: !full && small,
            kind: full ? 'straight' : cutKind(shape, toTile), part: i + 1, parts: parts.length, ...(i > 0 ? { reuseOf: id } : {}),
            rotationDeg: rot + (mt.rotated ? 90 : 0), toTile,
          });
        });
      }
    }
  }
  return { ...base, pieces: out, pitch: [Lp, Wp], pattern: pat, cellArea: cellArea[0], fullCells, cutCells };
}

function centroidOf(r: Ring, L: P): P {
  let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; }
  return [x / r.length + L[0], y / r.length + L[1]];
}
function composeToTile(t: Affine, L: P, toPattern: Affine): Affine {
  // q = toPattern(p) − L ; result = t(q)
  const sh: Affine = { ...toPattern, e: toPattern.e - L[0], f: toPattern.f - L[1] };
  return { a: t.a * sh.a + t.c * sh.b, b: t.b * sh.a + t.d * sh.b, c: t.a * sh.c + t.c * sh.d, d: t.b * sh.c + t.d * sh.d, e: t.a * sh.e + t.c * sh.f + t.e, f: t.b * sh.e + t.d * sh.f + t.f };
}

/** Kind of a cut part, judged in the tile frame. */
export function cutKind(s: Shape, toTile: Affine): CutKind {
  if (s.holes.length) return 'notch';
  const r = cleanRing(s.outer.map(p => apply(toTile, p)), 1e-4);
  const ortho = r.every((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) < 1e-4 || Math.abs(p[1] - q[1]) < 1e-4; });
  if (ortho) return r.length <= 4 ? 'straight' : r.length === 6 ? 'L' : 'notch';
  return r.length <= 5 ? 'diagonal' : 'complex';
}

/** Lay out every band of a surface; cut pieces get C1, C2 … labels in reading order (bottom row first, left → right). */
export function layoutSurface(s: SurfaceInput, bands: readonly BandSpec[], opts: LayoutOptions = {}): SurfaceLayout {
  const region = surfaceRegion(s);
  const area = region.reduce((a, x) => a + shapeArea(x), 0);
  const out = bands.map(b => layoutBand(bandRegion(region, b.from_mm, b.to_mm), b, opts));
  labelCuts(out.flatMap(b => b.pieces));
  return { surface: s.id, region, area_mm2: area, bands: out };
}

export function labelCuts(pieces: Piece[]): void {
  const cuts = pieces.filter(p => !p.full);
  const key = (p: Piece) => { const b = bboxOf(p.shape.outer.length ? p.shape.outer : [[0, 0]]); return [Math.round(b[1]), Math.round(b[0])]; };
  const keyed = cuts.map(p => ({ p, k: key(p) })).sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || (x.p.id < y.p.id ? -1 : x.p.id > y.p.id ? 1 : 0));
  keyed.forEach((x, i) => { x.p.label = `C${i + 1}`; });
}

/** Contract outline of a piece (holes bridged into one ring, 0.1 mm). */
export const pieceOutline = (p: Piece): Ring => keyhole(p.shape).map(q => [r1(q[0]), r1(q[1])] as P);

/** Visible tile of a piece (cell shrunk by half a joint, clipped to the part) – for drawings and 3D. */
export function visibleTile(p: Piece, joint: number, full: [number, number]): Shape[] {
  if (joint <= 0) return [p.shape];
  const back = invert(p.toTile), hj = joint / 2;
  const inner = [[hj, hj], [full[0] - hj, hj], [full[0] - hj, full[1] - hj], [hj, full[1] - hj]].map(q => apply(back, q as P));
  const r = signedArea(inner) < 0 ? inner.reverse() : inner;
  return intersectRing([p.shape], r);
}

/** Legacy-style grouped cut list: cut sizes rounded to `round` mm with counts (most frequent first). */
export function cutList(pieces: readonly Piece[], round = 5, dims: 'cell' | 'cut' = 'cell'): { size: [number, number]; count: number }[] {
  const g = new Map<string, { size: [number, number]; count: number }>();
  const seen = new Set<string>();
  for (const p of pieces) {
    if (p.full) continue;
    if (dims === 'cell') { if (seen.has(p.cell)) continue; seen.add(p.cell); }
    const d = dims === 'cell' ? p.cellDims : p.cutDims;
    const size: [number, number] = [Math.round(r1(d[0]) / round) * round, Math.round(r1(d[1]) / round) * round];
    const k = size.join('x'); const e = g.get(k); if (e) e.count++; else g.set(k, { size, count: 1 });
  }
  return [...g.values()].sort((a, b) => b.count - a.count || a.size[0] - b.size[0] || a.size[1] - b.size[1]);
}
