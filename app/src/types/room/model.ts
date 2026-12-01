// Room sheet – selection part and private shapes of RoomSet@1 / Measurements@1 (consumed), RoomSheet@1 (produced).
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type * as Contract from '../../contracts';

export const ROOM = 'room.yaml';
export const ICON = 'M4 4h16v16H4zM8 8h8v8H8z';

export const RoomPart = z.object({ room: z.string().nullable() });   // room id or URN when the connector has no element filter
export type RoomPart = z.infer<typeof RoomPart>;

export type P2 = [number, number];
type OpeningType = 'window' | 'door' | 'passage';
/** RoomSet@1 (consumed): `id` and opening `id`/`height_mm` are 1.1 additions, so they may be missing. */
export interface RoomSet {
  rooms: { urn: string; id?: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm?: number;
    openings: { urn: string; id?: string; type: OpeningType; width_mm: number; height_mm?: number; sill_mm?: number; head_mm?: number }[]; status: ReadingStatus }[];
}
export interface Measurements { readings: { key: string; label: string; value_mm: number; status: ReadingStatus; expression?: string }[] }

/** RoomSheet@1 payload. */
export interface RoomSheet {
  room: { urn: string; id: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_m: number; clearHeight_mm: number; grossWall_m2: number; netWall_m2: number } | null;
  walls: { index: number; from: P2; to: P2; length_mm: number; gross_m2: number }[];
  openings: { urn: string; id: string; type: OpeningType; width_mm: number; height_mm: number; sill_mm: number }[];
  readings: { key: string; label: string; value_mm: number; status: ReadingStatus; expression?: string }[];
  status?: ReadingStatus;
}
type Assert<T extends true> = T;
export type _RoomSheetFitsContract = Assert<RoomSheet extends Contract.RoomSheet ? true : false>;
