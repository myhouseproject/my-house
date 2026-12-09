// Ghost of the railing being drawn (editor only): a post at every corner and thin boxes along each segment
// (project metres, the viewer's ghost boxes are axis-aligned, so a slanted segment is shown as a row of short boxes).
import type { P3 } from '../model';

export function railingGhost(d: { path: [number, number][]; height: number }, elevation: number): { min: P3; max: P3 }[] {
  const m = (v: number) => v / 1000, z0 = m(elevation), z1 = m(elevation + d.height), out: { min: P3; max: P3 }[] = [];
  const box = (x: number, y: number, r: number, za: number, zb: number) => out.push({ min: [m(x - r), m(y - r), za], max: [m(x + r), m(y + r), zb] });
  d.path.forEach(([x, y]) => box(x, y, 30, z0, z1));
  d.path.slice(1).forEach((q, i) => {
    const a = d.path[i], len = Math.hypot(q[0] - a[0], q[1] - a[1]), steps = Math.max(1, Math.ceil(len / 150));
    for (let k = 0; k < steps; k++) { const t = (k + 0.5) / steps; box(a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t, Math.min(40, len / steps / 2), z1 - 0.05, z1); }
  });
  return out;
}
