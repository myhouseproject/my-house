// Label placement for plan drawings: pole of inaccessibility (pole.ts: the interior point farthest from the outline –
// labels of L-shaped and narrow rooms stay inside), rectangle-in-polygon fit test, and a greedy collision set
// so labels never overlap each other. Pure; units are whatever the caller uses (mm in plan editors).
import type { Box, Pt } from './geom2d';
import { boxOverlap, pointInPolygon, segmentHitsBox } from './geom2d';
export { poleOfInaccessibility } from './pole';

/** Is the axis-aligned box fully inside the polygon (corners inside, no outline edge crossing)? */
export function boxInPolygon(b: Box, poly: Pt[]): boolean {
  const corners: Pt[] = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
  if (!corners.every(c => pointInPolygon(c, poly))) return false;
  const inner: Box = [b[0] + 1e-6, b[1] + 1e-6, b[2] - 1e-6, b[3] - 1e-6];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (segmentHitsBox(poly[j], poly[i], inner)) return false;
  return true;
}

/** Greedy collision set of placed label boxes. */
export class LabelSet {
  private boxes: Box[] = [];
  fits(b: Box): boolean { return !this.boxes.some(x => boxOverlap(x, b)); }
  add(b: Box) { this.boxes.push(b); }
  tryAdd(b: Box): boolean { if (!this.fits(b)) return false; this.add(b); return true; }
}

/** Rough text width in px for Inter-like fonts (no DOM): average glyph ≈ 0.56 em, digits ≈ 0.6 em. */
export const textWidthPx = (s: string, px: number, weight = 400) => s.length * px * (weight >= 600 ? 0.6 : 0.56);
