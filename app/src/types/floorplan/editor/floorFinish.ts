// INT-FIN-009 (usability round 10): the floor finish of a room, shown in the room's Properties on the floor plan.
// Editor-only (keeps the floor plan's compute chunk as it was). The Finishes item stays the one owner of the finish:
// the plan only reads its FinishLayout and opens it with the room's floor selected.
const KIND: Record<string, string> = {
  tiles: 'Tiles', boards: 'Boards', paint: 'Paint', plaster: 'Plaster', panel: 'Panels', wallpaper: 'Wallpaper', slats: 'Slats',
  carpet: 'Carpet', resin: 'Resin', ceiling: 'Ceiling', veneer: 'Stone or brick veneer', none: 'None',
};
export interface RoomFloorFinish { text?: string; source: string }
/** A Finishes item's FinishLayout and the component it comes from. */
export interface FinishSource { source: string; payload: unknown }

/** INT-FIN-009 / #929: the floor finish of one room of this plan (`self` = 'ws/plan'), as a Finishes item lays it
 *  (active option): "Tiles", "Boards – laminate", …, with that Finishes item; the first Finishes item without text when
 *  none covers the room yet; undefined when there is no Finishes item. `sources` = the Finishes items connected to the
 *  plan and every other Finishes item of the workspace (most finishes are wired to the building model, not the plan). */
export function floorFinishOf(sources: readonly FinishSource[], self: string, room: string): RoomFloorFinish | undefined {
  let first: RoomFloorFinish | undefined;
  for (const src of sources) {
    first ??= { source: src.source };
    const p = src.payload as { options?: { id: string; active: boolean }[]; finishes?: unknown[] } | undefined;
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
      return { source: src.source, ...(words.length ? { text: words.join(', ') } : {}) };
    }
  }
  return first;
}
