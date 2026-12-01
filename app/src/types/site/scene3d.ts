// Pure geometry for the site 3D preview (no three.js here, so it is unit-tested): camera framing of the plot
// and house, the drape plane corners/uv for a flat ground, and a gable roof cue over the footprint.
// Scene axes as in View3D: x = plan x, y = up, z = plan y (metres); inputs are PCS mm.
import type { XY } from '../../contracts/geo';
import { footprintCentre, longAxis } from './placement';

export interface CameraFrame { target: [number, number, number]; position: [number, number, number]; distance: number; radius: number }

/**
 * Camera that shows every point in `pts` (PCS mm) with some margin: target at the bounding-box centre, looking
 * from the south-east-ish quarter, 35° above the horizon (horizon level – camera.up stays +Y).
 */
export function frameCamera(pts: XY[], fovDeg = 45, aspect = 1.5, height_m = 0): CameraFrame {
  const xs = pts.map(p => p[0] / 1000), zs = pts.map(p => p[1] / 1000);
  const [x0, x1, z0, z1] = pts.length ? [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] : [-10, 10, -10, 10];
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const radius = Math.max(8, Math.hypot(x1 - x0, z1 - z0, height_m) / 2);
  const vfov = (fovDeg * Math.PI) / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const distance = (radius * 1.15) / Math.sin(Math.min(vfov, hfov) / 2);
  const el = (35 * Math.PI) / 180, az = (35 * Math.PI) / 180;
  const ty = height_m / 3;
  return {
    target: [cx, ty, cz], radius, distance,
    position: [cx + distance * Math.cos(el) * Math.sin(az), ty + distance * Math.sin(el), cz + distance * Math.cos(el) * Math.cos(az)],
  };
}

/** Flat drape quad: grid bbox corners → PCS mm via `toPcs`, with texture uv (v = 1 at the north edge). */
export function drapeQuad(bbox: [number, number, number, number], toPcs: (p: XY) => XY): { corners: XY[]; uv: XY[] } {
  const [x0, y0, x1, y1] = bbox;
  const grid: XY[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return { corners: grid.map(toPcs), uv: [[0, 0], [1, 0], [1, 1], [0, 1]] };
}

/**
 * Gable roof cue over a footprint (PCS mm): a ridge along the footprint's long axis at `eaves_mm + pitch rise`.
 * Returns triangles (each three [x, y, z] points in PCS mm with z up), two slopes and two gable ends.
 */
export function gableRoof(outline: XY[], eaves_mm: number, pitchDeg = 35): [number, number, number][][] {
  const ax = longAxis(outline);
  if (!ax) return [];
  const c = footprintCentre(outline), u = ax.dir, v: XY = [-u[1], u[0]];
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const q of outline) { const du = (q[0] - c[0]) * u[0] + (q[1] - c[1]) * u[1], dv = (q[0] - c[0]) * v[0] + (q[1] - c[1]) * v[1]; a0 = Math.min(a0, du); a1 = Math.max(a1, du); b0 = Math.min(b0, dv); b1 = Math.max(b1, dv); }
  const o = 400;   // eaves overhang
  a0 -= o; a1 += o; b0 -= o; b1 += o;
  const P = (du: number, dv: number, z: number): [number, number, number] => [c[0] + u[0] * du + v[0] * dv, c[1] + u[1] * du + v[1] * dv, z];
  const bm = (b0 + b1) / 2, ridge = eaves_mm + Math.tan((pitchDeg * Math.PI) / 180) * ((b1 - b0) / 2);
  const e00 = P(a0, b0, eaves_mm), e10 = P(a1, b0, eaves_mm), e11 = P(a1, b1, eaves_mm), e01 = P(a0, b1, eaves_mm), r0 = P(a0, bm, ridge), r1 = P(a1, bm, ridge);
  return [[e00, e10, r1], [e00, r1, r0], [e11, e01, r0], [e11, r0, r1], [e00, r0, e01], [e10, e11, r1]];
}
