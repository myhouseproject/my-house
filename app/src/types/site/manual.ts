// Manual plot drawing in metres (architect review: a hand-drawn plot on the country-wide view became ~100 × 130 km).
// Pure helpers for the Site editor: typed sides like the wall tool ("25 ⏎ 40 ⏎ …", optional "@bearing"), a
// "Prostokąt 25 × 40 m" quick form, side lengths and area while drawing, and the > 5 ha sanity check.
// Coordinates are the site's grid CRS (metres, x east, y north).
import type { XY } from '../../contracts/geo';

/** A residential plot larger than this asks for confirmation (5 ha). */
export const LARGE_PLOT_M2 = 50_000;
/** View scale for drawing a plot by hand (metres per pixel: ~60 m across a typical canvas). */
export const LOCAL_MPP = 0.08;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** "25", "25,5", "25 m", "25@90" (length in metres @ direction in degrees: 0 = east, 90 = north). */
export interface SideInput { length_m: number; angleDeg?: number }
export function parseSides(text: string): SideInput[] | null {
  const items = text.trim().split(/[\s;]+/).filter(Boolean).filter(x => x.toLowerCase() !== 'm');
  if (!items.length) return null;
  const out: SideInput[] = [];
  for (const it of items) {
    const m = it.replace(/m$/i, '').match(/^(\d+(?:[.,]\d+)?)(?:@(-?\d+(?:[.,]\d+)?))?$/);
    if (!m) return null;
    const length_m = Number(m[1].replace(',', '.'));
    if (!(length_m > 0) || length_m > 5000) return null;
    out.push({ length_m, ...(m[2] !== undefined ? { angleDeg: Number(m[2].replace(',', '.')) } : {}) });
  }
  return out;
}

/** Direction of the side just drawn (degrees, 0 = east), or undefined before the second point. */
export function lastDirection(draft: readonly XY[]): number | undefined {
  if (draft.length < 2) return undefined;
  const a = draft[draft.length - 2], b = draft[draft.length - 1];
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

/** Append typed sides. Without an angle a side turns 90° left from the previous one (first side: east), so
 *  "25 40 25" draws three sides of a 25 × 40 m rectangle and Finish closes it. An empty draft starts at `start`. */
export function addSides(draft: readonly XY[], sides: readonly SideInput[], start: XY): XY[] {
  const pts: XY[] = draft.length ? [...draft] : [[r3(start[0]), r3(start[1])]];
  for (const s of sides) {
    const prev = lastDirection(pts);
    const dir = s.angleDeg ?? (prev === undefined ? 0 : prev + 90);
    const th = (dir * Math.PI) / 180, p = pts[pts.length - 1];
    pts.push([r3(p[0] + s.length_m * Math.cos(th)), r3(p[1] + s.length_m * Math.sin(th))]);
  }
  // a typed loop that comes back to its start closes itself (drop the duplicate end point)
  if (pts.length > 3) { const a = pts[0], b = pts[pts.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) pts.pop(); }
  return pts;
}

/** A width × depth rectangle centred on `centre` (width along x/east), counter-clockwise from the south-west corner. */
export function rectangle(centre: XY, width_m: number, depth_m: number): XY[] {
  const [cx, cy] = centre, w = width_m / 2, d = depth_m / 2;
  return [[cx - w, cy - d], [cx + w, cy - d], [cx + w, cy + d], [cx - w, cy + d]].map(([x, y]) => [r3(x), r3(y)] as XY);
}

/** "25 × 40", "25x40", "25 40" → [25, 40]. */
export function parseRectangle(text: string): [number, number] | null {
  const m = text.replace(/m/gi, '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:[x×*]|\s)\s*(\d+(?:[.,]\d+)?)$/i);
  if (!m) return null;
  const a = Number(m[1].replace(',', '.')), b = Number(m[2].replace(',', '.'));
  return a > 0 && b > 0 && a <= 5000 && b <= 5000 ? [a, b] : null;
}

export function sideLengths(ring: readonly XY[], closed: boolean): number[] {
  const n = ring.length, out: number[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = ring[i], b = ring[(i + 1) % n]; out.push(Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return out;
}
export function ringArea(ring: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

export const fmtM = (v: number, d = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
/** "1 000,0 m²" below 1 ha, "1,25 ha (12 500 m²)" above. */
export function fmtArea(m2: number): string {
  return m2 >= 10_000 ? `${fmtM(m2 / 10_000, 2)} ha (${fmtM(m2, 0)} m²)` : `${fmtM(m2, 1)} m²`;
}

/** The sanity check: a residential plot over 5 ha is probably a scale mistake. Returns the question to ask, or null. */
export function largePlotQuestion(ring: readonly XY[]): string | null {
  const a = ringArea(ring);
  if (a <= LARGE_PLOT_M2) return null;
  const s = sideLengths(ring, true), long = Math.max(...s);
  return `Działka ma ${fmtArea(a)}, najdłuższy bok ${long >= 1000 ? `${fmtM(long / 1000, 1)} km` : `${fmtM(long, 1)} m`} – to dużo jak na działkę pod dom (> 5 ha). Sprawdź skalę. Zapisać mimo to?`;
}

/** Status line while drawing: sides so far, the closing side and the area. */
export function draftSummary(draft: readonly XY[]): string {
  if (!draft.length) return '';
  const open = sideLengths(draft, false).map(v => fmtM(v)).join(' · ');
  if (draft.length < 3) return open ? `Boki: ${open} m` : 'Pierwszy punkt wstawiony';
  const close = sideLengths([draft[draft.length - 1], draft[0]], false)[0];
  return `Boki: ${open} m · zamknięcie ${fmtM(close)} m · pole ${fmtArea(ringArea(draft))}`;
}
