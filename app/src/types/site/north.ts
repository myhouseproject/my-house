// One project north – pure helpers shared by the site outputs and the site editor (no import of ./compute).
//   planNorthOf       the project north published by the connected floor plan(s) (Geometry.Level@1.4 northDeg)
//   rotationForNorth  bearing that makes true north on the plan equal the floor plan's north arrow
//   followPlanNorth   the placement the site actually uses: with a floor plan connected its north arrow is the ONLY
//                     north – the stored bearing is turned (about the footprint centre) to match it, so the site plan,
//                     the map, the sun and the elevation names can never disagree and nothing is synced by hand
import { convergenceDeg, polygonArea, projectToGrid, toLonLat, type GridCrs, type XY } from '../../contracts/geo';
import type { GeoPart } from './model';

const norm360 = (d: number) => ((d % 360) + 360) % 360;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The project north of the connected floor plans: `northDeg` (deg clockwise from plan up) of the lowest storey that
 *  publishes it; 0 when a plan is connected but publishes none (pre-1.4); null without any plan. */
export function planNorthOf(levels: readonly { level: { elevation_mm?: number }; northDeg?: number }[]): number | null {
  if (!levels.length) return null;
  const lv = [...levels].sort((a, b) => (a.level.elevation_mm ?? 0) - (b.level.elevation_mm ?? 0)).find(l => typeof l.northDeg === 'number' && Number.isFinite(l.northDeg));
  return lv ? norm360(lv.northDeg!) : 0;
}

/** Bearing of plan x (clockwise from grid north) for which TRUE north on the plan points `northDeg` clockwise from plan
 *  up – the inverse of contracts/geo trueNorthOnPlanDeg at grid point `at` (meridian convergence included). With the
 *  plan's north arrow pointing up (0°) the building arrives unrotated: plan up = north. */
export function rotationForNorth(crs: GridCrs, at: XY, northDeg: number): number {
  const gamma = convergenceDeg(crs, toLonLat(crs, at));
  return r3(norm360(90 - gamma - northDeg));
}
/** Smallest signed difference a − b in degrees (−180, 180]. */
export const angleDiff = (a: number, b: number) => { const d = norm360(a - b); return d > 180 ? d - 360 : d; };

/** Area centroid of a polygon (falls back to the vertex mean for degenerate rings). */
export function footprintCentre(poly: XY[]): XY {
  const a = polygonArea(poly);
  if (Math.abs(a) < 1e-6) return [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length];
  let cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** New placement with x-axis bearing `rotationDeg`, keeping the grid position of the PCS point `pivotPcs`. */
export function withRotation(g: GeoPart, rotationDeg: number, pivotPcs: XY): GeoPart {
  const c = projectToGrid({ crs: g.crs, origin: g.origin, rotationDeg: g.rotationDeg }, pivotPcs);
  const rot = norm360(rotationDeg);
  const off = projectToGrid({ crs: g.crs, origin: { e: 0, n: 0, h: 0 }, rotationDeg: rot }, pivotPcs);
  return { ...g, origin: { ...g.origin, e: r3(c[0] - off[0]), n: r3(c[1] - off[1]) }, rotationDeg: r3(rot) };
}

/** The placement in force: with a floor plan connected (`planNorth` not null) the bearing follows the plan's north arrow,
 *  turned about `pivotPcs` (the footprint centre) so the house turns in place; without a plan the stored bearing stands. */
export function followPlanNorth(g: GeoPart, planNorth: number | null, pivotPcs: XY): GeoPart {
  if (planNorth === null) return g;
  const rot = rotationForNorth(g.crs, [g.origin.e, g.origin.n], planNorth);
  return Math.abs(angleDiff(rot, g.rotationDeg)) < 2e-3 ? g : withRotation(g, rot, pivotPcs);
}
