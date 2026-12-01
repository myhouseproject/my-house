// Closed-loop detection for the Room tool (E15-F03-S01): rasterise wall footprints (openings do not cut them)
// on a fine grid and flood-fill from the click. Closed = the fill does not reach the border. The grid is cached
// per solution; a flood is O(cells). The kernel computes the exact room polygon after addRoom.
import type { PlanSolution } from '../../../kernel/api';
import type { Pt } from '../../../sdk/ui';
import { pointInPolygon, bboxOf } from '../../../sdk/ui';
import { planBounds } from './plan';

interface Grid { x0: number; y0: number; c: number; w: number; h: number; blocked: Uint8Array }
const cache = new WeakMap<PlanSolution, Grid | null>();

function grid(sol: PlanSolution): Grid | null {
  if (cache.has(sol)) return cache.get(sol)!;
  const b = planBounds(sol);
  if (!b) { cache.set(sol, null); return null; }
  const minT = Math.min(...sol.walls.map(w => w.thickness.v), 200);
  let c = Math.max(10, Math.min(50, minT / 2.5));
  const span = Math.max(b[2] - b[0], b[3] - b[1]);
  if (span / c > 1200) c = span / 1200;
  const x0 = b[0] - 2 * c, y0 = b[1] - 2 * c, w = Math.ceil((b[2] - b[0]) / c) + 5, h = Math.ceil((b[3] - b[1]) / c) + 5;
  const blocked = new Uint8Array(w * h);
  const shapes = [...sol.walls.map(x => x.outline), ...sol.frozen.map(f => f.footprint)];
  for (const poly of shapes) {
    const bb = bboxOf(poly);
    const i0 = Math.max(0, Math.floor((bb[0] - x0) / c) - 1), i1 = Math.min(w - 1, Math.ceil((bb[2] - x0) / c) + 1);
    const j0 = Math.max(0, Math.floor((bb[1] - y0) / c) - 1), j1 = Math.min(h - 1, Math.ceil((bb[3] - y0) / c) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (blocked[j * w + i]) continue;
      // a cell is blocked when its centre or any corner lies in the wall (thin walls never leak)
      const cx = x0 + (i + 0.5) * c, cy = y0 + (j + 0.5) * c;
      const probe: Pt[] = [[cx, cy], [cx - c / 2, cy - c / 2], [cx + c / 2, cy - c / 2], [cx + c / 2, cy + c / 2], [cx - c / 2, cy + c / 2]];
      if (probe.some(p => pointInPolygon(p, poly))) blocked[j * w + i] = 1;
    }
  }
  const g = { x0, y0, c, w, h, blocked };
  cache.set(sol, g);
  return g;
}

export interface Region { closed: boolean; area_m2: number; runs: [number, number, number][]; cell: number; y0: number; x0: number }

/** Flood region around `seed`; runs = [row, i0, i1] for preview. */
export function regionAt(sol: PlanSolution, seed: Pt): Region | null {
  const g = grid(sol);
  if (!g) return null;
  const si = Math.floor((seed[0] - g.x0) / g.c), sj = Math.floor((seed[1] - g.y0) / g.c);
  if (si < 0 || sj < 0 || si >= g.w || sj >= g.h) return { closed: false, area_m2: 0, runs: [], cell: g.c, x0: g.x0, y0: g.y0 };
  if (g.blocked[sj * g.w + si]) return null;
  const seen = new Uint8Array(g.w * g.h), stack = [sj * g.w + si];
  seen[stack[0]] = 1;
  let count = 0, closed = true;
  while (stack.length) {
    const k = stack.pop()!, i = k % g.w, j = (k - i) / g.w;
    count++;
    if (i === 0 || j === 0 || i === g.w - 1 || j === g.h - 1) { closed = false; break; }
    for (const n of [k - 1, k + 1, k - g.w, k + g.w]) if (!seen[n] && !g.blocked[n]) { seen[n] = 1; stack.push(n); }
  }
  const runs: [number, number, number][] = [];
  if (closed) for (let j = 0; j < g.h; j++) {
    let start = -1;
    for (let i = 0; i <= g.w; i++) {
      const on = i < g.w && seen[j * g.w + i];
      if (on && start < 0) start = i;
      if (!on && start >= 0) { runs.push([j, start, i - 1]); start = -1; }
    }
  }
  return { closed, area_m2: closed ? (count * g.c * g.c) / 1e6 : 0, runs, cell: g.c, x0: g.x0, y0: g.y0 };
}
