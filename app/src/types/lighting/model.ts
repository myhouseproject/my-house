// Lighting & electrics – part schema and private shapes of consumed contracts.
import { z } from 'zod';

export const PART = 'lighting.yaml';
export const TYPE_ID = 'myhouse.lighting';
export const ICON = 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4';

export const POINT_KINDS = ['light', 'wall_light', 'socket', 'switch', 'data', 'tv'] as const;
export type PointKind = typeof POINT_KINDS[number];
/** Ceiling light fixtures beyond a plain point: a pendant on a cord, a track with spots, an LED strip (Interior 3). */
export const FIXTURES = ['pendant', 'track', 'strip'] as const;
export type Fixture = typeof FIXTURES[number];
export const FIXTURE_LABEL: Record<Fixture, { pl: string; en: string }> = {
  pendant: { pl: 'Lampa wisząca', en: 'Pendant' }, track: { pl: 'Szynoprzewód z reflektorami', en: 'Track light' }, strip: { pl: 'Taśma LED', en: 'LED strip' },
};
/** Defaults: pendant cord 700 mm; track 2 m with 4 spots of 7 W; strip 2 m at 10 W/m. */
export const FIXTURE_DEFAULT = { drop: 700, length: 2000, spots: 4, spotW: 7, wPerM: 10 } as const;
export const isLinear = (p: { fixture?: Fixture }) => p.fixture === 'track' || p.fixture === 'strip';

export const CIRCUIT_KINDS = ['lighting', 'sockets', 'dedicated'] as const;

const nonneg = z.number().finite().nonnegative();
export const Status = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);
// onWall: the floor plan wall ('Z03') – the stable reference; `wall` ('S2') is its room-local label
export const Host = z.object({ wall: z.string().min(1), u: nonneg, from: z.enum(['start', 'end']), onWall: z.string().min(1).optional() });
export type Host = z.infer<typeof Host>;
const Id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/);

export const Point = z.object({
  id: Id,
  kind: z.enum(POINT_KINDS),
  /** Absent = a point of the electrical scheme only (2026-12-12, logical item): on a circuit, not yet placed in a room. */
  room: z.string().min(1).optional(),
  host: Host.optional(),                          // wall points: offset along the wall surface from a named corner
  at: z.tuple([z.number().finite(), z.number().finite()]).optional(), // ceiling / free points: plan position
  height: nonneg.optional(),                      // mm from finished floor; omitted for ceiling lights = clear height
  label: z.string().max(80).optional(),
  product: z.string().optional(),                 // Library product URN
  watts: nonneg.optional(),
  count: z.number().int().min(1).max(4).optional(),   // multiple socket / multi-gang switch
  ip: z.string().regex(/^IP\d{2}$/).optional(),   // e.g. IP44 in bathrooms
  circuit: z.string().optional(),
  controls: z.array(z.string()).optional(),       // switch → light ids it switches
  letter: z.string().max(2).optional(),           // switching group letter (a, b…)
  resolves: z.string().optional(),                // URN of the furniture service request this point fulfils
  // ceiling light fixtures (kind 'light' only): pendant / track / strip
  fixture: z.enum(FIXTURES).optional(),
  drop: nonneg.optional(),                        // pendant: cord length below the ceiling (mm)
  length: z.number().finite().positive().optional(), // track / strip: length (mm), centred on the point
  dir: z.number().finite().optional(),            // track / strip: direction on the plan (deg, 0 = along x)
  spots: z.number().int().min(0).max(60).optional(), // track: number of spots
  wPerM: nonneg.optional(),                       // strip: power per metre (W/m)
  status: Status,
});
export type Point = z.infer<typeof Point>;

export const Circuit = z.object({ id: Id, name: z.string().max(60), kind: z.enum(CIRCUIT_KINDS), breaker_A: z.number().positive().optional() });
export type Circuit = z.infer<typeof Circuit>;

/** The distribution board of the scheme (2026-12-12): its name and main breaker. */
export const Board = z.object({ name: z.string().max(60), main_A: z.number().positive().optional() });
export type Board = z.infer<typeof Board>;

export const LightingPart = z.object({
  board: Board.optional(),
  points: z.array(Point),
  circuits: z.array(Circuit),
}).superRefine((p, ctx) => {
  const ids = new Set<string>();
  p.points.forEach((x, i) => { if (ids.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate point ${x.id}`, path: ['points', i] }); ids.add(x.id); });
  const cs = new Set<string>();
  p.circuits.forEach((x, i) => { if (cs.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate circuit ${x.id}`, path: ['circuits', i] }); cs.add(x.id); });
});
export type LightingPart = z.infer<typeof LightingPart>;
export const emptyPart = (): LightingPart => ({ points: [], circuits: [] });

export const DEFAULT_HEIGHT: Record<PointKind, number | undefined> = { light: undefined, wall_light: 2000, socket: 300, switch: 1100, data: 300, tv: 1100 };
export const DEFAULT_WATTS: Record<PointKind, number> = { light: 10, wall_light: 8, socket: 200, switch: 0, data: 0, tv: 150 };
export const PREFIX: Record<PointKind, string> = { light: 'L', wall_light: 'K', socket: 'G', switch: 'W', data: 'D', tv: 'TV' };
export const KIND_LABEL: Record<PointKind, { pl: string; en: string }> = {
  light: { pl: 'Punkt świetlny (sufit)', en: 'Ceiling light' }, wall_light: { pl: 'Kinkiet', en: 'Wall light' },
  socket: { pl: 'Gniazdo wtyczkowe', en: 'Socket outlet' }, switch: { pl: 'Łącznik', en: 'Switch' },
  data: { pl: 'Gniazdo teleinformatyczne', en: 'Data outlet' }, tv: { pl: 'Gniazdo RTV', en: 'TV outlet' },
};
export const CIRCUIT_DEFAULT: Record<string, { id: string; name: string; kind: Circuit['kind']; breaker_A: number }> = {
  lighting: { id: 'L1', name: 'Oświetlenie', kind: 'lighting', breaker_A: 10 },
  sockets: { id: 'G1', name: 'Gniazda', kind: 'sockets', breaker_A: 16 },
};
export const circuitKindFor = (k: PointKind): Circuit['kind'] | undefined => (k === 'light' || k === 'wall_light' || k === 'switch' ? 'lighting' : k === 'socket' || k === 'tv' ? 'sockets' : undefined);

export function nextId(ids: string[], prefix: string): string {
  let n = 0;
  for (const id of ids) { const m = id.match(new RegExp(`^${prefix}(\\d+)$`)); if (m) n = Math.max(n, Number(m[1])); }
  return `${prefix}${n + 1}`;
}

/** Service request (ServicePointSet point from Furniture/Kitchen) – private shape with the additive fields. */
export interface RequestLoose {
  urn: string; kind: string; room: string; surface?: string; position: [number, number]; height_mm: number; status?: string;
  request?: boolean; for?: string; label?: string; u_mm?: number;
}
export interface ProductLoose { product: { urn: string; name: string; watts?: number; prices?: { amount: number; unit: string }[] } }
export interface PlacementLoose { urn: string; label?: string; footprint?: [number, number][]; room: string }
