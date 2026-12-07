import { kernelSide } from './walldraw';
import { describe, expect, it } from 'vitest';
import { lineAt, mergeCollinear, mmSegments, wallFromPair } from './trace';
import { underlayPages, underlayVectors } from './overlays';
import { TraceTool } from './tools/trace';
import type { PlanToolCtx } from './tools/context';
import type { Emitted } from '../../../sdk/ui';
import { SnapEngine } from '../../../sdk/ui';

// synthetic underlay: a 240 mm wall drawn as two faces, each split into 3 strokes with tiny gaps/jitter
const strokes = [
  { a: [0, 0], b: [1200, 0.4] }, { a: [1205, 0.2], b: [2500, 0] }, { a: [2500, 0], b: [4000, 0.3] },
  { a: [0, 240], b: [1900, 240] }, { a: [1910, 240.5], b: [4000, 240] },
  { a: [5000, 0], b: [5000, 3000] }, { a: [5000.5, 3008], b: [5000, 6000] },     // vertical with a gap
  { a: [9000, 9000], b: [9000.2, 9000.1] },                                     // degenerate, dropped
];

describe('underlay trace (R2)', () => {
  it('reads {a,b} mm segments and merges collinear strokes into maximal lines', () => {
    const segs = mmSegments(strokes);
    expect(segs).toHaveLength(7);
    const lines = mergeCollinear(segs);
    expect(lines).toHaveLength(3);
    const long = lines.map(l => Math.round(Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]))).sort((a, b) => a - b);
    expect(long).toEqual([4000, 4000, 6000]);
  });

  it('underlay pages carry mm segments through to the trace/snap vectors', () => {
    const pages = underlayPages({ underlay: [{ connectorId: 'u', payload: { pages: [{ blob: 'blobs/x.png', transform: [1, 0, 0, 0, 1, 0, 0, 0, 1], width_px: 10, height_px: 10, vectors: strokes }] } }] });
    expect(pages[0].segments).toHaveLength(7);
    expect(underlayVectors(pages)).toHaveLength(7);
  });

  it('finds the other face at wall thickness and the axis between them', () => {
    const lines = mergeCollinear(mmSegments(strokes));
    const face = lineAt(lines, [2000, 10], 20)!;
    expect(face).toBeTruthy();
    const w = wallFromPair(lines, face)!;
    expect(w.thickness).toBe(240);
    expect(Math.round(w.axis.a[1])).toBe(120);
    expect(lineAt(lines, [2000, 500], 20)).toBeNull();
  });

  it('the Trace tool emits one addWall on the axis (pair) or on the face with the location line', () => {
    const lines = mergeCollinear(mmSegments(strokes));
    const emitted: Emitted[] = [];
    const ctx = {
      sol: () => ({ walls: [], openings: [], rooms: [], frozen: [] }), selection: () => [], select: () => {}, emit: (c: Emitted) => { emitted.push(c); },
      pick: () => [], pickBox: () => [], tol: () => 20, preview: () => {}, notify: () => {}, locale: () => 'pl' as const,
      options: () => ({ wallType: { id: 'P12', name: { pl: 'x', en: 'x' }, kind: 'partition' as const, thickness: 120, layers: [], priority: 1 }, location: 'finish:-1' as const, opening: {} as never, roomName: '' }),
    } as unknown as PlanToolCtx;
    const tool = new TraceTool(ctx, () => lines);
    tool.up({ world: [2000, 5], at: [2000, 5], snap: null });
    expect(emitted[0].type).toBe('floorplan.addWall');
    expect((emitted[0].payload as { reference: string }).reference).toBe('axis');
    tool.pair = false;
    tool.up({ world: [5000, 1000], at: [5000, 1000], snap: null });
    // left of the traced direction as seen on screen (B4: left/right follow the drawing direction, not the coordinate)
    const p1 = emitted[1].payload as { reference: string; a: [number, number]; b: [number, number] };
    expect(p1.reference).toBe(`finish:${kernelSide(p1.a, p1.b, -1)}`);
    expect(tool.submit()).toBeNull();                // Enter commits the highlighted line again
    tool.cancel();
    expect(tool.submit()).toMatch(/linię podkładu/);
  });
});

describe('underlay snapping (acceptance-5 minor 12, review)', () => {
  it('both ends of every underlay line are endpoints tagged "underlay"; the segments are offered for intersections', async () => {
    const { underlaySnapSources } = await import('./snapsource');
    const src = underlaySnapSources([[[0, 0], [10000, 0]], [[5000, -500], [5000, 500]]]);
    const ends = src.points.filter(p => p.ref === 'underlay').map(p => p.p);
    expect(ends).toContainEqual([10000, 0]);
    expect(ends).toContainEqual([0, 0]);
    expect(src.segments.filter(s => s.kind === 'underlay')).toHaveLength(2);
  });
  it('the "underlay" toggle off → no underlay point, intersection or line snap', async () => {
    const { underlaySnapSources } = await import('./snapsource');
    const layer = new SnapEngine(underlaySnapSources([[[0, 0], [10000, 0]], [[5000, -500], [5000, 500]]]));
    const eng = new SnapEngine({ points: [], segments: [] }, 1000, [layer]);
    expect(eng.infer([9990, 5], { tol: 50 })?.pt).toEqual([10000, 0]);
    expect(eng.infer([5010, 8], { tol: 50 })?.pt).toEqual([5000, 0]);
    const off = { tol: 50, enabled: { underlay: false } as Record<string, boolean> };
    for (const c of [[9990, 5], [5010, 8], [2000, 10]] as [number, number][]) {
      const s = eng.infer(c, off as never);
      expect(s === null || !['endpoint', 'intersection', 'underlay'].includes(s.kind)).toBe(true);
    }
  });
  it('20,000 underlay segments: a pointer-move snap takes < 4 ms (median)', async () => {
    const { underlaySnapSources } = await import('./snapsource');
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const lines: [number, number][][] = [];
    for (let i = 0; i < 20000; i++) {   // a dense synthetic drawing: 60 × 40 m, short strokes and long diagonals
      const a: [number, number] = [rnd() * 60000, rnd() * 40000], L = i % 50 === 0 ? 20000 : 300 + rnd() * 3000, t = rnd() * Math.PI * 2;
      lines.push([a, [a[0] + Math.cos(t) * L, a[1] + Math.sin(t) * L]]);
    }
    const layer = new SnapEngine(underlaySnapSources(lines));
    const eng = new SnapEngine({ points: [], segments: [] }, 1000, [layer]);
    const times: number[] = [];
    for (let k = 0; k < 200; k++) { const c: [number, number] = [rnd() * 60000, rnd() * 40000]; const t0 = performance.now(); eng.infer(c, { tol: 150, from: [c[0] - 2000, c[1] - 1000] }); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    expect(times[100]).toBeLessThan(process.env.CI ? 8 : 4);
  });
});
