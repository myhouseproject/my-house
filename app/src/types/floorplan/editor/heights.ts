// Wysokości view mode (owner feedback R2): rooms colour-coded by clear height against the level default, the value
// on the plan, and the Δ badge of a survey height reading (shown in every mode). Pure display items.
import type { PlanSolution } from '../../../kernel/api';
import type { DItem, LabelSet, Pt } from '../../../sdk/ui';
import { poleOfInaccessibility, textWidthPx } from '../../../sdk/ui';
import { fmtNum } from '../../../sdk';
import type { RoomHeight } from '../roomHeights';

export { heightWhy } from '../heights';
export { bindSource, heightReadings, roomHeights, type HeightReading, type RoomHeight } from '../roomHeights';

/** Colour ramp: lower than the level default → blue, equal → neutral grey, higher → orange (stronger with |Δ|). */
export function heightColor(value: number, levelDefault: number): string {
  const d = value - levelDefault;
  if (Math.abs(d) < 1) return 'rgba(148,163,184,0.22)';
  const k = Math.min(1, Math.abs(d) / 400);
  return d > 0 ? `rgba(234,88,12,${(0.18 + 0.32 * k).toFixed(2)})` : `rgba(37,99,235,${(0.18 + 0.32 * k).toFixed(2)})`;
}

const poleCache = new WeakMap<object, Pt>();
export const labelPoint = (poly: Pt[]): Pt => { let c = poleCache.get(poly); if (!c) { c = poleOfInaccessibility(poly).pt; poleCache.set(poly, c); } return c; };

/** Display items of the Heights view (values; the fills go through display's `roomFill`) and the Δ badges (always).
 *  `k` = px/mm for label offsets. With `placed` (the plan's label set: room tags, door swings) each text takes the first
 *  free spot below / above the tag and is left out when none is free (finding M3: no overlapping labels). */
export function heightItems(sol: PlanSolution, hs: RoomHeight[], o: { mode: boolean; locale: 'pl' | 'en'; k?: number; placed?: LabelSet }): DItem[] {
  const out: DItem[] = [], k = o.k ?? 0.1, dy = (px: number) => px / k;
  const pl = o.locale === 'pl';
  const put = (c: Pt, text: string, size: number, color: string, offsets: number[]) => {
    const w = (textWidthPx(text, size, 700) + 4) / k, h = (size * 1.25) / k;
    for (const off of offsets) {
      const at: Pt = [c[0], c[1] + dy(off)];
      const box: [number, number, number, number] = [at[0] - w / 2, at[1] - h / 2, at[0] + w / 2, at[1] + h / 2];
      if (o.placed && !o.placed.fits(box)) continue;
      o.placed?.add(box);
      out.push({ k: 'text', at, text, size, weight: 700, anchor: 'middle', color, halo: '#FFFFFF' } as DItem);
      return;
    }
  };
  for (const h of hs) {
    const r = sol.rooms.find(x => x.id === h.room);
    if (!r || r.polygon.length < 3) continue;
    const c = labelPoint(r.polygon as Pt[]);
    if (o.mode) put(c, `h ${fmtNum(h.value, o.locale)}${h.override ? '' : pl ? ' (domyślna)' : ' (default)'}`, 14, '#0F172A', [30, 46, -30, -46, 62]);
    if (h.delta !== undefined && h.reading) put(c, `Δ ${h.delta > 0 ? '+' : ''}${fmtNum(h.delta, o.locale)} · ${pl ? 'pomiar' : 'reading'} ${fmtNum(h.reading.value, o.locale)}`, 11, '#B45309', o.mode ? [50, 66, -50, -66] : [34, 50, -34, -50]);
  }
  return out;
}
