// Plot area and its formatting – what the Site checks need in the boot chunk. The drawing helpers of the Site editor
// (typed sides, rectangle form, draft summary) stay in manual.ts, which only the editor imports.
import type { XY } from '../../contracts/geo';

/** A residential plot larger than this asks for confirmation (5 ha). */
export const LARGE_PLOT_M2 = 50_000;
export function ringArea(ring: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

export const fmtM = (v: number, d = 2) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
/** "1 000,0 m²" below 1 ha, "1,25 ha (12 500 m²)" above. */
export function fmtArea(m2: number): string {
  return m2 >= 10_000 ? `${fmtM(m2 / 10_000, 2)} ha (${fmtM(m2, 0)} m²)` : `${fmtM(m2, 1)} m²`;
}
