// Round 10 (INT-KITCH-007): a hood dropped over the hob stays there. Wall units pack from the run start, so a hood over
// a hob further along needs a gap before it: a filler is inserted (or the filler right before it grows) so the hood
// ends up centred over the hob. Editor-only (out of the boot chunk): it plans ordinary kitchen commands, one undo step.
import type { LRun } from './compute';
import { type KitchenPart, allIds, nextId } from './model';

export interface Cmd { type: string; payload: Record<string, unknown> }

/** Commands that put the hood (new or existing) centred over the hob near `u` (mm along the run's wall), or null when
 *  no hob of the run is within 150 mm of `u` or the hood cannot reach it from the run start. */
export function hoodPlan(part: KitchenPart, lr: LRun, u: number, hood: { id: string; width: number; exists: boolean }): Cmd[] | null {
  const hob = lr.units.find(x => x.row === 'base' && x.unit.type === 'hob' && u >= x.u0 - 150 && u <= x.u1 + 150);
  if (!hob) return null;
  const target = (hob.u0 + hob.u1 - hood.width) / 2;
  const others = lr.run.upper.filter(x => x.id !== hood.id);
  let k = 0, cum = lr.run.start;
  while (k < others.length && cum + others[k].width <= target + 0.5) cum += others[k++].width;
  const gap = Math.round(target - cum);
  if (gap < 0) return null;
  const run = lr.run.id, out: Cmd[] = [];
  // the hood goes in at k (indices count the row without it), then a filler before it pads the gap
  out.push(hood.exists ? { type: 'kitchen.moveUnit', payload: { run, unit: hood.id, index: k } } : { type: 'kitchen.insertUnit', payload: { run, type: 'hood', width: hood.width, id: hood.id, index: k } });
  const prev = others[k - 1];
  if (gap > 0 && prev?.type === 'filler') out.push({ type: 'kitchen.setUnit', payload: { run, unit: prev.id, width: prev.width + gap } });
  else if (gap > 0) out.push({ type: 'kitchen.insertUnit', payload: { run, type: 'filler', row: 'upper', width: gap, index: k, id: nextId([...allIds(part), hood.id], 'G') } });
  return out;
}
