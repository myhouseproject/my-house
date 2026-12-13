// FROZEN R1 command catalogue of the floor plan (owner: kernel-plan agent implements `apply`; plan-editor and
// model-3d agents dispatch these). Lengths in mm; ids are element ids ('P12.1', 'DR12', 'R07').
// Every command that sets a length accepts `expression` (as typed: '75+100+90cm') and an optional claim
// (status/intent/source) through dispatch opts – protected values resist weaker claims (sdk/claims.ts).
import type { Pt } from '../../kernel/api';

/** Additive: the definition of a wall type that is not in the plan yet (a Catalog type from a connected TypeLibrary).
 *  `floorplan.addWall` / `setWallType` copy it into the plan on first use, like a default-library type. */
export interface WallTypeDef { id: string; name: string; priority: number; layers: { name: string; material: string; thickness: number; fn: 'core' | 'finish' | 'insulation' | 'membrane' | 'air' }[] }

export interface FloorplanCommands {
  // existing (R0) – kept
  'floorplan.moveWall': { wall: string; delta: number };
  'floorplan.setWallLine': { wall: string; value: number; expression?: string };
  'floorplan.setThickness': { wall: string; value: number; expression?: string };
  'floorplan.moveOpening': { opening: string; delta: number };
  'floorplan.setOpeningParam': { opening: string; param: 'along' | 'width' | 'sill' | 'head' | 'depth'; value: number; expression?: string };
  // walls
  'floorplan.addWall': { id?: string; group?: string; kind: 'exterior' | 'structural' | 'partition' | 'column'; type: string; a: Pt; b: Pt; reference?: 'axis' | 'core:-1' | 'core:1' | 'finish:-1' | 'finish:1'; snapA?: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; snapB?: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; chainFix?: { wall: string; reference?: 'axis' | 'core:-1' | 'core:1' | 'finish:-1' | 'finish:1'; type?: string }[]; typeDef?: WallTypeDef };
  'floorplan.deleteElements': { ids: string[] };
  'floorplan.splitWall': { wall: string; at: number };            // distance from wall start
  'floorplan.setWallType': { wall: string; type: string; typeDef?: WallTypeDef };
  'floorplan.setLayer': { wall: string; key: string; value: number; expression?: string };   // key 'finish:-1'
  'floorplan.setWallHeights': { wall: string; base?: number; top?: number };
  /** Additive (UX R2): move one end of a wall – to a point, to a length (the solved length as shown, measured from the
   *  other end along the wall) or onto a wall face (`snap`). Ends joined at the old point follow where they can. */
  'floorplan.setWallEnd': { wall: string; end: 'start' | 'end'; at?: Pt; length?: number; expression?: string; snap?: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' } };
  // wall types library (per plan)
  'floorplan.upsertWallType': { type: { id: string; name: string; priority: number; layers: { name: string; material: string; thickness: number; fn: 'core' | 'finish' | 'insulation' | 'membrane' | 'air' }[] } };
  // openings
  'floorplan.addOpening': { id?: string; host: string; kind: 'window' | 'door' | 'passage' | 'niche'; along: number; width: number; sill: number; head: number; swing?: 'L' | 'R' | 'none'; side?: -1 | 1; label?: string };
  'floorplan.setOpeningFromCorner': { opening: string; corner: string; offset: number; expression?: string };   // 'R07.N1', 750
  'floorplan.flipOpening': { opening: string; swing?: 'L' | 'R' | 'none'; side?: -1 | 1 };
  /** Construction stages (additive): set (or reset with null) the stage of walls and openings – of a wall's core, or
   *  with `layer` ('<fn>:<side>', e.g. 'insulation:1') of that layer of each wall. */
  'floorplan.setStage': { ids: string[]; layer?: string; stage: 'land' | 'raw-open' | 'raw-closed' | 'developer' | 'interior' | null };
  // rooms
  'floorplan.addRoom': { id?: string; number: number; name: string; seed: Pt };
  'floorplan.setRoom': { room: string; name?: string; number?: number; seed?: Pt; clearHeight?: number; s1?: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' };
    /** B5 (additive): room use for the building rules – 'myhouse.use' code ('habitable', 'habitable,kitchen', …); '' = from the name. */
    use?: string;
    /** B5 (additive): room ventilation; 'auto' = not stated (rules read the name/openings). */
    ventilation?: 'gravity' | 'mechanical' | 'none' | 'auto' };
  /** R2: set or reset (inherit the level default) the clear height of several rooms in one command (F-R2-20, E-R12). */
  'floorplan.setRoomHeights': { rooms: string[]; clearHeight?: number; reset?: boolean; expression?: string };
  'floorplan.addSeparator': { a: Pt; b: Pt };
  // driving dimensions
  'floorplan.addDimension': { id?: string; a: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; b: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; axis: 'x' | 'y'; target: number; expression?: string; drives?: string };
  'floorplan.setDimension': { dimension: string; target?: number; expression?: string; drives?: string };
  // transforms on a selection (walls+openings+rooms)
  'floorplan.transform': { ids: string[]; op: 'move' | 'copy' | 'rotate' | 'mirror' | 'array' | 'scale'; dx?: number; dy?: number; angleDeg?: number; about?: Pt; axis?: { a: Pt; b: Pt }; count?: number; factor?: number };
  // slabs, roofs, stairs
  'floorplan.upsertSlab': { slab: { id: string; thickness: number; boundary: { follow: 'outer-core' | 'outer-finish' } | { loop: Pt[] }; holes?: Pt[][] } };
  'floorplan.upsertRoof': { roof: { id: string; kind: 'gable' | 'hip' | 'mono' | 'flat'; pitchDeg: number; overhang: number; ridgeAxis?: 'x' | 'y'; footprint?: Pt[] } };
  'floorplan.upsertStair': { stair: { id: string; to: string; kind: 'straight' | 'L' | 'U'; path: Pt[]; width: number; going: number; risers?: number } };
  // annotations (not geometry; stored in annotations.yaml)
  'floorplan.addAnnotation': { id?: string; kind: 'text' | 'dimension' | 'leader'; at: Pt; to?: Pt; text?: string };
  'floorplan.setLevel': { name?: string; elevation?: number; ceiling?: number; wallTop?: number; slab?: number };
}
export type FloorplanCommandType = keyof FloorplanCommands;
