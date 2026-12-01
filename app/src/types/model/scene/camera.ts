// Camera math (viewer space, y up; metres). Pure functions – the viewer applies the poses.
// Direction = unit vector from the target to the camera.
import type { V3 } from './geometry';

export interface Pose { target: V3; dir: V3; distance: number }

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Smallest polar angle used for "straight down" so the orbit keeps a defined azimuth (plan north up). */
export const POLE = 1e-4;

/** Spherical angles of a direction: polar from +Y, azimuth around Y from +Z towards +X. */
export function toSpherical(d: V3): { polar: number; azimuth: number } {
  const n = norm(d);
  return { polar: Math.acos(Math.max(-1, Math.min(1, n[1]))), azimuth: Math.atan2(n[0], n[2]) };
}
export function fromSpherical(polar: number, azimuth: number): V3 {
  const s = Math.sin(polar);
  return [s * Math.sin(azimuth), Math.cos(polar), s * Math.cos(azimuth)];
}

/** Named views. Plan +y (south when the plan is drawn north-up) is viewer +Z, so "front" looks from +Z. */
export const NAMED_VIEWS = {
  top: fromSpherical(POLE, 0),
  bottom: fromSpherical(Math.PI - POLE, 0),
  front: [0, 0, 1] as V3,
  back: [0, 0, -1] as V3,
  left: [-1, 0, 0] as V3,
  right: [1, 0, 0] as V3,
  isoSE: norm([1, 0.9, 1]),
  isoSW: norm([-1, 0.9, 1]),
  isoNE: norm([1, 0.9, -1]),
  isoNW: norm([-1, 0.9, -1]),
} satisfies Record<string, V3>;
export type NamedView = keyof typeof NAMED_VIEWS;

/** View cube cell (each component −1, 0 or 1, not all 0) → view direction. Pure top/bottom get the pole offset. */
export function cellDirection(c: V3): V3 {
  if (c[0] === 0 && c[2] === 0) return c[1] > 0 ? NAMED_VIEWS.top : NAMED_VIEWS.bottom;
  return norm(c);
}

/** Distance at which a sphere of `radius` fits the view (vertical fov in degrees, aspect w/h), with margin. */
export function frameDistance(radius: number, fovDeg: number, aspect: number, margin = 1.12): number {
  const v = (fovDeg * Math.PI) / 180, h = 2 * Math.atan(Math.tan(v / 2) * Math.max(aspect, 1e-3));
  const fit = Math.min(v, h);
  return (Math.max(radius, 0.05) * margin) / Math.sin(fit / 2);
}

/** Bounding sphere of a box. */
export function sphereOf(min: V3, max: V3): { center: V3; radius: number } {
  return { center: scale(add(min, max), 0.5), radius: len(sub(max, min)) / 2 };
}

export const positionOf = (p: Pose): V3 => add(p.target, scale(norm(p.dir), p.distance));

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Interpolate two poses: target linear, distance geometric, direction along the sphere (shortest azimuth). */
export function interpolatePose(a: Pose, b: Pose, t: number): Pose {
  const k = Math.max(0, Math.min(1, t));
  if (k === 0) return a;
  if (k === 1) return b;
  const sa = toSpherical(a.dir), sb = toSpherical(b.dir);
  // at a pole the azimuth is undefined: borrow the other end's
  if (sa.polar < 1e-3 || sa.polar > Math.PI - 1e-3) sa.azimuth = sb.azimuth;
  if (sb.polar < 1e-3 || sb.polar > Math.PI - 1e-3) sb.azimuth = sa.azimuth;
  let dAz = sb.azimuth - sa.azimuth;
  while (dAz > Math.PI) dAz -= 2 * Math.PI;
  while (dAz < -Math.PI) dAz += 2 * Math.PI;
  const dir = fromSpherical(sa.polar + (sb.polar - sa.polar) * k, sa.azimuth + dAz * k);
  const distance = Math.exp(Math.log(Math.max(a.distance, 1e-6)) * (1 - k) + Math.log(Math.max(b.distance, 1e-6)) * k);
  return { target: add(scale(a.target, 1 - k), scale(b.target, k)), dir, distance };
}

/** Keyboard / button orbit: rotate the direction by azimuth and polar deltas (radians), polar clamped. */
export function orbit(p: Pose, dAzimuth: number, dPolar: number, minPolar = POLE, maxPolar = Math.PI - POLE): Pose {
  const s = toSpherical(p.dir);
  const polar = Math.max(minPolar, Math.min(maxPolar, s.polar + dPolar));
  return { ...p, dir: fromSpherical(polar, s.azimuth + dAzimuth) };
}

/** Screen-space pan: move the camera and target right/up by fractions of the visible height. */
export function pan(p: Pose, dx: number, dy: number, fovDeg: number): Pose {
  const d = norm(p.dir);
  const c: V3 = [d[2], 0, -d[0]];                     // up_world × d (lookAt: camera x axis = screen right)
  const right: V3 = len(c) < 1e-6 ? [1, 0, 0] : norm(c);
  const up: V3 = [d[1] * right[2] - d[2] * right[1], d[2] * right[0] - d[0] * right[2], d[0] * right[1] - d[1] * right[0]];   // d × right
  const h = 2 * p.distance * Math.tan((fovDeg * Math.PI) / 360);
  return { ...p, target: add(p.target, add(scale(right, dx * h), scale(up, dy * h))) };
}

export const zoom = (p: Pose, factor: number, minDistance = 0.3, maxDistance = 500): Pose =>
  ({ ...p, distance: Math.max(minDistance, Math.min(maxDistance, p.distance * factor)) });

/** Transition time: 0 when the user prefers reduced motion. */
export const transitionMs = (reducedMotion: boolean, from: Pose, to: Pose) => {
  if (reducedMotion) return 0;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(norm(from.dir), norm(to.dir)))));
  return Math.round(260 + 280 * Math.min(1, angle / Math.PI));
};

/** Parameter s of the point on the axis line p + s·a (a unit) closest to the ray o + t·d; null when parallel. */
export function closestOnAxis(p: V3, a: V3, o: V3, d: V3): number | null {
  const w = sub(p, o), b = dot(a, d), c = dot(d, d), aa = dot(a, a), dd = dot(a, w), e = dot(d, w);
  const denom = aa * c - b * b;
  if (Math.abs(denom) < 1e-9) return null;
  return (b * e - c * dd) / denom;
}

/** Snap a millimetre delta: 10 mm normally, 1 mm fine, 50 mm coarse. */
export const snapMm = (v: number, mode: 'fine' | 'normal' | 'coarse' = 'normal') => {
  const step = mode === 'fine' ? 1 : mode === 'coarse' ? 50 : 10;
  return Math.round(v / step) * step || 0;
};
