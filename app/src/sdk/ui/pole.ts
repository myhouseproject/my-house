// Pole of inaccessibility – the interior point farthest from the outline (labels of L-shaped and narrow rooms stay
// inside). Pure and on its own because a compute output (the floor plan drawing, boot chunk) places room tags with it,
// while the rest of the label kit (labels.ts, geom2d.ts) is editor-only. Same arithmetic as geom2d's helpers.
import type { Pt } from './geom2d';
import { distToSegment, pointInPolygon } from '../../kernel/geom';

function signedDist(p: Pt, poly: Pt[]): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distToSegment(p, poly[j], poly[i]));
  return pointInPolygon(p, poly) ? d : -d;
}

/** Pole of inaccessibility (Mapbox polylabel, quadtree search): best point and its distance to the outline. */
export function poleOfInaccessibility(poly: Pt[], precision?: number): { pt: Pt; dist: number } {
  if (poly.length < 3) return { pt: poly[0] ?? [0, 0], dist: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0, h = y1 - y0, size = Math.min(w, h);
  if (size <= 0) return { pt: [x0, y0], dist: 0 };
  const prec = precision ?? Math.max(1, size / 60);
  type Cell = { x: number; y: number; h: number; d: number; max: number };
  const cell = (x: number, y: number, hh: number): Cell => { const d = signedDist([x, y], poly); return { x, y, h: hh, d, max: d + hh * Math.SQRT2 }; };
  const queue: Cell[] = [];
  const half = size / 2;
  for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) queue.push(cell(x + half, y + half, half));
  // centroid-ish start (bbox centre) as first best
  let best = cell(x0 + w / 2, y0 + h / 2, 0);
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].max > queue[bi].max) bi = i;
    const c = queue.splice(bi, 1)[0];
    if (c.d > best.d) best = c;
    if (c.max - best.d <= prec) continue;
    const hh = c.h / 2;
    queue.push(cell(c.x - hh, c.y - hh, hh), cell(c.x + hh, c.y - hh, hh), cell(c.x - hh, c.y + hh, hh), cell(c.x + hh, c.y + hh, hh));
  }
  return { pt: [best.x, best.y], dist: Math.max(0, best.d) };
}
