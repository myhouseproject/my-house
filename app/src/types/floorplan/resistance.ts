// Which parameter a command writes and whether it resists (sdk/claims.ts) – the editor asks the owner first (three
// choices when a measured or ordered value would be overwritten). Editor-only, so it is not part of commands.ts,
// which the boot chunk imports (docs/dev/editor-contract.md "Boot budget").
import type { ClaimInput, Param, Parts } from '../../sdk';
import { resists } from '../../sdk';
import { planParts } from './plan-model';

/** The parameter a command writes – for the status rules in the editor (three choices when it resists). */
export function targetParam(parts: Readonly<Parts>, type: string, p: Record<string, unknown>): Param | undefined {
  const pp = planParts(parts);
  const w = typeof p.wall === 'string' ? pp.walls.walls.find(x => x.id === p.wall) : undefined;
  const o = typeof p.opening === 'string' ? pp.openings.openings.find(x => x.id === p.opening) : undefined;
  switch (type) {
    case 'floorplan.moveWall': case 'floorplan.setWallLine': return w?.line;
    case 'floorplan.setThickness': return w?.layers?.core;
    case 'floorplan.setLayer': return w?.layers?.[String(p.key)];
    case 'floorplan.setWallHeights': return p.top !== undefined ? w?.top : w?.base;
    case 'floorplan.setWallEnd': { const end = w?.[p.end === 'start' ? 'start' : 'end']; return end && 'at' in end ? end.at : end && 'pt' in end ? end.pt[0] : undefined; }
    case 'floorplan.moveOpening': return o ? (o.corner?.offset ?? o.along) : undefined;
    case 'floorplan.setOpeningParam': return o ? (p.param === 'along' ? o.corner?.offset ?? o.along : (o as unknown as Record<string, Param | undefined>)[String(p.param)]) : undefined;
    case 'floorplan.setOpeningFromCorner': return o?.corner?.offset ?? o?.along;
    case 'floorplan.setDimension': return pp.walls.dimensions.find(d => d.id === p.dimension)?.target;
    case 'floorplan.setRoom': return p.clearHeight !== undefined ? pp.rooms.rooms.find(r => r.id === p.room)?.clear_height : undefined;
    case 'floorplan.setRoomHeights': return (p.rooms as string[] | undefined)?.map(id => pp.rooms.rooms.find(r => r.id === id)?.clear_height).find(x => x && (x.status === 'measured' || x.status === 'ordered'));
    default: return undefined;
  }
}

/** null when the command can go straight to the bus; otherwise why the owner must decide. */
export function resistanceOf(parts: Readonly<Parts>, type: string, payload: Record<string, unknown>, claim?: ClaimInput) {
  return resists(targetParam(parts, type, payload), claim);
}
