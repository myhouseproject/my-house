// Garden helpers for the site editor (Land decision 2) – pure, tested in garden.test.ts.
//   gardenAt      the drawn garden element under a map point (smallest surface first, then fences, then trees)
//   gardenAreas   paved and green areas (m²) of drawn surfaces
//   plotNumbers   plot area and the drawn paved / green areas on the own plot(s), for the plot balance (Land decision 4)
import { pointInPolygon, polygonArea, transform, type XY } from '../../contracts/geo';
import { ringArea } from './area';
import { GARDEN, gardenKindOf, type GardenKind, type SitePart } from './model';

const segDist = (p: XY, a: XY, b: XY) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

/** Id of the drawn garden element at `p` (map units), `tol` – pick distance in the same units. */
export function gardenAt(features: { id: string; surface?: string; type: string; coords: XY[] }[], p: XY, tol: number): string | null {
  const own = features.filter(f => f.surface);
  const pt = own.filter(f => f.type === 'point').find(f => Math.hypot(p[0] - f.coords[0][0], p[1] - f.coords[0][1]) < tol * 1.5);
  if (pt) return pt.id;
  const ln = own.filter(f => f.type === 'line').find(f => f.coords.slice(1).some((b, i) => segDist(p, f.coords[i], b) < tol));
  if (ln) return ln.id;
  const polys = own.filter(f => f.type === 'polygon' && f.coords.length >= 3 && pointInPolygon(p, f.coords));
  polys.sort((a, b) => Math.abs(polygonArea(a.coords)) - Math.abs(polygonArea(b.coords)));
  return polys[0]?.id ?? null;
}

/** Paved (driveway, path, terrace) and green (lawn, planting) areas in m² from PCS-mm polygons. Overlaps are not
 *  subtracted (a bed drawn on a lawn counts twice) – the balance says "drawn", not "surveyed". */
export function gardenAreas(items: { kind: GardenKind; ring: XY[] }[]): { paved: number; green: number } {
  let paved = 0, green = 0;
  for (const it of items) {
    const g = GARDEN[it.kind];
    if (g.geom !== 'polygon' || it.ring.length < 3) continue;
    const a = Math.abs(polygonArea(it.ring)) / 1e6;
    if (g.group === 'paved') paved += a; else if (g.group === 'green') green += a;
  }
  return { paved, green };
}

/** Own plot area and the drawn garden on it (m², placement-independent: computed in the plots' grid metres). A surface
 *  counts when its centre lies on an own plot. `drawn` – any paved or green surface is drawn at all. */
export function plotNumbers(p: SitePart): { plot_m2: number | null; paved_m2: number; green_m2: number; drawn: boolean } {
  const own = p.parcels.filter(x => x.role === 'own');
  const plot = own.length ? own.reduce((t, x) => t + ringArea(x.outline as XY[]), 0) : null;
  const items: { kind: GardenKind; ring: XY[] }[] = [];
  for (const f of p.features) {
    const k = gardenKindOf(f);
    if (!k || f.geometry.type !== 'polygon') continue;
    const ring = f.geometry.coords as XY[];
    const c: XY = [ring.reduce((t, q) => t + q[0], 0) / ring.length, ring.reduce((t, q) => t + q[1], 0) / ring.length];
    if (own.length && !own.some(x => pointInPolygon(x.crs === f.crs ? c : transform(f.crs, x.crs, c), x.outline as XY[]))) continue;
    items.push({ kind: k, ring: ring.map(q => [q[0] * 1000, q[1] * 1000] as XY) });
  }
  const a = gardenAreas(items);
  return { plot_m2: plot, paved_m2: a.paved, green_m2: a.green, drawn: items.length > 0 };
}
