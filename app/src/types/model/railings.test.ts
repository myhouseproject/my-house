// E11-F02-S01: railings – a stair's own railing on its open sides (or as set), drawn railings on a level, both in 3D;
// a drawn railing below 1.10 m is a remark; commands keep ids unique and remove cleanly.
import { describe, expect, it } from 'vitest';
import { AUTHORED, attic, groundFloor } from '../../kernel/building/fixtures';
import { solveStair, type SolvedStairEx } from '../../kernel/building/stair';
import type { ApplyContext, Parts } from '../../sdk';
import { putRailing, putStair, removeElement } from './commands';
import { MODEL, emptyModel, type ModelPart, type ModelRailing } from './model';
import { RAIL_MM, STAIR_RAIL_MM, drawnRailRun, runLength, stairRailRuns } from './railings';
import { buildScene } from './scene3d';

const [l0, l1] = [groundFloor(), attic()];
const st = AUTHORED.stairs![0];
const stair = solveStair(st, l0, l1).stair as SolvedStairEx;
const rail: ModelRailing = { id: 'RL1', level: l1.level.id, path: [[1000, 1000], [4000, 1000], [4000, 2500]], height_mm: 1100, infill: 'bars' };

describe('railings: stairs', () => {
  it('a free-standing flight gets a railing on both sides, 0.90 m above the nosing line, rising with the stair', () => {
    const runs = stairRailRuns(stair, undefined, []);
    expect(runs.map(r => r.id)).toEqual(['rail-L1', 'rail-R1']);
    const [a, b] = runs[0].points;
    expect(runs[0].height).toBe(STAIR_RAIL_MM);
    expect(a.z).toBeCloseTo(stair.treads[0].z, 1);
    expect(b.z - a.z).toBeCloseTo(stair.treads.at(-1)!.z - stair.treads[0].z + stair.riser.v, 0);
    expect(b.z).toBeCloseTo(stair.treads.at(-1)!.z + stair.riser.v, 1);
    expect(runLength(runs[0])).toBeGreaterThan(3500);
  });
  it('a side along a wall needs none; the setting can force sides or switch it off', () => {
    const [left] = stairRailRuns(stair, 'left', []);
    // a wall slab right along the left side
    const pts = left.points.map(q => q.p), dx = pts[1][0] - pts[0][0], dy = pts[1][1] - pts[0][1], l = Math.hypot(dx, dy), n = [dy / l, -dx / l];
    const o = (k: number) => pts.map(p => [p[0] + n[0] * k, p[1] + n[1] * k]);
    const wall = { outline: [...o(0), ...o(400).reverse()] };
    expect(stairRailRuns(stair, undefined, [wall]).map(r => r.id)).toEqual(['rail-R1']);
    // a 100 mm partition flush with the side counts too
    expect(stairRailRuns(stair, undefined, [{ outline: [...o(0), ...o(100).reverse()] }]).map(r => r.id)).toEqual(['rail-R1']);
    expect(stairRailRuns(stair, 'both', [wall]).map(r => r.id)).toEqual(['rail-L1', 'rail-R1']);
    expect(stairRailRuns(stair, 'right', []).map(r => r.id)).toEqual(['rail-R1']);
    expect(stairRailRuns(stair, 'none', [])).toEqual([]);
  });
});

describe('railings: scene and remarks', () => {
  const building = { levels: [{ ...l0, stairs: [stair] }, { ...l1 }], problems: [] } as never;
  const urn = (_l: string, e: string) => `w/m#${e}`;
  it('the stair carries its railing (posts, handrail, bars), picked as the stair', () => {
    const scene = buildScene({ building, urn, cut: null });
    const r = scene.nodes.filter(n => n.id.includes(':rail-'));
    expect(r.length).toBeGreaterThan(30);
    expect(new Set(r.map(n => n.element))).toEqual(new Set([`w/m#${st.id}`]));
    expect(r.some(n => n.id.includes(':post')) && r.some(n => n.id.includes(':bar')) && r.some(n => n.transform)).toBe(true);
  });
  it('a drawn railing: posts at the corners and at most 1.5 m apart, glass or panel infill as one pane per segment', () => {
    const run = drawnRailRun(rail, 2950);
    expect(run.points.every(p => p.z === 2950)).toBe(true);
    const scene = buildScene({ building, urn, cut: null, railings: [{ ...rail, infill: 'glass' }] });
    const own = scene.nodes.filter(n => n.element === 'w/m#RL1');
    expect(own.filter(n => n.id.includes(':post'))).toHaveLength(4);    // start, 1.5 m, the corner, the end
    expect(own.filter(n => n.material === 'glass')).toHaveLength(2);
    const off = buildScene({ building, urn, cut: null, stairs: [{ id: st.id, railing: 'none' } as never] });
    expect(off.nodes.some(n => n.id.includes(':rail-'))).toBe(false);
  });
});

describe('railings: commands', () => {
  const ctx = { at: '2026-12-09T00:00:00Z', author: 't' } as unknown as ApplyContext;
  const run = <P,>(c: { apply: (ctx: ApplyContext, parts: Readonly<Parts>, p: P) => { parts: Parts } }, parts: Parts, p: P) => c.apply(ctx, parts, p).parts;
  const start: Parts = { [MODEL]: emptyModel() } as unknown as Parts;
  it('puts, rounds and removes a railing; ids stay unique', () => {
    let p = run(putRailing, start, { ...rail, path: [[1000.4, 1000], [4000, 1000.6]] as [number, number][] });
    expect((p[MODEL] as ModelPart).railings).toEqual([{ ...rail, path: [[1000, 1000], [4000, 1001]] }]);
    p = run(putStair, p, { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[0, 0], [0, 3000]], width_mm: 900, going_mm: 260, railing: 'left' });
    expect((p[MODEL] as ModelPart).stairs[0].railing).toBe('left');
    expect(() => run(putRailing, p, { ...rail, id: 'ST1' })).toThrow(/already used/);
    p = run(removeElement, p, { kind: 'railing', id: 'RL1' });
    expect((p[MODEL] as ModelPart).railings).toEqual([]);
  });
  it('auto is the default and is not stored', () => {
    const p = run(putStair, start, { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[0, 0], [0, 3000]], width_mm: 900, going_mm: 260, railing: 'auto' });
    expect((p[MODEL] as ModelPart).stairs[0]).not.toHaveProperty('railing');
    expect(RAIL_MM).toBe(1100);
  });
});
