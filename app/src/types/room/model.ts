// Room sheet – part (selection + owned metadata) and private shapes of consumed / produced contracts.
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type * as Contract from '../../contracts';
import type { SurfaceFinish } from '../../contracts/r2';

export const ROOM = 'room.yaml';
export const ICON = 'M4 4h16v16H4zM8 8h8v8H8z';

/** room.yaml. Everything after `room` is optional (older parts stay valid): owned metadata (E18-F01-S01) and the
 *  unfolding/view settings (E18-F01-S03/S04). */
export const RoomPart = z.object({
  room: z.string().nullable(),                                   // room id or URN when the connector has no element filter
  function: z.string().optional(),                               // 'łazienka', 'kuchnia'…
  notes: z.string().optional(),
  requiredFinishes: z.array(z.string()).optional(),               // 'płytki do 210 cm', 'farba lateksowa'…
  checklist: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })).optional(),
  unfolding: z.object({ layout: z.enum(['cross', 'strip']), start: z.number().int().min(0), direction: z.enum(['cw', 'ccw']) }).optional(),
  units: z.enum(['cm', 'mm']).optional(),
});
export type RoomPart = z.infer<typeof RoomPart>;

export type P2 = [number, number];
type OpeningType = 'window' | 'door' | 'passage';
/** RoomSet@1 (consumed): `id` and opening `id`/`height_mm` are 1.1 additions, so they may be missing. */
export interface RoomSet {
  rooms: { urn: string; id?: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm?: number;
    openings: { urn: string; id?: string; type: OpeningType; width_mm: number; height_mm?: number; sill_mm?: number; head_mm?: number }[]; status: ReadingStatus }[];
}
export interface Measurements { readings: { key: string; label: string; value_mm: number; status: ReadingStatus; expression?: string }[] }
export interface SurfaceSetIn {
  surfaces: { urn: string; room: string; kind: 'floor' | 'wall' | 'ceiling' | 'reveal'; polygon2d: P2[]; frame3d?: { origin: [number, number, number]; u: [number, number, number]; v: [number, number, number] }; holes: P2[][];
    openings?: { urn: string; x: number; y: number; w: number; h: number }[]; grossArea_m2?: number; netArea_m2: number; datum?: 'core' | 'finished'; status: ReadingStatus }[];
}
export interface FinishLayoutIn { options?: { id: string; name: string; active: boolean }[]; finishes: SurfaceFinish[] }
export interface ServicePointSetIn { points: { urn: string; kind: string; room: string; surface?: string; position: P2; height_mm: number; circuit?: string; status: ReadingStatus; u_mm?: number; label?: string; request?: boolean }[] }
/** PhotoSet@1 (consumed, B-06). */
export interface PhotoSetIn { photos: { id: string; urn: string; blob: string; name: string; mime: string; takenAt?: string; caption?: string; elements: string[]; status?: ReadingStatus }[] }
export interface PlacementSetIn { placements: {
  urn: string; product: string; room: string; transform: { x_mm: number; y_mm: number; z_mm?: number; rotDeg?: number }; status: ReadingStatus;
  // additive (PlacementSet 1.1 / 1.3): what wall unfoldings draw
  label?: string; mount?: 'floor' | 'wall'; size_mm?: { w: number; d: number; h: number }; footprint?: P2[]; host?: { surface: string }; sections?: { kind: string; x0_mm: number; w_mm: number }[];
}[] }

export interface SheetSurface { urn: string; label: string; kind: string; corners?: [string, string]; width_mm: number; height_mm: number; gross_m2: number; net_m2: number; openings: string[]; finish?: string; status: ReadingStatus }

/** RoomSheet@1 payload (+ additive extras: surfaces, finishes, services, fixtures, owned metadata). */
export interface RoomSheet {
  room: { urn: string; id: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_m: number; clearHeight_mm: number; grossWall_m2: number; netWall_m2: number } | null;
  walls: { index: number; from: P2; to: P2; length_mm: number; gross_m2: number }[];
  openings: { urn: string; id: string; type: OpeningType; width_mm: number; height_mm: number; sill_mm: number }[];
  readings: { key: string; label: string; value_mm: number; status: ReadingStatus; expression?: string }[];
  status?: ReadingStatus;
  surfaces?: SheetSurface[];
  services?: { urn: string; kind: string; surface?: string; height_mm: number; status: ReadingStatus }[];
  fixtures?: { urn: string; product: string; status: ReadingStatus }[];
  photos?: { urn: string; blob: string; name: string; caption?: string; takenAt?: string; status?: ReadingStatus }[];
  meta?: { function?: string; notes?: string; requiredFinishes?: string[]; checklist?: { id: string; text: string; done: boolean }[] };
}
type Assert<T extends true> = T;
export type _RoomSheetFitsContract = Assert<RoomSheet extends Contract.RoomSheet ? true : false>;
