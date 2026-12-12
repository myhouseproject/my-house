// "Room by size" (usability round 2, 2026-12-11): first-time testers measured a room's INSIDE (laser meter, 2.40 ×
// 3.00 m) and typed those lengths into the wall tool, which drew them on the centre line of a 44 cm exterior wall –
// the room came out 2.13 × 2.73 m. This builds the four walls of a rectangular room so that its inside finish faces
// are exactly width × length, plus the room itself, the same commands the wall and room tools emit.
import type { PlanSolution } from '../../../kernel/api';
import { nextId, nextRoomNumber, roomIdFor } from './plan';
import { typeDefOf } from './presets';
import type { WallTypePreset } from './tools/context';
import { chainInside, wallPlacement } from './walldraw';

type Pt = [number, number];
export interface RoomBySize { width: number; length: number; name: string; wallType: WallTypePreset; origin?: Pt }

export function roomBySizeCommands(sol: PlanSolution, r: RoomBySize): { type: string; payload: Record<string, unknown> }[] {
  const [x, y] = r.origin ?? [0, 0];
  // clockwise on screen (y down): the inside is on the right of every wall
  const pts: Pt[] = [[x, y], [x + r.width, y], [x + r.width, y + r.length], [x, y + r.length]];
  const inside = chainInside(pts);
  const taken: string[] = [];
  const walls = pts.map((a, i) => {
    const b = pts[(i + 1) % 4], id = nextId(sol, 'W', taken);
    taken.push(id);
    const place = wallPlacement('finish:in', a, b, inside, r.wallType);
    return { type: 'floorplan.addWall', payload: { id, group: id, kind: r.wallType.kind, type: place.type, a, b, reference: place.reference, ...typeDefOf(r.wallType) } as Record<string, unknown> };
  });
  const room = { type: 'floorplan.addRoom', payload: { id: roomIdFor(sol, nextRoomNumber(sol)), number: nextRoomNumber(sol), name: r.name, seed: [x + r.width / 2, y + r.length / 2] } as Record<string, unknown> };
  return [...walls, room];
}
