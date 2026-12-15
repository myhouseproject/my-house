// What plan tools see of the editor. Tools are pure state machines over this context (unit-tested with a fake).
import type { PlanSolution } from '../../../../kernel/api';
import type { Box, DItem, Emit, Emitted, Pt } from '../../../../sdk/ui';

export interface WallTypePreset { id: string; name: { pl: string; en: string }; kind: 'exterior' | 'structural' | 'partition' | 'column'; thickness: number; layers: { name: string; material: string; thickness: number; fn: 'core' | 'finish' | 'insulation' | 'membrane' | 'air' }[]; priority: number; /** from a connected Catalog (not in the plan yet): commands carry its definition */ catalog?: boolean }
export interface OpeningPreset { id: string; name: { pl: string; en: string }; kind: 'window' | 'door' | 'passage' | 'niche'; width: number; sill: number; head: number; swing?: 'L' | 'R' | 'none' }
/** Location line of the wall tool. Left/right (-1/1) are relative to the drawing direction as seen on screen;
 *  'out'/'in' = the exterior / interior face of the outline being drawn (side decided by the chain's orientation). */
export type LocationLine = 'axis' | 'core:-1' | 'core:1' | 'finish:-1' | 'finish:1' | 'finish:out' | 'core:out' | 'finish:in' | 'core:in';

export interface ToolOptions {
  wallType: WallTypePreset;
  location: LocationLine;
  opening: OpeningPreset;
  roomName: string;
}

export interface PlanToolCtx {
  sol(): PlanSolution;
  selection(): string[];
  select(ids: string[]): void;
  /** Dispatch through the editor (status rules / resistance, labels). */
  emit: Emit;
  /** Ids under a point, best first (spatial index of the current display list). */
  pick(at: Pt): string[];
  pickBox(box: Box, mode: 'window' | 'crossing'): string[];
  /** Pick tolerance in mm (≈ 8 px, 22 px on touch). */
  tol(): number;
  /** Live preview of a command (applied locally, 60 fps) – null clears. */
  preview(cmd: Emitted | null): void;
  options(): ToolOptions;
  notify(msg: string): void;
  locale(): 'pl' | 'en';
  /** Stored driving dimensions of the plan. */
  dimensions?(): import('../display').DrivingDimView[];
  /** Past version / no rights: tools must not edit. */
  readOnly?(): boolean;
  /** An edit attempt while read-only (#845): tell the user why and how to get to Edit. */
  blocked?(): void;
  /** Sign of `moveOpening.delta` for a move along the host direction a→b (corner / world datum, R1-A). */
  alongSign?(id: string): 1 | -1;
  /** Wall tool, first click of a chain: let the editor pick the default wall type for this start point
   *  (exterior outside / in an empty plan, partition inside a closed outline) unless the owner chose one. */
  autoWallType?(start: Pt): void;
  /** A stored room separator's two points (not part of the solution), for previews of the selection. */
  separator?(id: string): Pt[] | null;
  /** Extra overlay items of the preview (drawn by the editor). */
  setGhost?(items: DItem[]): void;
}

export const T = (ctx: PlanToolCtx) => (pl: string, en: string) => (ctx.locale() === 'pl' ? pl : en);
