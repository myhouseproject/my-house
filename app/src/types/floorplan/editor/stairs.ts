// Stairs from the building model as editor display items (see ../stairs.ts): solid treads, dashed treads above the cut,
// the break line, the walking line with a dot at the bottom and an arrow at the top. Sizes in screen px via k (px per mm).
import type { DItem } from '../../../sdk/ui';
import { arrowHead, type StairPlan } from '../stairs';

const INK = '#4B5563';

export function stairItems(plans: StairPlan[], k: number): DItem[] {
  const out: DItem[] = [], px = (n: number) => n / Math.max(k, 1e-6);
  for (const s of plans) {
    for (const t of s.solid) out.push({ k: 'path', pts: t, closed: true, style: { fill: '#FAF8F3', stroke: INK, width: 1 } });
    for (const t of s.hidden) out.push({ k: 'path', pts: t, closed: true, style: { stroke: INK, width: 1, dash: [5, 4] } });
    if (s.cut) out.push({ k: 'path', pts: s.cut, style: { stroke: INK, width: 2 } });
    if (s.walk.length >= 2) {
      out.push({ k: 'path', pts: s.walk, style: { stroke: INK, width: 1 } });
      out.push({ k: 'glyph', at: s.walk[0], shape: 'dot', size: 6, color: INK });
      const h = arrowHead(s.walk, px(12));
      if (h) out.push({ k: 'path', pts: h, style: { stroke: INK, width: 1.5 } });
    }
  }
  return out;
}
