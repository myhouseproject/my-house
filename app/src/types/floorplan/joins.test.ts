// Architect review B4 #2: typed length / position edits keep corners and T joints joined (one command, one undo).
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { solveParts } from './plan-model';
import type { PlanSolution } from '../../kernel';
import { WALL_TYPES } from './editor/presets';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'pl' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never) });
const sol = (c: LoadedComponent): PlanSolution => solveParts(c.parts, c.component.settings).solution;
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!;
const wall = (c: LoadedComponent, id: string) => sol(c).walls.find(w => w.id === id)!;
const closedArea = (c: LoadedComponent) => sol(c).rooms[0]?.area_m2.v;

/** 10 × 8 m outline on the axes: Z1 top (0,0)→(10000,0), Z2 right, Z3 bottom, Z4 left; room R01 inside. */
function box(): LoadedComponent {
  let c = empty();
  const pts = [[0, 0], [10000, 0], [10000, 8000], [0, 8000]];
  for (let i = 0; i < 4; i++) c = run(c, 'floorplan.addWall', { id: `Z${i + 1}`, kind: 'exterior', type: EXT.id, a: pts[i], b: pts[(i + 1) % 4] });
  return run(c, 'floorplan.addRoom', { number: 1, name: 'Salon', seed: [5000, 4000] });
}
const allL = (c: LoadedComponent) => sol(c).walls.every(w => w.id.startsWith('P') || (sol(c).problems.every(p => !p.elements.includes(w.id) || p.severity === 'info')));
const innerW = (_c?: LoadedComponent) => (10000 - EXT.thickness) / 1000;

describe('typed edits keep joins', () => {
  it('L corner: typed length of Z1 moves Z2 (translated) and extends Z3 – the outline stays closed', () => {
    const c0 = box(), a0 = closedArea(c0);
    const c = run(c0, 'floorplan.setWallEnd', { wall: 'Z1', end: 'end', length: wall(c0, 'Z1').length.v + 2000 });
    expect(wall(c, 'Z2').a[0]).toBeCloseTo(wall(c0, 'Z2').a[0] + 2000, 1);
    expect(wall(c, 'Z3').length.v).toBeCloseTo(wall(c0, 'Z3').length.v + 2000, 1);
    expect(sol(c).rooms).toHaveLength(1);
    expect(closedArea(c)).toBeCloseTo(a0 + 2 * (8000 - EXT.thickness) / 1000, 2);
    expect(allL(c)).toBe(true);
  });
  it('L corner: shortening works the same way (trim)', () => {
    const c0 = box();
    const c = run(c0, 'floorplan.setWallEnd', { wall: 'Z1', end: 'end', length: wall(c0, 'Z1').length.v - 1500 });
    expect(wall(c, 'Z3').length.v).toBeCloseTo(wall(c0, 'Z3').length.v - 1500, 1);
    expect(closedArea(c)).toBeCloseTo((innerW(c) - 1.5) * (8000 - EXT.thickness) / 1000, 2);
  });
  it('"Położenie osi" (setWallLine) of Z1: Z2 and Z4 extend along their own lines', () => {
    const c0 = box();
    const c = run(c0, 'floorplan.setWallLine', { wall: 'Z1', value: -1000 });
    expect(wall(c, 'Z2').length.v).toBeCloseTo(wall(c0, 'Z2').length.v + 1000, 1);
    expect(wall(c, 'Z4').length.v).toBeCloseTo(wall(c0, 'Z4').length.v + 1000, 1);
    expect(closedArea(c)).toBeCloseTo(innerW(c) * (9000 - EXT.thickness) / 1000, 2);
    const m = run(c0, 'floorplan.moveWall', { wall: 'Z2', delta: 500 });
    expect(closedArea(m)).toBeCloseTo((10500 - EXT.thickness) * (8000 - EXT.thickness) / 1e6, 2);
  });
  it('T joint: a partition ending on Z1 (not attached) follows when Z1 moves; a stem attached to Z3 too', () => {
    let c = box();
    c = run(c, 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000] });
    const c2 = run(c, 'floorplan.setWallLine', { wall: 'Z1', value: -600 });
    expect(wall(c2, 'P1').length.v).toBeCloseTo(wall(c, 'P1').length.v + 600, 1);
    expect(sol(c2).rooms.length).toBe(sol(c).rooms.length);
  });
  it('T joint at the edited end: a partition does not drag the exterior wall it tees into; a wall drags a weaker neighbour', () => {
    let c = box();
    c = run(c, 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000], snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
    const d = run(c, 'floorplan.setWallEnd', { wall: 'P1', end: 'end', length: 3000 });
    expect(wall(d, 'Z3').a).toEqual(wall(c, 'Z3').a);                 // the exterior wall stays
    expect(wall(d, 'P1').length.v).toBeCloseTo(3000, 1);
    // Z2 (exterior) lengthened at its end: Z3 (same rank) is translated, P1 attached to Z3 follows by itself
    const e2 = run(c, 'floorplan.setWallEnd', { wall: 'Z2', end: 'end', length: wall(c, 'Z2').length.v + 1000 });
    expect(wall(e2, 'Z3').a[1]).toBeCloseTo(wall(c, 'Z3').a[1] + 1000, 1);
    expect(wall(e2, 'P1').length.v).toBeCloseTo(wall(c, 'P1').length.v + 1000, 1);
    expect(wall(e2, 'Z4').length.v).toBeCloseTo(wall(c, 'Z4').length.v + 1000, 1);
  });
  it('one command = one changeset: the parts before the edit are restored by dropping it', () => {
    const c0 = box();
    const c = run(c0, 'floorplan.setWallEnd', { wall: 'Z1', end: 'end', length: 12000 });
    expect(c.parts).not.toBe(c0.parts);
    expect(wall(c0, 'Z2').a[0]).toBe(10000);                            // input parts untouched (pure command)
  });
});

describe('#861 #906: separators follow moved walls; Move stretches the neighbours', () => {
  const t = EXT.thickness;
  const split = () => { const c = box(); return run(c, 'floorplan.addSeparator', { a: [4000, 0], b: [4000, 8000] }); };
  const areas = (c: LoadedComponent) => sol(c).rooms.map(r => r.area_m2.v).sort((x, y) => x - y);
  const inner = (w: number, h: number) => ((w - t) * (h - t)) / 1e6;
  it('typed position of the bottom wall (Z3 8000 → 9000): the separator extends and both rooms keep their area', () => {
    const c0 = split();
    expect(sol(c0).rooms).toHaveLength(2);
    const c = run(c0, 'floorplan.setWallLine', { wall: 'Z3', value: 9000 });
    expect(sol(c).rooms).toHaveLength(2);
    expect(areas(c).every(a => a > 10)).toBe(true);
    expect(areas(c).reduce((s, a) => s + a, 0)).toBeCloseTo(inner(10000, 9000), 1);
    expect(sol(c).problems.map(p => p.code)).not.toContain('rooms-merged');
  });
  it('shortening works too (Z3 8000 → 6500)', () => {
    const c = run(split(), 'floorplan.setWallLine', { wall: 'Z3', value: 6500 });
    expect(sol(c).rooms).toHaveLength(2);
    expect(areas(c).reduce((s, a) => s + a, 0)).toBeCloseTo(inner(10000, 6500), 1);
  });
  it('Move with a typed distance: the side walls stretch, the room stays closed and its area updates', () => {
    const c0 = box();
    const c = run(c0, 'floorplan.transform', { ids: ['Z3'], op: 'move', dx: 0, dy: 1000 });
    expect(sol(c).rooms).toHaveLength(1);
    expect(closedArea(c)).toBeCloseTo(inner(10000, 9000), 2);
    expect(wall(c, 'Z2').length.v).toBeCloseTo(wall(c0, 'Z2').length.v + 1000, 1);
  });
  it('#958: Move along the wall\'s own direction keeps the corners and both rooms (a joined wall cannot slide)', () => {
    const c0 = split();
    const c = run(c0, 'floorplan.transform', { ids: ['Z3'], op: 'move', dx: 500, dy: 0 });
    expect(sol(c).rooms).toHaveLength(2);
    expect(areas(c)).toEqual(areas(c0));
    expect(wall(c, 'Z3').length.v).toBeCloseTo(wall(c0, 'Z3').length.v, 1);
    expect(wall(c, 'Z2').length.v).toBeCloseTo(wall(c0, 'Z2').length.v, 1);
    expect(sol(c).problems.map(p => p.code)).not.toContain('room-open');
  });
  it('Move of a wall with a separator on it: the separator follows; moved together it is moved as is', () => {
    const c = run(split(), 'floorplan.transform', { ids: ['Z3'], op: 'move', dx: 0, dy: 1000 });
    expect(sol(c).rooms).toHaveLength(2);
    expect(areas(c).reduce((s, a) => s + a, 0)).toBeCloseTo(inner(10000, 9000), 1);
  });
});

describe('#885: a wall drawn over an existing one is refused', () => {
  it('the same line twice (either direction, or a slightly shorter one) adds no second wall', () => {
    const c = box();
    expect(() => run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: [0, 0], b: [10000, 0] })).toThrow(/already a wall here \(Z1\)/);
    expect(() => run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: [9000, 10], b: [500, 10] })).toThrow(/Z1/);
  });
  it('a wall continuing a wall, a parallel wall a room apart and a short stub on it are still drawn', () => {
    let c = box();
    c = run(c, 'floorplan.addWall', { kind: 'partition', type: EXT.id, a: [5000, 0], b: [5000, 8000] });
    c = run(c, 'floorplan.addWall', { kind: 'partition', type: EXT.id, a: [6000, 0], b: [6000, 8000] });
    c = run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: [10000, 0], b: [14000, 0] });
    expect(sol(c).walls).toHaveLength(7);
  });
});
describe('#955: a thinner inner layer keeps a drawn room closed', () => {
  const t = WALL_TYPES.find(x => x.id === 'ZW-SIL24-EPS20') ?? EXT;
  for (const reference of [undefined, 'axis', 'core:-1', 'core:1', 'finish:-1', 'finish:1'] as const) for (const cw of [true, false]) for (const side of [-1, 1]) {
    it(`reference ${reference ?? 'default'}, ${cw ? 'clockwise' : 'anticlockwise'}: W2 finish:${side} 15 → 0`, () => {
      let c = empty();
      const pts = cw ? [[0, 0], [2500, 0], [2500, 2200], [0, 2200]] : [[0, 0], [0, 2200], [2500, 2200], [2500, 0]];
      for (let i = 0; i < 4; i++) c = run(c, 'floorplan.addWall', { id: `W${i + 1}`, kind: 'exterior', type: t.id, a: pts[i], b: pts[(i + 1) % 4], ...(reference ? { reference } : {}) });
      c = run(c, 'floorplan.addRoom', { number: 1, name: 'R', seed: [1250, 1100] });
      if (!sol(c).rooms[0]?.area_m2.v) return;   // not a closed room to start with
      const a0 = closedArea(c);
      c = run(c, 'floorplan.setLayer', { wall: 'W2', key: `finish:${side}`, value: 0 });
      expect(sol(c).problems.filter(p => p.severity === 'error').map(p => `${p.code} ${p.message}`)).toEqual([]);
      expect(closedArea(c)).toBeGreaterThan(a0 * 0.9);
    });
  }
});
