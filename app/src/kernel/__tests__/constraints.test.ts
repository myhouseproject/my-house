import { describe, expect, it } from 'vitest';
import type { PValue } from '../api';
import { twoRoomPlan } from '../fixtures';
import { solvePlan } from '../solve';

const P = (value: number, status: PValue['status'] = 'project', expression?: string): PValue => ({ value, status, ...(expression ? { expression } : {}) });
const finish = (wall: string, side: -1 | 1) => ({ wall, side, face: 'finish' as const });

describe('driving dimensions (E11-F04-S02/S03)', () => {
  it('a measured clear width moves the partition (never the exterior wall), status flows', () => {
    const m = twoRoomPlan();
    // measured plaster on both faces of R01, like R07: S2/S4 finish layers
    m.walls = m.walls.map(w => (w.id === 'W' ? { ...w, layerOverrides: { 'finish:1': P(15, 'measured') } } : w.id === 'P1' ? { ...w, layerOverrides: { 'finish:-1': P(12, 'measured') } } : w));
    m.dimensions = [{ id: 'DIM1', a: finish('W', 1), b: finish('P1', -1), axis: 'x', target: P(4700, 'measured', '470cm') }];
    const s = solvePlan(m);
    // face W:+1 = 150 + 15 = 165 → P1 finish:-1 must be at 4865 → line = 4865 + 60 + 12 = 4937
    expect(s.driven['walls/P1/line']).toMatchObject({ v: 4937, status: 'project' });
    expect(s.dimensions[0]).toMatchObject({ id: 'DIM1', drove: 'walls/P1/line', residual_mm: 0 });
    expect(s.dimensions[0].actual.v).toBe(4700);
    const r1 = s.rooms.find(r => r.id === 'R01')!;
    expect(r1.area_m2.v).toBe(+((4865 - 165) * 5700 / 1e6).toFixed(3));
    expect(r1.status).toBe('project');
    // the authored model is not modified
    expect(m.walls.find(w => w.id === 'P1')!.line!.value).toBe(5000);
  });
  it('drives override and a run of collinear segments moving together', () => {
    const m = twoRoomPlan();
    m.walls.push({ ...m.walls[4], id: 'P1.2', group: 'P1', start: { at: P(9000) }, end: { at: P(9100) } });
    m.dimensions = [{ id: 'D', a: { wall: 'P1', side: 1, face: 'core' }, b: { wall: 'E', side: -1, face: 'core' }, axis: 'x', target: P(3000, 'measured') }];
    const s = solvePlan(m);
    expect(s.driven['walls/P1/line'].v).toBe(5790);
    expect(s.driven['walls/P1.2/line'].v).toBe(5790);
    const m2 = twoRoomPlan();
    m2.dimensions = [{ id: 'D', a: finish('W', 1), b: finish('P1', -1), axis: 'x', target: P(4000, 'measured'), drives: 'walls/W/line' }];
    expect(solvePlan(m2).driven['walls/W/line'].v).toBe(4940 - 4000 - 150);
  });
  it('two measured chains that disagree are an over-constraint with the residual – never distributed', () => {
    const m = twoRoomPlan();
    m.dimensions = [
      { id: 'A', a: finish('W', 1), b: finish('P1', -1), axis: 'x', target: P(4800, 'measured') },
      { id: 'B', a: finish('W', 1), b: finish('P1', -1), axis: 'x', target: P(4802, 'measured') },
    ];
    const s = solvePlan(m);
    const p = s.problems.find(x => x.code === 'over-constrained')!;
    expect(p.residual_mm).toBe(-2);
    expect(p.elements).toEqual(['B', 'W', 'P1']);
    expect(s.dimensions.find(d => d.id === 'B')!.residual_mm).toBe(-2);
    expect(s.dimensions.find(d => d.id === 'A')!.residual_mm).toBe(0);
  });
  it('a measured line is not free; exterior-only chains report', () => {
    const m = twoRoomPlan();
    m.dimensions = [{ id: 'X', a: finish('N', 1), b: finish('S', -1), axis: 'y', target: P(5600, 'measured') }];
    const s = solvePlan(m);
    expect(s.problems.find(p => p.code === 'over-constrained')!.residual_mm).toBe(100);
    expect(s.driven).toEqual({});
  });
  it('chains: B depends on A regardless of id order', () => {
    const m = twoRoomPlan();
    m.walls.push({ ...m.walls[4], id: 'P2', group: 'P2', line: P(7000) });
    m.dimensions = [
      { id: 'A', a: finish('P1', 1), b: finish('P2', -1), axis: 'x', target: P(2000, 'measured'), drives: 'walls/P2/line' },
      { id: 'B', a: finish('W', 1), b: finish('P1', -1), axis: 'x', target: P(4500, 'measured') },
    ];
    const s = solvePlan(m);
    expect(s.driven['walls/P1/line'].v).toBe(150 + 4500 + 60);
    expect(s.driven['walls/P2/line'].v).toBe(150 + 4500 + 120 + 2000 + 60);
  });
});

describe('openings from a named corner (E11-F02-S04)', () => {
  it('"D1 750 mm from R01.N1" is stored as measured and follows the corner', () => {
    const m = twoRoomPlan();
    m.openings[0] = { ...m.openings[0], from: { corner: 'R01.N1', offset: P(750, 'measured') } };
    const s = solvePlan(m);
    const D1 = s.openings.find(o => o.id === 'D1')!;
    expect(D1.along.v).toBe(750);                  // N1 = (4940,150) is the host start (y = 150)
    expect(D1.along.status).toBe('measured');
    // move the corner: N wall thicker → N1 moves 50 mm, the door follows
    m.walls[0] = { ...m.walls[0], layerOverrides: { 'finish:1': P(50) } };
    expect(solvePlan(m).openings.find(o => o.id === 'D1')!.along.v).toBe(800);
  });
  it('measured from the end corner of the side goes backwards', () => {
    const m = twoRoomPlan();
    m.openings[0] = { ...m.openings[0], from: { corner: 'R01.N2', offset: P(500) } };
    const D1 = solvePlan(m).openings.find(o => o.id === 'D1')!;
    expect(D1.along.v).toBe(5700 - 500 - 900);
  });
  it('the room-local S1 setting renumbers the surfaces', () => {
    const m = twoRoomPlan();
    m.rooms[0] = { ...m.rooms[0], s1: { wall: 'N', side: 1, face: 'finish' } };
    const s = solvePlan(m);
    expect(s.surfaces.find(x => x.urn === 'R01.S1')!.face).toEqual({ wall: 'N', side: 1, face: 'finish' });
    expect(s.rooms[0].corners[0].at).toEqual([150, 150]);
  });
});

describe('walls – layers, overrides, joins', () => {
  it('a measured plaster override adds a finish layer and moves the finish face (R07 S2 12 mm)', () => {
    const m = twoRoomPlan();
    m.walls[4] = { ...m.walls[4], layerOverrides: { 'finish:-1': P(12, 'measured'), 'finish:1': P(15) } };
    const s = solvePlan(m);
    const p1 = s.walls.find(w => w.id === 'P1')!;
    expect(p1.thickness.v).toBe(147);
    expect(p1.layers.map(l => l.fn)).toEqual(['finish', 'core', 'finish']);
    expect(p1.faces['finish:-1'].v).toBe(-72);
    expect(s.rooms[0].polygon[0]).toEqual([4928, 150]);
  });
  it('core override and mirrored types', () => {
    const m = twoRoomPlan();
    m.walls[4] = { ...m.walls[4], layerOverrides: { core: P(100, 'measured') } };
    expect(solvePlan(m).walls[4].thickness).toMatchObject({ v: 100, status: 'measured' });
  });
  it('auto T join: a free end on another wall axis stops at its faces', () => {
    const m = twoRoomPlan();
    m.walls.push({ id: 'Q', group: 'Q', kind: 'partition', type: 'RDZEN-DZ-120', axis: 'x', line: P(3000), reference: 'axis', start: { at: P(5000) }, end: { at: P(9000) }, base: P(0), top: P(2700) });
    const s = solvePlan(m);
    const q = s.walls.find(w => w.id === 'Q')!;
    expect(q.a).toEqual([5060, 3000]);           // stopped at P1's core face
    expect(q.b).toEqual([8850, 3000]);           // and at E's
    expect(s.problems.find(p => p.code === 'room-no-face')!.elements).toEqual(['R02']);   // its seed is now inside Q
    expect(s.problems.filter(p => p.code === 'face-no-seed')).toHaveLength(2);
  });
  it('rotated plan (arbitrary angle walls): areas match within the quantum', () => {
    const ang = (30 * Math.PI) / 180, c = Math.cos(ang), sn = Math.sin(ang);
    const rot = (x: number, y: number): [number, number] => [Math.round((x * c - y * sn) * 10) / 10, Math.round((x * sn + y * c) * 10) / 10];
    const pts: Record<string, [number, number]> = { A: rot(0, 0), B: rot(9000, 0), C: rot(9000, 6000), D: rot(0, 6000) };
    const m = twoRoomPlan();
    m.types = [{ id: 'T', name: 'T', priority: 30, layers: [{ name: 'c', material: 'm', thickness: P(300), fn: 'core' }] }];
    m.nodes = Object.entries(pts).map(([id, p]) => ({ id, at: [P(p[0]), P(p[1])] }));
    const gw = (id: string, a: string, b: string) => ({ id, group: id, kind: 'exterior' as const, type: 'T', reference: 'axis' as const, start: { node: a }, end: { node: b }, base: P(0), top: P(2700) });
    m.walls = [gw('W1', 'A', 'B'), gw('W2', 'B', 'C'), gw('W3', 'C', 'D'), gw('W4', 'D', 'A')];
    m.openings = [];
    m.rooms = [{ id: 'R', number: 1, name: 'R', seed: rot(4500, 3000) }];
    const s = solvePlan(m);
    expect(s.problems.filter(p => p.severity === 'error')).toEqual([]);
    expect(Math.abs(s.rooms[0].area_m2.v - (8.7 * 5.7))).toBeLessThan(0.01);
    expect(s.rooms[0].corners).toHaveLength(4);
  });
});
