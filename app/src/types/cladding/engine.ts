// Cladding evaluation: resolves surfaces (connected SurfaceSet or free-form), products (ProductRef inputs + local
// catalogue) and the option designs into kernel/tiles layouts, then into the published contracts. Shared by
// compute (outputs) and the editor (live canvas), so both always show the same numbers.
import type { FinishLayout, SurfaceFinish } from '../../contracts/r2';
import type { ProductRef } from '../../contracts/library';
import type { SurfaceSet } from '../../contracts/building';
import type { PatternLibrary } from '../../contracts/library';
import type { BandSpec, LayoutOptions, Piece, PatternDef, ProductInfo, Ring, SurfaceLayout } from '../../kernel/tiles';
import {
  assignReuse, bboxOf, findPattern, fromLibraryRecord, layoutSurface, paintQuantity, pieceOutline, plasterQuantity,
  skirtingQuantity, tileQuantity,
} from '../../kernel/tiles';
import type { ResolvedInputs } from '../../sdk';
import type { BandDesign, CladdingPart, OptionDef, OptionsPart, SurfaceDesign } from './model';
import { freeUrn } from './model';

type Status = 'measured' | 'ordered' | 'project' | 'assumed' | 'derived' | 'to_verify';
const WEAK: Record<Status, number> = { to_verify: 0, assumed: 1, project: 2, ordered: 3, measured: 4, derived: 5 };
export const weakest = (xs: (Status | undefined)[]): Status => xs.reduce<Status>((a, s) => (s && WEAK[s] < WEAK[a] ? s : a), 'derived');

export interface SurfaceRec {
  urn: string; room: string; kind: 'floor' | 'wall' | 'ceiling' | 'reveal'; name: string;
  outline: Ring; holes: Ring[];
  openings: { urn: string; x: number; y: number; w: number; h: number }[];
  status: Status; perimeter_m?: number; free: boolean;
  frame3d?: { origin: [number, number, number]; u: [number, number, number]; v: [number, number, number] };
}
export interface ProductRec extends ProductInfo { name: string; color: string; status: Status; source: 'library' | 'local'; price?: { amount: number; unit: string } }

const shortName = (urn: string) => urn.split('#').pop() ?? urn;

/** Surfaces the component works on: the connected SurfaceSet (optionally filtered to one room) + free-form ones. */
export function surfacesOf(part: CladdingPart, inputs: ResolvedInputs | undefined): SurfaceRec[] {
  const sets = (inputs?.surfaces ?? []).map(x => x.payload as SurfaceSet | undefined).filter((x): x is SurfaceSet => !!x && Array.isArray(x.surfaces));
  const out: SurfaceRec[] = [];
  for (const set of sets) for (const s of set.surfaces) {
    if (part.room && s.room !== part.room && shortName(s.room) !== shortName(part.room)) continue;
    out.push({
      urn: s.urn, room: s.room, kind: s.kind, name: shortName(s.urn), outline: s.polygon2d as Ring, holes: (s.holes ?? []) as Ring[],
      openings: (s as { openings?: SurfaceRec['openings'] }).openings ?? [], status: s.status as Status,
      ...((s as { perimeter_m?: number }).perimeter_m !== undefined ? { perimeter_m: (s as { perimeter_m?: number }).perimeter_m } : {}),
      ...(s.frame3d ? { frame3d: s.frame3d as SurfaceRec['frame3d'] } : {}), free: false,
    });
  }
  for (const f of part.surfaces) out.push({ urn: freeUrn(f.id), room: 'free', kind: f.kind, name: f.name, outline: f.outline as Ring, holes: f.holes as Ring[], openings: [], status: 'assumed', free: true });
  return out;
}

/** Rooms present in the connected surfaces (for the room picker). */
export function roomsOf(inputs: ResolvedInputs | undefined): string[] {
  const set = new Set<string>();
  for (const x of inputs?.surfaces ?? []) for (const s of (x.payload as SurfaceSet | undefined)?.surfaces ?? []) set.add(s.room);
  return [...set].sort();
}

const CLAD_CATEGORIES = ['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim', 'material', 'other'];
interface LibFinish { paint?: { coverage_m2_per_l: number; cans_l: number[]; hex?: string }; plaster?: { consumption_kg_m2: number; bag_kg: number }; wallpaper?: { roll_width_mm: number; roll_length_m: number };
  panel?: { module_width_mm: number; length_mm: number; gap_mm?: number }; board?: { length_mm: number; width_mm: number }; stone?: { slab_mm?: [number, number] };
  ceiling?: { board_mm: [number, number] }; trim?: { piece_length_mm: number; height_mm?: number } }

export function productsOf(part: CladdingPart, inputs: ResolvedInputs | undefined): ProductRec[] {
  const out: ProductRec[] = [];
  for (const x of inputs?.products ?? []) {
    // ProductRef 1.1: a Library publishes its whole catalogue in `products` (1.0: the single `product`)
    const pay = x.payload as (ProductRef & { products?: ProductRef['product'][] }) | undefined;
    const list = (pay?.products ?? (pay?.product ? [pay.product] : [])) as (ProductRef['product'] & { status?: Status; color?: string; category?: string })[];
    for (const p of list) {
    if (out.some(o => o.id === p.urn)) continue;
    if (p.category && !CLAD_CATEGORIES.includes(p.category)) continue;   // fittings/furniture are not claddings
    const x = p as typeof p & LibFinish;
    // library finish specs (paint, plaster/microcement, wallpaper, panels/slats, boards/LVT, stone, carpet, ceiling, trims) → cladding product
    const kind: ProductRec['kind'] = x.paint || p.category === 'paint' ? 'paint' : x.plaster || p.category === 'plaster' ? 'plaster'
      : x.trim || p.category === 'trim' ? 'skirting' : x.panel || p.category === 'panel' || p.category === 'wallpaper' || x.wallpaper ? 'panel'
        : x.board || p.category === 'board' || p.category === 'carpet' ? 'board' : p.actual_mm || x.stone || x.ceiling ? 'tile' : 'paint';
    const dims: number[] | undefined = x.board ? [x.board.length_mm, x.board.width_mm] : x.panel ? [x.panel.length_mm, x.panel.module_width_mm + (x.panel.gap_mm ?? 0)]
      : x.ceiling ? [Math.max(...x.ceiling.board_mm), Math.min(...x.ceiling.board_mm)] : x.wallpaper ? [x.wallpaper.roll_length_m * 1000, x.wallpaper.roll_width_mm]
        : x.trim ? [x.trim.piece_length_mm, x.trim.height_mm ?? 80]
          : p.actual_mm ? [Math.max(p.actual_mm.w, p.actual_mm.h), Math.min(p.actual_mm.w, p.actual_mm.h)] : x.stone?.slab_mm ? [Math.max(...x.stone.slab_mm), Math.min(...x.stone.slab_mm)] : undefined;
    const price = [...(p.prices ?? [])].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).at(-1);
    const coverage = x.paint ? x.paint.coverage_m2_per_l : x.plaster ? x.plaster.consumption_kg_m2 : undefined;
    const pack = p.pack ? { pcs: p.pack.pcs, ...(p.pack.m2 ? { m2: p.pack.m2 } : {}) } : x.paint ? { l: Math.max(...x.paint.cans_l) } : x.plaster ? { kg: x.plaster.bag_kg } : undefined;
    out.push({
      id: p.urn, name: p.name + (p.nominal && !p.name.includes(p.nominal) ? ` ${p.nominal}` : ''), kind, color: x.paint?.hex ?? p.color ?? defaultColor(kind), source: 'library',
      ...(dims && kind !== 'paint' && kind !== 'plaster' ? { length_mm: dims[0], width_mm: dims[1] } : {}), ...(p.thickness_mm ? { thickness_mm: p.thickness_mm } : {}),
      ...(pack ? { pack } : {}), ...(coverage ? { coverage } : {}),
      ...(price ? { price: { amount: price.amount, unit: price.unit } } : {}),
      status: p.status ?? ((pay as ProductRef).status as Status | undefined) ?? 'project',
    });
    }
  }
  for (const p of part.products) {
    if (out.some(o => o.id === p.id)) continue;
    out.push({ ...p, kind: p.kind, color: p.color ?? defaultColor(p.kind), status: 'project', source: 'local', ...(p.price ? { price: p.price } : {}) });
  }
  return out;
}
const defaultColor = (k: string) => ({ tile: '#E8E4DC', board: '#C8A27A', panel: '#D9D2C5', paint: '#F4F1EA', plaster: '#E2DDD3', skirting: '#FFFFFF' } as Record<string, string>)[k] ?? '#E8E4DC';

export function patternsOf(part: CladdingPart, inputs: ResolvedInputs | undefined): PatternDef[] {
  const lib = (inputs?.patterns ?? []).flatMap(x => (x.payload as PatternLibrary | undefined)?.patterns ?? []).map(fromLibraryRecord);
  return [...part.patterns.map(p => p as PatternDef), ...lib];
}

/** Engine band for a designed band (tile size from the product; boards: direction → +90°). */
export function bandSpec(b: BandDesign, products: readonly ProductRec[]): BandSpec {
  const p = products.find(x => x.id === b.product);
  const tile = p && p.length_mm && p.width_mm && ['tiles', 'boards', 'panel'].includes(b.kind) ? { length_mm: p.length_mm, width_mm: p.width_mm } : undefined;
  return {
    id: b.id, kind: b.kind, ...(b.product ? { product: b.product } : {}), from_mm: b.from_mm, to_mm: b.to_mm,
    ...(tile ? { tile } : {}), pattern: b.pattern, origin: b.origin, rotationDeg: b.rotationDeg + (b.direction === 'v' ? 90 : 0),
    orientation: b.orientation, joint_mm: b.joint.width_mm,
  };
}

export interface OptionLayout {
  option: OptionDef;
  surfaces: { rec: SurfaceRec; design?: SurfaceDesign; layout?: SurfaceLayout }[];
  quantities: ProductQuantity[];
  /** reused tile count etc. per option */
  totals: { pieces: number; cuts: number; small: number; boxes: number; area_m2: number; wastePct: number; unassigned: number };
}
export interface ProductQuantity {
  product: string; name: string; kind: string; unit: 'pcs' | 'm2' | 'l' | 'kg' | 'm';
  area_m2: number; qty: number; boxes?: number; wastePct: number; scope: string[]; derivation: string; status: Status;
  tiles?: ReturnType<typeof tileQuantity>; litres?: number; kg?: number; length_m?: number;
}

export interface EvalContext { part: CladdingPart; options: OptionsPart; surfaces: SurfaceRec[]; products: ProductRec[]; patterns: PatternDef[] }
export function evalContext(part: CladdingPart, options: OptionsPart, inputs: ResolvedInputs | undefined): EvalContext {
  return { part, options, surfaces: surfacesOf(part, inputs), products: productsOf(part, inputs), patterns: patternsOf(part, inputs) };
}

export const layoutOpts = (c: EvalContext): LayoutOptions => ({ minCut: c.part.minCut, patterns: c.patterns });

/** Lay out one surface of an option (used by the editor for previews with modified designs too). */
export function layoutOf(c: EvalContext, rec: Pick<SurfaceRec, 'urn' | 'kind' | 'outline' | 'holes'>, design: SurfaceDesign): SurfaceLayout {
  return layoutSurface({ id: rec.urn, kind: rec.kind, outline: rec.outline, holes: rec.holes }, design.bands.map(b => bandSpec(b, c.products)), layoutOpts(c));
}

export function wasteOf(b: BandDesign, c: EvalContext): number {
  return b.wastePct ?? findPattern(b.pattern, c.patterns)?.wastePct ?? 10;
}

export function layoutOption(c: EvalContext, option: OptionDef): OptionLayout {
  const surfaces = c.surfaces.map(rec => {
    const design = option.finishes.find(f => f.surface === rec.urn);
    return { rec, ...(design ? { design, layout: layoutOf(c, rec, design) } : {}) };
  });
  // offcut reuse across the whole room, per product (deterministic: surfaces in input order)
  const allPieces = surfaces.flatMap(s => s.layout?.bands.flatMap(b => b.pieces) ?? []);
  assignReuse(allPieces, { kerf_mm: c.part.kerf_mm, tileOf: p => { const pr = c.products.find(x => x.id === p.product); return pr?.length_mm && pr.width_mm ? [pr.length_mm, pr.width_mm] : undefined; } });
  return { option, surfaces, quantities: quantitiesOf(c, surfaces), totals: { pieces: 0, cuts: 0, small: 0, boxes: 0, area_m2: 0, wastePct: 0, unassigned: surfaces.filter(s => !s.design).length } };
}

function quantitiesOf(c: EvalContext, surfaces: OptionLayout['surfaces']): ProductQuantity[] {
  const by = new Map<string, { pieces: Piece[]; area: number; joint: number; waste: number; coats: number; scope: Set<string>; status: Status[] }>();
  for (const s of surfaces) {
    if (!s.layout || !s.design) continue;
    s.layout.bands.forEach((bl, i) => {
      const bd = s.design!.bands[i];
      if (!bd.product || bd.kind === 'none') return;
      const e = by.get(bd.product) ?? { pieces: [], area: 0, joint: 0, waste: 0, coats: 0, scope: new Set<string>(), status: [] };
      e.pieces.push(...bl.pieces); e.area += bl.area_mm2; e.joint = Math.max(e.joint, bd.joint.width_mm);
      e.waste = Math.max(e.waste, wasteOf(bd, c)); e.coats = Math.max(e.coats, bd.coats ?? 2); e.scope.add(s.rec.urn); e.status.push(s.rec.status);
      by.set(bd.product, e);
    });
  }
  const out: ProductQuantity[] = [];
  for (const [id, e] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const p = c.products.find(x => x.id === id);
    const name = p?.name ?? id, status = weakest([...e.status, p?.status ?? 'assumed']);
    const scope = [...e.scope];
    if (!p) { out.push({ product: id, name, kind: 'other', unit: 'm2', area_m2: round2(e.area / 1e6), qty: round2(e.area / 1e6), wastePct: 0, scope, derivation: 'brak produktu w katalogu – tylko powierzchnia', status: 'to_verify' }); continue; }
    if (p.kind === 'paint') { const q = paintQuantity(e.area, e.coats, p.coverage ?? 10); out.push({ product: id, name, kind: p.kind, unit: 'l', area_m2: q.area_m2, qty: q.litres, litres: q.litres, wastePct: 5, scope, derivation: q.derivation, status, ...(p.pack?.l ? { boxes: Math.ceil(q.litres / p.pack.l) } : {}) }); continue; }
    if (p.kind === 'plaster') { const q = plasterQuantity(e.area, p.coverage ?? 2); out.push({ product: id, name, kind: p.kind, unit: 'kg', area_m2: q.area_m2, qty: q.kg, kg: q.kg, wastePct: 5, scope, derivation: q.derivation, status, ...(p.pack?.kg ? { boxes: Math.ceil(q.kg / p.pack.kg) } : {}) }); continue; }
    if (!p.length_mm || !p.width_mm) { out.push({ product: id, name, kind: p.kind, unit: 'm2', area_m2: round2(e.area / 1e6), qty: round2(e.area / 1e6), wastePct: e.waste, scope, derivation: 'produkt bez wymiarów – tylko powierzchnia', status: 'to_verify' }); continue; }
    const t = tileQuantity(p, e.pieces, e.area, { joint_mm: e.joint, wastePct: e.waste });
    out.push({ product: id, name, kind: p.kind, unit: 'pcs', area_m2: t.area_m2, qty: t.order, ...(t.boxes !== undefined ? { boxes: t.boxes } : {}), wastePct: e.waste, scope, derivation: t.derivation, status, tiles: t });
  }
  // skirting along floors: perimeter minus door widths of the room's walls
  const sk = new Map<string, { len: number; doors: number[]; scope: string[]; h: number }>();
  for (const s of surfaces) {
    const k = s.design?.skirting;
    if (!k || s.rec.kind !== 'floor') continue;
    const per = s.rec.perimeter_m !== undefined ? s.rec.perimeter_m * 1000 : perimeterOf(s.rec.outline);
    const doors = c.surfaces.filter(w => w.kind === 'wall' && w.room === s.rec.room).flatMap(w => doorWidths(w));
    const e = sk.get(k.product) ?? { len: 0, doors: [], scope: [], h: k.height_mm };
    e.len += per; e.doors.push(...doors); e.scope.push(s.rec.urn); sk.set(k.product, e);
  }
  for (const [id, e] of sk) {
    const p = c.products.find(x => x.id === id);
    const q = skirtingQuantity(e.len, e.doors, p?.length_mm ?? 2500);
    out.push({ product: id, name: p?.name ?? id, kind: 'skirting', unit: 'm', area_m2: 0, qty: q.length_m, length_m: q.length_m, wastePct: 10, scope: e.scope, derivation: `${q.derivation} (listwa ${e.h} mm)`, status: weakest([p?.status ?? 'assumed']), boxes: q.pieces });
  }
  return out;
}

export function doorWidths(w: Pick<SurfaceRec, 'openings' | 'holes'>): number[] {
  if (w.openings.length) return w.openings.filter(o => o.y <= 1).map(o => o.w);
  return w.holes.map(h => bboxOf(h)).filter(b => b[1] <= 1).map(b => b[2] - b[0]);
}
const perimeterOf = (r: Ring) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
const round2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Deterministic per-piece texture seed. */
export function seedOf(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000; }

/** Option totals for the measures and the VariantSet. */
export function totalsOf(o: OptionLayout): OptionLayout['totals'] {
  const tiles = o.quantities.filter(q => q.tiles);
  const pieces = tiles.reduce((a, q) => a + q.tiles!.pieces, 0), cuts = tiles.reduce((a, q) => a + q.tiles!.cutPieces, 0);
  const small = tiles.reduce((a, q) => a + q.tiles!.smallCuts, 0), boxes = tiles.reduce((a, q) => a + (q.boxes ?? 0), 0);
  const area = tiles.reduce((a, q) => a + q.area_m2, 0);
  const wastePct = tiles.length ? round2(tiles.reduce((a, q) => a + q.wastePct * q.area_m2, 0) / Math.max(area, 1e-9)) : 0;
  return { pieces, cuts, small, boxes, area_m2: round2(area), wastePct, unassigned: o.totals.unassigned };
}

// ───────── single-slot memo: every output of one evaluation shares the layouts ─────────
let memo: { key: unknown[]; ctx: EvalContext; value: OptionLayout[] } | null = null;
/** `keys` are the raw (unparsed) part objects: identity of the stored parts and input payloads is the cache key. */
export function layoutAll(part: CladdingPart, options: OptionsPart, inputs: ResolvedInputs | undefined, keys: unknown[] = [part, options]): { ctx: EvalContext; layouts: OptionLayout[] } {
  const key = [...keys, ...(['surfaces', 'products', 'patterns'] as const).flatMap(p => (inputs?.[p] ?? []).map(x => x.payload))];
  if (memo && memo.key.length === key.length && memo.key.every((k, i) => k === key[i])) return { ctx: memo.ctx, layouts: memo.value };
  const ctx = evalContext(part, options, inputs);
  const layouts = options.options.map(o => { const l = layoutOption(ctx, o); l.totals = totalsOf(l); return l; });
  memo = { key, ctx, value: layouts };
  return { ctx, layouts };
}

// ───────── contracts ─────────
export function finishLayout(ctx: EvalContext, layouts: OptionLayout[]): FinishLayout {
  const finishes: SurfaceFinish[] = [];
  for (const ol of layouts) for (const s of ol.surfaces) {
    if (!s.design || !s.layout) continue;
    const pieces = s.layout.bands.flatMap(b => b.pieces).map(p => ({
      id: p.id, outline: pieceOutline(p), full: p.full,
      ...(p.full ? {} : { cut: { minDim_mm: r1(p.minDim), small: p.small, kind: p.kind, ...(p.reuseOf ? { reuseOf: p.reuseOf } : {}) } }),
      product: p.product, rotationDeg: r1(p.rotationDeg), seed: seedOf(`${s.rec.urn}|${p.band}|${p.id}`),
    }));
    const prods = [...new Set(s.design.bands.map(b => b.product).filter((x): x is string => !!x))];
    const quantities = prods.flatMap(pid => {
      const p = ctx.products.find(x => x.id === pid);
      const bands = s.design!.bands.map((b, i) => ({ b, l: s.layout!.bands[i] })).filter(x => x.b.product === pid);
      const area = bands.reduce((a, x) => a + x.l.area_mm2, 0);
      const ps = bands.flatMap(x => x.l.pieces);
      if (!p || !p.length_mm || !p.width_mm || !ps.length) return [{ product: pid, area_m2: round2(area / 1e6), pieces: 0, fullPieces: 0, cutPieces: 0, smallCuts: 0, wastePct: 0 }];
      const q = tileQuantity(p, ps, area, { joint_mm: Math.max(...bands.map(x => x.b.joint.width_mm)), wastePct: Math.max(...bands.map(x => wasteOf(x.b, ctx))) });
      return [{ product: pid, area_m2: q.area_m2, pieces: q.pieces, fullPieces: q.fullPieces, cutPieces: q.cutPieces, smallCuts: q.smallCuts, ...(q.boxes !== undefined ? { boxes: q.boxes } : {}), wastePct: q.wastePct, ...(q.adhesive_kg !== undefined ? { adhesive_kg: q.adhesive_kg } : {}), ...(q.grout_kg !== undefined ? { grout_kg: q.grout_kg } : {}) }];
    });
    const prodStatus = prods.map(pid => ctx.products.find(x => x.id === pid)?.status ?? 'to_verify');
    finishes.push({
      surface: s.rec.urn, room: s.rec.room, option: ol.option.id, outline: s.rec.outline.map(p => [r1(p[0]), r1(p[1])] as [number, number]),
      holes: s.rec.holes.map(h => h.map(p => [r1(p[0]), r1(p[1])] as [number, number])),
      bands: s.design.bands.map(b => ({
        id: b.id, kind: b.kind, ...(b.product ? { product: b.product } : {}), from_mm: b.from_mm, to_mm: b.to_mm, pattern: b.pattern,
        origin: b.origin, rotationDeg: b.rotationDeg, joint: { width_mm: b.joint.width_mm, color: b.joint.color }, ...(b.direction ? { direction: b.direction } : {}),
      })),
      pieces, startCorner: 'N1', quantities, status: weakest([s.rec.status, ...prodStatus]),
    });
  }
  const st = finishes.length ? weakest(finishes.map(f => f.status as Status)) : undefined;
  return { options: ctx.options.options.map(o => ({ id: o.id, name: o.name, active: o.id === ctx.options.active })), finishes, ...(st ? { status: st } : {}) };
}
