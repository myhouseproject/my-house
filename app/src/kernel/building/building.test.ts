import { describe, expect, it } from 'vitest';
import type { KRoof, PlanSolution, Pt } from '../api';
import { assemble } from './index';
import { assembleBuilding } from './assemble';
import { AUTHORED, GROUND_SPEC, attic, groundFloor, twoStoreys } from './fixtures';
import { area, bbox, filledOutline, offset, rect } from './geom';
import { planFromRects } from './plan';
import { FLAT_BUILDUP, solveRoof, type SolvedRoofEx } from './roof';
import { solveSlab, storeyOutline } from './slab';
import { solveStair, type SolvedStairEx } from './stair';

/** Tiny deterministic PRNG for property tests. */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

const roof = (kind: KRoof['kind'], pitch = 40, overhang = 500, extra: Partial<KRoof> = {}): KRoof => ({ id: 'RF', kind, pitchDeg: { value: pitch, status: 'project' }, overhang: { value: overhang, status: 'project' }, ...extra });

/** Edges of roof planes in 3D: interior edges must be shared by exactly two planes, the rest lie on the eave outline. */
function closure(r: SolvedRoofEx) {
  const key = (a: number[], b: number[]) => { const s = [a.map(v => Math.round(v)).join(','), b.map(v => Math.round(v)).join(',')].sort(); return s.join('|'); };
  const edges = new Map<string, number>();
  for (const p of r.planes) p.outline3d.forEach((a, i) => { const b = p.outline3d[(i + 1) % p.outline3d.length]; const k = key(a, b); edges.set(k, (edges.get(k) ?? 0) + 1); });
  return { over: [...edges.values()].filter(n => n > 2).length, planArea: r.planes.reduce((s, p) => s + area(p.plan), 0) };
}

describe('geometry', () => {
  it('outline of overlapping rectangles is their union, CCW', () => {
    const { loops } = filledOutline([rect(0, 0, 10, 2), rect(0, 0, 2, 10), rect(8, 0, 10, 10), rect(0, 8, 10, 10)]);
    expect(loops).toHaveLength(1);
    expect(area(loops[0])).toBe(100);                              // the enclosed courtyard is filled
    expect(loops[0]).toHaveLength(4);
  });
  it('L-shaped union keeps the reflex corner', () => {
    const { loops } = filledOutline([rect(0, 0, 10, 4), rect(0, 0, 4, 10)]);
    expect(area(loops[0])).toBe(64);
    expect(loops[0]).toHaveLength(6);
  });
  it('offset grows a rectangle by d on every side', () => {
    expect(area(offset(rect(0, 0, 100, 50), 10))).toBe(120 * 70);
    expect(area(offset([[0, 0], [100, 0], [100, 40], [40, 40], [40, 100], [0, 100]], 5))).toBe(110 * 50 + 50 * 60);
  });
});

describe('slabs (E11-F02-S05)', () => {
  const g = groundFloor();
  it('follow the outer core / outer finish faces of the walls', () => {
    expect(area(storeyOutline(g, 'outer-finish').loop)).toBe(10400 * 8400);
    // core ring: render 5 + EPS 130 outside the core → core outer face 135 mm in
    expect(area(storeyOutline(g, 'outer-core').loop)).toBe((10400 - 270) * (8400 - 270));
  });
  it('area and volume net of holes; a hole outside the slab is a Problem', () => {
    const r = solveSlab({ id: 'SL', thickness: { value: 250, status: 'project' }, boundary: { follow: 'outer-finish' }, holes: [rect(1000, 1000, 2000, 3000)] }, g);
    expect(r.slab.area_m2.v).toBeCloseTo(10.4 * 8.4 - 2, 6);
    expect(r.slab.volume_m3.v).toBeCloseTo((10.4 * 8.4 - 2) * 0.25, 3);
    expect(r.problems).toEqual([]);
    const bad = solveSlab({ id: 'SL', thickness: { value: 250, status: 'project' }, boundary: { loop: rect(0, 0, 1000, 1000) }, holes: [rect(500, 500, 1500, 1500)] }, g);
    expect(bad.problems.map(p => p.code)).toContain('slab-hole-outside');
    expect(bad.slab.area_m2.v).toBeCloseTo(0.75, 6);
  });
  it('rebinds when walls move', () => {
    const moved = planFromRects({ ...GROUND_SPEC, walls: GROUND_SPEC.walls.map(w => (w.id === 'L0.E' ? { ...w, rect: [10600, 400, 11000, 8000] } : w.id.endsWith('.N') || w.id.endsWith('.S') ? { ...w, rect: [0, w.rect[1], 11000, w.rect[3]] } : w)) });
    expect(area(storeyOutline(moved, 'outer-finish').loop)).toBe(11000 * 8400);
  });
});

describe('roofs (E11-F02-S06)', () => {
  const top = attic();
  for (const kind of ['gable', 'hip', 'mono', 'flat'] as const) {
    it(`${kind}: closed surface over the footprint + overhang, slope area ≥ footprint`, () => {
      const r = solveRoof(roof(kind), top).roof;
      const fp = (10400 + 1000) * (8400 + 1000);
      const c = closure(r);
      expect(c.planArea).toBeCloseTo(fp, 0);                          // planes tile the footprint (no gaps/overlaps)
      expect(c.over).toBe(0);
      expect(r.slopeArea_m2.v * 1e6).toBeGreaterThanOrEqual(fp - 1);
      if (kind !== 'flat') expect(r.slopeArea_m2.v).toBeCloseTo(fp / 1e6 / Math.cos((40 * Math.PI) / 180), 2);
    });
  }
  it('flat roof (rebuild bug 7): a build-up above the wall plate; a parapet stops it at the inner face of the outer walls', () => {
    const r0 = solveRoof(roof('flat'), top).roof;
    expect(r0.buildup).toBe(FLAT_BUILDUP);
    expect(r0.planes[0].eq[2]).toBe(r0.base + FLAT_BUILDUP);                // never a sheet lying on the wall tops
    expect(r0.parapet).toBeUndefined();
    const r = solveRoof(roof('flat', 0, 500, { buildup: 400, parapet: 600 }), top).roof;
    expect(r.parapet!.top).toBe(r.base + 1000);
    expect(area(r.planes[0].plan)).toBeCloseTo(area(r.parapet!.inner), 0);   // no overhang behind a parapet
    expect(area(r.parapet!.inner)).toBeLessThan(area(r.wallPlate));
    expect(area(r.outline)).toBe(area(r.wallPlate));
    expect(r.ridge.v).toBe(r.base + 400);
  });
  it('flat roof: a bay narrower than two parapets gives no parapet and a problem (never a folded inset)', () => {
    const bay: Pt[] = [[0, 0], [10000, 0], [10000, 8000], [5300, 8000], [5300, 8400], [4700, 8400], [4700, 8000], [0, 8000]];
    const res = solveRoof(roof('flat', 0, 0, { buildup: 300, parapet: 600, footprint: bay }), top);
    expect(res.roof.parapet).toBeUndefined();
    expect(res.problems.map(p => p.code)).toContain('roof-parapet');
    const ok = solveRoof(roof('flat', 0, 0, { buildup: 300, parapet: 600, footprint: bay.filter((_, i) => i < 3 || i > 6) }), top);
    expect(ok.roof.parapet).toBeDefined();
  });
  it('flat roof: outer walls drawn above the finished roof are its parapet – the roof stops at their inner face', () => {
    const up = { ...top, walls: top.walls.map(w => (w.kind === 'exterior' ? { ...w, top: { ...w.top, v: w.top.v + 900 } } : w)) };
    const r = solveRoof(roof('flat', 0, 500, { buildup: 300 }), up).roof;
    expect(r.parapet).toBeUndefined();
    expect(area(r.planes[0].plan)).toBeLessThan(area(r.wallPlate));
  });
  it('gable ridge height = wall plate + half span × tan(pitch)', () => {
    const r = solveRoof(roof('gable'), top).roof;
    expect(r.base).toBe(3050 + 1200);
    expect(r.ridge.v).toBeCloseTo(4250 + 4200 * Math.tan((40 * Math.PI) / 180), 0);
    expect(r.planes).toHaveLength(2);
    expect(r.gables).toHaveLength(2);
  });
  it('hip over a rectangle: 2 trapezoids + 2 triangles, ridge length = L − W', () => {
    const r = solveRoof(roof('hip', 45, 0), top).roof;
    expect(r.planes.map(p => p.plan.length).sort()).toEqual([3, 3, 4, 4]);
    expect(r.ridge.v).toBeCloseTo(4250 + 4200, 0);
  });
  it('property: random rectangles and pitches – slope area ≥ footprint, ridge ≥ eave, planes tile the footprint', () => {
    const rand = rng(7);
    for (let k = 0; k < 60; k++) {
      const w = 3000 + Math.round(rand() * 12000), d = 3000 + Math.round(rand() * 9000), pitch = 5 + rand() * 55, o = Math.round(rand() * 800);
      const kind = (['gable', 'hip', 'mono', 'flat'] as const)[k % 4];
      const r = solveRoof(roof(kind, pitch, o, { footprint: rect(0, 0, w, d), ridgeAxis: rand() < 0.5 ? 'x' : 'y' }), top).roof;
      const fp = (w + 2 * o) * (d + 2 * o);
      expect(closure(r).planArea).toBeCloseTo(fp, -1);
      expect(r.slopeArea_m2.v).toBeGreaterThanOrEqual(fp / 1e6 - 0.001);
      expect(r.ridge.v).toBeGreaterThanOrEqual(r.eave - 0.1);
    }
  });
  it('L-shaped footprint: hip approximated (info), gable still tiles it', () => {
    const L: Pt[] = [[0, 0], [10000, 0], [10000, 4000], [4000, 4000], [4000, 9000], [0, 9000]];
    for (const kind of ['hip', 'gable'] as const) {
      const r = solveRoof(roof(kind, 35, 0, { footprint: L }), top);
      expect(closure(r.roof).planArea).toBeCloseTo(area(L), -1);
      expect(r.problems.map(p => p.code)).toContain('roof-approx');
    }
  });
  it('rejects absurd pitch as a Problem, not a throw', () => {
    expect(solveRoof(roof('gable', 89), top).problems.map(p => p.code)).toContain('roof-pitch');
  });
});

describe('stairs (E11-F02-S07)', () => {
  const [l0, l1] = [groundFloor(), attic()];
  const st = AUTHORED.stairs![0];
  it('risers from the level heights, WT-compliant fixture has no warnings', () => {
    const r = solveStair(st, l0, l1);
    expect(r.stair.risers).toBe(17);
    expect(r.stair.riser.v).toBeCloseTo(3050 / 17, 1);
    expect(r.stair.treads).toHaveLength(16);
    expect(r.stair.treads.at(-1)!.z).toBeCloseTo(3050 - 3050 / 17, 0);
    expect(r.problems.filter(p => p.severity !== 'info')).toEqual([]);
    expect(area(r.void)).toBe(900 * 4160);
  });
  it('WT §68 warnings: riser, width, 2h+s, short run', () => {
    const r = solveStair({ ...st, risers: 14, width: { value: 700, status: 'project' }, path: [[1000, 1500], [1000, 3000]] }, l0, l1);
    const msgs = r.problems.map(p => p.message.en).join('\n');
    expect(r.problems.every(p => p.severity !== 'error')).toBe(true);
    expect(msgs).toMatch(/riser .* > 190/);
    expect(msgs).toMatch(/width 700/);
    expect(msgs).toMatch(/2h \+ s/);
    expect(msgs).toMatch(/need/);
    expect(r.problems[0].message.pl).toMatch(/Schody ST1/);
  });
  it('L and U stairs: flights, landings, one outline', () => {
    const L = solveStair({ ...st, kind: 'L', path: [[1000, 1000], [1000, 3500], [3500, 3500]] }, l0, l1).stair as SolvedStairEx;
    expect(L.flights.reduce((a, b) => a + b, 0)).toBe(L.risers - 2);
    expect(L.landings).toHaveLength(1);
    expect(L.outline.length).toBe(6);
    const U = solveStair({ ...st, kind: 'U', path: [[1000, 1000], [1000, 3500], [2000, 3500], [2000, 1000]] }, l0, l1).stair as SolvedStairEx;
    expect(U.landings).toHaveLength(1);
    expect(area(U.outline)).toBeGreaterThan(0);
  });
});

describe('assemble', () => {
  it('sorts storeys by elevation (frozen entry point) and adds nothing', () => {
    const b = assemble(twoStoreys());
    expect(b.levels.map(l => l.level.id)).toEqual(['L0', 'L1']);
    expect(b.levels.every(l => l.slabs.length === 0)).toBe(true);
  });
  it('with authored elements: roof on the attic, stair on the ground floor, its void in the attic slab', () => {
    const b = assembleBuilding(twoStoreys(), AUTHORED);
    const [l0, l1] = b.levels;
    expect(l1.roofs.map(r => r.id)).toEqual(['RF1']);
    expect(l0.stairs.map(s => s.id)).toEqual(['ST1']);
    expect(l1.slabs[0].holes).toHaveLength(1);
    expect(l1.slabs[0].area_m2.v).toBeCloseTo((10.13 * 8.13) - 0.9 * 4.16, 3);
    expect(l0.slabs[0].holes).toHaveLength(0);
    expect(b.problems.filter(p => p.severity === 'error')).toEqual([]);
  });
  it('reports unknown levels, duplicates and overlaps as Problems', () => {
    const lo = groundFloor(), dup: PlanSolution = { ...groundFloor() };
    const b = assembleBuilding([lo, dup, { ...attic(), level: { ...attic().level, elevation: { v: 1000, status: 'project' } } }], { stairs: [{ ...AUTHORED.stairs![0], from: 'LX' }] });
    expect([...new Set(b.problems.map(p => p.code))].sort()).toEqual(['level-duplicate', 'level-overlap', 'unknown-level']);
  });
});

describe('robustness', () => {
  it('property: random storeys and authored elements never throw; problems instead', () => {
    const rand = rng(99);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let k = 0; k < 150; k++) {
      const w = 2000 + Math.round(rand() * 12000), d = 2000 + Math.round(rand() * 9000), t = pick([0, 100, 300]);
      const spec = { ...GROUND_SPEC, walls: t ? [
        { id: 'S', kind: 'exterior' as const, axis: 'x' as const, rect: [0, 0, w, t] as [number, number, number, number], status: 'project' as const },
        { id: 'N', kind: 'exterior' as const, axis: 'x' as const, rect: [0, d - t, w, d] as [number, number, number, number], status: 'project' as const },
        { id: 'W', kind: 'exterior' as const, axis: 'y' as const, rect: [0, t, t, d - t] as [number, number, number, number], status: 'project' as const },
      ] : [], openings: [], rooms: [] };
      const l0 = planFromRects({ ...spec, level: { ...spec.level, elevation: pick([0, NaN, -100]) } });
      const l1 = planFromRects({ ...spec, level: { ...spec.level, id: 'L1', elevation: pick([3000, 0, 1e6]) } });
      const b = assembleBuilding([l0, l1], {
        roofs: [{ id: 'R', level: pick(['L0', 'L1', 'LX']), kind: pick(['gable', 'hip', 'mono', 'flat'] as const), pitchDeg: { value: pick([-5, 0, 30, 89, NaN]), status: 'assumed' }, overhang: { value: pick([0, 500, -300]), status: 'assumed' } }],
        stairs: [{ id: 'T', from: 'L0', to: pick(['L1', 'L0', 'LX']), kind: pick(['straight', 'L', 'U'] as const), path: pick([[], [[0, 0]], [[0, 0], [0, 3000]], [[0, 0], [0, 2000], [2000, 2000]], [[0, 0], [0, 2000], [1000, 2000], [1000, 0]]]) as Pt[], width: { value: pick([0, 900]), status: 'project' }, going: { value: pick([0, 260]), status: 'project' } }],
        slabs: [{ id: 'X', level: 'L1', thickness: { value: pick([0, 200, -1]), status: 'project' }, boundary: pick([{ follow: 'outer-core' as const }, { loop: [] as Pt[] }, { loop: rect(0, 0, 10, 10) }]) }],
      });
      expect(Array.isArray(b.problems)).toBe(true);
      expect(() => JSON.stringify(b)).not.toThrow();
    }
  });
});

describe('ceiling slab over the top storey (strop nad parterem – architect review B4)', () => {
  const R = { id: 'RF1', level: 'L0', kind: 'gable' as const, pitchDeg: { value: 35, status: 'project' as const }, overhang: { value: 500, status: 'project' as const } };
  it('auto slabs add the slab above the top storey: underside at the ceiling height, level slab thickness', () => {
    const b = assembleBuilding([groundFloor()], {});
    const slabs = b.levels[0].slabs as (import('./slab').SolvedSlabEx)[];
    expect(slabs.map(s => s.id)).toEqual(['SL-L0', 'SL-L0-top']);
    const top = slabs[1];
    expect(top.over).toBe(true);
    expect(top.top.v).toBe(2600 + 250);
    expect(top.thickness.v).toBe(250);
    expect(top.area_m2.v).toBeCloseTo(slabs[0].area_m2.v, 3);           // same outer-core outline as the floor slab
    // it rises 50 mm above the wall tops (2800): the façade rim closes it on the outer finish outline
    expect(top.rimFrom).toBe(2800);
    expect(area(top.rim!)).toBeCloseTo(10400 * 8400, -2);
  });
  it('the roof sits on the ceiling slab when that rises above the wall tops; otherwise on the walls', () => {
    const b = assembleBuilding([groundFloor()], { roofs: [R] });
    expect((b.levels[0].roofs[0] as SolvedRoofEx).base).toBe(2850);
    const low = assembleBuilding([planFromRects({ ...GROUND_SPEC, level: { ...GROUND_SPEC.level, wallTop: 3000 } })], { roofs: [R] });
    expect((low.levels[0].roofs[0] as SolvedRoofEx).base).toBe(3000);
    expect((low.levels[0].slabs[1] as import('./slab').SolvedSlabEx).rim).toBeUndefined();
  });
  it('no ceiling slab under an attic roof (ceiling above the knee walls), with autoSlabs off, or when one is authored', () => {
    const two = assembleBuilding(twoStoreys(), AUTHORED);
    expect(two.levels.flatMap(l => l.slabs.map(s => s.id))).toEqual(['SL-L0', 'SL-L1']);
    expect(assembleBuilding([groundFloor()], { autoSlabs: false }).levels[0].slabs).toEqual([]);
    const own = assembleBuilding([groundFloor()], { slabs: [{ id: 'SL9', level: 'L0', over: true, thickness: { value: 220, status: 'project' }, boundary: { follow: 'outer-core' } }] });
    expect(own.levels[0].slabs.map(s => [s.id, s.top.v])).toEqual([['SL9', 2600 + 220], ['SL-L0', 0]]);   // the floor slab is still automatic
  });
});

describe('flat roof parapet on a stepped outline (round 8)', () => {
  it('a short step in the outer walls keeps the parapet: its inner edge is the inner face of the outer walls', () => {
    const top = attic();
    const ext = top.walls.find(w => w.kind === 'exterior')!;
    const [x0, y0] = bbox(storeyOutline(top, 'outer-finish').loop);
    // a 300 mm deep, 600 mm wide bump in front of the outer wall – narrower than two walls: the plain inset folds
    const bumped = { ...top, walls: [...top.walls, { ...ext, id: 'L1.BUMP', outline: rect(x0 + 3000, y0 - 300, x0 + 3600, y0) }] };
    const W = storeyOutline(bumped, 'outer-finish').loop;
    const I = offset(W, -400), Wc = offset(W, 0);                          // the case the fallback is for: the inset folds
    expect(I.length !== Wc.length || I.some((a, i) => { const b = I[(i + 1) % I.length], c = Wc[i], d = Wc[(i + 1) % Wc.length]; return (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) <= 0; })).toBe(true);
    const res = solveRoof(roof('flat', 0, 0, { buildup: 300, parapet: 600 }), bumped);
    expect(res.problems.map(p => p.code)).not.toContain('roof-parapet');
    expect(res.roof.parapet).toBeDefined();
    const plain = solveRoof(roof('flat', 0, 0, { buildup: 300, parapet: 600 }), top).roof;
    expect(Math.abs(area(res.roof.parapet!.inner) / area(plain.parapet!.inner) - 1)).toBeLessThan(0.005);
  });
});

describe('flat roof parapet fallback refuses a ring that is not the outer walls (round 8 review)', () => {
  const top = attic(), ext = top.walls.find(w => w.kind === 'exterior')!;
  const [x0, y0] = bbox(storeyOutline(top, 'outer-finish').loop);
  const bump = (t: PlanSolution): PlanSolution => ({ ...t, walls: [...t.walls, { ...ext, id: 'L1.BUMP', outline: rect(x0 + 3000, y0 - 300, x0 + 3600, y0) }] });
  const codes = (t: PlanSolution) => solveRoof(roof('flat', 0, 0, { buildup: 300, parapet: 600 }), t).problems.map(p => p.code);
  it('a room drawn past the outer walls', () => {
    const t = bump(top);
    expect(codes({ ...t, rooms: [...t.rooms, { ...t.rooms[0], id: 'RX', polygon: rect(x0 - 600, y0 + 400, x0 + 2000, y0 + 3000) }] })).toContain('roof-parapet');
  });
  it('a room missing (a large gap)', () => {
    const t = bump(top);
    expect(codes({ ...t, rooms: t.rooms.slice(1) })).toContain('roof-parapet');
  });
});

