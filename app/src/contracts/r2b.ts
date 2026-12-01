// R2 additive contract versions (contracts owner: agent B library-docs). LIVE since the R2 integration (B-01); originally staged like contracts/r1.ts:
// STAGED versions are defined, tested and listed in R2B_STAGED_CHANGELOG, but become the latest registered version
// only when the tech lead flips them into CATALOGUE_V1 together with the produced-version table `C` in sdk/ports.ts
// (docs/dev/INTERFACE_REQUESTS.md, "R2 – B library-docs", B-01). Until then producers publish payloads valid under
// BOTH the registered and the staged version (zod objects accept unknown keys; contracts/r2b.test.ts pins that).
// Every change is optional/additive: every 1.0 payload stays valid.
//
// PhotoSet@1.0.0 is a NEW contract id (no older version exists) and is registered right away.
import { z } from 'zod';
import { BlobPath, Localized, Mat3, PayloadStatus, Polygon, Pt2, ReadingStatusSchema, Sha256Hex, Urn, defineContract, keyBy, statusOfCollection, statusOfPayload, weakest } from './common';
import { FileSetSchema, ScaledUnderlaySchema } from './sources';
import { TypeLibrarySchema } from './library';
import { TableSchemaV1_1 } from './deliverables';
import { PlacementSetSchema, ServicePointSetSchema } from './interiors';
import { Scene3DSchemaV1_2, SceneNodeV1_2 } from './r1';
import { Pt3 } from './common';

// ---------- Finish product specs (shared by ProductRef 1.1 and the Library part) ----------
// Every interior finish kind carries what quantity take-off and drawings need (owner priority: all finishes, not only
// tiles). Units: mm, m, m², l, kg. `finishQuantity()` below turns an area/length into purchase units.
export const PAINT_SHEENS = ['matt', 'deep-matt', 'eggshell', 'satin', 'semi-gloss', 'gloss'] as const;
export const FinishSpecs = z.object({
  paint: z.object({
    system: z.enum(['NCS', 'RAL', 'manufacturer', 'other']), code: z.string().max(60),       // 'S 1002-Y', 'RAL 9010', 'Beckers 1234'
    sheen: z.enum(PAINT_SHEENS).optional(),
    coverage_m2_per_l: z.number().positive(),                                              // per coat
    coats: z.number().int().positive().default(2),
    cans_l: z.array(z.number().positive()).min(1),                                         // available can sizes
    hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),                                 // display colour
  }).optional(),
  plaster: z.object({                                                                      // decorative plaster, microcement, putty
    consumption_kg_m2: z.number().positive(),                                              // total for the system (all layers)
    bag_kg: z.number().positive(),
    layers: z.number().int().positive().optional(),
    thickness_mm: z.number().positive().optional(),
    sealer_m2_per_l: z.number().positive().optional(),
  }).optional(),
  wallpaper: z.object({
    roll_width_mm: z.number().positive(), roll_length_m: z.number().positive(),
    repeat_mm: z.number().nonnegative().default(0),
    match: z.enum(['free', 'straight', 'offset', 'reversed']).default('straight'),
  }).optional(),
  panel: z.object({                                                                        // wall panels, slats, lamellas
    module_width_mm: z.number().positive(), length_mm: z.number().positive(),
    gap_mm: z.number().nonnegative().default(0), depth_mm: z.number().positive().optional(),
    orientation: z.enum(['vertical', 'horizontal']).optional(),
  }).optional(),
  board: z.object({                                                                        // wood, laminate, LVT, engineered
    length_mm: z.number().positive(), width_mm: z.number().positive(),
    layouts: z.array(z.enum(['straight', 'brick', 'herringbone', 'chevron', 'diagonal'])).default(['straight', 'brick']),
    click: z.boolean().optional(), wear_class: z.string().max(20).optional(),
  }).optional(),
  carpet: z.object({ roll_width_mm: z.number().positive(), pile: z.string().max(40).optional() }).optional(),
  stone: z.object({
    type: z.enum(['marble', 'granite', 'travertine', 'limestone', 'slate', 'quartzite', 'agglomerate', 'other']),
    slab_mm: z.tuple([z.number().positive(), z.number().positive()]).optional(),           // block / slab size (else actual_mm)
    sealing: z.boolean().optional(),
  }).optional(),
  ceiling: z.object({                                                                      // suspended / plasterboard ceilings
    board_mm: z.tuple([z.number().positive(), z.number().positive()]),
    profile_system: z.string().max(60).optional(),                                         // 'CD60/UD27', 'T24'
    grid_mm: z.tuple([z.number().positive(), z.number().positive()]).optional(),
    profile_m_per_m2: z.number().positive().optional(),
  }).optional(),
  trim: z.object({                                                                         // skirting, profiles, edge trims
    profile: z.string().max(60), piece_length_mm: z.number().positive(), height_mm: z.number().positive().optional(),
  }).optional(),
});
export type FinishSpecs = z.infer<typeof FinishSpecs>;

export interface FinishQuantity { unit: 'l' | 'kg' | 'roll' | 'pack' | 'm' | 'pcs' | 'm2'; amount: number; buy: number; buyUnit: string; note?: string }
const ceil = (v: number) => Math.ceil(v - 1e-9);
/** Cheapest-in-volume can combination covering `litres` (fewest cans on ties); sizes ≤ 5 kinds. */
export function cansFor(litres: number, sizes: number[]): number[] {
  if (litres <= 1e-9) return [];
  const ss = [...new Set(sizes)].sort((a, b) => b - a).slice(0, 5);
  let best: number[] | null = null, bestV = Infinity;
  const go = (i: number, acc: number[], vol: number) => {
    if (vol >= litres - 1e-9) { if (vol < bestV - 1e-9 || (Math.abs(vol - bestV) < 1e-9 && acc.length < best!.length)) { best = [...acc]; bestV = vol; } return; }
    if (i >= ss.length || vol >= bestV) return;
    const max = ceil((litres - vol) / ss[i]);
    for (let k = max; k >= 0; k--) go(i + 1, [...acc, ...Array(k).fill(ss[i])], vol + k * ss[i]);
  };
  go(0, [], 0);
  return best ?? [];
}
/** Purchase quantity of a finish product for an area (m²) – or a run length (m) for trims – including waste (%).
 *  Height (mm) matters for wallpaper strips and vertical panels. Undefined when the product lacks the spec. */
export function finishQuantity(p: FinishSpecs & { pack?: { pcs: number; m2?: number }; actual_mm?: { w: number; h: number } }, q: { area_m2?: number; length_m?: number; height_mm?: number; wastePct?: number }): FinishQuantity | undefined {
  const w = 1 + (q.wastePct ?? 0) / 100, A = (q.area_m2 ?? 0) * w;
  if (p.paint) {
    const litres = (A * p.paint.coats) / p.paint.coverage_m2_per_l;
    const pick = cansFor(litres, p.paint.cans_l);
    const buy = Math.round(pick.reduce((s, c) => s + c, 0) * 100) / 100;
    return { unit: 'l', amount: Math.round(litres * 100) / 100, buy, buyUnit: pick.length ? pick.map(c => `${c} l`).join(' + ') : '0 l' };
  }
  if (p.plaster) { const kg = A * p.plaster.consumption_kg_m2; const bags = ceil(kg / p.plaster.bag_kg); return { unit: 'kg', amount: Math.round(kg * 10) / 10, buy: bags, buyUnit: `${bags} × ${p.plaster.bag_kg} kg` }; }
  if (p.wallpaper && q.height_mm) {
    const wp = p.wallpaper, strip = (q.height_mm + (wp.match === 'free' ? 0 : wp.repeat_mm) + 50) / 1000;  // +5 cm trim
    const perRoll = Math.max(1, Math.floor(wp.roll_length_m / strip));
    const wallWidth_m = (q.area_m2 ?? 0) / (q.height_mm / 1000);
    const strips = ceil((wallWidth_m * w * 1000) / wp.roll_width_mm);
    const rolls = ceil(strips / perRoll);
    return { unit: 'roll', amount: strips, buy: rolls, buyUnit: `${rolls} rol.`, note: `${strips} pasów, ${perRoll} z rolki` };
  }
  if (p.panel) {
    const pitch = (p.panel.module_width_mm + p.panel.gap_mm) / 1000, len = p.panel.length_mm / 1000;
    const n = ceil(A / (pitch * len));
    return { unit: 'pcs', amount: n, buy: p.pack?.pcs ? ceil(n / p.pack.pcs) : n, buyUnit: p.pack?.pcs ? `${ceil(n / p.pack.pcs)} opak.` : `${n} szt.` };
  }
  if (p.carpet) { const m = ceil((A / (p.carpet.roll_width_mm / 1000)) * 10) / 10; return { unit: 'm', amount: m, buy: m, buyUnit: `${m} mb z rolki ${p.carpet.roll_width_mm / 1000} m` }; }
  if (p.ceiling) {
    const b = (p.ceiling.board_mm[0] * p.ceiling.board_mm[1]) / 1e6, n = ceil(A / b);
    return { unit: 'pcs', amount: n, buy: n, buyUnit: `${n} płyt${p.ceiling.profile_m_per_m2 ? ` + ${ceil(A * p.ceiling.profile_m_per_m2)} m profili` : ''}` };
  }
  if (p.trim && q.length_m) { const n = ceil((q.length_m * w * 1000) / p.trim.piece_length_mm); return { unit: 'pcs', amount: n, buy: n, buyUnit: `${n} × ${p.trim.piece_length_mm / 1000} m` }; }
  if (p.pack?.m2) { const packs = ceil(A / p.pack.m2); return { unit: 'pack', amount: Math.round(A * 100) / 100, buy: packs, buyUnit: `${packs} opak. (${Math.round(packs * p.pack.m2 * 100) / 100} m²)` }; }
  if (q.area_m2 !== undefined) return { unit: 'm2', amount: Math.round(A * 100) / 100, buy: Math.round(A * 100) / 100, buyUnit: `${Math.round(A * 100) / 100} m²` };
  return undefined;
}

// ---------- ProductRef@1.1.0 ----------
// A Library component publishes its whole catalogue on one port: `products` (all products), `product` stays the
// first one so 1.0 consumers keep working. With `collection: 'products'` an element filter on the connector
// ({ kind: 'elements', urns: [...] }) selects single products. The product URN '<ws>/<library>#<id>' is stable
// across renames (the id never changes); `library.revision` grows with every change so consumers can pin.
export const PriceObservation = z.object({
  amount: z.number().nonnegative(), currency: z.literal('PLN'), unit: z.enum(['pcs', 'm2', 'pack', 'm', 'l', 'kg']),   // l / kg: paints, plasters
  source: z.string().optional(), date: z.string().optional(),
  supplier: z.string().optional(),                                   // shop / distributor the price was observed at
  vat: z.boolean().optional(),                                       // true = gross (incl. VAT)
  status: ReadingStatusSchema.optional(),                            // 'ordered' for an order confirmation, 'assumed' for an estimate
});
export const ProductV1_1 = z.object({
  urn: Urn,
  sku: z.string().optional(),
  name: z.string(),
  nominal: z.string().optional(),
  actual_mm: z.object({ w: z.number().positive(), h: z.number().positive() }).optional(),
  thickness_mm: z.number().positive().optional(),
  pack: z.object({ pcs: z.number().int().positive(), m2: z.number().positive().optional() }).optional(),
  prices: z.array(PriceObservation).default([]),
  assets: z.array(z.object({ kind: z.enum(['image', 'texture', 'datasheet', 'model']), blob: z.string() })).default([]),
  // 1.1 additions
  id: z.string().optional(),                                         // stable id inside the library (urn = '<ws>/<lib>#<id>')
  // library categories (B) ∪ furniture catalogue categories (D-R2-01)
  category: z.enum(['tile', 'board', 'paint', 'material', 'fixture', 'furniture', 'lighting', 'appliance', 'door', 'window', 'other',
    'sanitary', 'kitchen', 'storage', 'bed', 'seating', 'table', 'decor',
    'plaster', 'wallpaper', 'panel', 'carpet', 'stone', 'ceiling', 'trim']).optional(),
  manufacturer: z.string().optional(),
  collection: z.string().optional(),                                 // manufacturer series / collection
  supplier: z.string().optional(),
  finish: z.string().optional(),                                     // 'mat', 'poler', 'PVD'
  colour: z.string().optional(),
  tags: z.array(z.string()).default([]),
  size_mm: z.object({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }).optional(),  // 3D objects (width × depth × height)
  texture: z.object({ blob: BlobPath, size_mm: z.tuple([z.number().positive(), z.number().positive()]), variants: z.number().int().positive().optional() }).optional(),
  geometry: z.object({                                               // normalised product geometry (metres, Y up, pivot at floor centre)
    blob: BlobPath, format: z.enum(['glb', 'gltf']),
    bbox_m: z.object({ min: z.tuple([z.number(), z.number(), z.number()]), max: z.tuple([z.number(), z.number(), z.number()]) }),
    footprint_mm: Polygon.optional(),                                // plan symbol outline (x right, y = −z of the model, mm)
    triangles: z.number().int().nonnegative().optional(),
    lods: z.array(z.object({ triangles: z.number().int().nonnegative(), blob: BlobPath.optional() })).optional(),
  }).optional(),
  status: ReadingStatusSchema.optional(),                            // 'ordered' fittings, 'project' shortlist, 'assumed' placeholder
  // E-R3: display colour when there is no texture ('#rrggbb'); finish is free text ('mat', 'poler', 'matt', 'gloss'…)
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  // D-R2-01: furniture planning fields
  dims_mm: z.object({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }).optional(),
  mount: z.enum(['floor', 'wall']).optional(),
  mountHeight_mm: z.number().optional(),
  clearance_mm: z.object({ front: z.number().nonnegative(), side: z.number().nonnegative().optional() }).optional(),
  services: z.array(z.object({ kind: z.string(), h: z.number(), dx: z.number().optional() })).optional(),
  watts: z.number().nonnegative().optional(),
}).merge(FinishSpecs);
export type ProductV1_1 = z.infer<typeof ProductV1_1>;
export const ProductRefSchemaV1_1 = z.object({
  product: ProductV1_1,
  products: z.array(ProductV1_1).optional(),
  library: z.object({ component: z.string(), revision: z.number().int().nonnegative(), name: z.string().optional() }).optional(),
  status: PayloadStatus,
});
export type ProductRefV1_1 = z.infer<typeof ProductRefSchemaV1_1>;
export const ProductRefV1_1 = defineContract({
  id: 'ProductRef', version: '1.1.0', schema: ProductRefSchemaV1_1, collection: 'products', key: keyBy('urn'),
  statusOf: p => weakest([p.status, ...(p.products ?? [p.product]).map(x => x.status)]),
  description: 'Products (tiles, fittings, furniture…) with real dimensions, packs, dated prices, textures and geometry; one or a whole library.',
});
/** All products of a ProductRef payload (1.0: the single product; 1.1: the catalogue). */
export const productsOf = (p: { product?: unknown; products?: unknown[] } | undefined | null): ProductV1_1[] =>
  (p?.products ?? (p?.product ? [p.product] : [])) as ProductV1_1[];

// ---------- TypeLibrary@1.1.0 ---------- (R1-A7: nominal and structural opening sizes, names)
const Size = z.object({ width_mm: z.number().positive(), height_mm: z.number().positive() });
export const TypeLibrarySchemaV1_1 = TypeLibrarySchema.extend({
  openingTypes: z.array(z.object({
    id: z.string(), kind: z.enum(['door', 'window']), width_mm: z.number().positive(), height_mm: z.number().positive(), product: Urn.optional(),
    name: z.string().optional(), nominal: Size.optional(), structural: Size.optional(),
  })),
});
export const TypeLibraryV1_1 = defineContract({
  id: 'TypeLibrary', version: '1.1.0', schema: TypeLibrarySchemaV1_1, collection: 'wallTypes', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Wall/slab layer assemblies and door/window types (nominal and structural sizes).',
});

// ---------- ScaledUnderlay@1.1.0 ---------- (D-08 + E14-F01-S07 vector snap layer)
const Provenance = z.object({
  status: z.literal('project'), source_status: z.literal('drawing'), source_id: z.string(),
  source: z.object({ kind: z.enum(['pdf', 'image']), page: z.number().int().positive(), scale: z.number(), file: z.string() }),
  note: z.string(), label: Localized,
});
/** Line segments extracted from the PDF page's own vector drawing (pdf.js operator list, in a worker), already
 *  transformed to project millimetres: flat [x1, y1, x2, y2, …]. The plan editor snaps to them ('PDF vector'). */
export const UnderlayVectors = z.object({
  segments: z.array(z.number()).refine(a => a.length % 4 === 0, 'segments are flat quadruples x1,y1,x2,y2'),
  count: z.number().int().nonnegative(),
  truncated: z.boolean(),
  minLength_mm: z.number().nonnegative().optional(),
});
const UnderlayPageV1_1 = ScaledUnderlaySchema.extend({
  id: z.string(), name: z.string(), kind: z.enum(['pdf', 'image']), size: Pt2,
  rotationDeg: z.number(), locked: z.boolean(), calibrated: z.boolean(),
  scale: z.object({ mmPerPx: z.number(), measured: z.number().optional(), declared: z.number().optional(), deviationPct: z.number().optional() }),
  residualPct: z.number().optional(), rotationResidualDeg: z.number().optional(),
  provenance: Provenance.optional(),
  vectors: UnderlayVectors.optional(),
});
export const ScaledUnderlaySchemaV1_1 = ScaledUnderlaySchema.extend({
  id: z.string().optional(), name: z.string().optional(), kind: z.enum(['pdf', 'image']).optional(), size: Pt2.optional(),
  rotationDeg: z.number().optional(), locked: z.boolean().optional(), calibrated: z.boolean().optional(),
  scale: UnderlayPageV1_1.shape.scale.optional(), residualPct: z.number().optional(), rotationResidualDeg: z.number().optional(),
  provenance: Provenance.optional(), vectors: UnderlayVectors.optional(),
  transform: Mat3,
  pages: z.array(UnderlayPageV1_1).optional(),
});
export const ScaledUnderlayV1_1 = defineContract({
  id: 'ScaledUnderlay', version: '1.1.0', schema: ScaledUnderlaySchemaV1_1, collection: 'pages', key: keyBy('id'),
  statusOf: p => weakest([p.status, ...(p.pages ?? []).map(x => x.status)]),
  description: 'Calibrated raster/PDF pages placed in project millimetres (first page at the top level), with the PDF vector snap layer.',
});

// ---------- FileSet@1.1.0 ---------- (E12-F01-S03 version stack and tags)
export const FileSetSchemaV1_1 = FileSetSchema.extend({
  files: z.array(FileSetSchema.shape.files.element.extend({
    id: z.string().optional(),                       // stable file id (version stack key)
    version: z.number().int().positive().optional(), // version number of this (current) blob
    versions: z.number().int().positive().optional(),
    tags: z.array(z.string()).optional(),
    kind: z.enum(['drawing', 'photo', 'scan', 'offer', 'price-list', 'invoice', 'datasheet', 'model', 'other']).optional(),
    added: z.string().optional(),
    status: ReadingStatusSchema.optional(),
  })),
});
export const FileSetV1_1 = defineContract({
  id: 'FileSet', version: '1.1.0', schema: FileSetSchemaV1_1, collection: 'files', key: keyBy('blob'), statusOf: statusOfCollection('files'),
  description: 'Files held by a Documents component (current version of each file stack, tags, kind).',
});

// ---------- Table@1.2.0 ---------- (E26-F01-S03 groups, S05 per-cell provenance)
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const TableSchemaV1_2Base = TableSchemaV1_1.innerType().extend({
  groups: z.array(z.object({
    key: z.string(),                                 // 'L0' or 'L0▸R01'
    label: z.string(),
    depth: z.number().int().nonnegative(),
    rows: z.array(z.string()),                       // row ids in the group (all depths)
    totals: z.record(Cell),
  })).optional(),
  rows: z.array(z.object({
    id: z.string(), cells: z.record(Cell), status: ReadingStatusSchema.optional(),
    group: z.string().optional(),                    // innermost group key
    source: z.object({ component: z.string(), element: z.string() }).optional(),   // where to 'Edit at source'
    cellStatus: z.record(ReadingStatusSchema).optional(),                          // per-cell provenance when weaker than the row
  })),
});
function knownColumnsV1_2(t: z.infer<typeof TableSchemaV1_2Base>, ctx: z.RefinementCtx) {
  const cols = new Set(t.columns.map(c => c.id));
  if (cols.size !== t.columns.length) ctx.addIssue({ code: 'custom', message: 'duplicate column id', path: ['columns'] });
  for (const r of t.rows) for (const k of [...Object.keys(r.cells), ...Object.keys(r.cellStatus ?? {})]) if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `row ${r.id}: unknown column ${k}`, path: ['rows'] });
  for (const k of [...Object.keys(t.totals ?? {}), ...(t.groups ?? []).flatMap(g => Object.keys(g.totals))]) if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `totals: unknown column ${k}`, path: ['totals'] });
}
export const TableSchemaV1_2 = TableSchemaV1_2Base.superRefine(knownColumnsV1_2);
export const TableV1_2 = defineContract({
  id: 'Table', version: '1.2.0', schema: TableSchemaV1_2, collection: 'rows', key: keyBy('id'), statusOf: statusOfCollection('rows'),
  description: 'Typed columns + rows (+ totals, groups with subtotals, per-cell provenance and source element).',
});

// ---------- PhotoSet@1.0.0 (new) ---------- (E12-F02-S01)
export const PhotoSetSchema = z.object({
  photos: z.array(z.object({
    id: z.string(), urn: Urn,                        // '<ws>/<photos>#<id>'
    blob: BlobPath, name: z.string(), mime: z.string(), sha256: Sha256Hex.optional(),
    takenAt: z.string().optional(),                  // ISO (EXIF DateTimeOriginal or upload)
    caption: z.string().optional(),
    level: z.string().optional(),
    pin: Pt2.optional(),                             // where it was taken, project mm (plan)
    heading_deg: z.number().optional(),              // camera direction, 0 = +x, counter-clockwise
    elements: z.array(Urn).default([]),              // linked elements (rooms, walls, surfaces…)
    annotations: z.number().int().nonnegative().default(0),
    tags: z.array(z.string()).default([]),
    status: ReadingStatusSchema.optional(),          // a site photo is evidence: 'measured' when it carries a measurement overlay
  })),
  status: PayloadStatus,
});
export type PhotoSet = z.infer<typeof PhotoSetSchema>;
export const PhotoSet = defineContract({
  id: 'PhotoSet', version: '1.0.0', schema: PhotoSetSchema, collection: 'photos', key: keyBy('urn'), statusOf: statusOfCollection('photos'),
  description: 'Site photos and scans with plan pins, camera direction, annotations and links to element URNs.',
});

// ---------- PlacementSet@1.1.0 ---------- (D-R2-02)
const Pt2b = z.tuple([z.number(), z.number()]);
export const PlacementSetSchemaV1_1 = PlacementSetSchema.extend({
  placements: z.array(PlacementSetSchema.shape.placements.element.extend({
    id: z.string().optional(), label: z.string().optional(), category: z.string().optional(), mount: z.enum(['floor', 'wall']).optional(),
    size_mm: z.object({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }).optional(),
    footprint: z.array(Pt2b).optional(),
    host: z.object({ surface: Urn, u_mm: z.number(), from: z.enum(['start', 'end']), gap_mm: z.number().optional() }).optional(),
    services: z.array(z.string()).optional(),
  })),
});
export const PlacementSetV1_1 = defineContract({
  id: 'PlacementSet', version: '1.1.0', schema: PlacementSetSchemaV1_1, collection: 'placements', key: keyBy('urn'), statusOf: statusOfCollection('placements'),
  description: 'Placed products (furniture, fixtures) in rooms with transform, size, footprint, host surface offset and services.',
});

// ---------- ServicePointSet@1.1.0 ---------- (D-R2-03)
export const ServicePointSetSchemaV1_1 = ServicePointSetSchema.extend({
  points: z.array(ServicePointSetSchema.shape.points.element.extend({
    id: z.string().optional(), subtype: z.string().optional(), label: z.string().optional(),
    u_mm: z.number().optional(), corner: z.string().optional(), count: z.number().int().positive().optional(), dn: z.number().positive().optional(),
    controls: z.array(Urn).optional(), request: z.boolean().optional(), for: Urn.optional(), resolves: Urn.optional(),
  })),
});
export const ServicePointSetV1_1 = defineContract({
  id: 'ServicePointSet', version: '1.1.0', schema: ServicePointSetSchemaV1_1, collection: 'points', key: keyBy('urn'), statusOf: statusOfCollection('points'),
  description: 'Sockets, switches, light points, water/waste outlets with heights, offsets from corners, requests and resolutions.',
});

// ---------- Scene3D@1.3.0 ---------- (E-R2, D-R2-04)
const Pieces = z.object({ pieces: z.array(z.object({ o: z.array(Pt2b), s: z.number().int(), r: z.number() })).optional() }).passthrough();
export const SceneNodeV1_3 = SceneNodeV1_2.extend({
  geometry: (SceneNodeV1_2.shape.geometry as z.ZodOptional<z.ZodTypeAny>).unwrap().and(Pieces).optional(),
  option: z.object({ group: z.string(), id: z.string() }).optional(),
  model: z.string().optional(), size: Pt3.optional(), product: Urn.optional(),
  kind: z.enum(['wall', 'opening', 'glass', 'frozen', 'floor', 'slab', 'roof', 'gable', 'stair', 'landing', 'other', 'furniture', 'finish', 'fixture']).optional(),
});
const baseMat = (Scene3DSchemaV1_2.shape.materials as z.ZodArray<z.AnyZodObject>).element;
export const SceneMaterialV1_3 = baseMat.extend({
  kind: z.enum(['tile', 'board', 'panel', 'paint', 'plaster', 'joint', 'product', 'wallpaper', 'slats', 'carpet', 'stone', 'microcement', 'ceiling', 'led', 'trim', 'skirting', 'cornice']).optional(),
  map: z.string().optional(), tile: z.tuple([z.number().positive(), z.number().positive()]).optional(),
  joint: z.object({ width: z.number().nonnegative(), color: z.string().optional() }).optional(),
  variation: z.number().min(0).max(0.5).optional(),
  pattern: z.object({ kind: z.enum(['grid', 'brick']), offset: z.number().optional(), rotationDeg: z.number().optional(), origin: Pt2b.optional() }).optional(),
  metalness: z.number().min(0).max(1).optional(), product: Urn.optional(), productName: z.string().optional(),
});
export const SceneCamera = z.object({
  id: z.string(), name: z.string(), position: Pt3, target: Pt3, fovDeg: z.number().positive(), lens_mm: z.number().positive().optional(),
  verticalCorrection: z.boolean().optional(), options: z.record(z.string()).optional(), categories: z.array(z.string()).optional(),
  level: z.string().nullable().optional(), section: z.number().nullable().optional(),
}).passthrough();
export const Scene3DSchemaV1_3 = Scene3DSchemaV1_2.extend({
  nodes: z.array(SceneNodeV1_3),
  materials: z.array(SceneMaterialV1_3),
  cameras: z.array(SceneCamera).optional(),
  options: z.array(z.object({ group: z.string(), label: z.string(), options: z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })) })).optional(),
});
export const Scene3DV1_3 = defineContract({
  id: 'Scene3D', version: '1.3.0', schema: Scene3DSchemaV1_3, collection: 'nodes', key: r => String((r as { id?: string })?.id ?? ''),
  statusOf: p => weakest([p.status, ...p.nodes.map(n => n.status as never)]),
  description: 'Scene node tree (metres, z up): element/owner/level/kind/status, option membership, product GLBs, tile pieces, finish materials, saved cameras and option groups.',
});

/** R2 versions defined by B (live since the R2 integration, B-01). */
export const R2B_STAGED = { ProductRefV1_1, TypeLibraryV1_1, ScaledUnderlayV1_1, FileSetV1_1, TableV1_2, PlacementSetV1_1, ServicePointSetV1_1, Scene3DV1_3 } as const;
export const R2B_STAGED_CHANGELOG: Record<string, { version: string; note: string }> = {
  ProductRef: { version: '1.1.0', note: 'Additive (B, D-R2-01, E-R3): color, dims_mm, mount, mountHeight_mm, clearance_mm, services, watts, furniture categories; finish specs paint/plaster/wallpaper/panel/board/carpet/stone/ceiling/trim and their categories; `products[]` (whole library on one port, `product` = first), `library {component, revision}`, product id/category/manufacturer/collection/supplier/finish/colour/tags/size_mm/texture/geometry/status, price supplier/vat/status; collection `products` keyed by urn.' },
  TypeLibrary: { version: '1.1.0', note: 'Additive (R1-A7): opening type name, nominal and structural sizes.' },
  ScaledUnderlay: { version: '1.1.0', note: 'Additive (D-08): page id/name/kind/size/rotation/locked/calibrated/scale/residuals/provenance + `pages[]` (collection keyed by id); E14-F01-S07: `vectors` snap layer (segments in mm).' },
  FileSet: { version: '1.1.0', note: 'Additive: file id, version/versions (version stack), tags, kind, added, status.' },
  Table: { version: '1.2.0', note: 'Additive: `groups` with subtotals, row `group`, `source {component, element}` and `cellStatus`.' },
  PlacementSet: { version: '1.1.0', note: 'Additive (D-R2-02): id, label, category, mount, size_mm, footprint, host {surface,u_mm,from,gap_mm}, services.' },
  ServicePointSet: { version: '1.1.0', note: 'Additive (D-R2-03): id, subtype, label, u_mm + corner, count, dn, controls, request/for/resolves.' },
  Scene3D: { version: '1.3.0', note: 'Additive (E-R2, D-R2-04): node option/model/size/product, kinds furniture/finish/fixture, polygon pieces; material kind/map/tile/joint/variation/pattern/metalness/product; scene cameras and options.' },
};
export const R2B_NEW_CHANGELOG: Record<string, { version: string; note: string }[]> = {
  PhotoSet: [{ version: '1.0.0', note: 'New (R2): site photos with plan pins, direction, annotations and element links.' }],
};
