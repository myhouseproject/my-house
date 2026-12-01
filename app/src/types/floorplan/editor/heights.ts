// Wysokości view mode (owner feedback R2): rooms colour-coded by clear height against the level default, the value
// on the plan, and the Δ badge of a survey height reading (shown in every mode). Pure display items.
import type { PlanSolution } from '../../../kernel/api';
import type { DItem, Pt } from '../../../sdk/ui';
import { poleOfInaccessibility } from '../../../sdk/ui';
import { fmtNum } from '../../../sdk';
import type { RoomHeight } from '../heights';

export { bindSource, heightReadings, heightWhy, roomHeights, type HeightReading, type RoomHeight } from '../heights';

/** Colour ramp: lower than the level default → blue, equal → neutral grey, higher → orange (stronger with |Δ|). */
export function heightColor(value: number, levelDefault: number): string {
  const d = value - levelDefault;
  if (Math.abs(d) < 1) return 'rgba(148,163,184,0.22)';
  const k = Math.min(1, Math.abs(d) / 400);
  return d > 0 ? `rgba(234,88,12,${(0.18 + 0.32 * k).toFixed(2)})` : `rgba(37,99,235,${(0.18 + 0.32 * k).toFixed(2)})`;
}

const poleCache = new WeakMap<object, Pt>();
export const labelPoint = (poly: Pt[]): Pt => { let c = poleCache.get(poly); if (!c) { c = poleOfInaccessibility(poly).pt; poleCache.set(poly, c); } return c; };

/** Display items of the Wysokości view (values; the fills go through display's `roomFill`) and the Δ badges (always). `k` = px/mm for label offsets. */
export function heightItems(sol: PlanSolution, hs: RoomHeight[], o: { mode: boolean; locale: 'pl' | 'en'; k?: number }): DItem[] {
  const out: DItem[] = [], k = o.k ?? 0.1, dy = (px: number) => px / k;
  for (const h of hs) {
    const r = sol.rooms.find(x => x.id === h.room);
    if (!r || r.polygon.length < 3) continue;
    const c = labelPoint(r.polygon as Pt[]);
    if (o.mode) {
      out.push({ k: 'text', at: [c[0], c[1] + dy(30)], text: `h ${fmtNum(h.value, o.locale)}${h.override ? '' : ' (domyślna)'}`, size: 14, weight: 700, anchor: 'middle', color: '#0F172A', halo: '#FFFFFF' } as DItem);
    }
    if (h.delta !== undefined && h.reading) out.push({ k: 'text', at: [c[0], c[1] + dy(o.mode ? 50 : 34)], text: `Δ ${h.delta > 0 ? '+' : ''}${fmtNum(h.delta, o.locale)} · pomiar ${fmtNum(h.reading.value, o.locale)}`, size: 11, weight: 700, anchor: 'middle', color: '#B45309', halo: '#FFFFFF' } as DItem);
  }
  return out;
}
