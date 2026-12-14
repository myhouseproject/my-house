// INT-FIN-009 (usability round 10): the floor finish of a room, shown in the room's Properties on the floor plan.
// Editor-only (keeps the floor plan's compute chunk as it was). The Finishes item stays the one owner of the finish:
// the plan only reads its FinishLayout and opens it with the room's floor selected.
import type { ResolvedInputs } from '../../../sdk';
const KIND: Record<string, string> = {
  tiles: 'Tiles', boards: 'Boards', paint: 'Paint', plaster: 'Plaster', panel: 'Panels', wallpaper: 'Wallpaper', slats: 'Slats',
  carpet: 'Carpet', resin: 'Resin', ceiling: 'Ceiling', veneer: 'Stone or brick veneer', none: 'None',
};
export interface RoomFloorFinish { text?: string; connectorId: string }

/** INT-FIN-009: the floor finish of one room of this plan (`self` = 'ws/plan'), as the Finishes item lays it (active
 *  option): "Tiles", "Boards – laminate", …, with the connector of that Finishes item; the first connected Finishes
 *  item without text when none covers the room yet; undefined when no Finishes item feeds this plan. */
export function floorFinishOf(inputs: ResolvedInputs | undefined, self: string, room: string): RoomFloorFinish | undefined {
  let first: RoomFloorFinish | undefined;
  for (const inp of inputs?.finishes ?? []) {
    first ??= { connectorId: inp.connectorId };
    const p = inp?.payload as { options?: { id: string; active: boolean }[]; finishes?: unknown[] } | undefined;
    if (!Array.isArray(p?.finishes)) continue;
    const active = p.options?.find(o => o.active)?.id ?? 'A';
    for (const f of p.finishes as { surface?: unknown; option?: unknown; bands?: { kind?: unknown; finish?: unknown }[] }[]) {
      if (typeof f.surface !== 'string' || (f.option ?? 'A') !== active) continue;
      const at = f.surface.lastIndexOf('#'), own = f.surface.slice(at + 1);
      if (own !== `${room}.F` || (at >= 0 && f.surface.slice(0, at) !== self)) continue;
      const words = [...new Set((f.bands ?? []).filter(b => b.kind !== 'none').map(b => {
        const k = KIND[String(b.kind)] ?? String(b.kind);
        return typeof b.finish === 'string' && b.finish ? `${k} – ${b.finish}` : k;
      }))];
      return { connectorId: inp.connectorId, ...(words.length ? { text: words.join(', ') } : {}) };
    }
  }
  return first;
}
