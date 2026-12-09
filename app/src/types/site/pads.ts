// Terrain shaping (Land decision 3, 2026-12-09): level areas ("pads") under the house and under a terrace drawn in the
// garden. A pad is an authored fact that REFERENCES its host – the building (its footprint, plus a margin) or a garden
// feature by its stable id – so it follows the house when the house moves. The shaped terrain is derived: inside the
// pad the ground sits at the pad's level; around it the ground meets the existing terrain on a slope (1:2 by default).
// Cut and fill volumes come with it. Pure; used by the Terrain output, the scene and the editor.
import { pointInPolygon, type XY } from '../../contracts/geo';
import type { Terrain } from '../../contracts/site';
import { terrainNode } from '../../contracts/site';

export interface PadShape { id: string; ring: XY[]; margin_mm: number; z_mm: number; slope: number }
export interface Earthworks { cut_m3: number; fill_m3: number }

const segDist = (p: XY, a: XY, b: XY) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** Distance (mm) from a point to the pad's level area: 0 inside the ring or within the margin, positive outside. */
export function padDistance(p: XY, s: PadShape): number {
  if (s.ring.length >= 3 && pointInPolygon(p, s.ring)) return 0;
  let d = Infinity;
  for (let i = 0; i < s.ring.length; i++) d = Math.min(d, segDist(p, s.ring[i], s.ring[(i + 1) % s.ring.length]));
  return Math.max(0, d - s.margin_mm);
}

/** The terrain with the pads applied (in order – a later pad wins where they overlap) and the earthworks. Nodes
 *  without data stay without data; a flat placeholder terrain (no heights fetched) is returned unchanged. */
export function shapeTerrain(t: Terrain, pads: PadShape[]): { terrain: Terrain; earthworks: Earthworks } {
  if (!pads.length) return { terrain: t, earthworks: { cut_m3: 0, fill_m3: 0 } };
  const z = t.z_mm.slice();
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    const k = j * t.cols + i;
    if (z[k] === null) continue;
    const at = terrainNode(t, i, j) as XY;
    for (const s of pads) {
      const d: number = padDistance(at, s), z0: number = z[k]!, dz: number = z0 - s.z_mm;
      const reach = Math.abs(dz) / s.slope;          // horizontal run the slope needs to meet the ground
      if (d === 0) z[k] = s.z_mm;
      else if (d < reach) z[k] = s.z_mm + Math.sign(dz) * d * s.slope;
    }
  }
  let cut = 0, fill = 0;
  const cell = (t.step_mm / 1000) ** 2;
  for (let k = 0; k < z.length; k++) {
    if (z[k] === null || t.z_mm[k] === null) continue;
    const dv = ((z[k]! - t.z_mm[k]!) / 1000) * cell;
    if (dv > 0) fill += dv; else cut -= dv;
  }
  const r = (v: number) => Math.round(v * 10) / 10;
  const valid = z.filter((v): v is number => v !== null);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    terrain: { ...t, z_mm: z.map(v => (v === null ? null : r1(v))), min_mm: valid.length ? r1(Math.min(...valid)) : t.min_mm, max_mm: valid.length ? r1(Math.max(...valid)) : t.max_mm },
    earthworks: { cut_m3: r(cut), fill_m3: r(fill) },
  };
}
