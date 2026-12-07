// One door definition for every view (acceptance-5 C): the opening's `swing` ('L' = hinge at the start of the gap,
// 'R' = at its end, 'none' = no hinged leaf) and `side` (+1 / −1 = the face of the host wall the leaf opens to;
// +1 is +y for a horizontal wall, +x for a vertical one, else (−dy, dx)). The floor plan editor, the printed plan and
// the opening tool draw the symbol from here; the interiors kit (kernel/interiors/kit.ts) reads the same two fields
// from the published solution, so the bathroom editor shows the leaf on the same side.
//
// Symbols follow Polish drawing practice (PN-EN ISO 7519 / PN-B-01025 usage on house plans):
//   hinged   – the leaf as a solid line perpendicular to the wall at the hinge, open 90°, and a thin quarter arc
//              from the leaf tip to the closing jamb;
//   sliding  – the leaf drawn parallel to the wall on its face, with a short arrow in the sliding direction;
//   overhead – garage (sectional / up-and-over) door: the closed panel across the opening and, dashed, the open
//              panel and its rails inside the garage.
// Which symbol a door without a hinged leaf gets is decided by kernel/doors.ts doorOperation (garage room on one
// side and the vehicle door width → garage; else sliding); callers pass it in.

export type DP = [number, number];
export type { DoorOperation } from '../../kernel/doors';
import type { DoorOperation } from '../../kernel/doors';

export interface DoorStroke { pts: DP[]; pen: 'leaf' | 'arc' | 'hidden' }

const add = (a: DP, b: DP): DP => [a[0] + b[0], a[1] + b[1]];
const mul = (a: DP, k: number): DP => [a[0] * k, a[1] * k];

/** Strokes of a door symbol in world mm. `s` / `e` = the gap ends on the wall axis (s at the smaller `along`),
 *  `dir` = unit vector s → e, `n` = the wall's +1 side normal, `faceOff(side)` = signed offset of that face from the
 *  axis, `height` = opening height (rail length of a garage door). */
export function doorStrokes(g: { s: DP; e: DP; dir: DP; n: DP; faceOff(side: -1 | 1): number; height?: number },
  o: { swing?: 'L' | 'R' | 'none'; side?: -1 | 1 }, op: DoorOperation = o.swing === 'none' ? 'sliding' : 'hinged'): DoorStroke[] {
  const side = o.side ?? 1, nn = mul(g.n, side);
  const width = Math.hypot(g.e[0] - g.s[0], g.e[1] - g.s[1]);
  const onFace = (p: DP, sd: -1 | 1, extra = 0): DP => add(p, mul(g.n, g.faceOff(sd) + sd * extra));
  if (op === 'hinged') {
    const atEnd = o.swing === 'R', hinge = onFace(atEnd ? g.e : g.s, side), along = atEnd ? mul(g.dir, -1) : g.dir;
    const arc: DP[] = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; arc.push(add(hinge, add(mul(nn, width * Math.cos(a)), mul(along, width * Math.sin(a))))); }
    return [{ pts: [hinge, add(hinge, mul(nn, width))], pen: 'leaf' }, { pts: arc, pen: 'arc' }];
  }
  if (op === 'sliding') {
    const gap = 30, a = onFace(g.s, side, gap), b = onFace(g.e, side, gap);
    // arrow on the room side of the leaf, pointing in the sliding direction (towards the gap end e)
    const k = Math.min(90, width / 8), base = add(onFace(g.s, side, gap), mul(nn, 2 * k));
    const tail = add(base, mul(g.dir, width * 0.25)), tip = add(base, mul(g.dir, width * 0.75));
    return [
      { pts: [a, b], pen: 'leaf' },
      { pts: [tail, tip], pen: 'arc' },
      { pts: [add(add(tip, mul(g.dir, -k)), mul(nn, k * 0.6)), tip, add(add(tip, mul(g.dir, -k)), mul(nn, -k * 0.6))], pen: 'arc' },
    ];
  }
  // overhead: closed panel on the garage face, open panel + rails dashed inside
  const depth = Math.max(600, Math.min(g.height ?? 2100, 3000));
  const a = onFace(g.s, side), b = onFace(g.e, side), a2 = add(a, mul(nn, depth)), b2 = add(b, mul(nn, depth));
  return [{ pts: [a, b], pen: 'leaf' }, { pts: [a, a2, b2, b], pen: 'hidden' }];
}
