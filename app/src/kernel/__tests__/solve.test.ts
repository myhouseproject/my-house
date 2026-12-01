import { describe, expect, it } from 'vitest';
import type { KWall, PlanModel, PValue } from '../api';
import { lShapedPlan, twoRoomPlan } from '../fixtures';
import { area } from '../geom';
import { solvePlan } from '../solve';

const P = (value: number, status: PValue['status'] = 'project'): PValue => ({ value, status });
const room = (s: ReturnType<typeof solvePlan>, id: string) => s.rooms.find(r => r.id === id)!;
const codes = (s: ReturnType<typeof solvePlan>) => s.problems.map(p => p.code);

describe('solvePlan – synthetic two-room plan (golden)', () => {
  const s = solvePlan(twoRoomPlan());
  it('room areas, perimeters and corners follow the core faces', () => {
    expect(room(s, 'R01').area_m2.v).toBe(27.303);
    expect(room(s, 'R02').area_m2.v).toBe(21.603);
    expect(room(s, 'R01').perimeter_m.v).toBe(20.98);
    expect(room(s, 'R01').polygon).toEqual([[4940, 150], [4940, 5850], [150, 5850], [150, 150]]);
    expect(room(s, 'R01').corners.map(c => c.name)).toEqual(['N1', 'N2', 'N3', 'N4']);
    expect(room(s, 'R01').volume_m3.v).toBe(70.988);
    expect(s.problems.filter(p => p.severity !== 'info')).toEqual([]);
  });
  it('walls: attach ends, outlines, faces', () => {
    const W = s.walls.find(w => w.id === 'W')!;
    expect(W.a).toEqual([0, 150]); expect(W.b).toEqual([0, 5850]);
    expect(W.length.v).toBe(5700); expect(W.thickness.v).toBe(300);
    expect(area(W.outline)).toBe(300 * 5700);
    expect(W.faces['core:1'].v).toBe(150);
    const N = s.walls.find(w => w.id === 'N')!;
    expect(N.status).toBe('project');           // weakest of a measured line and project layers
  });
  it('openings: gap through the host, rooms on both sides', () => {
    const D1 = s.openings.find(o => o.id === 'D1')!;
    expect(D1.gap).toEqual([[4940, 2500], [4940, 3400], [5060, 3400], [5060, 2500]]);
    expect(D1.rooms).toEqual(['R01', 'R02']);
    expect(s.openings.find(o => o.id === 'O1')!.rooms).toEqual(['R01']);
  });
  it('surfaces: S1 is the door wall, N1 at its start; net = gross − openings; reveals', () => {
    const r1 = room(s, 'R01');
    expect(r1.surfaces.slice(0, 2)).toEqual(['R01.S1', 'R01.D1.reveal.left']);
    const S1 = s.surfaces.find(x => x.urn === 'R01.S1')!;
    expect(S1.face).toEqual({ wall: 'P1', side: -1, face: 'finish' });
    expect(S1.corners).toEqual(['N1', 'N2']);
    expect(S1.width.v).toBe(5700);
    expect(S1.grossArea_m2.v).toBe(14.82);
    expect(S1.openings).toEqual([{ id: 'D1', outline: [[2350, 0], [3250, 0], [3250, 2050], [2350, 2050]] }]);
    expect(S1.netArea_m2.v).toBe(+(14.82 - 0.9 * 2.05).toFixed(3));
    expect(S1.frame).toEqual({ origin: [4940, 150, 0], u: [0, 1, 0], v: [0, 0, 1] });
    expect(s.surfaces.find(x => x.urn === 'R01.F')!.netArea_m2.v).toBe(27.303);
    expect(s.surfaces.find(x => x.urn === 'R01.O1.reveal.sill')).toBeTruthy();
    const left = s.surfaces.find(x => x.urn === 'R01.D1.reveal.left')!;
    expect(left.width.v).toBe(60);                // half of the 120 mm partition
  });
  it('is deterministic and preview skips surfaces', () => {
    expect(JSON.stringify(solvePlan(twoRoomPlan()))).toBe(JSON.stringify(s));
    const p = solvePlan(twoRoomPlan(), { preview: true });
    expect(p.surfaces).toEqual([]);
    expect(p.rooms.map(r => r.area_m2.v)).toEqual(s.rooms.map(r => r.area_m2.v));
  });
});

describe('solvePlan – L-shaped layered plan', () => {
  const s = solvePlan(lShapedPlan());
  it('L joins close every corner; separator splits the open plan', () => {
    expect(codes(s).filter(c => c !== 'roof-footprint-simplified')).toEqual([]);
    expect(room(s, 'R03').area_m2.v).toBe(23.79);         // (5985−15) × (8985−5000)
    expect(room(s, 'R02').area_m2.v).toBe(24.403);        // (11985−7075) × (4985−15)
    expect(room(s, 'R03').polygon).toEqual([[15, 5000], [5985, 5000], [5985, 8985], [15, 8985]]);
  });
  it('layered walls: finish faces, core faces and the union outline', () => {
    const z1 = s.walls.find(w => w.id === 'Z1')!;
    expect(z1.thickness.v).toBe(420);
    expect(z1.faces['finish:1'].v).toBe(15);
    expect(z1.faces['core:-1'].v).toBe(-250);
    // winner (Z1, id order) runs its core to the far core face of Z6, outer layers to the outer face
    expect(z1.layers.find(l => l.fn === 'core')!.outline).toContainEqual([-250, -250]);
    const z6 = s.walls.find(w => w.id === 'Z6')!;
    expect(z6.layers.find(l => l.fn === 'core')!.outline).toContainEqual([-250, 0]);
  });
  it('slab follows the outer core face; roof and stair', () => {
    expect(s.slabs[0].outline).toEqual([[12250, 5250], [6250, 5250], [6250, 9250], [-250, 9250], [-250, -250], [12250, -250]]);
    expect(s.slabs[0].area_m2.v).toBe(94.75);
    expect(s.roofs[0].planes).toHaveLength(2);
    expect(s.stairs[0].risers).toBe(17);
  });
  it('niche reveals include the back', () => {
    expect(s.surfaces.find(x => x.urn === 'R03.N1.reveal.back')!.netArea_m2.v).toBe(0.72);
  });
});

describe('rooms – problems', () => {
  it('two seeds in one face, a seed outside, a face without a seed', () => {
    const m = twoRoomPlan();
    m.rooms.push({ id: 'R03', number: 3, name: 'X', seed: [1000, 1000] }, { id: 'R04', number: 4, name: 'Y', seed: [20000, 0] });
    m.walls = m.walls.filter(w => w.id !== 'P1');
    m.openings = m.openings.filter(o => o.host !== 'P1');
    const s = solvePlan(m);
    expect(codes(s)).toContain('room-two-seeds');
    expect(s.problems.find(p => p.code === 'room-no-face')!.elements).toEqual(['R04']);
    expect(room(s, 'R04').polygon).toEqual([]);
    const m2 = twoRoomPlan(); m2.rooms = m2.rooms.slice(0, 1);
    expect(codes(solvePlan(m2))).toContain('face-no-seed');
  });
  it('an open outline makes the room not closed; a seed inside a wall', () => {
    const m = twoRoomPlan(); m.walls = m.walls.filter(w => w.id !== 'W');
    const s = solvePlan(m);
    expect(s.problems.find(p => p.code === 'room-no-face')?.elements).toEqual(['R01']);
    const m2 = twoRoomPlan(); m2.rooms[0] = { ...m2.rooms[0], seed: [0, 3000] };
    expect(solvePlan(m2).problems.find(p => p.code === 'room-no-face')?.message.pl).toMatch(/wewnątrz ściany/);
  });
  it('evidence polygon mismatch is listed; a free-standing column is a hole', () => {
    const m = twoRoomPlan();
    m.rooms[0] = { ...m.rooms[0], evidence: { polygon: [[150, 5850], [150, 150], [5000, 150], [5000, 5850]] } };
    m.frozen.push({ id: 'C1', kind: 'column', footprint: [[2000, 2000], [2300, 2000], [2300, 2300], [2000, 2300]], base: 0, top: 2700, reason: 'test', status: 'measured' });
    const s = solvePlan(m);
    expect(codes(s)).toContain('evidence-mismatch');
    expect(room(s, 'R01').area_m2.v).toBe(+(27.303 - 0.09).toFixed(3));
    expect(s.surfaces.find(x => x.urn === 'R01.F')!.openings).toHaveLength(1);
    expect(codes(s)).toContain('frozen');
  });
});

describe('robustness', () => {
  it('never throws on bad input', () => {
    const bad: PlanModel[] = [
      {} as PlanModel,
      { ...twoRoomPlan(), walls: [{ id: 'X', group: 'X', kind: 'partition', type: 'nope', reference: 'axis', start: { attach: { wall: 'X', side: 1, face: 'core' } }, end: { at: P(0) }, base: P(0), top: P(1) } as KWall] },
      { ...twoRoomPlan(), openings: [{ id: 'O', host: 'none', kind: 'door' as const, from: { corner: 'R9.N9', offset: P(1) }, width: P(-1), sill: P(5), head: P(1) }] },
      { ...twoRoomPlan(), walls: twoRoomPlan().walls.map(w => ({ ...w, line: P(NaN) })) },
    ];
    for (const m of bad) expect(() => solvePlan(m)).not.toThrow();
    expect(solvePlan(bad[1]).problems.map(p => p.code)).toEqual(expect.arrayContaining(['unknown-type']));
  });
  it('unknown attach, zero length, duplicate ids, overlapping openings', () => {
    const m = twoRoomPlan();
    m.walls.push({ ...m.walls[4], id: 'P2', line: P(5000), start: { attach: { wall: 'Q', side: 1, face: 'core' } } });
    m.walls.push({ ...m.walls[0], id: 'Z', start: { at: P(100) }, end: { at: P(100) } });
    m.openings.push({ ...m.openings[0], id: 'D2', from: { along: P(2600) } });
    const c = codes(solvePlan(m));
    expect(c).toEqual(expect.arrayContaining(['unresolved-attach', 'wall-zero-length', 'opening-overlap']));
  });
});

describe('document/2 modelling: doors in gaps between wall segments', () => {
  it('an opening in the gap between two segments closes the room boundary', () => {
    const m = twoRoomPlan();
    // split P1 into two segments with a 900 mm gap where the door is (document/2 style), door hosted by the first
    m.walls = m.walls.filter(w => w.id !== 'P1');
    const seg = (id: string, s: number, e: number): KWall => ({ id, group: 'P1', kind: 'partition', type: 'RDZEN-DZ-120', axis: 'y', line: P(5000), reference: 'axis', start: { at: P(s) }, end: { at: P(e) }, base: P(0), top: P(2700) });
    m.walls.push(seg('P1.1', 150, 2500), seg('P1.2', 3400, 5850));
    m.openings[0] = { ...m.openings[0], host: 'P1.1', from: { along: P(2350) } };
    const s = solvePlan(m);
    expect(room(s, 'R01').area_m2.v).toBe(27.303);
    expect(room(s, 'R02').area_m2.v).toBe(21.603);
    expect(codes(s)).toContain('opening-in-gap');
    expect(s.openings.find(o => o.id === 'D1')!.rooms).toEqual(['R01', 'R02']);
  });
});
