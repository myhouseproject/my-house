import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent } from './test-utils';
import { contracts } from '../../contracts';
import type { GeometryLevel } from './model';
import floorplan from './index';
import { demoComponent, legacyParts, legacyRefs } from './fixtures';
import { planParts, solveParts } from './plan-model';
import { loadParts } from '../../sdk';
import type { PlanSolution } from '../../kernel';

const base = (): LoadedComponent => { const c = demoComponent(floorplan, 'p', legacyParts(), legacyRefs(floorplan)); return { ...c, parts: loadParts(floorplan, c).parts }; };
const run = (c: LoadedComponent, type: string, payload: unknown, claim?: { status: 'measured' | 'assumed' | 'project'; intent?: 'correction' | 'change' | 'unlock'; expression?: string }): LoadedComponent =>
  ({ ...c, parts: applyCommand(floorplan, c, type, payload as never, claim ? { claim } : {}) });
const sol = (c: LoadedComponent): PlanSolution => solveParts(c.parts, c.component.settings).solution;
const roomArea = (c: LoadedComponent, id: string) => sol(c).rooms.find(r => r.id === id)!.area_m2.v;

describe('floor plan commands (full catalogue)', () => {
  it('setStage tags walls, wall layers and openings; null goes back to the default; the solution carries it', () => {
    let c = run(base(), 'floorplan.setStage', { ids: ['P1', 'O1'], stage: 'developer' });
    c = run(c, 'floorplan.setStage', { ids: ['N', 'O1'], layer: 'insulation:1', stage: 'raw-closed' });
    const pp = planParts(c.parts);
    expect(pp.walls.walls.find(w => w.id === 'P1')!.stage).toBe('developer');
    expect(pp.walls.walls.find(w => w.id === 'N')!.layerStages).toEqual({ 'insulation:1': 'raw-closed' });
    expect(pp.openings.openings.find(o => o.id === 'O1')).toMatchObject({ stage: 'developer' });
    expect(pp.openings.openings.find(o => o.id === 'O1')).not.toHaveProperty('layerStages');
    expect(sol(c).walls.find(w => w.id === 'P1')!.stage).toBe('developer');
    expect(sol(c).openings.find(o => o.id === 'O1')!.stage).toBe('developer');
    c = run(c, 'floorplan.setStage', { ids: ['P1'], stage: null });
    c = run(c, 'floorplan.setStage', { ids: ['N'], layer: 'insulation:1', stage: null });
    expect(planParts(c.parts).walls.walls.find(w => w.id === 'P1')).not.toHaveProperty('stage');
    expect(planParts(c.parts).walls.walls.find(w => w.id === 'N')).not.toHaveProperty('layerStages');
  });
  it('addWall (axis, snapped) splits a room; addRoom fills the new face', () => {
    let c = run(base(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [5060, 3000], b: [8850, 3000], snapA: { wall: 'P1', side: 1, face: 'core' }, snapB: { wall: 'E', side: -1, face: 'core' } });
    const w = planParts(c.parts).walls.walls.at(-1)!;
    expect(w).toMatchObject({ id: 'P2', axis: 'x', type: 'DZ-12', start: { attach: { wall: 'P1' } } });
    expect(planParts(c.parts).walls.types.some(t => t.id === 'DZ-12')).toBe(true);     // copied from the library
    // the split part gets a room in the same command (next free number, "Room"); R02 keeps the larger part
    expect(sol(c).problems.map(p => p.code)).not.toContain('face-no-seed');
    expect(planParts(c.parts).rooms.rooms.at(-1)).toMatchObject({ id: 'R03', number: 3, name: 'Room' });
    expect(sol(c).problems.filter(p => p.severity !== 'info').map(p => p.code)).toEqual(['evidence-mismatch']);   // R02 is smaller than its document/2 outline now
    expect(roomArea(c, 'R02')).toBeGreaterThanOrEqual(roomArea(c, 'R03'));
    expect(roomArea(c, 'R03')).toBeGreaterThan(0);
  });
  it('general (angled) wall with point ends', () => {
    const c = run(base(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-10', a: [5060, 1000], b: [6000, 150] });
    expect(planParts(c.parts).walls.walls.at(-1)!.start).toHaveProperty('pt');
    expect(sol(c).walls.find(w => w.id === 'P2')!.outline.length).toBeGreaterThanOrEqual(4);
  });
  it('deleteElements cascades openings and turns attach ends into coordinates', () => {
    const c = run(base(), 'floorplan.deleteElements', { ids: ['N'] });
    const pp = planParts(c.parts);
    expect(pp.walls.walls.find(w => w.id === 'W')!.start).toEqual(expect.objectContaining({ at: expect.objectContaining({ value: 150 }) }));
    const d = run(base(), 'floorplan.deleteElements', { ids: ['P1'] });
    expect(planParts(d.parts).openings.openings.map(o => o.id)).toEqual(['O1', 'O2']);
    expect(() => run(base(), 'floorplan.deleteElements', { ids: ['nope'] })).toThrow();
  });
  it('splitWall keeps geometry and re-hosts openings beyond the cut', () => {
    const c = run(base(), 'floorplan.splitWall', { wall: 'S', at: 3000 });
    const pp = planParts(c.parts);
    expect(pp.walls.walls.map(w => w.id)).toContain('S.2');
    expect(pp.openings.openings.find(o => o.id === 'O1')!.host).toBe('S');
    expect(roomArea(c, 'R01')).toBe(27.303);
    const c2 = run(base(), 'floorplan.splitWall', { wall: 'P1', at: 1000 });
    expect(planParts(c2.parts).openings.openings.find(o => o.id === 'D1')!.host).toBe('P1.2');
    expect(sol(c2).openings.find(o => o.id === 'D1')!.gap).toEqual(sol(base()).openings.find(o => o.id === 'D1')!.gap);
  });
  it('setWallType, setLayer (measured plaster), setWallHeights, upsertWallType', () => {
    let c = run(base(), 'floorplan.setLayer', { wall: 'W', key: 'finish:1', value: 12, expression: '1,2cm' }, { status: 'measured' });
    expect(roomArea(c, 'R01')).toBe(+((4940 - 162) * 5700 / 1e6).toFixed(3));
    c = run(c, 'floorplan.setWallHeights', { wall: 'W', top: 2600 });
    expect(sol(c).walls.find(w => w.id === 'W')!.top.v).toBe(2600);
    c = run(c, 'floorplan.upsertWallType', { type: { id: 'X', name: 'x', priority: 10, layers: [{ name: 'c', material: 'm', thickness: 200, fn: 'core' }] } });
    c = run(c, 'floorplan.setWallType', { wall: 'P1', type: 'X' });
    expect(planParts(c.parts).walls.walls.find(w => w.id === 'P1')!.type).toBe('X');
    expect(() => run(c, 'floorplan.setWallType', { wall: 'P1', type: 'NOPE' })).toThrow();
    // round 7: a saved own type is usable mirrored too (walls keep their mirroring)
    const t0 = sol(c).walls.find(w => w.id === 'P1')!.thickness.v;
    c = run(c, 'floorplan.setWallType', { wall: 'P1', type: 'X~' });
    expect(planParts(c.parts).walls.walls.find(w => w.id === 'P1')).toMatchObject({ type: 'X~' });
    expect(sol(c).walls.find(w => w.id === 'P1')!.thickness.v).toBe(t0);
    expect(sol(c).problems.filter(p => p.elements.includes('P1') && /type/.test(p.code))).toEqual([]);
  });
  it('sized(): a typed window size renames the armed preset (round 7)', async () => {
    const { sized } = await import('./editor/PropsPane');
    const w = sized({ id: 'OKNO-900x1500', name: { pl: 'x', en: 'x' }, kind: 'window', width: 900, sill: 850, head: 2350 }, { width: 1800, height: 1550 });
    expect(w).toMatchObject({ id: 'OKNO-900x1500', width: 1800, sill: 850, head: 2400, name: { en: 'Window 180 × 155', pl: 'Okno 180 × 155' } });
    expect(sized(w, { sill: 900 })).toMatchObject({ sill: 900, head: 2450 });
  });
  it('openings: add, from corner, flip, depth', () => {
    let c = run(base(), 'floorplan.addOpening', { host: 'N', kind: 'niche', along: 1000, width: 600, sill: 900, head: 1500 });
    expect(planParts(c.parts).openings.openings.at(-1)).toMatchObject({ id: 'NI1', kind: 'niche' });
    c = run(c, 'floorplan.setOpeningFromCorner', { opening: 'D1', corner: 'R01.N1', offset: 750, expression: '75cm' }, { status: 'measured' });
    expect(sol(c).openings.find(o => o.id === 'D1')!.along).toMatchObject({ v: 750, status: 'measured' });
    c = run(c, 'floorplan.moveOpening', { opening: 'D1', delta: 10 });
    expect(sol(c).openings.find(o => o.id === 'D1')!.along.v).toBe(750);   // measured resists
    c = run(c, 'floorplan.flipOpening', { opening: 'D1' });
    expect(planParts(c.parts).openings.openings.find(o => o.id === 'D1')!.side).toBe(-1);
    c = run(c, 'floorplan.setOpeningParam', { opening: 'D1', param: 'along', value: 100 }, { status: 'measured', intent: 'correction' });
    expect(planParts(c.parts).openings.openings.find(o => o.id === 'D1')!.corner).toBeUndefined();
  });
  it('rooms and separators', () => {
    let c = run(base(), 'floorplan.setRoom', { room: 'R01', name: 'Salon', clearHeight: 2550, s1: { wall: 'N', side: 1, face: 'finish' } });
    expect(sol(c).rooms[0]).toMatchObject({ name: 'Salon', clearHeight: { v: 2550 } });
    expect(sol(c).surfaces.find(s => s.urn === 'R01.S1')!.face!.wall).toBe('N');
    const n0 = planParts(c.parts).rooms.rooms.length;
    c = run(c, 'floorplan.addSeparator', { a: [150, 3000], b: [4940, 3000] });
    // like a wall: the room keeps the larger part, the other part gets a new room (house test: kitchen / living room)
    expect(sol(c).problems.map(p => p.code)).not.toContain('face-no-seed');
    expect(planParts(c.parts).rooms.rooms.length).toBe(n0 + 1);
  });
  it('B5: room use picker and ventilation property → classification myhouse.use + Geometry.Level@1.4 ventilation; plan north on the level', () => {
    let c = run(base(), 'floorplan.setRoom', { room: 'R01', use: 'bathroom', ventilation: 'gravity' });
    const r = planParts(c.parts).rooms.rooms.find(x => x.id === 'R01')!;
    expect(r.ventilation).toBe('gravity');
    expect(r.classification?.find(x => x.system === 'myhouse.use')).toEqual({ system: 'myhouse.use', code: 'bathroom' });
    expect(r.classification?.some(x => x.system === 'ifc4x3')).toBe(true);           // the kind's defaults stay next to the use
    const lvl = computeOutput(floorplan, c, 'level', {}) as GeometryLevel;
    expect(lvl.rooms.find(x => x.id === 'R01')).toMatchObject({ ventilation: 'gravity' });
    expect(lvl.northDeg).toBe(0);
    expect(contracts.get('Geometry.Level')!.version).toBe('1.4.0');
    expect(contracts.get('Geometry.Level')!.schema.safeParse(lvl).success).toBe(true);
    expect(contracts.get('Geometry.Level')!.schema.safeParse({ ...lvl, rooms: lvl.rooms.map(x => ({ ...x, ventilation: 'windy' })) }).success).toBe(false);
    // back to "from the name" / "not stated": nothing authored is left
    c = run(c, 'floorplan.setRoom', { room: 'R01', use: '', ventilation: 'auto' });
    const back = planParts(c.parts).rooms.rooms.find(x => x.id === 'R01')!;
    expect(back.ventilation).toBeUndefined(); expect(back.classification).toBeUndefined();
    expect(() => run(c, 'floorplan.setRoom', { room: 'R01', use: 'sauna' })).toThrow();
    const n = { ...c, component: { ...c.component, settings: { ...c.component.settings, northDeg: -30 } } };
    expect((computeOutput(floorplan, n, 'level', {}) as GeometryLevel).northDeg).toBe(330);
  });
  it('driving dimensions: add, then retarget (R07-style replay: +52,6 mm)', () => {
    let c = run(base(), 'floorplan.addDimension', { a: { wall: 'W', side: 1, face: 'finish' }, b: { wall: 'P1', side: -1, face: 'finish' }, axis: 'x', target: 4790 }, { status: 'measured' });
    const id = planParts(c.parts).walls.dimensions[0].id;
    c = run(c, 'floorplan.setDimension', { dimension: id, target: 4842.6, expression: '+52,6' }, { status: 'measured', intent: 'correction' });
    expect(sol(c).driven['walls/P1/line'].v).toBe(5052.6);
    expect(roomArea(c, 'R01')).toBe(+((4842.6 * 5700) / 1e6).toFixed(3));
  });
  it('transforms: move, copy, rotate, mirror, array', () => {
    const b = base();
    expect(planParts(run(b, 'floorplan.transform', { ids: ['P1'], op: 'move', dx: 100 }).parts).walls.walls.find(w => w.id === 'P1')!.line!.value).toBe(5100);
    const cp = run(b, 'floorplan.transform', { ids: ['P1'], op: 'copy', dx: 1000 });
    expect(planParts(cp.parts).walls.walls.length).toBe(6);
    expect(planParts(cp.parts).openings.openings.length).toBe(4);
    const ar = run(b, 'floorplan.transform', { ids: ['P1'], op: 'array', dx: 1000, count: 3 });
    expect(planParts(ar.parts).walls.walls.length).toBe(8);
    const rot = run(b, 'floorplan.transform', { ids: ['P1'], op: 'rotate', angleDeg: 90, about: [5000, 3000] });
    expect(planParts(rot.parts).walls.walls.find(w => w.id === 'P1')!.axis).toBe('x');
    const mir = run(b, 'floorplan.transform', { ids: ['P1', 'R01'], op: 'mirror', axis: { a: [4500, 0], b: [4500, 6000] } });
    expect(planParts(mir.parts).walls.walls.find(w => w.id === 'P1')!.line!.value).toBe(4000);
  });
  it('a room moved with its walls keeps its size and openings (round 8)', () => {
    const b = base(), s0 = sol(b), ids = ['R01', 'R02', ...s0.walls.map(w => w.id)];
    const s1 = sol(run(b, 'floorplan.transform', { ids, op: 'move', dx: 7000, dy: -500 }, { status: 'measured', intent: 'correction' }));
    for (const r of s0.rooms) {
      const m = s1.rooms.find(x => x.id === r.id)!;
      expect(m.area_m2.v).toBe(r.area_m2.v);
      expect(m.polygon[0]).toEqual([r.polygon[0][0] + 7000, r.polygon[0][1] - 500]);
    }
    expect(s1.openings.map(o => o.id).sort()).toEqual(s0.openings.map(o => o.id).sort());
    for (const o of s0.openings) expect(s1.openings.find(x => x.id === o.id)!.along.v).toBe(o.along.v);
  });
  it('scale (a corrected underlay scale): walls about a point, door centres keep their place on the drawing', () => {
    const b = base(), s0 = sol(b), ids = [...s0.walls.map(w => w.id), ...s0.rooms.map(r => r.id)];
    const s1 = sol(run(b, 'floorplan.transform', { ids, op: 'scale', factor: 1.1, about: [0, 0] }, { status: 'measured', intent: 'correction' }));
    expect(s1.walls.find(w => w.id === 'P1')!.a[0]).toBeCloseTo(5500, 0);
    expect(s1.walls.find(w => w.id === 'E')!.a[0]).toBeCloseTo(9900, 0);
    const d0 = s0.openings.find(o => o.id === 'D1')!, d1 = s1.openings.find(o => o.id === 'D1')!;
    const mid = (o: typeof d0, w: string, s: typeof s0) => s.walls.find(x => x.id === w)!.a[1] + o.along.v + o.width.v / 2;
    expect(mid(d1, 'P1', s1)).toBeCloseTo(mid(d0, 'P1', s0) * 1.1, 0);
    expect(s1.rooms.length).toBe(s0.rooms.length);
  });
  it('annotations and level', () => {
    let c = run(base(), 'floorplan.addAnnotation', { kind: 'text', at: [100, 100], text: 'Uwaga' });
    expect(planParts(c.parts).annotations.annotations[0].id).toBe('A1');
    c = run(c, 'floorplan.setLevel', { ceiling: 2650 });
    expect(sol(c).level.ceiling.v).toBe(2650);
  });
  it('wall top follows clear height + slab while it is the derived value; an explicit wall top is kept (B5)', () => {
    const lv = (c: LoadedComponent) => planParts(c.parts).levels.levels[0];
    // derived: 2600 + 250 = 2850 → clear height 2700 moves the wall top to 2950, walls that took it move too
    let c = run(base(), 'floorplan.setLevel', { ceiling: 2600, slab: 250, wallTop: 2850 });
    c = run(c, 'floorplan.setLevel', { ceiling: 2700 });
    expect(lv(c).wall_top_mm).toBe(2950);
    c = run(c, 'floorplan.setLevel', { slab: 300 });
    expect(lv(c).wall_top_mm).toBe(3000);
    // explicit (not the derived value) → kept
    c = run(c, 'floorplan.setLevel', { wallTop: 2800 });
    c = run(c, 'floorplan.setLevel', { ceiling: 2500 });
    expect(lv(c).wall_top_mm).toBe(2800);
    expect(lv(c).ceiling_mm).toBe(2500);
  });
  it('walls that took the level wall top follow it; walls set apart keep theirs (B5)', () => {
    let c = run(base(), 'floorplan.setLevel', { ceiling: 2600, slab: 250, wallTop: 2850 });
    const walls = () => planParts(c.parts).walls.walls;
    c = run(c, 'floorplan.addWall', { id: 'N1', kind: 'partition', type: 'DZ-12', a: [1000, 1000], b: [1000, 3000] });
    c = run(c, 'floorplan.addWall', { id: 'N2', kind: 'partition', type: 'DZ-12', a: [2000, 1000], b: [2000, 3000] });
    c = run(c, 'floorplan.setWallHeights', { wall: 'N2', top: 2400 });
    c = run(c, 'floorplan.setLevel', { ceiling: 2700 });
    expect(walls().find(w => w.id === 'N1')!.top.value).toBe(2950);
    expect(walls().find(w => w.id === 'N2')!.top.value).toBe(2400);
  });
});

describe('bound claims (E04-F03-S02)', () => {
  it('a claim bound to a survey reading is re-read on every compute; unresolved binds are problems', async () => {
    const { computeOutput } = await import('./test-utils');
    const c = run(base(), 'floorplan.setWallLine', { wall: 'P1', value: 5100 }, { status: 'measured', sourceId: 'bind:spec-r07:measurements/p1_axis' } as never);
    const inputs = (v: number) => ({ measurements: [{ connectorId: 'c-measurements-spec-r07', payload: { spec: { id: 'spec-r07' }, readings: [{ key: 'p1_axis', label: 'P1', value_mm: v, status: 'measured' }] } }] });
    const area = (v: number) => (computeOutput(floorplan, c, 'rooms', inputs(v)) as { rooms: { id: string; area_m2: number }[] }).rooms[0].area_m2;
    expect(area(5100)).toBe(+((5040 - 150) * 5700 / 1e6).toFixed(3));
    expect(area(5200)).toBe(+((5140 - 150) * 5700 / 1e6).toFixed(3));        // refresh re-reads the bound value
    const lvl = computeOutput(floorplan, c, 'level', {}) as { solution: PlanSolution };
    expect(lvl.solution.problems.find(p => p.code === 'unresolved-bind')!.elements).toEqual(['P1']);
  });
});
