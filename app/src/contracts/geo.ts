// Geodesy shared by the Site component, the external source connectors and every consumer of SitePlacement
// (model 3D, sheets/PZT, garden): one implementation, so a parcel corner lands on the same millimetre everywhere.
// Pure TS, no dependencies (proj4 is not needed for the Polish systems: Krüger series to n⁶, < 0.1 mm vs PROJ).
//
// Supported CRS
//   EPSG:4326 – WGS84 lon/lat (degrees). ETRF2000 (Polish frame) ≈ WGS84 at decimetre level, which is how PROJ
//               and GUGiK treat it for web mapping (null datum shift).
//   EPSG:2180 – PL-1992 (PUWG 1992): GRS80 TM, λ0 = 19°, k0 = 0.9993, FE = 500 000, FN = −5 300 000.
//               The native CRS of Geoportal/GUGiK WMS, ULDK, the NMT/NMPT services.
//   EPSG:2176…2179 – PL-2000 zones 5…8: λ0 = 15/18/21/24°, k0 = 0.999923, FE = zone·10⁶ + 500 000, FN = 0.
//               Used by geodetic maps (mapa do celów projektowych, PZT) and the project GeoReference.
//   EPSG:3857 – Web Mercator (OSM / Google 2D tiles).
// Axis order everywhere in code: [x, y] = [easting, northing] = [lon, lat] (WMS 1.3.0 swaps it in URLs only).
//
// Project frame (kernel/coords.ts convention, system-design §2.3): PCS mm, plan y pointing DOWN the drawing,
// `rotationDeg` = bearing of the PCS x axis clockwise from GRID north (90 → x east, y south).

export type GridCrs = 'EPSG:2180' | 'EPSG:2176' | 'EPSG:2177' | 'EPSG:2178' | 'EPSG:2179';
export type Crs = GridCrs | 'EPSG:4326' | 'EPSG:3857';
export const GRID_CRS: readonly GridCrs[] = ['EPSG:2180', 'EPSG:2176', 'EPSG:2177', 'EPSG:2178', 'EPSG:2179'];
export const CRS_LABEL: Record<Crs, string> = {
  'EPSG:2180': 'PL-1992 (EPSG:2180)', 'EPSG:2176': 'PL-2000 strefa 5 (EPSG:2176)', 'EPSG:2177': 'PL-2000 strefa 6 (EPSG:2177)',
  'EPSG:2178': 'PL-2000 strefa 7 (EPSG:2178)', 'EPSG:2179': 'PL-2000 strefa 8 (EPSG:2179)', 'EPSG:4326': 'WGS84 (EPSG:4326)', 'EPSG:3857': 'Web Mercator (EPSG:3857)',
};
export type XY = [number, number];

interface Tm { lon0: number; k0: number; fe: number; fn: number }
const TM: Record<GridCrs, Tm> = {
  'EPSG:2180': { lon0: 19, k0: 0.9993, fe: 500000, fn: -5300000 },
  'EPSG:2176': { lon0: 15, k0: 0.999923, fe: 5500000, fn: 0 },
  'EPSG:2177': { lon0: 18, k0: 0.999923, fe: 6500000, fn: 0 },
  'EPSG:2178': { lon0: 21, k0: 0.999923, fe: 7500000, fn: 0 },
  'EPSG:2179': { lon0: 24, k0: 0.999923, fe: 8500000, fn: 0 },
};

// GRS80 and Krüger coefficients (Karney 2011, eq. 35/36, to n⁶).
const A_ELL = 6378137, F_ELL = 1 / 298.257222101;
const N = F_ELL / (2 - F_ELL), N2 = N * N, N3 = N2 * N, N4 = N3 * N, N5 = N4 * N, N6 = N5 * N;
const E = Math.sqrt(F_ELL * (2 - F_ELL)), E2 = E * E;
const A_RECT = (A_ELL / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);
const ALPHA = [
  N / 2 - (2 * N2) / 3 + (5 * N3) / 16 + (41 * N4) / 180 - (127 * N5) / 288 + (7891 * N6) / 37800,
  (13 * N2) / 48 - (3 * N3) / 5 + (557 * N4) / 1440 + (281 * N5) / 630 - (1983433 * N6) / 1935360,
  (61 * N3) / 240 - (103 * N4) / 140 + (15061 * N5) / 26880 + (167603 * N6) / 181440,
  (49561 * N4) / 161280 - (179 * N5) / 168 + (6601661 * N6) / 7257600,
  (34729 * N5) / 80640 - (3418889 * N6) / 1995840,
  (212378941 * N6) / 319334400,
];
const BETA = [
  N / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360 - (81 * N5) / 512 + (96199 * N6) / 604800,
  N2 / 48 + N3 / 15 - (437 * N4) / 1440 + (46 * N5) / 105 - (1118711 * N6) / 3870720,
  (17 * N3) / 480 - (37 * N4) / 840 - (209 * N5) / 4480 + (5569 * N6) / 90720,
  (4397 * N4) / 161280 - (11 * N5) / 504 - (830251 * N6) / 7257600,
  (4583 * N5) / 161280 - (108847 * N6) / 3991680,
  (20648693 * N6) / 638668800,
];
const RAD = Math.PI / 180;

function tmForward(t: Tm, lon: number, lat: number): XY {
  const phi = lat * RAD, dl = (lon - t.lon0) * RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
  const taup = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
  const xi1 = Math.atan2(taup, Math.cos(dl)), eta1 = Math.asinh(Math.sin(dl) / Math.sqrt(taup * taup + Math.cos(dl) ** 2));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 6; j++) { xi += ALPHA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta += ALPHA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
  return [t.fe + t.k0 * A_RECT * eta, t.fn + t.k0 * A_RECT * xi];
}

function tmInverse(t: Tm, e: number, n: number): XY {
  const xi = (n - t.fn) / (t.k0 * A_RECT), eta = (e - t.fe) / (t.k0 * A_RECT);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 6; j++) { xi1 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); eta1 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const taup = Math.sin(xi1) / Math.sqrt(Math.sinh(eta1) ** 2 + Math.cos(xi1) ** 2);
  let tau = taup;
  for (let i = 0; i < 6; i++) {            // Newton on τ(τ′), Karney eq. 19–21
    const s = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
    const tp = tau * Math.sqrt(1 + s * s) - s * Math.sqrt(1 + tau * tau);
    const d = ((taup - tp) / Math.sqrt(1 + tp * tp)) * ((1 + (1 - E2) * tau * tau) / ((1 - E2) * Math.sqrt(1 + tau * tau)));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  return [t.lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) / RAD, Math.atan(tau) / RAD];
}

const R_MERC = 6378137;
const toMerc = (lon: number, lat: number): XY => [R_MERC * lon * RAD, R_MERC * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85.0511, Math.min(85.0511, lat)) * RAD) / 2))];
const fromMerc = (x: number, y: number): XY => [x / R_MERC / RAD, (2 * Math.atan(Math.exp(y / R_MERC)) - Math.PI / 2) / RAD];

export const isGridCrs = (c: string): c is GridCrs => (GRID_CRS as readonly string[]).includes(c);
export const isCrs = (c: string): c is Crs => isGridCrs(c) || c === 'EPSG:4326' || c === 'EPSG:3857';

/** Any supported CRS → WGS84 [lon, lat]. */
export function toLonLat(crs: Crs, p: XY): XY {
  if (crs === 'EPSG:4326') return [p[0], p[1]];
  if (crs === 'EPSG:3857') return fromMerc(p[0], p[1]);
  return tmInverse(TM[crs], p[0], p[1]);
}
/** WGS84 [lon, lat] → any supported CRS. */
export function fromLonLat(crs: Crs, ll: XY): XY {
  if (crs === 'EPSG:4326') return [ll[0], ll[1]];
  if (crs === 'EPSG:3857') return toMerc(ll[0], ll[1]);
  return tmForward(TM[crs], ll[0], ll[1]);
}
/** Point transform between supported CRS. */
export function transform(from: Crs, to: Crs, p: XY): XY {
  return from === to ? [p[0], p[1]] : fromLonLat(to, toLonLat(from, p));
}

/** PL-2000 zone for a longitude (central meridians 15/18/21/24° E). */
export function pl2000For(lon: number): GridCrs {
  const z = Math.min(8, Math.max(5, Math.round(lon / 3)));
  return `EPSG:${2171 + z}` as GridCrs;
}

/** Grid convergence γ (degrees): angle from grid north to TRUE north, positive when true north lies east
 *  (clockwise) of grid north… in this function's sign: bearing_true = bearing_grid + γ. */
export function convergenceDeg(crs: GridCrs, ll: XY): number {
  const a = fromLonLat(crs, ll), b = fromLonLat(crs, [ll[0], ll[1] + 1e-4]);
  return -Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD;
}
/** Point scale factor of the grid at a point (ratio grid distance / ellipsoid distance). */
export function scaleFactor(crs: GridCrs, ll: XY): number {
  const d = 1e-4, a = fromLonLat(crs, ll), b = fromLonLat(crs, [ll[0], ll[1] + d]);
  const mPerDegLat = 111132.954 - 559.822 * Math.cos(2 * ll[1] * RAD) + 1.175 * Math.cos(4 * ll[1] * RAD);
  return Math.hypot(b[0] - a[0], b[1] - a[1]) / (mPerDegLat * d);
}

// ---------- project frame ----------

/** Project ↔ grid frame (the Site component's placement; same convention as kernel/coords.ts GeoReference). */
export interface SiteFrame { crs: GridCrs; origin: { e: number; n: number; h: number }; rotationDeg: number }

/** PCS [x, y] mm (y down the drawing) → grid [E, N] metres. */
export function projectToGrid(f: SiteFrame, p: XY): XY {
  const th = f.rotationDeg * RAD, x = p[0] / 1000, y = p[1] / 1000;
  return [f.origin.e + x * Math.sin(th) + y * Math.cos(th), f.origin.n + x * Math.cos(th) - y * Math.sin(th)];
}
/** Grid [E, N] metres → PCS [x, y] mm. */
export function gridToProject(f: SiteFrame, q: XY): XY {
  const th = f.rotationDeg * RAD, de = q[0] - f.origin.e, dn = q[1] - f.origin.n;
  return [(de * Math.sin(th) + dn * Math.cos(th)) * 1000, (de * Math.cos(th) - dn * Math.sin(th)) * 1000];
}
/** Any CRS point → PCS mm through the frame (transforming to the frame's grid first). */
export const crsToProject = (f: SiteFrame, crs: Crs, p: XY): XY => gridToProject(f, transform(crs, f.crs, p));
export const projectToCrs = (f: SiteFrame, crs: Crs, p: XY): XY => transform(f.crs, crs, projectToGrid(f, p));
/** Elevation (m, EVRF2007) → PCS z (mm relative to ±0.00). */
export const elevationToProject = (f: SiteFrame, h_m: number) => (h_m - f.origin.h) * 1000;

/** Bearing (deg clockwise from the plan's "up" direction = −y) of TRUE north as seen on the plan. For the north
 *  arrow on drawings and sun studies. */
export function trueNorthOnPlanDeg(f: SiteFrame): number {
  const ll = toLonLat(f.crs, [f.origin.e, f.origin.n]);
  // plan "up" (−y) has grid bearing rotationDeg − 90; true north has grid bearing −γ.
  const up = f.rotationDeg - 90, tn = -convergenceDeg(f.crs, ll);
  return norm360(tn - up);
}
export const norm360 = (d: number) => ((d % 360) + 360) % 360;

// ---------- Web Mercator tiles (XYZ) ----------

export function lonLatToTile(ll: XY, z: number): XY {
  const n = 2 ** z, lat = Math.max(-85.0511, Math.min(85.0511, ll[1])) * RAD;
  return [((ll[0] + 180) / 360) * n, ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n];
}
export function tileToLonLat(x: number, y: number, z: number): XY {
  const n = 2 ** z;
  return [(x / n) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD];
}
/** Tiles covering a lon/lat box at zoom z (inclusive ranges). */
export function tilesForBox(sw: XY, ne: XY, z: number): { x: number; y: number; z: number }[] {
  const a = lonLatToTile([sw[0], ne[1]], z), b = lonLatToTile([ne[0], sw[1]], z);
  const out: { x: number; y: number; z: number }[] = [];
  const max = 2 ** z - 1;
  for (let x = Math.max(0, Math.floor(a[0])); x <= Math.min(max, Math.floor(b[0])); x++)
    for (let y = Math.max(0, Math.floor(a[1])); y <= Math.min(max, Math.floor(b[1])); y++) out.push({ x, y, z });
  return out;
}
/** Zoom whose ground resolution at `lat` is closest to (≤) `metresPerPixel` for 256 px tiles. */
export function zoomForResolution(metresPerPixel: number, lat: number, maxZoom = 20): number {
  const z0 = (2 * Math.PI * R_MERC * Math.cos(lat * RAD)) / 256;
  return Math.max(0, Math.min(maxZoom, Math.ceil(Math.log2(z0 / Math.max(metresPerPixel, 1e-6)))));
}

// ---------- small geometry helpers (grid metres or mm, any planar frame) ----------

export function polygonArea(poly: XY[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return s / 2;
}
export function pointInPolygon(p: XY, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance from a point to a segment. */
export function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/** Minimum distance from a point to a polygon's boundary. */
export function distToBoundary(p: XY, poly: XY[]): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distToSegment(p, poly[j], poly[i]));
  return d;
}
/** Bounding box [minX, minY, maxX, maxY]. */
export function bbox(pts: XY[]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}
