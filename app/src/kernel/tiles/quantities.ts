// Quantities per product (E19-F03-S01) and offcut reuse. Pure functions over laid pieces; every number carries a
// readable derivation so the tiler and the owner can check it.
import type { Piece } from './layout';

export interface ProductInfo {
  id: string;
  kind: string;                       // tile, board, laminate, paint, wallpaper, … (types/cladding ProductKind)
  length_mm?: number;
  width_mm?: number;
  thickness_mm?: number;
  pack?: { pcs?: number; m2?: number; l?: number; kg?: number };
  /** paint: m² per litre per coat (default 10); plaster: kg per m² (default 2). */
  coverage?: number;
  coats?: number;
}

/**
 * Offcut reuse (deterministic first-fit decreasing): a straight cut along one tile axis leaves the rest of the tile
 * (length − cut − kerf). Later straight cuts of the same product, the same axis and the same uncut width fit into it.
 * Sets `reuseOf` on the reusing pieces; returns the number of tiles saved.
 */
export function assignReuse(pieces: Piece[], opts: { kerf_mm?: number; minOffcut_mm?: number; tileOf: (p: Piece) => [number, number] | undefined }): number {
  const kerf = opts.kerf_mm ?? 3, minOff = opts.minOffcut_mm ?? 50;
  const cand = pieces.filter(p => !p.full && p.part === 1 && p.parts === 1 && p.kind === 'straight' && p.cutAxes[0] !== p.cutAxes[1] && !p.reuseOf);
  const groups = new Map<string, Piece[]>();
  for (const p of cand) {
    const t = opts.tileOf(p); if (!t) continue;
    const ax = p.cutAxes[0] ? 0 : 1;
    const other = Math.round(p.cutDims[1 - ax]);
    if (Math.abs(other - t[1 - ax]) > 1) continue;                 // the uncut side must be a full tile side
    const k = `${p.product}|${ax}|${t[0]}x${t[1]}`;
    const l = groups.get(k); if (l) l.push(p); else groups.set(k, [p]);
  }
  let saved = 0;
  for (const [k, list] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const ax = Number(k.split('|')[1]);
    list.sort((a, b) => b.cutDims[ax] - a.cutDims[ax] || (a.id < b.id ? -1 : 1));
    const offcuts: { len: number; src: string }[] = [];
    for (const p of list) {
      const need = p.cutDims[ax];
      const t = opts.tileOf(p)!;
      const o = offcuts.find(x => x.len >= need);
      if (o) { p.reuseOf = o.src; o.len -= need + kerf; saved++; continue; }
      const rest = t[ax] - need - kerf;
      if (rest >= minOff) offcuts.push({ len: rest, src: p.id });
    }
  }
  return saved;
}

export interface TileQuantity {
  product: string;
  area_m2: number;
  fullPieces: number;
  cutPieces: number;
  smallCuts: number;
  reused: number;
  /** tiles needed for the layout: full + cut − reused offcuts */
  pieces: number;
  /** order quantity: max(layout tiles, ⌈area × (1 + waste) / tile coverage⌉) */
  order: number;
  boxes?: number;
  wastePct: number;
  adhesive_kg?: number;
  grout_kg?: number;
  derivation: string;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
/** Adhesive kg/m² by the tile's long side (notched trowel; large formats back-buttered). */
export const adhesiveRate = (longSide: number): number => (longSide >= 600 ? 6.5 : longSide >= 300 ? 5 : 3.5);
/** Grout kg/m² = (L + W) / (L · W) · joint · depth · 1.6 (L, W, joint, depth in mm). */
export const groutRate = (L: number, W: number, joint: number, depth: number): number => ((L + W) / (L * W)) * joint * depth * 1.6;

/** Tiles in a layout, counted per lattice cell (a tile cut into several parts is one tile): full, cut, cut tiles
 *  taken from offcuts, and too-narrow parts. Every tile count shown to the user comes from here (#868). */
export function layoutCounts(pieces: readonly Pick<Piece, 'band' | 'cell' | 'full' | 'small' | 'part' | 'reuseOf'>[]): { full: number; cut: number; reused: number; small: number } {
  const cells = new Map<string, { full: boolean; reused: boolean }>();
  let small = 0;
  for (const p of pieces) {
    const key = `${p.band}|${p.cell}`;
    const c = cells.get(key) ?? { full: p.full, reused: true };
    if (p.part === 1) c.reused = !!p.reuseOf;
    cells.set(key, c);
    if (p.small) small++;
  }
  let full = 0, cut = 0, reused = 0;
  for (const c of cells.values()) { if (c.full) full++; else { cut++; if (c.reused) reused++; } }
  return { full, cut, reused, small };
}

export function tileQuantity(product: ProductInfo, pieces: readonly Piece[], area_mm2: number, opts: { joint_mm: number; wastePct: number }): TileQuantity {
  const { full, cut, reused, small } = layoutCounts(pieces);
  const L = product.length_mm ?? 0, W = product.width_mm ?? 0, j = opts.joint_mm;
  const coverage = (L + j) * (W + j) / 1e6;
  const area = area_mm2 / 1e6;
  const tiles = full + cut - reused;
  const byArea = coverage > 0 ? Math.ceil(area * (1 + opts.wastePct / 100) / coverage - 1e-9) : 0;
  // m5 (acceptance-5): the waste allowance applies to the tiles in the layout too, rounded UP (24 × 1.10 = 26.4 → 27)
  const byLayout = Math.ceil(tiles * (1 + opts.wastePct / 100) - 1e-9);
  const order = Math.max(byLayout, byArea);
  const pack = product.pack;
  const boxes = pack?.pcs ? Math.ceil(order / pack.pcs) : pack?.m2 && coverage ? Math.ceil((order * L * W / 1e6) / pack.m2 - 1e-9) : undefined;
  const depth = Math.max(2, (product.thickness_mm ?? 9) - 1);
  const isTile = ['tile', 'stone', 'veneer'].includes(product.kind);
  const adhesive = isTile && L ? r1(area * adhesiveRate(Math.max(L, W))) : undefined;
  const grout = isTile && L && W && j > 0 ? r1(area * groutRate(L, W, j, depth)) : undefined;
  const derivation = [
    `${r2(area)} m² netto; ${full} całych + ${cut} docinanych${reused ? ` − ${reused} z odzysku` : ''} = ${tiles} szt. w układzie`,
    `zamówienie = max(⌈${tiles} × ${(1 + opts.wastePct / 100).toFixed(2)}⌉ = ${byLayout}, ⌈${r2(area)} × ${(1 + opts.wastePct / 100).toFixed(2)} / ${coverage.toFixed(4)} m²⌉ = ${byArea}) = ${order} szt.`,
    boxes !== undefined ? (pack?.pcs ? `opakowania ⌈${order} / ${pack.pcs}⌉ = ${boxes}` : `opakowania ⌈${r2(order * L * W / 1e6)} m² / ${pack?.m2} m²⌉ = ${boxes}`) : 'brak danych opakowania',
    adhesive !== undefined ? `klej ${adhesiveRate(Math.max(L, W))} kg/m² × ${r2(area)} = ${adhesive} kg` : '',
    grout !== undefined ? `fuga (L+W)/(L·W)·${j}·${depth}·1,6 × ${r2(area)} = ${grout} kg` : '',
  ].filter(Boolean).join('; ');
  return {
    product: product.id, area_m2: r2(area), fullPieces: full, cutPieces: cut, smallCuts: small, reused, pieces: tiles, order,
    ...(boxes !== undefined ? { boxes } : {}), wastePct: opts.wastePct,
    ...(adhesive !== undefined ? { adhesive_kg: adhesive } : {}), ...(grout !== undefined ? { grout_kg: grout } : {}), derivation,
  };
}

/** Paint: m² and litres with coats (coverage m²/l per coat). */
export function paintQuantity(area_mm2: number, coats = 2, coverage = 10, wastePct = 5): { area_m2: number; litres: number; derivation: string } {
  const a = area_mm2 / 1e6, l = Math.ceil(a * coats * (1 + wastePct / 100) / coverage * 10) / 10;
  return { area_m2: r2(a), litres: l, derivation: `${r2(a)} m² × ${coats} warstwy × ${(1 + wastePct / 100).toFixed(2)} / ${coverage} m²/l = ${l} l` };
}
/** Decorative plaster: kg from consumption (kg/m²). */
export function plasterQuantity(area_mm2: number, rate = 2, wastePct = 5): { area_m2: number; kg: number; derivation: string } {
  const a = area_mm2 / 1e6, kg = Math.ceil(a * rate * (1 + wastePct / 100) * 10) / 10;
  return { area_m2: r2(a), kg, derivation: `${r2(a)} m² × ${rate} kg/m² × ${(1 + wastePct / 100).toFixed(2)} = ${kg} kg` };
}
/** Skirting: perimeter minus door widths; pieces of `length` mm with waste. */
export function skirtingQuantity(perimeter_mm: number, doorWidths_mm: readonly number[], length = 2500, wastePct = 10): { length_m: number; pieces: number; derivation: string } {
  const doors = doorWidths_mm.reduce((a, b) => a + b, 0);
  const L = Math.max(0, perimeter_mm - doors) / 1000;
  const pcs = Math.ceil(L * 1000 * (1 + wastePct / 100) / length - 1e-9);
  return { length_m: r2(L), pieces: pcs, derivation: `obwód ${r2(perimeter_mm / 1000)} m − drzwi ${r2(doors / 1000)} m = ${r2(L)} m; ⌈${r2(L)} × ${(1 + wastePct / 100).toFixed(2)} / ${length / 1000} m⌉ = ${pcs} szt.` };
}
