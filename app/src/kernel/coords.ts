// Coordinate systems (system-design §2.3, E11-F01-S04). All conversions are pure and tested; the scene
// conversion is called only by the scene composer and never stored.
//   Project (PCS): mm, x along the main façade, plan y pointing down the drawing, z up from ±0.00.
//   Level: PCS translated by the level's elevation (stored z values are relative to FFL).
//   Surface: (u, v) mm in a surface frame – origin at its start corner (N1…), u along the wall, v up.
//   Geo: PL-2000 zones 5–8 (EPSG:2176–2179, GRS80 transverse Mercator, k0 = 0.999923), metres.
//   Scene: three.js metres, Y up: (x, y, z)_scene = (x, z, y)_PCS / 1000 (right-handed, plan y → scene z).
import type { PlanSolution, SolvedSurface } from './api';

export type P3 = [number, number, number];

// ── level / project ──
export const levelToProject = (p: P3, elevation_mm: number): P3 => [p[0], p[1], p[2] + elevation_mm];
export const projectToLevel = (p: P3, elevation_mm: number): P3 => [p[0], p[1], p[2] - elevation_mm];

// ── surface frames ──
type Frame = SolvedSurface['frame'];
export function surfaceToLevel(frame: Frame, u: number, v: number): P3 {
  const { origin: o, u: U, v: V } = frame;
  return [o[0] + U[0] * u + V[0] * v, o[1] + U[1] * u + V[1] * v, o[2] + U[2] * u + V[2] * v];
}
export function levelToSurface(frame: Frame, p: P3): [number, number] {
  const { origin: o, u: U, v: V } = frame, d: P3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  return [d[0] * U[0] + d[1] * U[1] + d[2] * U[2], d[0] * V[0] + d[1] * V[1] + d[2] * V[2]];
}
/** "300 mm from N2, 1100 mm high" in room R: the wall surface that starts at corner N2. */
export function fromCorner(sol: PlanSolution, room: string, corner: string, u: number, v: number): { surface: string; at: P3 } | null {
  const s = sol.surfaces.find(x => x.room === room && x.kind === 'wall' && x.corners?.[0] === corner);
  return s ? { surface: s.urn, at: surfaceToLevel(s.frame, u, v) } : null;
}

// ── scene (metres, Y up) ──
export const toScene = (p: P3): P3 => [p[0] / 1000, p[2] / 1000, p[1] / 1000];
export const fromScene = (s: P3): P3 => [s[0] * 1000, s[2] * 1000, s[1] * 1000];

// ── PL-2000 (Krüger series, GRS80) ──
const A_GRS80 = 6378137, F_GRS80 = 1 / 298.257222101, K0 = 0.999923;
const n = F_GRS80 / (2 - F_GRS80), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
const A = (A_GRS80 / (1 + n)) * (1 + n2 / 4 + n4 / 64);
const alpha = [n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180, (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440, (61 * n3) / 240 - (103 * n4) / 140, (49561 * n4) / 161280];
const beta = [n / 2 - (2 * n2) / 3 + (37 * n3) / 96 - n4 / 360, n2 / 48 + n3 / 15 - (437 * n4) / 1440, (17 * n3) / 480 - (37 * n4) / 840, (4397 * n4) / 161280];
const delta = [2 * n - (2 * n2) / 3 - 2 * n3 + (116 * n4) / 45, (7 * n2) / 3 - (8 * n3) / 5 - (227 * n4) / 45, (56 * n3) / 15 - (136 * n4) / 35, (4279 * n4) / 630];
const E2N = (2 * Math.sqrt(n)) / (1 + n);
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;

export type Pl2000Zone = 5 | 6 | 7 | 8;
export const EPSG: Record<Pl2000Zone, string> = { 5: 'EPSG:2176', 6: 'EPSG:2177', 7: 'EPSG:2178', 8: 'EPSG:2179' };
/** Zone by longitude: central meridians 15°, 18°, 21°, 24° E (Częstochowa ≈ 19.1° → 6, Kołobrzeg ≈ 15.6° → 5). */
export const pl2000Zone = (lonDeg: number): Pl2000Zone => Math.min(8, Math.max(5, Math.round(lonDeg / 3))) as Pl2000Zone;

/** WGS84/ETRS89 lat/lon (degrees) → PL-2000 easting/northing (metres). */
export function toPl2000(latDeg: number, lonDeg: number, zone: Pl2000Zone = pl2000Zone(lonDeg)): { e: number; n: number; zone: Pl2000Zone } {
  const phi = rad(latDeg), dl = rad(lonDeg - zone * 3);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E2N * Math.atanh(E2N * Math.sin(phi)));
  const xi1 = Math.atan2(t, Math.cos(dl)), eta1 = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 4; j++) { xi += alpha[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta += alpha[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
  return { e: zone * 1e6 + 500000 + K0 * A * eta, n: K0 * A * xi, zone };
}

/** PL-2000 easting/northing (metres) → lat/lon (degrees). The zone is read from the easting's millions. */
export function fromPl2000(e: number, nn: number, zone: Pl2000Zone = Math.floor(e / 1e6) as Pl2000Zone): { lat: number; lon: number } {
  const xi = nn / (K0 * A), eta = (e - zone * 1e6 - 500000) / (K0 * A);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 4; j++) { xi1 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); eta1 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let phi = chi;
  for (let j = 1; j <= 4; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
  return { lat: deg(phi), lon: zone * 3 + deg(Math.atan2(Math.sinh(eta1), Math.cos(xi1))) };
}

/** Geo-reference of the project: PCS origin in PL-2000 metres and the bearing of the PCS x axis (degrees
 *  clockwise from grid north; 90 = x points east, plan y then points south). */
export interface GeoReference { crs: string; origin: { e: number; n: number; h: number }; rotationDeg: number }
export function projectToGeo(g: GeoReference, p: P3): { e: number; n: number; h: number } {
  const th = rad(g.rotationDeg), x = p[0] / 1000, y = p[1] / 1000;
  return { e: g.origin.e + x * Math.sin(th) + y * Math.sin(th + Math.PI / 2), n: g.origin.n + x * Math.cos(th) + y * Math.cos(th + Math.PI / 2), h: g.origin.h + p[2] / 1000 };
}
export function geoToProject(g: GeoReference, q: { e: number; n: number; h: number }): P3 {
  const th = rad(g.rotationDeg), de = q.e - g.origin.e, dn = q.n - g.origin.n;
  // inverse of the orthonormal 2×2 basis [ (sinθ, cosθ), (cosθ, −sinθ) ]
  const x = de * Math.sin(th) + dn * Math.cos(th), y = de * Math.cos(th) - dn * Math.sin(th);
  return [x * 1000, y * 1000, (q.h - g.origin.h) * 1000];
}
