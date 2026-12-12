// Owner rule follow-up (tester n1, 2026-12-12): floor tiles chosen in the Finishes item did not show on the floor plan.
// The plan reads the Finishes item's FinishLayout (the one owner of the tile layout) and draws the laid floor pieces,
// thin, like a tiling plan. Only floors of rooms on this plan, only the active option. Floor surfaces lie in the plan
// frame (kernel/building/plan.ts: origin 0, u = x, v = y), so their pieces need no transform. No geometry output of
// the plan depends on this input (only 'drawing'), so Finishes can read the model of this plan (no cycle).
import type { ResolvedInputs } from '../../sdk';

type P = [number, number];
export interface FloorTiles { surface: string; pieces: P[][] }

const pt = (v: unknown): v is P => Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);

/** The laid floor pieces of every Finishes item on this plan's rooms (`self` = 'ws/plan'). */
export function floorTilesOf(inputs: ResolvedInputs | undefined, self?: string): FloorTiles[] {
  const out: FloorTiles[] = [];
  for (const inp of inputs?.finishes ?? []) {
    const p = inp?.payload as { options?: { id: string; active: boolean }[]; finishes?: unknown[] } | undefined;
    if (!Array.isArray(p?.finishes)) continue;
    const active = p.options?.find(o => o.active)?.id ?? 'A';
    for (const f of p.finishes as { surface?: unknown; room?: unknown; option?: unknown; pieces?: { outline?: unknown }[] }[]) {
      if (typeof f.surface !== 'string' || !/\.F$/.test(f.surface) || (f.option ?? 'A') !== active) continue;
      const room = typeof f.room === 'string' ? f.room : f.surface;
      if (self && room.includes('#') && room.slice(0, room.indexOf('#')) !== self) continue;
      const pieces = (f.pieces ?? []).map(x => x.outline).filter((o): o is P[] => Array.isArray(o) && o.length >= 3 && o.every(pt));
      if (pieces.length) out.push({ surface: f.surface, pieces });
    }
  }
  return out;
}
