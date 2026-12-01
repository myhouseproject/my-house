// View cube geometry: 6 faces × 3×3 cells = 26 distinct view directions (faces, edges, corners). Each cell is a quad
// on the unit cube; the SVG overlay projects visible cells with the camera rotation and sends the cell direction.
import { cellDirection, dot, norm, type Pose } from './camera';
import type { V3 } from './geometry';

export interface CubeCell { face: number; cell: V3; corners: V3[]; kind: 'face' | 'edge' | 'corner' }
export interface ProjectedCell extends CubeCell { points: [number, number][]; depth: number; dir: V3 }

const B = 0.62;                                  // inner square half-size (edge bands are 1 − B wide)
const FACES: { n: V3; u: V3; v: V3 }[] = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
export const FACE_LABELS: { pl: string; en: string }[] = [
  { pl: 'PRAWO', en: 'RIGHT' }, { pl: 'LEWO', en: 'LEFT' }, { pl: 'GÓRA', en: 'TOP' }, { pl: 'DÓŁ', en: 'BOTTOM' }, { pl: 'PRZÓD', en: 'FRONT' }, { pl: 'TYŁ', en: 'BACK' },
];

const ranges: Record<number, [number, number]> = { [-1]: [-1, -B], 0: [-B, B], 1: [B, 1] };

export const CUBE_CELLS: CubeCell[] = FACES.flatMap((f, face) => {
  const out: CubeCell[] = [];
  for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
    const [u0, u1] = ranges[i], [v0, v1] = ranges[j];
    const p = (a: number, b: number): V3 => [f.n[0] + f.u[0] * a + f.v[0] * b, f.n[1] + f.u[1] * a + f.v[1] * b, f.n[2] + f.u[2] * a + f.v[2] * b];
    const cell: V3 = [f.n[0] + f.u[0] * i + f.v[0] * j, f.n[1] + f.u[1] * i + f.v[1] * j, f.n[2] + f.u[2] * i + f.v[2] * j];
    const zeros = (i === 0 ? 1 : 0) + (j === 0 ? 1 : 0);
    out.push({ face, cell, corners: [p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1)], kind: zeros === 2 ? 'face' : zeros === 1 ? 'edge' : 'corner' });
  }
  return out;
});

/** Camera basis from a view direction (same convention as three's lookAt with world up +Y). */
export function basis(dir: V3): { right: V3; up: V3; fwd: V3 } {
  const d = norm(dir), c: V3 = [d[2], 0, -d[0]], l = Math.hypot(c[0], c[2]);
  const right: V3 = l < 1e-6 ? [1, 0, 0] : [c[0] / l, 0, c[2] / l];
  const up: V3 = [d[1] * right[2] - d[2] * right[1], d[2] * right[0] - d[0] * right[2], d[0] * right[1] - d[1] * right[0]];
  return { right, up, fwd: d };
}

/** Visible cells projected to a square of `size` px (orthographic), back to front. */
export function projectCube(pose: Pick<Pose, 'dir'>, size: number): ProjectedCell[] {
  const { right, up, fwd } = basis(pose.dir), s = size * 0.3, c = size / 2;
  const out: ProjectedCell[] = [];
  for (const cell of CUBE_CELLS) {
    const n = FACES[cell.face].n;
    if (dot(n, fwd) <= 1e-3) continue;                        // facing away
    const points = cell.corners.map((q): [number, number] => [c + dot(q, right) * s, c - dot(q, up) * s]);
    const mid = cell.corners.reduce((a, q) => a + dot(q, fwd), 0) / 4;
    out.push({ ...cell, points, depth: mid, dir: cellDirection(cell.cell) });
  }
  return out.sort((a, b) => a.depth - b.depth);
}

/** Face label position and visibility. */
export function faceLabels(pose: Pick<Pose, 'dir'>, size: number) {
  const { right, up, fwd } = basis(pose.dir), s = size * 0.3, c = size / 2;
  return FACES.map((f, i) => ({ i, x: c + dot(f.n, right) * s, y: c - dot(f.n, up) * s, facing: dot(f.n, fwd), label: FACE_LABELS[i] })).filter(f => f.facing > 0.25);
}
