// Random orthogonal plan generator for property and performance tests (seeded, deterministic).
import type { KWall, PlanModel, PValue, RoomTag } from '../api';

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const P = (value: number): PValue => ({ value, status: 'project' });

/** Rectangle W×H (axes), exterior 300 mm, `cols` vertical partitions and per column a few horizontal ones. */
export function gridPlan(seed: number, cols = 3, rowsMax = 3): { model: PlanModel; cells: { x0: number; x1: number; y0: number; y1: number; id: string }[] } {
  const r = rng(seed);
  const q = (v: number) => Math.round(v * 10) / 10;
  const W = q(6000 + r() * 8000), H = q(5000 + r() * 6000), T = 300, t = 120;
  const walls: KWall[] = [];
  const wall = (id: string, kind: KWall['kind'], type: string, axis: 'x' | 'y', line: number, start: KWall['start'], end: KWall['end']): KWall =>
    ({ id, group: id, kind, type, axis, line: P(line), reference: 'axis', start, end, base: P(0), top: P(2700) });
  const att = (wall: string, side: -1 | 1): KWall['start'] => ({ attach: { wall, side, face: 'core' } });
  walls.push(wall('N', 'exterior', 'EXT', 'x', 0, { at: P(-T / 2) }, { at: P(W + T / 2) }));
  walls.push(wall('S', 'exterior', 'EXT', 'x', H, { at: P(-T / 2) }, { at: P(W + T / 2) }));
  walls.push(wall('W', 'exterior', 'EXT', 'y', 0, att('N', 1), att('S', -1)));
  walls.push(wall('E', 'exterior', 'EXT', 'y', W, att('N', 1), att('S', -1)));
  const xs = [0];
  for (let i = 1; i <= cols; i++) xs.push(q((W * i) / (cols + 1) + (r() - 0.5) * (W / (cols + 1)) * 0.5));
  xs.push(W);
  const vid = (i: number) => (i === 0 ? 'W' : i === xs.length - 1 ? 'E' : `V${i}`);
  for (let i = 1; i < xs.length - 1; i++) walls.push(wall(vid(i), 'partition', 'PART', 'y', xs[i], att('N', 1), att('S', -1)));
  const cells: { x0: number; x1: number; y0: number; y1: number; id: string }[] = [];
  const rooms: RoomTag[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const rows = 1 + Math.floor(r() * rowsMax);
    const ys = [0];
    for (let k = 1; k < rows; k++) ys.push(q((H * k) / rows + (r() - 0.5) * (H / rows) * 0.4));
    ys.push(H);
    const left = vid(i), right = vid(i + 1);
    const hid = (k: number) => (k === 0 ? 'N' : k === ys.length - 1 ? 'S' : `H${i}_${k}`);
    for (let k = 1; k < ys.length - 1; k++) walls.push(wall(hid(k), 'partition', 'PART', 'x', ys[k], att(left, 1), att(right, -1)));
    for (let k = 0; k + 1 < ys.length; k++) {
      const half = (id: string) => (id === 'N' || id === 'S' || id === 'W' || id === 'E' ? T / 2 : t / 2);
      const c = { x0: xs[i] + half(left), x1: xs[i + 1] - half(right), y0: ys[k] + half(hid(k)), y1: ys[k + 1] - half(hid(k + 1)), id: `R${i}_${k}` };
      cells.push(c);
      rooms.push({ id: c.id, number: rooms.length + 1, name: c.id, seed: [q((c.x0 + c.x1) / 2), q((c.y0 + c.y1) / 2)] });
    }
  }
  const core = (id: string, th: number, priority: number) => ({ id, name: id, priority, layers: [{ name: 'core', material: 'm', thickness: P(th), fn: 'core' as const }] });
  return {
    model: {
      level: { id: 'L0', name: 'L0', elevation: P(0), ceiling: P(2600), wallTop: P(2700), slab: P(250) },
      types: [core('EXT', T, 30), core('PART', t, 10)], nodes: [], walls, openings: [], rooms, separators: [], dimensions: [], slabs: [], roofs: [], stairs: [], frozen: [],
    },
    cells,
  };
}
