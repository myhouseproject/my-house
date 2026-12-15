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
  // round 10 (#862): a hob that already has its hood keeps it – a second hood is placed where it is dropped
  const mid = (hob.u0 + hob.u1) / 2;
  if (lr.units.some(x => x.row === 'upper' && x.unit.type === 'hood' && x.unit.id !== hood.id && x.u0 < mid && x.u1 > mid)) return null;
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

/** #862: a hood put into the wall-unit row at `index` never moves another unit. At the end of the row it is added
 *  when it still fits on the wall; between units it takes its width out of a filler there (the units after it stay
 *  where they are). Otherwise the answer is the reason it was refused. */
export function hoodAt(lr: LRun, index: number, hood: { id: string; width: number }): Cmd[] | string {
  const row = lr.run.upper, run = lr.run.id, len = lr.wall?.length ?? Infinity;
  const end = lr.run.start + row.reduce((s, x) => s + x.width, 0);
  if (index >= row.length) {
    return end + hood.width <= len + 0.5 ? [{ type: 'kitchen.insertUnit', payload: { run, type: 'hood', width: hood.width, id: hood.id, index: row.length } }]
      : `There is no room for a ${hood.width} mm hood at the end of run ${run} – the wall ends ${Math.max(0, Math.round(len - end))} mm after the last wall unit.`;
  }
  for (const j of [index, index - 1]) {
    const f = row[j];
    if (f?.type !== 'filler' || f.width < hood.width - 0.5) continue;
    const rest = Math.round(f.width - hood.width);
    return [
      { type: 'kitchen.insertUnit', payload: { run, type: 'hood', width: hood.width, id: hood.id, index: j } },
      rest > 0 ? { type: 'kitchen.setUnit', payload: { run, unit: f.id, width: rest } } : { type: 'kitchen.removeUnit', payload: { run, unit: f.id } },
    ];
  }
  return `A ${hood.width} mm hood does not fit between the wall units there without moving them. Drop it over a free stretch of wall or at the end of run ${run}.`;
}
