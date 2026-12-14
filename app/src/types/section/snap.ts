// Section line snapping while drawing – the section editor only, kept out of compute.ts (boot chunk).
type P = [number, number];

/** Section line from two clicks: within `tolDeg` (7°) of horizontal or vertical the second point snaps onto the axis
 *  through the first (keeping its distance along that axis); `free` (Alt held) keeps the exact angle. */
export function snapCut(a: P, b: P, free = false, tolDeg = 7): P {
  if (free) return b;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ang = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);          // 0…180
  const offH = Math.min(ang, 180 - ang), offV = Math.abs(90 - ang);
  if (offH <= tolDeg) return [b[0], a[1]];
  if (offV <= tolDeg) return [a[0], b[1]];
  return b;
}
