// Dokument projektu `myhouse.document/1` – jedno źródło prawdy dla 2D, 3D i paneli.
// Każdy element ma pochodzenie (status + źródło), zgodnie z zasadami projektu (docs/PROJECT_PLAN.md).
import { z } from 'zod';

export const Point = z.tuple([z.number(), z.number()]);
export type Point = z.infer<typeof Point>;

export const Status = z.enum(['measured', 'project', 'ordered', 'assumed', 'derived']);
export type Status = z.infer<typeof Status>;

export const Provenance = z.object({
  status: Status,
  source_status: z.string().optional(),
  source_id: z.string().optional(),
  source: z.record(z.union([z.string(), z.number()])).optional(),
  note: z.string().optional(),
});
export type Provenance = z.infer<typeof Provenance>;

export const Level = z.object({
  id: z.string(), name: z.string(), elevation_mm: z.number(), ceiling_mm: z.number(),
  wall_top_mm: z.number(), slab_thickness_mm: z.number(),
});

export const Wall = z.object({
  id: z.string(), type: z.literal('wall'), kind: z.enum(['wall_core', 'partition', 'column']), level: z.string(),
  footprint_mm: z.array(Point).min(3), z_bottom_mm: z.number(), z_top_mm: z.number(), provenance: Provenance,
});
export type Wall = z.infer<typeof Wall>;

export const Opening = z.object({
  id: z.string(), type: z.enum(['window', 'door', 'passage']), level: z.string(),
  rect_mm: z.tuple([Point, Point]), sill_mm: z.number(), top_mm: z.number(),
  nominal_width_mm: z.number().nullish(), nominal_height_mm: z.number().nullish(),
  rooms: z.array(z.number().nullable()).default([]), label: z.string().nullish(),
  height_status: Status.optional(), provenance: Provenance,
});
export type Opening = z.infer<typeof Opening>;

export const Room = z.object({
  id: z.string(), type: z.literal('room'), number: z.number(), name: z.string(), level: z.string(),
  polygon_mm: z.array(Point).min(3), reported_area_m2: z.number().nullish(),
  clear_height_mm: z.number().nullish(), provenance: Provenance,
});
export type Room = z.infer<typeof Room>;

export const Issue = z.object({
  id: z.string(), topic: z.string(), priority: z.string().nullish(),
  observation: z.string().nullish(), handling: z.string().nullish(),
});

export const HouseDocument = z.object({
  schema: z.literal('myhouse.document/1'),
  project: z.object({ id: z.string(), name: z.string(), units: z.literal('mm'), coordinate_note: z.string().nullish() }),
  generated_from: z.record(z.unknown()).optional(),
  levels: z.array(Level).min(1),
  walls: z.array(Wall),
  openings: z.array(Opening),
  rooms: z.array(Room),
  issues: z.array(Issue).default([]),
}).superRefine((doc, ctx) => {
  const ids = new Set<string>();
  for (const el of [...doc.walls, ...doc.openings, ...doc.rooms]) {
    if (ids.has(el.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Powtórzony identyfikator ${el.id}` });
    ids.add(el.id);
  }
  const levels = new Set(doc.levels.map(l => l.id));
  for (const el of [...doc.walls, ...doc.openings, ...doc.rooms]) {
    if (!levels.has(el.level)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${el.id}: nieznana kondygnacja ${el.level}` });
  }
});
export type HouseDocument = z.infer<typeof HouseDocument>;

export type Element = Wall | Opening | Room;

export function elementById(doc: HouseDocument, id: string): Element | undefined {
  return doc.walls.find(w => w.id === id) ?? doc.openings.find(o => o.id === id) ?? doc.rooms.find(r => r.id === id);
}

export function polygonArea(points: Point[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export function bounds(points: Point[]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of points) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}

export const STATUS_LABEL: Record<Status, string> = {
  measured: 'pomiar', project: 'projekt', ordered: 'zamówione', assumed: 'założenie', derived: 'wyliczone',
};
export const STATUS_COLOR: Record<Status, string> = {
  measured: '#2e7d4f', project: '#3b6ea8', ordered: '#7b4fa8', assumed: '#b8741a', derived: '#6b7a80',
};
