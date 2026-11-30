// Dokument `myhouse.document/2` – źródło prawdy aplikacji (docs/PRODUCT_DESIGN.md §3.3, §8.5).
// Ściany jako graf odcinków (oś + grubość, końce przypięte do lic innych ścian), otwory osadzone w ścianach,
// pomieszczenia z krawędziami związanymi z licami ścian. Każdy ważny parametr ma stos twierdzeń (claims).
import { z } from 'zod';

export const Status = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);
export type Status = z.infer<typeof Status>;
export const Datum = z.enum(['core', 'finished', 'centerline', 'floor', 'world']);

export const Claim = z.object({
  value: z.number(),
  status: Status,
  source_id: z.string().optional(),
  expression: z.string().optional(),   // np. "75+100+90cm" – tak jak zapisał wykonawca
  intent: z.enum(['correction', 'change', 'unlock']).optional(),
  by: z.string().optional(),
  on: z.string().optional(),            // data ISO
  note: z.string().optional(),
});
export type Claim = z.infer<typeof Claim>;

export const Param = z.object({
  value: z.number(),                    // wartość efektywna
  status: Status,
  datum: Datum.optional(),
  claims: z.array(Claim).min(1),        // tylko dopisywane; ostatnie rozstrzyga wg reguły pierwszeństwa
});
export type Param = z.infer<typeof Param>;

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

/** Koniec odcinka: współrzędna wzdłuż osi stała albo przypięta do lica innego odcinka. */
export const WallEnd = z.union([
  z.object({ at: z.number() }),
  z.object({ attach: z.object({ wall: z.string(), side: z.union([z.literal(-1), z.literal(1)]) }) }),
]);
export type WallEnd = z.infer<typeof WallEnd>;

export const Wall = z.object({
  id: z.string(),                       // np. P12.1
  group: z.string(),                    // ściana z projektu, np. P12
  kind: z.enum(['wall_core', 'partition', 'column']),
  level: z.string(),
  axis: z.enum(['x', 'y']),             // kierunek osi odcinka
  line: Param,                          // współrzędna osi prostopadła do kierunku (x dla osi 'y')
  thickness: Param,
  start: WallEnd,
  end: WallEnd,
  z_bottom_mm: z.number(),
  z_top_mm: z.number(),
  provenance: Provenance,
});
export type Wall = z.infer<typeof Wall>;

export const FrozenWall = z.object({
  id: z.string(), group: z.string(), kind: z.enum(['wall_core', 'partition', 'column']), level: z.string(),
  footprint_mm: z.array(z.tuple([z.number(), z.number()])).min(3),
  z_bottom_mm: z.number(), z_top_mm: z.number(), reason: z.string(), provenance: Provenance,
});
export type FrozenWall = z.infer<typeof FrozenWall>;

export const Opening = z.object({
  id: z.string(), type: z.enum(['window', 'door', 'passage']), level: z.string(),
  host: z.string(),                     // odcinek ściany (oś i grubość otworu = ściany)
  along: Param,                         // początek otworu wzdłuż osi ściany (mm, układ projektu)
  width: Param,
  sill: Param,
  head: Param,
  // gdy oś otworu nie pokrywa się z osią ściany (np. przy krótkim odcinku) – własna oś i przekrój
  axis: z.enum(['x', 'y']).optional(),
  cross_mm: z.tuple([z.number(), z.number()]).optional(),
  label: z.string().optional(),
  rooms: z.array(z.number()),
  provenance: Provenance,
});
export type Opening = z.infer<typeof Opening>;

/** Krawędź pomieszczenia: prosta x = c (axis 'x') lub y = c (axis 'y'); c stałe albo z lica ściany. */
export const RoomEdge = z.object({
  axis: z.enum(['x', 'y']),
  c: z.number(),
  bind: z.object({ wall: z.string(), side: z.union([z.literal(-1), z.literal(1)]) }).optional(),
});
export type RoomEdge = z.infer<typeof RoomEdge>;

export const Room = z.object({
  id: z.string(), number: z.number(), name: z.string(), level: z.string(),
  edges: z.array(RoomEdge).min(4),
  vertices_mm: z.array(z.tuple([z.number(), z.number()])).min(4), // obrys źródłowy (dowód); wierzchołki pochodne liczy silnik
  reported_area_m2: z.number().optional(),
  clear_height_mm: z.number().optional(),
  provenance: Provenance,
});
export type Room = z.infer<typeof Room>;

// ---- obszary robocze i elementy (model pracy jak w Power BI Service / Fabric, słownictwo budowlane) ----
export const ItemType = z.enum(['documents', 'survey', 'underlay', 'floorplan', 'model', 'section', 'room', 'cladding', 'furnishing', 'lighting', 'site', 'garden', 'schedule', 'costs', 'sheet', 'decision']);
export type ItemType = z.infer<typeof ItemType>;
export const Workspace = z.object({ id: z.string(), name: z.string(), description: z.string().optional(), folders: z.array(z.string()).optional() });
export type Workspace = z.infer<typeof Workspace>;
export const FileRef = z.object({ path: z.string(), name: z.string(), size: z.number(), mime: z.string().optional(), added: z.string().optional() });
export type FileRef = z.infer<typeof FileRef>;
export const Item = z.object({
  id: z.string(), name: z.string(), type: ItemType, workspace: z.string(),
  description: z.string().optional(), folder: z.string().optional(),
  sources: z.array(z.string()).optional(),       // identyfikatory z sources/manifest.yaml
  files: z.array(FileRef).optional(),            // pliki przesłane z aplikacji (sources/uploads/…)
  inputs: z.array(z.string()).optional(),        // elementy, na których się opiera
  settings: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
  planned: z.boolean().optional(),
  refreshed: z.object({ inputs: z.string(), on: z.string() }).optional(),
});
export type Item = z.infer<typeof Item>;

export const MeasurementStatus = z.enum(['measured', 'project', 'ordered', 'assumed', 'derived', 'to_verify']);
export const Measurement = z.object({
  key: z.string(), label: z.string(), value: z.number(), status: MeasurementStatus,
  expression: z.string().optional(), note: z.string().optional(),
  pin: z.tuple([z.number(), z.number()]).optional(),   // położenie na zdjęciu dowodu, % szer./wys.
});
export type Measurement = z.infer<typeof Measurement>;
export const Spec = z.object({
  id: z.string(), source: z.string().optional(), evidence: z.string().optional(), note: z.string().optional(),
  measurements: z.array(Measurement),
});
export type Spec = z.infer<typeof Spec>;

export const Issue = z.object({ id: z.string(), topic: z.string(), priority: z.string().optional(), observation: z.string().optional(), handling: z.string().optional() });

export const Doc = z.object({
  schema: z.literal('myhouse.document/2'),
  project: z.object({ id: z.string(), name: z.string(), units: z.literal('mm') }),
  levels: z.array(Level).min(1),
  walls: z.array(Wall),
  frozen_walls: z.array(FrozenWall),
  openings: z.array(Opening),
  rooms: z.array(Room),
  issues: z.array(Issue),
  workspaces: z.array(Workspace).min(1),
  items: z.array(Item),
  specs: z.array(Spec),
}).superRefine((d, ctx) => {
  const itemIds = new Set(d.items.map(i => i.id)), wsIds = new Set(d.workspaces.map(w => w.id));
  if (itemIds.size !== d.items.length) ctx.addIssue({ code: 'custom', message: 'Powtórzony identyfikator elementu' });
  for (const i of d.items) if (!wsIds.has(i.workspace)) ctx.addIssue({ code: 'custom', message: `${i.id}: nieznany obszar roboczy ${i.workspace}` });
  for (const i of d.items) for (const input of i.inputs ?? [])
    if (!itemIds.has(input)) ctx.addIssue({ code: 'custom', message: `${i.id}: nieznane wejście ${input}` });
  for (const s of d.specs) if (!d.items.some(i => i.id === s.id && i.type === 'survey')) ctx.addIssue({ code: 'custom', message: `Inwentaryzacja ${s.id} nie ma elementu w obszarze roboczym` });
  const ids = new Set<string>();
  for (const e of [...d.walls, ...d.frozen_walls, ...d.openings, ...d.rooms]) {
    if (ids.has(e.id)) ctx.addIssue({ code: 'custom', message: `Powtórzony identyfikator ${e.id}` });
    ids.add(e.id);
  }
  const walls = new Set(d.walls.map(w => w.id));
  for (const w of d.walls) for (const end of [w.start, w.end])
    if ('attach' in end && !walls.has(end.attach.wall)) ctx.addIssue({ code: 'custom', message: `${w.id}: przypięcie do nieznanej ściany ${end.attach.wall}` });
  for (const o of d.openings) if (!walls.has(o.host)) ctx.addIssue({ code: 'custom', message: `${o.id}: nieznana ściana ${o.host}` });
  for (const r of d.rooms) for (const e of r.edges)
    if (e.bind && !walls.has(e.bind.wall)) ctx.addIssue({ code: 'custom', message: `${r.id}: krawędź związana z nieznaną ścianą ${e.bind.wall}` });
});
export type Doc = z.infer<typeof Doc>;
export type Element = Wall | FrozenWall | Opening | Room;

export const RANK: Record<Status, number> = { measured: 4, ordered: 3, project: 2, assumed: 1, derived: 0 };
export const STATUS_LABEL: Record<Status, string> = { measured: 'pomiar', ordered: 'zamówione', project: 'projekt', assumed: 'założenie', derived: 'wyliczone' };
export const STATUS_COLOR: Record<Status, string> = { measured: '#2e7d4f', ordered: '#7b4fa8', project: '#3b6ea8', assumed: '#b8741a', derived: '#6b7a80' };

export function param(value: number, status: Status, extra: Partial<Claim> = {}, datum?: z.infer<typeof Datum>): Param {
  return { value, status, ...(datum ? { datum } : {}), claims: [{ value, status, ...extra }] };
}
