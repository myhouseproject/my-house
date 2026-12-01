// Cladding evaluation: resolves surfaces (connected SurfaceSet or free-form), products (ProductRef inputs + local
// catalogue) and the option designs into kernel/tiles layouts, then into the published contracts. Shared by
// compute (outputs) and the editor (live canvas), so both always show the same numbers.
import type { FinishLayout, SurfaceFinish } from '../../contracts/r2';
import { productsOf as libraryProducts } from '../../contracts/r2b';
import type { SurfaceSet } from '../../contracts/building';
import type { PatternLibrary } from '../../contracts/library';
import type { BandSpec, LayoutOptions, Piece, PatternDef, ProductInfo, Ring, SurfaceLayout } from '../../kernel/tiles';
import {
  assignReuse, bboxOf, findPattern, inShape, fromLibraryRecord, layoutSurface, paintQuantity, pieceOutline, plasterQuantity,
  skirtingQuantity, tileQuantity,
} from '../../kernel/tiles';
import type { Json, Parts, ResolvedInputs } from '../../sdk';
import { activeOptionId, optionViews, readOptions } from '../../sdk';
import type { BandDesign, CladdingPart, OptionDef, OptionsView, SurfaceDesign } from './model';
import { CLADDING, CladdingPart as CladdingSchema, FINISHES, FinishesPart, freeUrn } from './model';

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

const CATEGORY_KIND: Record<string, ProductInfo['kind']> = { tile: 'tile', board: 'board', paint: 'paint', material: 'plaster' };
/** Finish products: ProductRef 1.0 (one product) or 1.1 (a whole library catalogue; B-10) + the local catalogue.
 *  Library products keep their URN ('<ws>/<library>#<id>') as id – FinishLayout bands and pieces carry it (E-R6). */
export function productsOf(part: CladdingPart, inputs: ResolvedInputs | undefined): ProductRec[] {
  const out: ProductRec[] = [];
  for (const x of inputs?.products ?? []) {
    const payload = x.payload as { status?: Status; product?: unknown; products?: unknown[] } | undefined;
    for (const p of libraryProducts(payload)) {
      if (!p?.urn || out.some(o => o.id === p.urn)) continue;
      const kind = (p.category ? CATEGORY_KIND[p.category] : undefined) ?? (p.category ? undefined : p.actual_mm ? 'tile' : 'paint');
      if (!kind) continue;                                         // fixtures, furniture, lighting… are not finishes
      const dims = p.actual_mm ? [Math.max(p.actual_mm.w, p.actual_mm.h), Math.min(p.actual_mm.w, p.actual_mm.h)] : undefined;
      const price = p.prices?.[0];
      out.push({
        id: p.urn, name: p.name + (p.nominal ? ` ${p.nominal}` : ''), kind, color: p.colour && /^#[0-9a-f]{3,8}$/i.test(p.colour) ? p.colour : defaultColor(kind), source: 'library',
        ...(dims ? { length_mm: dims[0], width_mm: dims[1] } : {}), ...(p.thickness_mm ? { thickness_mm: p.thickness_mm } : {}),
        ...(p.pack ? { pack: { pcs: p.pack.pcs, ...(p.pack.m2 ? { m2: p.pack.m2 } : {}) } } : {}),
        ...(price ? { price: { amount: price.amount, unit: price.unit } } : {}),
        status: (p.status as Status | undefined) ?? payload?.status ?? 'project',
      });
    }
  }
  for (const p of part.products) {
    if (out.some(o => o.id === p.id)) continue;
    out.push({ ...p, kind: p.kind, color: p.color ?? defaultColor(p.kind), status: 'project', source: 'local', ...(p.price ? { price: p.price } : {}) });
  }
  return out;
}
/** A product reference as stored in a band: exact id, or the library URN's '#id' / bare id (sku) form. */
export function findProduct(products: readonly ProductRec[], ref: string | undefined): ProductRec | undefined {
  if (!ref) return undefined;
  return products.find(p => p.id === ref) ?? products.find(p => p.id.split('#').pop() === ref.split('#').pop());
}
/** Surface references: the full SurfaceSet URN or its element id ('R07.S2', as the bathroom façade sends). */
export const sameSurface = (a: string, b: string): boolean => a === b || (!a.includes('#') || !b.includes('#')) && a.split('#').pop() === b.split('#').pop();

/** Service points on a surface (u from the start corner, v = height): ServicePointSet 1.1 `surface` + `u_mm`
 *  (D-R2-03), otherwise the plan position projected through the surface's frame3d. */
export interface SurfacePoint { urn: string; kind: string; label: string; u: number; v: number }
export function pointsOn(rec: SurfaceRec, inputs: ResolvedInputs | undefined): SurfacePoint[] {
  const out: SurfacePoint[] = [];
  const all = (inputs?.points ?? []).flatMap(x => ((x.payload as { points?: RawPoint[] } | undefined)?.points ?? []));
  for (const p of all) {
    if (p.surface && p.u_mm !== undefined) {
      if (!sameSurface(p.surface, rec.urn)) continue;
      out.push({ urn: p.urn, kind: p.subtype ?? p.kind, label: p.label ?? p.id ?? p.urn.split('#').pop() ?? p.kind, u: r1(p.u_mm), v: r1(p.height_mm) });
    }
  }
  const rest = all.filter(p => !(p.surface && p.u_mm !== undefined));
  for (const q of projectPoints(rec, rest)) out.push({ urn: q.urn, kind: q.kind, label: q.label, u: q.u, v: q.v });
  return out;
}
interface RawPoint { urn: string; kind: string; subtype?: string; id?: string; label?: string; surface?: string; u_mm?: number; corner?: string; position: [number, number]; height_mm: number; request?: boolean }

/** Plan positions (+ height) projected into a surface frame (needs frame3d); points off the wall plane are skipped. */
export function projectPoints(rec: SurfaceRec, pts: readonly { urn: string; kind: string; position: [number, number]; height_mm: number; surface?: string }[]): { urn: string; kind: string; u: number; v: number; label: string }[] {
  const f = rec.frame3d;
  if (!f) return [];
  const out: { urn: string; kind: string; u: number; v: number; label: string }[] = [];
  for (const p of pts) {
    if (p.surface && !sameSurface(p.surface, rec.urn)) continue;
    const d = [p.position[0] - f.origin[0], p.position[1] - f.origin[1], p.height_mm - f.origin[2]];
    const n = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2], f.u[0] * f.v[1] - f.u[1] * f.v[0]];
    if (!p.surface && Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) > 300) continue;
    const uu = d[0] * f.u[0] + d[1] * f.u[1] + d[2] * f.u[2], vv = d[0] * f.v[0] + d[1] * f.v[1] + d[2] * f.v[2];
    out.push({ urn: p.urn, kind: p.kind, u: r1(uu), v: r1(vv), label: `${p.kind} ${p.urn.split('#').pop()}` });
  }
  return out;
}

/** Pieces with a service point inside (a cut-out or a drilled hole for the tiler). */
export function pointsInPieces(layout: SurfaceLayout | undefined, pts: readonly SurfacePoint[]): Map<string, SurfacePoint[]> {
  const m = new Map<string, SurfacePoint[]>();
  for (const b of layout?.bands ?? []) for (const pc of b.pieces) for (const q of pts) {
    if (!inShape([q.u, q.v], pc.shape)) continue;
    const k = `${pc.band}|${pc.id}`; const l = m.get(k); if (l) l.push(q); else m.set(k, [q]);
  }
  return m;
}
const defaultColor = (k: string) => ({ tile: '#E8E4DC', board: '#C8A27A', panel: '#D9D2C5', paint: '#F4F1EA', plaster: '#E2DDD3', skirting: '#FFFFFF' } as Record<string, string>)[k] ?? '#E8E4DC';

export function patternsOf(part: CladdingPart, inputs: ResolvedInputs | undefined): PatternDef[] {
  const lib = (inputs?.patterns ?? []).flatMap(x => (x.payload as PatternLibrary | undefined)?.patterns ?? []).map(fromLibraryRecord);
  return [...part.patterns.map(p => p as PatternDef), ...lib];
}

/** Engine band for a designed band (tile size from the product; boards: direction → +90°). */
export function bandSpec(b: BandDesign, products: readonly ProductRec[]): BandSpec {
  const p = findProduct(products, b.product);
  const tile = p && p.length_mm && p.width_mm && ['tiles', 'boards', 'panel'].includes(b.kind) ? { length_mm: p.length_mm, width_mm: p.width_mm } : undefined;
  return {
    id: b.id, kind: b.kind, ...(b.product ? { product: p?.id ?? b.product } : {}), from_mm: b.from_mm, to_mm: b.to_mm,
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

export interface EvalContext { part: CladdingPart; options: OptionsView; surfaces: SurfaceRec[]; products: ProductRec[]; patterns: PatternDef[] }
export function evalContext(part: CladdingPart, options: OptionsView, inputs: ResolvedInputs | undefined): EvalContext {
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
    const design = option.finishes.find(f => f.surface === rec.urn) ?? option.finishes.find(f => sameSurface(f.surface, rec.urn));
    return { rec, ...(design ? { design, layout: layoutOf(c, rec, design) } : {}) };
  });
  // offcut reuse across the whole room, per product (deterministic: surfaces in input order)
  const allPieces = surfaces.flatMap(s => s.layout?.bands.flatMap(b => b.pieces) ?? []);
  assignReuse(allPieces, { kerf_mm: c.part.kerf_mm, tileOf: p => { const pr = findProduct(c.products, p.product); return pr?.length_mm && pr.width_mm ? [pr.length_mm, pr.width_mm] : undefined; } });
  return { option, surfaces, quantities: quantitiesOf(c, surfaces), totals: { pieces: 0, cuts: 0, small: 0, boxes: 0, area_m2: 0, wastePct: 0, unassigned: surfaces.filter(s => !s.design).length } };
}

function quantitiesOf(c: EvalContext, surfaces: OptionLayout['surfaces']): ProductQuantity[] {
  const by = new Map<string, { pieces: Piece[]; area: number; joint: number; waste: number; coats: number; scope: Set<string>; status: Status[] }>();
  for (const s of surfaces) {
    if (!s.layout || !s.design) continue;
    s.layout.bands.forEach((bl, i) => {
      const bd = s.design!.bands[i];
      if (!bd.product || bd.kind === 'none') return;
      const pid = findProduct(c.products, bd.product)?.id ?? bd.product;
      const e = by.get(pid) ?? { pieces: [], area: 0, joint: 0, waste: 0, coats: 0, scope: new Set<string>(), status: [] };
      // cell ids repeat on every surface: key the pieces by surface for the option-wide count
      e.pieces.push(...bl.pieces.map(pc => ({ ...pc, band: `${s.rec.urn}|${pc.band}` }))); e.area += bl.area_mm2; e.joint = Math.max(e.joint, bd.joint.width_mm);
      e.waste = Math.max(e.waste, wasteOf(bd, c)); e.coats = Math.max(e.coats, bd.coats ?? 2); e.scope.add(s.rec.urn); e.status.push(s.rec.status);
      by.set(pid, e);
    });
  }
  const out: ProductQuantity[] = [];
  for (const [id, e] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const p = findProduct(c.products, id);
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
    const p = findProduct(c.products, id);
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

// ───────── options (sdk/options swap layout: finishes.yaml holds the active option) ─────────
/** Finishes of the active option: finishes.yaml, or – right after the options.yaml 1 → 2 migration, while finishes.yaml
 *  is still the created default – the copy the migration left on the active entry. */
export function activeFinishes(parts: Readonly<Parts>, settings: Readonly<Record<string, Json>> | undefined): SurfaceDesign[] {
  const own = FinishesPart.safeParse(parts[FINISHES]);
  const list = readOptions(parts).list, active = activeOptionId(parts, settings);
  const left = list.find(o => o.id === active)?.parts?.[FINISHES];
  if ((!own.success || !own.data.finishes.length) && left) { const l = FinishesPart.safeParse(left); if (l.success) return l.data.finishes; }
  return own.success ? own.data.finishes : [];
}
/** All options materialised for the engine (order = options list; FinishLayout publishes every one). */
export function optionsViewOf(parts: Readonly<Parts>, settings: Readonly<Record<string, Json>> | undefined): OptionsView {
  const active = activeOptionId(parts, settings), list = readOptions(parts).list;
  return {
    active,
    options: optionViews(parts, settings, [FINISHES]).map(v => {
      const note = list.find(o => o.id === v.id)?.note;
      const finishes = v.active ? activeFinishes(parts, settings) : (FinishesPart.safeParse(v.parts[FINISHES]).data?.finishes ?? []);
      return { id: v.id, name: v.name, ...(note ? { note } : {}), finishes };
    }),
  };
}
/** Parsed parts of a cladding component as the engine needs them. */
export function readCladding(parts: Readonly<Parts>, settings: Readonly<Record<string, Json>> | undefined): { part: CladdingPart; options: OptionsView } {
  return { part: CladdingSchema.parse(parts[CLADDING]), options: optionsViewOf(parts, settings) };
}

// ───────── single-slot memo: every output of one evaluation shares the layouts ─────────
let memo: { key: unknown[]; ctx: EvalContext; value: OptionLayout[] } | null = null;
/** `keys` are the raw (unparsed) part objects: identity of the stored parts and input payloads is the cache key. */
export function layoutAll(part: CladdingPart, options: OptionsView, inputs: ResolvedInputs | undefined, keys: unknown[] = [part, options]): { ctx: EvalContext; layouts: OptionLayout[] } {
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
    const prods = [...new Set(s.design.bands.map(b => (b.product ? findProduct(ctx.products, b.product)?.id ?? b.product : undefined)).filter((x): x is string => !!x))];
    const quantities = prods.flatMap(pid => {
      const p = findProduct(ctx.products, pid);
      const bands = s.design!.bands.map((b, i) => ({ b, l: s.layout!.bands[i] })).filter(x => x.b.product && (findProduct(ctx.products, x.b.product)?.id ?? x.b.product) === pid);
      const area = bands.reduce((a, x) => a + x.l.area_mm2, 0);
      const ps = bands.flatMap(x => x.l.pieces);
      if (!p || !p.length_mm || !p.width_mm || !ps.length) return [{ product: pid, area_m2: round2(area / 1e6), pieces: 0, fullPieces: 0, cutPieces: 0, smallCuts: 0, wastePct: 0 }];
      const q = tileQuantity(p, ps, area, { joint_mm: Math.max(...bands.map(x => x.b.joint.width_mm)), wastePct: Math.max(...bands.map(x => wasteOf(x.b, ctx))) });
      return [{ product: pid, area_m2: q.area_m2, pieces: q.pieces, fullPieces: q.fullPieces, cutPieces: q.cutPieces, smallCuts: q.smallCuts, ...(q.boxes !== undefined ? { boxes: q.boxes } : {}), wastePct: q.wastePct, ...(q.adhesive_kg !== undefined ? { adhesive_kg: q.adhesive_kg } : {}), ...(q.grout_kg !== undefined ? { grout_kg: q.grout_kg } : {}) }];
    });
    const prodStatus = prods.map(pid => findProduct(ctx.products, pid)?.status ?? 'to_verify');
    finishes.push({
      surface: s.rec.urn, room: s.rec.room, option: ol.option.id, outline: s.rec.outline.map(p => [r1(p[0]), r1(p[1])] as [number, number]),
      holes: s.rec.holes.map(h => h.map(p => [r1(p[0]), r1(p[1])] as [number, number])),
      bands: s.design.bands.map(b => ({
        id: b.id, kind: b.kind, ...(b.product ? { product: findProduct(ctx.products, b.product)?.id ?? b.product } : {}), from_mm: b.from_mm, to_mm: b.to_mm, pattern: b.pattern,
        origin: b.origin, rotationDeg: b.rotationDeg, joint: { width_mm: b.joint.width_mm, color: b.joint.color }, ...(b.direction ? { direction: b.direction } : {}),
      })),
      pieces, startCorner: 'N1', quantities, status: weakest([s.rec.status, ...prodStatus]),
    });
  }
  const st = finishes.length ? weakest(finishes.map(f => f.status as Status)) : undefined;
  return { options: ctx.options.options.map(o => ({ id: o.id, name: o.name, active: o.id === ctx.options.active })), finishes, ...(st ? { status: st } : {}) };
}
