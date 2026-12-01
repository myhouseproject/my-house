// R2 additive contract versions (contracts owner: agent B library-docs). Same pattern as contracts/r1.ts:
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

// ---------- ProductRef@1.1.0 ----------
// A Library component publishes its whole catalogue on one port: `products` (all products), `product` stays the
// first one so 1.0 consumers keep working. With `collection: 'products'` an element filter on the connector
// ({ kind: 'elements', urns: [...] }) selects single products. The product URN '<ws>/<library>#<id>' is stable
// across renames (the id never changes); `library.revision` grows with every change so consumers can pin.
export const PriceObservation = z.object({
  amount: z.number().nonnegative(), currency: z.literal('PLN'), unit: z.enum(['pcs', 'm2', 'pack', 'm']),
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
  category: z.enum(['tile', 'board', 'paint', 'material', 'fixture', 'furniture', 'lighting', 'appliance', 'door', 'window', 'other']).optional(),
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
});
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
export const TableSchemaV1_2 = TableSchemaV1_1.innerType().extend({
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

/** Staged R2 versions (see the header). */
export const R2B_STAGED = { ProductRefV1_1, TypeLibraryV1_1, ScaledUnderlayV1_1, FileSetV1_1, TableV1_2 } as const;
export const R2B_STAGED_CHANGELOG: Record<string, { version: string; note: string }> = {
  ProductRef: { version: '1.1.0', note: 'Additive: `products[]` (whole library on one port, `product` = first), `library {component, revision}`, product id/category/manufacturer/collection/supplier/finish/colour/tags/size_mm/texture/geometry/status, price supplier/vat/status; collection `products` keyed by urn.' },
  TypeLibrary: { version: '1.1.0', note: 'Additive (R1-A7): opening type name, nominal and structural sizes.' },
  ScaledUnderlay: { version: '1.1.0', note: 'Additive (D-08): page id/name/kind/size/rotation/locked/calibrated/scale/residuals/provenance + `pages[]` (collection keyed by id); E14-F01-S07: `vectors` snap layer (segments in mm).' },
  FileSet: { version: '1.1.0', note: 'Additive: file id, version/versions (version stack), tags, kind, added, status.' },
  Table: { version: '1.2.0', note: 'Additive: `groups` with subtotals, row `group`, `source {component, element}` and `cellStatus`.' },
};
export const R2B_NEW_CHANGELOG: Record<string, { version: string; note: string }[]> = {
  PhotoSet: [{ version: '1.0.0', note: 'New (R2): site photos with plan pins, direction, annotations and element links.' }],
};
