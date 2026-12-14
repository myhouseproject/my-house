// Grout lines near fixture edges – the cladding editor's warning only, kept out of engine.ts (boot chunk).
import { bboxOf, type Ring, type SurfaceLayout } from '../../kernel/tiles';
import type { SurfaceFixture } from './engine';

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Grout lines that run close to a fixture edge (a thin sliver of tile or a joint right at the edge looks wrong):
 *  for every vertical / horizontal joint of the layout, the distance to the fixture's side edges and top. */
export interface JointNear { urn: string; label: string; edge: 'left' | 'right' | 'top' | 'bottom'; gap_mm: number; at: number }
export function jointsNearFixtures(layout: SurfaceLayout | undefined, fixtures: readonly SurfaceFixture[], within_mm = 40, outline?: Ring): JointNear[] {
  if (!layout) return [];
  const sb = outline ? bboxOf(outline) : undefined, edge = 25;
  const onBorder = (x: number, lo: number | undefined, hi: number | undefined) => lo !== undefined && hi !== undefined && (Math.abs(x - lo) <= edge || Math.abs(x - hi) <= edge);
  // only axis-aligned rectangles have bbox edges that are real joints (diagonal / herringbone pieces are skipped)
  const boxes: [number, number, number, number][] = [];
  for (const band of layout.bands) for (const pc of band.pieces) {
    const o = pc.shape.outer;
    if (!pc.full || o.length !== 4 || !o.every((q, i) => { const n = o[(i + 1) % 4]; return Math.abs(q[0] - n[0]) < 0.5 || Math.abs(q[1] - n[1]) < 0.5; })) continue;
    boxes.push(bboxOf(o) as [number, number, number, number]);
  }
  const out: JointNear[] = [];
  const near = (vals: number[], x: number) => { let best: number | undefined; for (const v of vals) if (best === undefined || Math.abs(v - x) < Math.abs(best - x)) best = v; return best; };
  for (const fx of fixtures) {
    // joints of the rows / columns the fixture actually crosses (running bond shifts them row by row)
    const us: number[] = [], vs: number[] = [];
    for (const pb of boxes) {
      if (pb[3] > fx.v0 && pb[1] < fx.v1) for (const x of [pb[0], pb[2]]) if (!onBorder(x, sb?.[0], sb?.[2])) us.push(r1(x));
      if (pb[2] > fx.u0 && pb[0] < fx.u1) for (const y of [pb[1], pb[3]]) if (!onBorder(y, sb?.[1], sb?.[3])) vs.push(r1(y));
    }
    const edges: [JointNear['edge'], number, number[]][] = [['left', fx.u0, us], ['right', fx.u1, us], ['top', fx.v1, vs], ['bottom', fx.v0, vs]];
    for (const [side, x, vals] of edges) {
      // an edge that sits against the wall / floor (the 15 mm of tile and adhesive) is not a joint question
      if (sb && ((side === 'left' || side === 'right') ? onBorder(x, sb[0], sb[2]) : onBorder(x, sb[1], sb[3]))) continue;
      const j = near(vals, x);
      if (j === undefined) continue;
      const gap = Math.abs(j - x);
      if (gap > 0.5 && gap <= within_mm) out.push({ urn: fx.urn, label: fx.label, edge: side, gap_mm: r1(gap), at: j });
    }
  }
  return out;
}

