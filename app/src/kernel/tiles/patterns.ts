// PatternLibrary (E31-F01-S04): laying patterns as a periodic lattice + motif, parameterised by tile size and joint.
// A pattern definition is plain data, shared across components (the PatternLibrary@1 contract carries the built-in
// kinds; `unit` adds custom repeat units). Every motif tile is described in the PATTERN frame with its own tile
// frame (an affine map pattern → tile, where the full tile cell is [0, L'] × [0, W'], L' = length + joint).
import type { Affine, P, Ring } from './geom';

/** A length written as cL·L' + cW·W' (L', W' = tile pitch: size + joint), so a custom unit scales with the tile. */
export type LenExpr = number | [number, number];
export interface CustomUnit {
  /** Lattice vectors of the repeat unit. */
  a: [LenExpr, LenExpr];
  b: [LenExpr, LenExpr];
  /** Tiles of one repeat unit: lower-left corner and rotation (0: L' along u, 90: L' along v). */
  tiles: { at: [LenExpr, LenExpr]; rot: 0 | 90 }[];
}

export type PatternKind = 'grid' | 'brick' | 'herringbone' | 'chevron' | 'custom';
export interface PatternDef {
  id: string;
  name: { pl: string; en: string };
  kind: PatternKind;
  /** brick: row offset as a fraction of the tile length (½ → 0.5, ⅓ → 1/3). */
  offset?: number;
  /** chevron: cut angle of the boards (deg, default 45). */
  angleDeg?: number;
  /** custom repeat unit. */
  unit?: CustomUnit;
  /** Default waste allowance for ordering (%), by experience per pattern. */
  wastePct?: number;
}

export const BUILTIN_PATTERNS: readonly PatternDef[] = [
  { id: 'grid', name: { pl: 'Układ prosty (spoiny w krzyż)', en: 'Grid (stack bond)' }, kind: 'grid', wastePct: 10 },
  { id: 'brick-1/2', name: { pl: 'Przesunięcie o ½ płytki', en: 'Brick ½ offset' }, kind: 'brick', offset: 0.5, wastePct: 10 },
  { id: 'brick-1/3', name: { pl: 'Przesunięcie o ⅓ płytki', en: 'Brick ⅓ offset' }, kind: 'brick', offset: 1 / 3, wastePct: 12 },
  { id: 'herringbone', name: { pl: 'Jodełka', en: 'Herringbone' }, kind: 'herringbone', wastePct: 15 },
  { id: 'chevron', name: { pl: 'Jodełka francuska (chevron)', en: 'Chevron' }, kind: 'chevron', angleDeg: 45, wastePct: 18 },
  { id: 'diagonal', name: { pl: 'Karo (45°)', en: 'Diagonal (45°)' }, kind: 'grid', wastePct: 15 },
  { id: 'basketweave', name: { pl: 'Koszyk (2+2)', en: 'Basketweave (2+2)' }, kind: 'custom', wastePct: 12,
    // two horizontal tiles stacked next to two vertical ones; needs L' = 2·W' to close without gaps
    unit: { a: [[1, 2], 0], b: [[1, 0], [1, 0]], tiles: [{ at: [0, 0], rot: 0 }, { at: [0, [0, 1]], rot: 0 }, { at: [[1, 0], 0], rot: 90 }, { at: [[1, 1], 0], rot: 90 }] } },
];

/** Rotation applied by a pattern id on top of the band rotation (the diagonal is a grid at 45°). */
export const patternRotation = (p: PatternDef): number => (p.id === 'diagonal' ? 45 : 0);

export function findPattern(id: string | undefined, extra: readonly PatternDef[] = []): PatternDef | undefined {
  if (!id) return undefined;
  return extra.find(p => p.id === id) ?? BUILTIN_PATTERNS.find(p => p.id === id) ?? LEGACY_ALIASES[id];
}
/** Pattern ids used by the legacy engine and the PatternLibrary@1 'kind' names. */
const LEGACY_ALIASES: Record<string, PatternDef> = {
  stack: BUILTIN_PATTERNS[0], offset_1_2: BUILTIN_PATTERNS[1], offset_1_3: BUILTIN_PATTERNS[2],
};

/** PatternLibrary@1 record → PatternDef (custom units are not representable in 1.0 – they stay local). */
export function fromLibraryRecord(r: { id: string; name: string; kind: PatternKind; offset?: number; angleDeg?: number }): PatternDef {
  return { id: r.id, name: { pl: r.name, en: r.name }, kind: r.kind, ...(r.offset !== undefined ? { offset: r.offset } : {}), ...(r.angleDeg !== undefined ? { angleDeg: r.angleDeg } : {}) };
}

export interface MotifTile {
  ring: Ring;                // in the pattern frame, relative to the lattice point
  toTile: Affine;            // pattern frame (relative to the lattice point) → tile frame
  rotated: boolean;          // L' runs along v
  full: [number, number];    // extent of the full cell in the tile frame
  tag: string;               // '' for single-motif patterns, 'a', 'b', … otherwise
}
export interface Lattice { a: P; b: P; motif: MotifTile[]; rowBased: boolean; offset: number }

const ident = (e: number, f: number): Affine => ({ a: 1, b: 0, c: 0, d: 1, e: -e, f: -f });
/** Pattern → tile frame for a tile rotated by 90° whose lower-left corner is (x, y): tile x runs along +v. */
const rot90 = (x: number, y: number, W: number): Affine => ({ a: 0, b: -1, c: 1, d: 0, e: -y, f: x + W });
const rectRing = (x: number, y: number, w: number, h: number): Ring => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/**
 * Lattice for a pattern with tile pitch L' × W' (size + joint). `orientation: 'vertical'` swaps the tile for the
 * grid and brick patterns (tiles standing, rows stay horizontal – the legacy meaning), other patterns use rotation.
 */
export function latticeFor(p: PatternDef, Lp: number, Wp: number, orientation: 'horizontal' | 'vertical' = 'horizontal'): Lattice {
  const lx = (v: LenExpr) => (typeof v === 'number' ? v : v[0] * Lp + v[1] * Wp);
  if (p.kind === 'grid' || p.kind === 'brick') {
    const vert = orientation === 'vertical';
    const L = vert ? Wp : Lp, W = vert ? Lp : Wp;
    const s = p.kind === 'brick' ? (p.offset ?? 0.5) : 0;
    const tile: MotifTile = vert
      ? { ring: rectRing(0, 0, L, W), toTile: rot90(0, 0, L), rotated: true, full: [Lp, Wp], tag: '' }
      : { ring: rectRing(0, 0, L, W), toTile: ident(0, 0), rotated: false, full: [Lp, Wp], tag: '' };
    return { a: [L, 0], b: [s * L, W], motif: [tile], rowBased: true, offset: s };
  }
  if (p.kind === 'herringbone') {
    // legacy lattice: vectors (W, W) and (L, −L); horizontal [0,L]×[0,W] and vertical [0,W]×[W,W+L]
    return {
      a: [Wp, Wp], b: [Lp, -Lp], rowBased: false, offset: 0,
      motif: [
        { ring: rectRing(0, 0, Lp, Wp), toTile: ident(0, 0), rotated: false, full: [Lp, Wp], tag: 'a' },
        { ring: rectRing(0, Wp, Wp, Lp), toTile: rot90(0, Wp, Wp), rotated: true, full: [Lp, Wp], tag: 'b' },
      ],
    };
  }
  if (p.kind === 'chevron') {
    const al = ((p.angleDeg ?? 45) * Math.PI) / 180, ca = Math.cos(al), ta = Math.tan(al);
    const a = Lp * ca, h = Wp / ca;          // horizontal reach of a board, height of its vertical (spine) edge
    // left board rises to the spine, right board falls from it; columns of period h, unit width 2a
    const left: Ring = [[0, 0], [a, a * ta], [a, a * ta + h], [0, h]];
    const right: Ring = [[a, a * ta], [2 * a, 0], [2 * a, h], [a, a * ta + h]];
    // tile frames: x along the long edge, y perpendicular (the cut-dimension frame of a parallelogram board)
    const frame = (o: P, dir: P): Affine => { const [ux, uy] = dir, vx = -uy, vy = ux; return { a: ux, b: vx, c: uy, d: vy, e: -(ux * o[0] + uy * o[1]), f: -(vx * o[0] + vy * o[1]) }; };
    const fl = frame([0, 0], [ca, Math.sin(al)]), fr = frame([a, a * ta + h], [ca, -Math.sin(al)]);
    return {
      a: [2 * a, 0], b: [0, h], rowBased: false, offset: 0,
      motif: [
        { ring: left, toTile: fl, rotated: false, full: [Lp + h * Math.sin(al), Wp], tag: 'a' },
        { ring: right, toTile: fr, rotated: false, full: [Lp + h * Math.sin(al), Wp], tag: 'b' },
      ],
    };
  }
  // custom repeat unit
  const u = p.unit;
  if (!u || !u.tiles.length) return latticeFor({ ...p, kind: 'grid' }, Lp, Wp, orientation);
  return {
    a: [lx(u.a[0]), lx(u.a[1])], b: [lx(u.b[0]), lx(u.b[1])], rowBased: false, offset: 0,
    motif: u.tiles.map((t, i) => {
      const x = lx(t.at[0]), y = lx(t.at[1]), tag = String.fromCharCode(97 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');
      return t.rot === 90
        ? { ring: rectRing(x, y, Wp, Lp), toTile: rot90(x, y, Wp), rotated: true, full: [Lp, Wp] as [number, number], tag }
        : { ring: rectRing(x, y, Lp, Wp), toTile: ident(x, y), rotated: false, full: [Lp, Wp] as [number, number], tag };
    }),
  };
}

/** Pattern check: the motif area equals the unit cell area (a necessary condition for a gap-free tiling). */
export function latticeCovers(l: Lattice): boolean {
  const cell = Math.abs(l.a[0] * l.b[1] - l.a[1] * l.b[0]);
  const area = l.motif.reduce((s, m) => { let a = 0; const r = m.ring; for (let i = 0; i < r.length; i++) { const q = r[(i + 1) % r.length]; a += r[i][0] * q[1] - q[0] * r[i][1]; } return s + Math.abs(a) / 2; }, 0);
  return Math.abs(cell - area) <= 1e-6 * Math.max(cell, 1);
}
