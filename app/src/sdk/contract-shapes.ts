// Local stand-in for the contract registry: loose zod shapes of the v1 catalogue (system-design §1.5), used by
// the conformance kit to check that fixture outputs have the declared shape. At integration the kit is given
// the Engine agent's real schemas (app/src/contracts) via `runConformance(plugin, { contractSchema })`.
import { z } from 'zod';

const status = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived', 'to_verify']).optional();
const pt = z.tuple([z.number(), z.number()]);
const pt3 = z.tuple([z.number(), z.number(), z.number()]);
const set = (key: string, record: z.ZodTypeAny) => z.object({ [key]: z.array(record), status }).passthrough();

export const CONTRACT_SHAPES: Record<string, z.ZodTypeAny> = {
  FileSet: set('files', z.object({ blob: z.string(), name: z.string(), mime: z.string(), size: z.number(), sha256: z.string(), pages: z.number().optional() }).passthrough()),
  PdfPageSet: set('pages', z.object({ blob: z.string(), page: z.number().int().positive(), sizePt: pt, vector: z.boolean().optional() }).passthrough()),
  Measurements: set('readings', z.object({ key: z.string(), label: z.string(), value_mm: z.number(), status: z.string(), datum: z.string(), expression: z.string().optional(), pin: pt.optional(), evidence: z.string().optional() }).passthrough()),
  'Geometry.Level': z.object({
    level: z.object({ id: z.string(), elevation_mm: z.number() }).passthrough(),
    walls: z.array(z.object({ urn: z.string(), rect: z.tuple([z.number(), z.number(), z.number(), z.number()]), status: z.string() }).passthrough()),
    openings: z.array(z.object({ urn: z.string(), host: z.string(), status: z.string() }).passthrough()),
    rooms: z.array(z.object({ urn: z.string(), polygon: z.array(pt), area_m2: z.number(), status: z.string() }).passthrough()),
    status,
  }).passthrough(),
  RoomSet: set('rooms', z.object({ urn: z.string(), number: z.number(), name: z.string(), level: z.string(), polygon: z.array(pt), area_m2: z.number(), perimeter_mm: z.number(), clearHeight_mm: z.number(), openings: z.array(z.object({ urn: z.string() }).passthrough()), status: z.string() }).passthrough()),
  SurfaceSet: set('surfaces', z.object({ urn: z.string(), room: z.string(), kind: z.enum(['floor', 'wall', 'ceiling', 'reveal']), polygon2d: z.array(pt), frame3d: z.object({ origin: pt3, u: pt3, v: pt3 }), holes: z.array(z.unknown()), netArea_m2: z.number(), datum: z.string(), status: z.string() }).passthrough()),
  SemanticModel: z.object({ tables: z.object({ Levels: z.array(z.unknown()), Rooms: z.array(z.unknown()), Walls: z.array(z.unknown()), Surfaces: z.array(z.unknown()), Openings: z.array(z.unknown()) }).passthrough(), relationships: z.array(z.unknown()), measures: z.array(z.object({ id: z.string(), expr: z.string() }).passthrough()), status }).passthrough(),
  Scene3D: z.object({ units: z.literal('mm'), nodes: z.array(z.object({ id: z.string(), pick: z.string(), layer: z.string(), material: z.string(), geometry: z.object({ kind: z.string() }).passthrough() }).passthrough()) }).passthrough(),
  Table: z.object({ columns: z.array(z.object({ key: z.string(), label: z.object({ pl: z.string(), en: z.string() }), type: z.enum(['string', 'number']) }).passthrough()), rows: z.array(z.record(z.union([z.string(), z.number()]))), status }).passthrough(),
  RoomSheet: z.object({ room: z.object({ urn: z.string(), area_m2: z.number() }).passthrough().nullable(), walls: z.array(z.unknown()), openings: z.array(z.unknown()), readings: z.array(z.unknown()), status }).passthrough(),
};

/** Shape for a contract ref ('RoomSet@1.0.0'); undefined when the stand-in has none (the check is then skipped). */
export const shapeFor = (ref: string): z.ZodTypeAny | undefined => CONTRACT_SHAPES[ref.split('@')[0]];
