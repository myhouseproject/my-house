// Cladding evaluation: resolves surfaces (connected SurfaceSet or free-form), products (ProductRef inputs + local
// catalogue) and the option designs into kernel/tiles layouts, then into the published contracts. Shared by
// compute (outputs) and the editor (live canvas), so both always show the same numbers.
import type { FinishLayoutV1_1 as FinishLayout, SurfaceFinishV1_1 as SurfaceFinish } from '../../contracts/r2';
import { cansFor, productsOf as libraryProducts, type FinishSpecs } from '../../contracts/r2b';
import type { SurfaceSet } from '../../contracts/building';
import type { PatternLibrary } from '../../contracts/library';
import type { BandSpec, LayoutOptions, Piece, PatternDef, ProductInfo, QtyLine, Ring, SurfaceLayout } from '../../kernel/tiles';
import {
  assignReuse, bboxOf, carpetQuantity, ceilingQuantity, findPattern, fromLibraryRecord, inShape, layerQuantities, layoutSurface, paintQuantity,
  pieceOutline, plasterQuantity, primerQuantity, resinQuantity, ringArea, shapesArea, skirtingWithCorners, slatQuantity, tileQuantity, wallpaperQuantity,
} from '../../kernel/tiles';
import type { Json, Parts, ResolvedInputs } from '../../sdk';
import { activeOptionId, optionViews, productLabel, readOptions } from '../../sdk';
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
  /** Net area from the SurfaceSet (m²); free-form surfaces compute it from the outline. */
  netArea_m2?: number;
  frame3d?: { origin: [number, number, number]; u: [number, number, number]; v: [number, number, number] };
}
export interface ProductRec extends ProductInfo { name: string; color: string; status: Status; source: 'library' | 'local'; price?: { amount: number; unit: string }; roll?: { width_mm: number; length_mm: number }; repeat_mm?: number;
  /** From the library finish specs (B-12): paint colour and coats, available cans, plaster layers, panel module, ceiling board, wallpaper match. */
  colourSpec?: { system: 'NCS' | 'RAL' | 'manufacturer' | 'hex'; code: string; hex?: string }; coats?: number; cans_l?: number[]; layers?: number;
  module?: { width_mm: number; gap_mm: number; length_mm: number; battens_mm?: number }; board_mm?: [number, number]; match?: 'straight' | 'offset' | 'random' }

const shortName = (urn: string) => urn.split('#').pop() ?? urn;
/** "R04.F" → "Floor", "R04.S1" → "Wall S1" (acceptance-5: no raw ids as names); "Room 4 · …" when several rooms. */
export function surfaceName(urn: string, kind: string, withRoom: boolean): string {
  const [room, mark = ''] = shortName(urn).split('.');
  const word = ({ floor: 'Floor', wall: 'Wall', ceiling: 'Ceiling', reveal: 'Reveal' } as Record<string, string>)[kind] ?? kind;
  const own = kind === 'wall' || kind === 'reveal' ? `${word} ${mark}`.trim() : word;
  const n = room.match(/^R0*(\d+)$/)?.[1];
  return withRoom ? `${n ? `Room ${n}` : room} · ${own}` : own;
}

/** Surfaces the component works on: the connected SurfaceSet (optionally filtered to one room) + free-form ones. */
export function surfacesOf(part: CladdingPart, inputs: ResolvedInputs | undefined): SurfaceRec[] {
  const sets = (inputs?.surfaces ?? []).map(x => x.payload as SurfaceSet | undefined).filter((x): x is SurfaceSet => !!x && Array.isArray(x.surfaces));
  const out: SurfaceRec[] = [];
  const rooms = new Set(sets.flatMap(x => x.surfaces).filter(s => !part.room || s.room === part.room || shortName(s.room) === shortName(part.room)).map(s => shortName(s.room)));
  for (const set of sets) for (const s of set.surfaces) {
    if (part.room && s.room !== part.room && shortName(s.room) !== shortName(part.room)) continue;
    out.push({
      urn: s.urn, room: s.room, kind: s.kind, name: surfaceName(s.urn, s.kind, rooms.size > 1), outline: s.polygon2d as Ring, holes: (s.holes ?? []) as Ring[],
      openings: (s as { openings?: SurfaceRec['openings'] }).openings ?? [], status: s.status as Status,
      ...((s as { perimeter_m?: number }).perimeter_m !== undefined ? { perimeter_m: (s as { perimeter_m?: number }).perimeter_m } : {}),
      ...(typeof s.netArea_m2 === 'number' ? { netArea_m2: s.netArea_m2 } : {}),
      ...(s.frame3d ? { frame3d: s.frame3d as SurfaceRec['frame3d'] } : {}), free: false,
    });
  }
  for (const f of part.surfaces) out.push({ urn: freeUrn(f.id), room: 'free', kind: f.kind, name: f.name, outline: f.outline as Ring, holes: f.holes as Ring[], openings: [], status: 'assumed', free: true });
  return out;
}

/** Area shown for a surface in the list (m²): the finished region when a finish is laid out, otherwise the surface's
 *  net area (SurfaceSet netArea_m2, or outline minus holes for free-form / older sets). */
export function surfaceArea_m2(s: { rec: Pick<SurfaceRec, 'outline' | 'holes' | 'netArea_m2'>; layout?: Pick<SurfaceLayout, 'region'> }): number {
  const finished = s.layout?.region?.length ? shapesArea(s.layout.region) / 1e6 : 0;
  if (finished > 0) return finished;
  if (s.rec.netArea_m2 && s.rec.netArea_m2 > 0) return s.rec.netArea_m2;
  const geo = (ringArea(s.rec.outline ?? []) - (s.rec.holes ?? []).reduce((a, h) => a + ringArea(h), 0)) / 1e6;
  return geo > 0 ? geo : 0;
}

/** Rooms present in the connected surfaces (for the room picker). */
export function roomsOf(inputs: ResolvedInputs | undefined): string[] {
  const set = new Set<string>();
  for (const x of inputs?.surfaces ?? []) for (const s of (x.payload as SurfaceSet | undefined)?.surfaces ?? []) set.add(s.room);
  return [...set].sort();
}

const CATEGORY_KIND: Record<string, ProductInfo['kind']> = { tile: 'tile', board: 'board', paint: 'paint', material: 'plaster', plaster: 'plaster', panel: 'panel', wallpaper: 'wallpaper', carpet: 'carpet', stone: 'stone' };
/** Library tags refine the finish family ('tapeta', 'lamele', 'laminat', 'winyl', 'wykładzina', 'mikrocement', 'g-k', …). */
const TAG_KIND: [RegExp, string][] = [[/tapet|wallpaper/i, 'wallpaper'], [/lamel|slat/i, 'slat'], [/laminat/i, 'laminate'], [/winyl|vinyl|lvt/i, 'vinyl'], [/wykładzin|carpet/i, 'carpet'], [/mikrocement|microcement|żywic|epoxy/i, 'resin'], [/g-?k|plasterboard|gips/i, 'plasterboard'], [/listw|skirting/i, 'skirting'], [/kamie|stone/i, 'stone'], [/grunt|primer/i, 'primer']];
/** Finish products: ProductRef 1.0 (one product) or 1.1 (a whole library catalogue; B-10) + the local catalogue.
 *  Library products keep their URN ('<ws>/<library>#<id>') as id – FinishLayout bands and pieces carry it (E-R6). */
export function productsOf(part: CladdingPart, inputs: ResolvedInputs | undefined): ProductRec[] {
  const out: ProductRec[] = [];
  for (const x of inputs?.products ?? []) {
    const payload = x.payload as { status?: Status; product?: unknown; products?: unknown[] } | undefined;
    for (const p of libraryProducts(payload)) {
      if (!p?.urn || out.some(o => o.id === p.urn)) continue;
      const rec = fromLibrary(p as LibProduct, payload?.status);
      if (rec) out.push(rec);
    }
  }
  for (const p of part.products) {
    if (out.some(o => o.id === p.id)) continue;
    out.push({ ...p, kind: p.kind, color: p.color ?? defaultColor(p.kind), status: 'project', source: 'local', ...(p.price ? { price: p.price } : {}) });
  }
  return out;
}

type LibProduct = ReturnType<typeof libraryProducts>[number] & FinishSpecs & { category?: string };
/** Latest price observation (by date; undated ones keep their order). */
function latestPrice(prices: readonly { amount: number; unit: string; date?: string }[] | undefined) {
  if (!prices?.length) return undefined;
  return [...prices].map((x, i) => ({ x, i })).sort((a, b) => (a.x.date ?? '').localeCompare(b.x.date ?? '') || a.i - b.i).at(-1)!.x;
}
/** Library product (ProductRef 1.1 + B-12 finish spec groups) → finish product: family, module size, coverage, pack,
 *  colour and roll come from the spec group of its category; tags/name refine board/material/other. */
function fromLibrary(p: LibProduct, payloadStatus: Status | undefined): ProductRec | undefined {
  // the product's own tags first, the name only as a fallback ('Grunt pod gips' tagged primer stays a primer)
  const tagOf = (text: string) => TAG_KIND.find(([re]) => re.test(text))?.[1];
  const tagKind = tagOf((p.tags ?? []).join(' ')) ?? tagOf([p.name, p.collection ?? ''].join(' '));
  const cat = p.category;
  let kind: string | undefined =
    cat === 'trim' ? (/sufit|cornice|gzyms/i.test(`${p.name} ${p.trim?.profile ?? ''}`) ? 'cornice' : /próg|prog|transition|krawęd|edge|narożn/i.test(`${p.name} ${p.trim?.profile ?? ''}`) ? 'profile' : 'skirting')
      : cat === 'ceiling' ? (p.ceiling?.profile_system && /CD|UD|g-?k/i.test(p.ceiling.profile_system) ? 'plasterboard' : 'ceiling')
        : cat && ['board', 'material', 'other'].includes(cat) && tagKind ? tagKind
          : cat ? CATEGORY_KIND[cat] : p.actual_mm ? 'tile' : 'paint';
  if (!kind) return undefined;                                     // fixtures, furniture, lighting… are not finishes
  if (kind === 'board' && p.board && tagKind && ['laminate', 'vinyl'].includes(tagKind)) kind = tagKind;
  const dims = p.actual_mm ? [Math.max(p.actual_mm.w, p.actual_mm.h), Math.min(p.actual_mm.w, p.actual_mm.h)] : undefined;
  let length_mm = dims?.[0], width_mm = dims?.[1];
  let coverage: number | undefined, pack: ProductRec['pack'] = p.pack ? { pcs: p.pack.pcs, ...(p.pack.m2 ? { m2: p.pack.m2 } : {}) } : undefined;
  let color = p.colour && /^#[0-9a-f]{3,8}$/i.test(p.colour) ? p.colour : undefined;
  const extra: Partial<ProductRec> = {};
  if (p.paint) {
    coverage = p.paint.coverage_m2_per_l; pack = { l: Math.max(...p.paint.cans_l) };
    color = p.paint.hex ?? color;
    extra.colourSpec = { system: p.paint.system === 'other' ? 'manufacturer' : p.paint.system, code: p.paint.code, ...(p.paint.hex ? { hex: p.paint.hex } : {}) };
    extra.coats = p.paint.coats; extra.cans_l = p.paint.cans_l;
  }
  if (p.plaster) { coverage = p.plaster.consumption_kg_m2; pack = { kg: p.plaster.bag_kg }; if (p.plaster.layers) extra.layers = p.plaster.layers; }
  if (p.board) { length_mm = p.board.length_mm; width_mm = p.board.width_mm; }
  if (p.panel) { length_mm = p.panel.length_mm; width_mm = p.panel.module_width_mm + (p.panel.gap_mm ?? 0); extra.module = { width_mm: p.panel.module_width_mm, gap_mm: p.panel.gap_mm ?? 0, length_mm: p.panel.length_mm }; }
  if (p.wallpaper) { extra.roll = { width_mm: p.wallpaper.roll_width_mm, length_mm: p.wallpaper.roll_length_m * 1000 }; extra.repeat_mm = p.wallpaper.repeat_mm; extra.match = p.wallpaper.match === 'offset' ? 'offset' : p.wallpaper.match === 'free' ? 'random' : 'straight'; }
  if (p.carpet) extra.roll = { width_mm: p.carpet.roll_width_mm, length_mm: 30000 };
  if (p.stone?.slab_mm) { length_mm = Math.max(...p.stone.slab_mm); width_mm = Math.min(...p.stone.slab_mm); }
  if (p.ceiling) extra.board_mm = p.ceiling.board_mm;
  if (p.trim) { length_mm = p.trim.piece_length_mm; width_mm = p.trim.height_mm; }
  const price = latestPrice(p.prices);
  return {
    id: p.urn, name: p.name + (p.nominal ? ` ${p.nominal}` : ''), kind, color: color ?? defaultColor(kind), source: 'library',
    ...(length_mm !== undefined ? { length_mm } : {}), ...(width_mm !== undefined ? { width_mm } : {}), ...(p.thickness_mm ? { thickness_mm: p.thickness_mm } : {}),
    ...(coverage !== undefined ? { coverage } : {}), ...(pack ? { pack } : {}), ...extra,
    ...(price ? { price: { amount: price.amount, unit: price.unit } } : {}),
    status: (p.status as Status | undefined) ?? payloadStatus ?? 'project',
  };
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

/** A fixture or piece of furniture seen on a surface (owner request 2026-12-10: see where grout lines fall against the
 *  vanity, the WC, the bath, the glass screen): on the floor its plan footprint, on a wall its front view (u range of
 *  the footprint × its height) when it stands within `near_mm` of the wall. Ceilings show nothing. */
export interface SurfaceFixture { urn: string; label: string; outline: Ring; hung: boolean; u0: number; u1: number; v0: number; v1: number }
type LoosePlacement = { urn: string; label?: string; product?: string; transform: { x_mm: number; y_mm: number; z_mm?: number; rotDeg?: number }; footprint?: [number, number][]; size_mm?: { w: number; d: number; h: number } };
export function fixturesOn(rec: SurfaceRec, inputs: ResolvedInputs | undefined, near_mm = 120): SurfaceFixture[] {
  const f = rec.frame3d;
  if (!f || rec.kind === 'ceiling') return [];
  const pls = (inputs?.placements ?? []).flatMap(x => ((x.payload as { placements?: LoosePlacement[] } | undefined)?.placements ?? []));
  const n = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2], f.u[0] * f.v[1] - f.u[1] * f.v[0]];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const proj = (x: number, y: number, z: number) => { const d = [x - f.origin[0], y - f.origin[1], z - f.origin[2]]; return { u: d[0] * f.u[0] + d[1] * f.u[1] + d[2] * f.u[2], v: d[0] * f.v[0] + d[1] * f.v[1] + d[2] * f.v[2], w: (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / nl }; };
  const b = bboxOf(rec.outline);
  const out: SurfaceFixture[] = [];
  // the room side of a wall: where most of the room's own placements stand (an item behind a thin partition, in the
  // next room, must not show on this wall)
  const side = Math.sign(pls.reduce((acc, p) => acc + Math.sign(proj(p.transform.x_mm, p.transform.y_mm, 0).w), 0)) || 1;
  for (const p of pls) {
    const fp = p.footprint ?? (p.size_mm ? rectFootprint([p.transform.x_mm, p.transform.y_mm], p.size_mm.w, p.size_mm.d, p.transform.rotDeg ?? 0) : undefined);
    if (!fp || fp.length < 3) continue;
    const z0 = p.transform.z_mm ?? 0, z1 = z0 + (p.size_mm?.h ?? 0);
    const label = p.label ?? p.urn.split('#').pop() ?? 'fixture';
    if (rec.kind === 'floor') {
      const ring = fp.map(q => { const r = proj(q[0], q[1], 0); return [r1(r.u), r1(r.v)] as [number, number]; });
      const rb = bboxOf(ring);
      if (rb[2] < b[0] || rb[0] > b[2] || rb[3] < b[1] || rb[1] > b[3]) continue;
      const c: [number, number] = [(rb[0] + rb[2]) / 2, (rb[1] + rb[3]) / 2];
      if (!inShape(c, { outer: rec.outline, holes: [] }) && !ring.some(q => inShape(q, { outer: rec.outline, holes: [] }))) continue;   // a notch of an L-shaped room
      out.push({ urn: p.urn, label, outline: ring, hung: z0 > 50, u0: rb[0], u1: rb[2], v0: rb[1], v1: rb[3] });
      continue;
    }
    if (z1 <= z0) continue;
    const ps = fp.map(q => proj(q[0], q[1], z0));
    const ws = ps.map(q => q.w * side), w = Math.min(...ws);
    if (w > near_mm || Math.max(...ws) < -30) continue;
    const u0 = Math.max(b[0], Math.min(...ps.map(q => q.u))), u1 = Math.min(b[2], Math.max(...ps.map(q => q.u)));
    const zv = (z: number) => proj(fp[0][0], fp[0][1], z).v;
    const v0 = Math.max(b[1], Math.min(zv(z0), zv(z1))), v1 = Math.min(b[3], Math.max(zv(z0), zv(z1)));
    if (u1 - u0 < 1 || v1 - v0 < 1) continue;
    out.push({ urn: p.urn, label, outline: [[r1(u0), r1(v0)], [r1(u1), r1(v0)], [r1(u1), r1(v1)], [r1(u0), r1(v1)]], hung: z0 > 50, u0: r1(u0), u1: r1(u1), v0: r1(v0), v1: r1(v1) });
  }
  return out;
}
const rectFootprint = (c: [number, number], w: number, d: number, deg: number): [number, number][] => {
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  return ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as [number, number][]).map(([x, y]) => [c[0] + x * co - y * si, c[1] + x * si + y * co]);
};

/** Grout lines that run close to a fixture edge (a thin sliver of tile or a joint right at the edge looks wrong):
 *  for every vertical / horizontal joint of the layout, the distance to the fixture's side edges and top. */
export interface JointNear { urn: string; label: string; edge: 'left' | 'right' | 'top' | 'bottom'; gap_mm: number; at: number }
export function jointsNearFixtures(layout: SurfaceLayout | undefined, fixtures: readonly SurfaceFixture[], within_mm = 40, outline?: Ring): JointNear[] {
  if (!layout) return [];
  const sb = outline ? bboxOf(outline) : undefined, edge = 25;
  const onBorder = (x: number, lo: number | undefined, hi: number | undefined) => lo !== undefined && hi !== undefined && (Math.abs(x - lo) <= edge || Math.abs(x - hi) <= edge);
  // only axis-aligned rectangles have bbox edges that are real joints (diagonal / herringbone pieces are skipped)
  const boxes: [number, number, number, number][] = [];
  for (const band of layout.bands) for (const pc of band.pieces) {
    const o = pc.shape.outer;
    if (!pc.full || o.length !== 4 || !o.every((q, i) => { const n = o[(i + 1) % 4]; return Math.abs(q[0] - n[0]) < 0.5 || Math.abs(q[1] - n[1]) < 0.5; })) continue;
    boxes.push(bboxOf(o) as [number, number, number, number]);
  }
  const out: JointNear[] = [];
  const near = (vals: number[], x: number) => { let best: number | undefined; for (const v of vals) if (best === undefined || Math.abs(v - x) < Math.abs(best - x)) best = v; return best; };
  for (const fx of fixtures) {
    // joints of the rows / columns the fixture actually crosses (running bond shifts them row by row)
    const us: number[] = [], vs: number[] = [];
    for (const pb of boxes) {
      if (pb[3] > fx.v0 && pb[1] < fx.v1) for (const x of [pb[0], pb[2]]) if (!onBorder(x, sb?.[0], sb?.[2])) us.push(r1(x));
      if (pb[2] > fx.u0 && pb[0] < fx.u1) for (const y of [pb[1], pb[3]]) if (!onBorder(y, sb?.[1], sb?.[3])) vs.push(r1(y));
    }
    const edges: [JointNear['edge'], number, number[]][] = [['left', fx.u0, us], ['right', fx.u1, us], ['top', fx.v1, vs], ['bottom', fx.v0, vs]];
    for (const [side, x, vals] of edges) {
      // an edge that sits against the wall / floor (the 15 mm of tile and adhesive) is not a joint question
      if (sb && ((side === 'left' || side === 'right') ? onBorder(x, sb[0], sb[2]) : onBorder(x, sb[1], sb[3]))) continue;
      const j = near(vals, x);
      if (j === undefined) continue;
      const gap = Math.abs(j - x);
      if (gap > 0.5 && gap <= within_mm) out.push({ urn: fx.urn, label: fx.label, edge: side, gap_mm: r1(gap), at: j });
    }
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
  product: string; name: string; kind: string; unit: 'pcs' | 'm2' | 'l' | 'kg' | 'm' | 'm3';
  area_m2: number; qty: number; boxes?: number; wastePct: number; scope: string[]; derivation: string; status: Status;
  tiles?: ReturnType<typeof tileQuantity>; litres?: number; kg?: number; length_m?: number;
  /** Secondary lines (profiles, hangers, battens, corners…). */
  extra?: QtyLine[];
  /** PLN when the product carries a price in a matching unit. */
  cost?: number;
}

export interface EvalContext { part: CladdingPart; options: OptionsView; surfaces: SurfaceRec[]; products: ProductRec[]; patterns: PatternDef[] }
export function evalContext(part: CladdingPart, options: OptionsView, inputs: ResolvedInputs | undefined): EvalContext {
  return { part, options, surfaces: surfacesOf(part, inputs), products: productsOf(part, inputs), patterns: patternsOf(part, inputs) };
}

export const layoutOpts = (c: EvalContext): LayoutOptions => ({ minCut: c.part.minCut, patterns: c.patterns });

/** Lay out one surface of an option (used by the editor for previews with modified designs too). */
export function layoutOf(c: EvalContext, rec: Pick<SurfaceRec, 'urn' | 'kind' | 'outline' | 'holes'>, design: SurfaceDesign): SurfaceLayout {
  const specs = design.bands.map(b => bandSpec(b, c.products)), opts = layoutOpts(c);
  // one surface laid out once per content: an edit relays only the surface it touched (pieces are never mutated by
  // callers; layoutOption copies them before marking offcut reuse)
  const key = JSON.stringify([rec.urn, rec.kind, rec.outline, rec.holes, specs, opts]);
  const hit = surfaceCache.get(key);
  if (hit) { surfaceCache.delete(key); surfaceCache.set(key, hit); return hit; }
  const l = layoutSurface({ id: rec.urn, kind: rec.kind, outline: rec.outline, holes: rec.holes }, specs, opts);
  surfaceCache.set(key, l);
  if (surfaceCache.size > SURFACE_CACHE_MAX) surfaceCache.delete(surfaceCache.keys().next().value as string);
  return l;
}
const surfaceCache = new Map<string, SurfaceLayout>();
const SURFACE_CACHE_MAX = 400;
/** A copy of a (cached) surface layout whose pieces may be marked (offcut reuse) without touching the cache. */
const ownPieces = (l: SurfaceLayout): SurfaceLayout => ({ ...l, bands: l.bands.map(b => ({ ...b, pieces: b.pieces.map(p => ({ ...p })) })) });

export function wasteOf(b: BandDesign, c: EvalContext): number {
  return b.wastePct ?? findPattern(b.pattern, c.patterns)?.wastePct ?? 10;
}

export function layoutOption(c: EvalContext, option: OptionDef): OptionLayout {
  const surfaces = c.surfaces.map(rec => {
    const design = option.finishes.find(f => f.surface === rec.urn) ?? option.finishes.find(f => sameSurface(f.surface, rec.urn));
    return { rec, ...(design ? { design, layout: ownPieces(layoutOf(c, rec, design)) } : {}) };
  });
  // offcut reuse across the whole room, per product (deterministic: surfaces in input order)
  const allPieces = surfaces.flatMap(s => s.layout?.bands.flatMap(b => b.pieces) ?? []);
  assignReuse(allPieces, { kerf_mm: c.part.kerf_mm, tileOf: p => { const pr = findProduct(c.products, p.product); return pr?.length_mm && pr.width_mm ? [pr.length_mm, pr.width_mm] : undefined; } });
  return { option, surfaces, quantities: quantitiesOf(c, surfaces), totals: { pieces: 0, cuts: 0, small: 0, boxes: 0, area_m2: 0, wastePct: 0, unassigned: surfaces.filter(s => !s.design).length } };
}

interface BandUse { surface: SurfaceRec; band: BandDesign; area: number; pieces: Piece[]; runs: number[]; height: number; perimeter: number }

/** Width of the band region along u per wall run and its height (for wallpaper drops and slats). */
function runsOf(region: readonly { outer: Ring }[]): { runs: number[]; height: number } {
  if (!region.length) return { runs: [], height: 0 };
  const bs = region.map(r => bboxOf(r.outer));
  return { runs: bs.map(b => b[2] - b[0]), height: Math.max(...bs.map(b => b[3] - b[1])) };
}

/** Cost of a quantity line when the product has a price in a matching unit (PLN). */
function costOf(p: ProductRec | undefined, q: { unit: string; qty: number; area_m2: number; boxes?: number; length_m?: number }): number | undefined {
  const pr = p?.price;
  if (!pr) return undefined;
  const n = pr.unit === q.unit ? q.qty : pr.unit === 'm2' ? q.area_m2 || undefined : pr.unit === 'pack' ? q.boxes : pr.unit === 'm' ? q.length_m : undefined;
  return n === undefined ? undefined : round2(n * pr.amount);
}

function quantitiesOf(c: EvalContext, surfaces: OptionLayout['surfaces']): ProductQuantity[] {
  const by = new Map<string, BandUse[]>();
  const primerArea = { area: 0, scope: new Set<string>() };
  const layers = new Map<string, { area: number; layer: { material: string; thickness_mm: number; product?: string }; scope: Set<string> }>();
  for (const s of surfaces) {
    if (!s.layout || !s.design) continue;
    s.layout.bands.forEach((bl, i) => {
      const bd = s.design!.bands[i];
      if (!bd || bd.kind === 'none') return;
      if (bd.primer) { primerArea.area += bl.area_mm2; primerArea.scope.add(s.rec.urn); }
      for (const l of bd.layers ?? []) {
        const k = `${l.material}|${l.thickness_mm}|${l.product ?? ''}`;
        const e = layers.get(k) ?? { area: 0, layer: l, scope: new Set<string>() };
        e.area += bl.area_mm2; e.scope.add(s.rec.urn); layers.set(k, e);
      }
      if (!bd.product) return;
      const pid = findProduct(c.products, bd.product)?.id ?? bd.product;
      const { runs, height } = runsOf(bl.region);
      const l = by.get(pid) ?? [];
      // cell ids repeat on every surface: key the pieces by surface for the option-wide count
      l.push({ surface: s.rec, band: bd, area: bl.area_mm2, pieces: bl.pieces.map(pc => ({ ...pc, band: `${s.rec.urn}|${pc.band}` })), runs, height, perimeter: s.rec.perimeter_m !== undefined ? s.rec.perimeter_m * 1000 : perimeterOf(s.rec.outline) });
      by.set(pid, l);
    });
  }
  const out: ProductQuantity[] = [];
  const push = (p: ProductRec | undefined, q: Omit<ProductQuantity, 'cost'>) => { const cost = costOf(p, q); out.push({ ...q, ...(cost !== undefined ? { cost } : {}) }); };
  for (const [id, uses] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const p = findProduct(c.products, id);
    const area = uses.reduce((x, u) => x + u.area, 0), a2 = round2(area / 1e6);
    const name = p?.name ?? productLabel(id), status = weakest([...uses.map(u => u.surface.status), p?.status ?? 'assumed']);
    const scope = [...new Set(uses.map(u => u.surface.urn))];
    const waste = Math.max(...uses.map(u => wasteOf(u.band, c)));
    const kind = uses[0].band.kind;
    const colour = uses.find(u => u.band.colour)?.band.colour ?? p?.colourSpec;
    const label = colour ? `${name} (${colour.system} ${colour.code})` : name;
    if (!p) { push(p, { product: id, name, kind: 'other', unit: 'm2', area_m2: a2, qty: a2, wastePct: 0, scope, derivation: 'brak produktu w katalogu – tylko powierzchnia', status: 'to_verify' }); continue; }
    if (kind === 'paint' || p.kind === 'paint') {
      const coats = Math.max(...uses.map(u => u.band.coats ?? p.coats ?? 2));
      const q = paintQuantity(area, coats, p.coverage ?? 10);
      // the library lists the can sizes (B-12): least-volume can mix; otherwise whole packs of the one size
      const cans = p.cans_l?.length ? cansFor(q.litres, p.cans_l) : undefined;
      const mix = cans?.length ? `; puszki ${[...new Set(cans)].map(v => `${cans.filter(c => c === v).length}×${v} l`).join(' + ')}` : '';
      push(p, { product: id, name: label, kind: 'paint', unit: 'l', area_m2: q.area_m2, qty: q.litres, litres: q.litres, wastePct: 5, scope, derivation: q.derivation + mix, status, ...(cans?.length ? { boxes: cans.length } : p.pack?.l ? { boxes: Math.ceil(q.litres / p.pack.l) } : {}) });
      continue;
    }
    if (kind === 'plaster' || p.kind === 'plaster') {
      const q = plasterQuantity(area, p.coverage ?? 2);
      push(p, { product: id, name: label, kind: 'plaster', unit: 'kg', area_m2: q.area_m2, qty: q.kg, kg: q.kg, wastePct: 5, scope, derivation: q.derivation, status, ...(p.pack?.kg ? { boxes: Math.ceil(q.kg / p.pack.kg) } : {}) });
      continue;
    }
    if (kind === 'resin' || p.kind === 'resin') {
      const [q] = resinQuantity(area, p.coverage ?? 1.5, p.layers ? 1 : uses[0].band.finish === 'epoxy' ? 1 : 2);   // library consumption is for the whole system
      push(p, { product: id, name: label, kind: 'resin', unit: 'kg', area_m2: a2, qty: q.qty, kg: q.qty, wastePct: 10, scope, derivation: q.derivation, status, ...(p.pack?.kg ? { boxes: Math.ceil(q.qty / p.pack.kg) } : {}) });
      continue;
    }
    if (kind === 'wallpaper' || p.kind === 'wallpaper') {
      const roll = p.roll ?? { width_mm: 530, length_mm: 10050 };
      const m = uses[0].band.module;
      const lines = uses.map(u => wallpaperQuantity(u.runs, u.height, roll, m?.repeat_mm ?? p.repeat_mm ?? 0, m?.match ?? p.match ?? 'straight'));
      const drops = lines.reduce((x, l) => x + l[0].qty, 0), rolls = lines.reduce((x, l) => x + l[1].qty, 0);
      push(p, { product: id, name: label, kind: 'wallpaper', unit: 'pcs', area_m2: a2, qty: rolls, boxes: rolls, wastePct: 0, scope, derivation: `${drops} brytów; rolki liczone na ścianę: ${lines.map(l => l[1].qty).join(' + ')} = ${rolls} (${lines[0][0].derivation})`, status, extra: lines.flat() });
      continue;
    }
    if (kind === 'slats' || p.kind === 'slat') {
      const m = uses[0].band.module ?? p.module ?? { width_mm: p.width_mm ?? 30, gap_mm: 10, length_mm: p.length_mm ?? 2700 };
      const lines = uses.map(u => slatQuantity(u.runs, u.height, { width_mm: m.width_mm, ...(m.gap_mm !== undefined ? { gap_mm: m.gap_mm } : {}), length_mm: m.length_mm ?? p.length_mm ?? 2700 }, u.band.direction === 'u' ? 'horizontal' : 'vertical', m.battens_mm ?? 600, waste));
      const pcs = lines.reduce((x, l) => x + l[0].qty, 0), battens = round2(lines.reduce((x, l) => x + l[1].qty, 0));
      push(p, { product: id, name: label, kind: 'slats', unit: 'pcs', area_m2: a2, qty: pcs, wastePct: waste, scope, derivation: `${lines.map(l => l[0].derivation).join('; ')}; łaty ${battens} m`, status, extra: [{ item: 'łaty montażowe', unit: 'm', qty: battens, derivation: 'łaty co 600 mm', role: 'battens' }], ...(p.pack?.pcs ? { boxes: Math.ceil(pcs / p.pack.pcs) } : {}) });
      continue;
    }
    if (kind === 'carpet' || p.kind === 'carpet') {
      const roll = p.roll?.width_mm ?? 4000;
      const lines = uses.map(u => { const b = u.surface.outline.length ? bboxOf(u.surface.outline) : [0, 0, 0, 0]; return carpetQuantity(b[2] - b[0], b[3] - b[1], roll)[0]; });
      const m2 = round2(lines.reduce((x, l) => x + l.qty, 0));
      push(p, { product: id, name: label, kind: 'carpet', unit: 'm2', area_m2: a2, qty: m2, wastePct: round2((m2 / Math.max(a2, 1e-9) - 1) * 100), scope, derivation: lines.map(l => l.derivation).join('; '), status });
      continue;
    }
    if (kind === 'ceiling' || ['plasterboard', 'ceiling'].includes(p.kind)) {
      const extra = uses.flatMap(u => ceilingQuantity(u.band.ceiling?.system ?? (p.kind === 'plasterboard' ? 'plasterboard' : 'suspended'), u.area, u.perimeter, { ...(u.band.ceiling ?? {}), ...(p.board_mm ? { board_mm: p.board_mm } : {}) }));
      const merged = new Map<string, { item: string; unit: QtyLine['unit']; qty: number; derivation: string; role?: string }>();
      for (const l of extra) { const e = merged.get(l.item); if (e) { e.qty = round2(e.qty + l.qty); e.derivation += `; ${l.derivation}`; } else merged.set(l.item, { ...l }); }
      const lines = [...merged.values()], main = lines[0];
      push(p, { product: id, name: label, kind: 'ceiling', unit: main.unit === 'pcs' ? 'pcs' : main.unit === 'm' ? 'm' : 'm2', area_m2: a2, qty: main.qty, wastePct: 10, scope, derivation: lines.map(l => `${l.qty} ${l.unit} ${l.item} (${l.derivation})`).join('; '), status, extra: lines.slice(1) });
      continue;
    }
    if (!p.length_mm || !p.width_mm) { push(p, { product: id, name: label, kind: p.kind, unit: 'm2', area_m2: a2, qty: round2(a2 * (1 + waste / 100)), wastePct: waste, scope, derivation: `${a2} m² × ${(1 + waste / 100).toFixed(2)} (produkt bez wymiarów sztuki)`, status }); continue; }
    const pieces = uses.flatMap(u => u.pieces);
    const t = tileQuantity(p, pieces, area, { joint_mm: Math.max(...uses.map(u => u.band.joint.width_mm)), wastePct: waste });
    push(p, { product: id, name: label, kind: p.kind, unit: 'pcs', area_m2: t.area_m2, qty: t.order, ...(t.boxes !== undefined ? { boxes: t.boxes } : {}), wastePct: waste, scope, derivation: t.derivation, status, tiles: t });
  }
  // primer under paint / plaster / wallpaper
  if (primerArea.area > 0) {
    const pr = c.products.find(x => x.kind === 'primer'), q = primerQuantity(primerArea.area, pr?.coverage ?? 12);
    push(pr, { product: pr?.id ?? 'primer', name: pr?.name ?? 'Grunt', kind: 'primer', unit: 'l', area_m2: round2(primerArea.area / 1e6), qty: q.qty, litres: q.qty, wastePct: 0, scope: [...primerArea.scope], derivation: q.derivation, status: pr ? pr.status : 'assumed', ...(pr?.pack?.l ? { boxes: Math.ceil(q.qty / pr.pack.l) } : {}) });
  }
  // floor build-up layers
  for (const [k, e] of [...layers.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [line] = layerQuantities(e.area, [e.layer]).lines, pr = findProduct(c.products, e.layer.product);
    push(pr, { product: pr?.id ?? `layer:${k.split('|')[0]}`, name: pr?.name ?? line.item, kind: 'layer', unit: line.unit === 'm3' ? 'm3' : line.unit === 'kg' ? 'kg' : 'm2', area_m2: round2(e.area / 1e6), qty: line.qty, wastePct: 5, scope: [...e.scope], derivation: line.derivation, status: pr ? pr.status : 'assumed' });
  }
  // trims: skirting (floors), cornice (ceilings), corner beads and edge profiles (walls), transitions (floors at doors)
  const trims = new Map<string, { kind: string; len: number; doors: number[]; corners: number; scope: string[]; h?: number; derivation: string[] }>();
  const addTrim = (pid: string, kind: string, len: number, scope: string, derivation: string, extra: { doors?: number[]; corners?: number; h?: number } = {}) => {
    const e = trims.get(`${kind}|${pid}`) ?? { kind, len: 0, doors: [], corners: 0, scope: [], derivation: [] };
    e.len += len; e.doors.push(...(extra.doors ?? [])); e.corners += extra.corners ?? 0; e.scope.push(scope); e.derivation.push(derivation); if (extra.h) e.h = extra.h;
    trims.set(`${kind}|${pid}`, e);
  };
  for (const s of surfaces) {
    const d = s.design; if (!d) continue;
    const per = s.rec.perimeter_m !== undefined ? s.rec.perimeter_m * 1000 : perimeterOf(s.rec.outline);
    const roomDoors = c.surfaces.filter(w => w.kind === 'wall' && w.room === s.rec.room).flatMap(w => doorWidths(w));
    if (d.skirting && s.rec.kind === 'floor') addTrim(d.skirting.product, 'skirting', per, s.rec.urn, s.rec.name, { doors: roomDoors, corners: s.rec.outline.length, h: d.skirting.height_mm });
    for (const t of d.trims ?? []) {
      if (t.kind === 'cornice') addTrim(t.product, 'cornice', per, s.rec.urn, `obwód ${s.rec.name} ${round2(per / 1000)} m`, { corners: s.rec.outline.length });
      if (t.kind === 'transition') { const w = roomDoors.reduce((a, b) => a + b, 0); addTrim(t.product, 'transition', w, s.rec.urn, `progi przy ${roomDoors.length} drzwiach = ${round2(w / 1000)} m`); }
      if (t.kind === 'corner_bead') { const L = s.rec.holes.map(h => bboxOf(h)).reduce((a, b) => a + 2 * (b[3] - b[1]) + (b[1] > 1 ? 2 : 1) * (b[2] - b[0]), 0); addTrim(t.product, 'corner_bead', L, s.rec.urn, `krawędzie otworów ${s.rec.name} ${round2(L / 1000)} m`); }
      if (t.kind === 'edge') {
        const top = Math.max(...s.rec.outline.map(p => p[1])), b = bboxOf(s.rec.outline);
        const L = d.bands.filter(x => PIECE_BAND_KINDS.includes(x.kind) && x.to_mm < top - 1).length * (b[2] - b[0]);
        addTrim(t.product, 'edge', L, s.rec.urn, `górna krawędź pasa płytek ${s.rec.name} ${round2(L / 1000)} m`);
      }
    }
  }
  for (const [k, e] of trims) {
    const id = k.split('|').slice(1).join('|'), p = findProduct(c.products, id), name = p?.name ?? productLabel(id), st = weakest([p?.status ?? 'assumed']);
    if (e.kind === 'skirting') {
      const lines = skirtingWithCorners(e.len, e.doors, e.corners, p?.length_mm ?? 2500);
      push(p, { product: id, name, kind: 'skirting', unit: 'm', area_m2: 0, qty: lines[0].qty, length_m: lines[0].qty, wastePct: 10, scope: e.scope, derivation: `${lines[0].derivation} (listwa ${e.h ?? 60} mm); ${lines[1].derivation}; ${lines[2].derivation}`, status: st, boxes: lines[1].qty, extra: [lines[2]] });
      continue;
    }
    const L = round2(e.len / 1000), pcs = Math.ceil(e.len * 1.1 / (p?.length_mm ?? 2500) - 1e-9);
    const label = { cornice: 'gzyms / listwa sufitowa', transition: 'listwa progowa', corner_bead: 'narożnik ochronny', edge: 'profil krawędziowy' }[e.kind] ?? e.kind;
    push(p, { product: id, name: `${name} – ${label}`, kind: e.kind, unit: 'm', area_m2: 0, qty: L, length_m: L, wastePct: 10, scope: e.scope, derivation: `${e.derivation.join(' + ')} = ${L} m; ⌈× 1,10 / ${(p?.length_mm ?? 2500) / 1000} m⌉ = ${pcs} szt.${e.corners ? `; ${e.corners} narożników` : ''}`, status: st, boxes: pcs });
  }
  return out;
}
const PIECE_BAND_KINDS: string[] = ['tiles', 'boards', 'panel', 'veneer'];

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

// ───────── per-option cache: the layout output (all options) and the variant measures (one option per view) lay out
// the same option once – before, every compute laid each option out twice. Keyed by content (cladding part + the
// option's id, name and finishes) and by the identity of the input payloads; a small bounded cache.
const payloadIds = new WeakMap<object, number>();
let nextPayloadId = 1;
const payloadId = (x: unknown): string | number => {
  if (!x || typeof x !== 'object') return String(x);
  let id = payloadIds.get(x);
  if (id === undefined) { id = nextPayloadId++; payloadIds.set(x, id); }
  return id;
};
const optionCache = new Map<string, OptionLayout>();
const OPTION_CACHE_MAX = 24;
/** Layout of one option with totals, shared by every output of the same state. */
export function optionLayoutCached(part: CladdingPart, inputs: ResolvedInputs | undefined, ctx: () => EvalContext, option: OptionDef): OptionLayout {
  const key = JSON.stringify([part, option.id, option.name, option.finishes]) + '|' + (['surfaces', 'products', 'patterns'] as const).map(p => (inputs?.[p] ?? []).map(x => payloadId(x.payload)).join(',')).join(';');
  const hit = optionCache.get(key);
  if (hit) { optionCache.delete(key); optionCache.set(key, hit); return hit; }
  const l = layoutOption(ctx(), option); l.totals = totalsOf(l);
  optionCache.set(key, l);
  if (optionCache.size > OPTION_CACHE_MAX) optionCache.delete(optionCache.keys().next().value as string);
  return l;
}

// ───────── single-slot memo: every output of one evaluation shares the layouts ─────────
let memo: { key: unknown[]; ctx: EvalContext; value: OptionLayout[] } | null = null;
/** `keys` are the raw (unparsed) part objects: identity of the stored parts and input payloads is the cache key. */
export function layoutAll(part: CladdingPart, options: OptionsView, inputs: ResolvedInputs | undefined, keys: unknown[] = [part, options]): { ctx: EvalContext; layouts: OptionLayout[] } {
  const key = [...keys, ...(['surfaces', 'products', 'patterns'] as const).flatMap(p => (inputs?.[p] ?? []).map(x => x.payload))];
  if (memo && memo.key.length === key.length && memo.key.every((k, i) => k === key[i])) return { ctx: memo.ctx, layouts: memo.value };
  const ctx = evalContext(part, options, inputs);
  const layouts = options.options.map(o => optionLayoutCached(part, inputs, () => ctx, o));
  memo = { key, ctx, value: layouts };
  return { ctx, layouts };
}

// ───────── contracts ─────────
/** Finished floor level above the slab: build-up layers + the finish's own thickness (first band). */
export function finishedLevelOf(d: SurfaceDesign, products: readonly ProductRec[]): number {
  const b = d.bands[0], p = findProduct(products, b?.product);
  return r1((b?.layers ?? []).reduce((a, l) => a + l.thickness_mm, 0) + (p?.thickness_mm ?? 0));
}
/** Trims of one surface as published in FinishLayout 1.1 (lengths in m). */
export function trimsOf(c: EvalContext, rec: SurfaceRec, d: SurfaceDesign): NonNullable<SurfaceFinish['trims']> {
  const out: NonNullable<SurfaceFinish['trims']> = [];
  const per = rec.perimeter_m !== undefined ? rec.perimeter_m * 1000 : perimeterOf(rec.outline);
  const doors = c.surfaces.filter(w => w.kind === 'wall' && w.room === rec.room).flatMap(w => doorWidths(w));
  const pid = (x: string) => findProduct(c.products, x)?.id ?? x;
  if (d.skirting && rec.kind === 'floor') out.push({ kind: 'skirting', product: pid(d.skirting.product), length_m: round2(Math.max(0, per - doors.reduce((a, b) => a + b, 0)) / 1000), height_mm: d.skirting.height_mm, ...(d.skirting.profile ? { profile: d.skirting.profile } : {}), corners: rec.outline.length + 2 * doors.length });
  for (const t of d.trims ?? []) {
    let L = 0;
    if (t.kind === 'cornice') L = per;
    if (t.kind === 'transition') L = doors.reduce((a, b) => a + b, 0);
    if (t.kind === 'corner_bead') L = rec.holes.map(h => bboxOf(h)).reduce((a, b) => a + 2 * (b[3] - b[1]) + (b[1] > 1 ? 2 : 1) * (b[2] - b[0]), 0);
    if (t.kind === 'edge') { const top = Math.max(...rec.outline.map(p => p[1])), bb = bboxOf(rec.outline); L = d.bands.filter(x => PIECE_BAND_KINDS.includes(x.kind) && x.to_mm < top - 1).length * (bb[2] - bb[0]); }
    out.push({ kind: t.kind, product: pid(t.product), length_m: round2(L / 1000), ...(t.height_mm ? { height_mm: t.height_mm } : {}), ...(t.profile ? { profile: t.profile } : {}) });
  }
  return out;
}

/** FinishLayout 1.1 `fixtures`: the furnishing placements seen on a surface, rounded for the published payload. */
function fixturesOf(rec: SurfaceRec, inputs: ResolvedInputs | undefined): { fixtures?: { urn: string; label: string; u0: number; u1: number; v0: number; v1: number; hung: boolean; outline: [number, number][] }[] } {
  // on the floor plan only what stands on it or is hung low (vanity, WC); mirrors, lamps and showers above stay off
  const pls = (inputs?.placements ?? []).flatMap(x => ((x.payload as { placements?: LoosePlacement[] } | undefined)?.placements ?? []));
  const z0 = new Map(pls.map(p => [p.urn, p.transform.z_mm ?? 0]));
  const fx = fixturesOn(rec, inputs).filter(x => rec.kind !== 'floor' || (z0.get(x.urn) ?? 0) <= 900);
  return fx.length ? { fixtures: fx.map(x => ({ urn: x.urn, label: x.label, u0: r1(x.u0), u1: r1(x.u1), v0: r1(x.v0), v1: r1(x.v1), hung: x.hung, outline: x.outline.map(q => [r1(q[0]), r1(q[1])] as [number, number]) })) } : {};
}
export function finishLayout(ctx: EvalContext, layouts: OptionLayout[], inputs?: ResolvedInputs): FinishLayout {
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
        // FinishLayout 1.1 (additive)
        ...(b.finish ? { finish: b.finish } : {}), ...(b.colour ? { colour: b.colour } : {}),
        ...(b.module ? { module: { width_mm: b.module.width_mm, ...(b.module.gap_mm !== undefined ? { gap_mm: b.module.gap_mm } : {}), ...(b.module.length_mm ? { length_mm: b.module.length_mm } : {}), ...(b.module.repeat_mm !== undefined ? { repeat_mm: b.module.repeat_mm } : {}), ...(b.module.match ? { match: b.module.match } : {}) } } : {}),
        ...(b.ceiling ? { ceiling: b.ceiling } : {}), ...(b.layers?.length ? { layers: b.layers } : {}),
      })),
      ...(s.rec.kind === 'floor' && s.design.bands.some(b => b.layers?.length) ? { finishedLevel_mm: finishedLevelOf(s.design, ctx.products) } : {}),
      ...(s.design.expansionGap_mm !== undefined ? { expansionGap_mm: s.design.expansionGap_mm } : {}),
      ...(trimsOf(ctx, s.rec, s.design).length ? { trims: trimsOf(ctx, s.rec, s.design) } : {}),
      ...fixturesOf(s.rec, inputs),
      pieces, startCorner: 'N1', quantities, status: weakest([s.rec.status, ...prodStatus]),
    });
  }
  const st = finishes.length ? weakest(finishes.map(f => f.status as Status)) : undefined;
  return { options: ctx.options.options.map(o => ({ id: o.id, name: o.name, active: o.id === ctx.options.active })), finishes, ...(st ? { status: st } : {}) };
}
