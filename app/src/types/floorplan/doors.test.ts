// Acceptance-5 C: one door definition – symbols (leaf + arc, sliding, garage), English names from the current size,
// the interiors kit reading the same swing side, and checks for doors that cannot be built as drawn.
import { describe, expect, it } from 'vitest';
import type { KOpening, KWall, PlanModel, PValue, Status, WallType } from '../../kernel/api';
import { solvePlan } from '../../kernel/solve';
import { readRooms, doorSwing as kitSwing } from '../../kernel/interiors/kit';
import { doorStrokes } from './doorSymbol';
import { displayOpeningName, doorOperation } from '../../kernel/doors';
import { doorProblems } from './compute';
import { doorSwing } from './editor/display';

const P = (value: number, status: Status = 'project'): PValue => ({ value, status });
const core = (id: string, t: number, priority: number): WallType => ({ id, name: `core ${t}`, priority, layers: [{ name: 'core', material: 'masonry', thickness: P(t), fn: 'core' }] });
const ax = (id: string, kind: KWall['kind'], type: string, axis: 'x' | 'y', line: number, start: KWall['start'], end: KWall['end']): KWall => ({
  id, group: id, kind, type, axis, line: P(line), reference: 'axis', start, end, base: P(0), top: P(3000),
});
const at = (v: number): KWall['start'] => ({ at: P(v) });
const att = (wall: string, side: -1 | 1): KWall['start'] => ({ attach: { wall, side, face: 'core' } });

/** SYNTHETIC 6000 × 3000 box, partition P1 at x = 2600 (R01 west, R02 east), optional P2 at y = 1500 east of P1. */
function plan(door: Partial<KOpening>, extra: KWall[] = [], names: [string, string] = ['Bathroom', 'Bedroom']): PlanModel {
  return {
    level: { id: 'L0', name: 'Ground', elevation: P(0), ceiling: P(2700), wallTop: P(3000), slab: P(250) },
    types: [core('EXT-300', 300, 20), core('PART-120', 120, 10)], nodes: [],
    walls: [
      ax('N', 'exterior', 'EXT-300', 'x', 0, at(-150), at(6150)), ax('S', 'exterior', 'EXT-300', 'x', 3000, at(-150), at(6150)),
      ax('W', 'exterior', 'EXT-300', 'y', 0, att('N', 1), att('S', -1)), ax('E', 'exterior', 'EXT-300', 'y', 6000, att('N', 1), att('S', -1)),
      ax('P1', 'partition', 'PART-120', 'y', 2600, att('N', 1), att('S', -1)), ...extra,
    ],
    openings: [{ id: 'D1', host: 'P1', kind: 'door', from: { along: P(1500) }, width: P(800), sill: P(0), head: P(2050), swing: 'L', side: -1, ...door } as KOpening],
    rooms: [{ id: 'R01', number: 1, name: names[0], seed: [1300, 1000] }, { id: 'R02', number: 2, name: names[1], seed: [4200, 600] }],
    separators: [], dimensions: [], slabs: [], roofs: [], stairs: [], frozen: [],
  };
}
const codes = (m: PlanModel) => {
  const s = solvePlan(m);
  return doorProblems(s, m.openings.map(o => ({ id: o.id, swing: o.swing, side: o.side })), 'plan', id => `w/plan#${id}`).map(p => p.id.replace(/-D1.*$/, ''));
};

describe('door symbol (one definition)', () => {
  const g = { s: [0, 0] as [number, number], e: [900, 0] as [number, number], dir: [1, 0] as [number, number], n: [0, 1] as [number, number], faceOff: (sd: -1 | 1) => sd * 60, height: 2070 };
  it('hinged: leaf perpendicular at the hinge and a quarter arc to the closing jamb', () => {
    const [leaf, arc] = doorStrokes(g, { swing: 'L', side: 1 });
    expect(leaf.pen).toBe('leaf');
    expect(leaf.pts).toEqual([[0, 60], [0, 960]]);
    expect(arc.pen).toBe('arc');
    expect(arc.pts[0]).toEqual([0, 960]);
    expect(arc.pts.at(-1)![0]).toBeCloseTo(900);
    expect(arc.pts.at(-1)![1]).toBeCloseTo(60);
    const r = doorStrokes(g, { swing: 'R', side: -1 });
    expect(r[0].pts).toEqual([[900, -60], [900, -960]]);
  });
  it('sliding vs garage: garage only with a garage room on one side and the vehicle door width', () => {
    expect(doorOperation({ swing: 'none', width: 900 })).toBe('sliding');
    expect(doorOperation({ swing: 'none', width: 2600 })).toBe('sliding');                  // no garage room
    expect(doorOperation({ swing: 'none', width: 2400 }, ['Living room'])).toBe('sliding');
    expect(doorOperation({ swing: 'none', width: 2600 }, ['Garaż'])).toBe('overhead');
    expect(doorOperation({ swing: 'none', width: 1500 }, ['Garage'])).toBe('sliding');       // below the vehicle width
    const sl = doorStrokes(g, { swing: 'none', side: 1 }, 'sliding');
    expect(sl[0].pts.every(p => p[1] === 90)).toBe(true);
    expect(sl.some(x => x.pen === 'hidden')).toBe(false);
    const gg = doorStrokes({ ...g, e: [2600, 0] }, { swing: 'none', side: 1 }, 'overhead');
    expect(gg.map(x => x.pen)).toEqual(['leaf', 'hidden']);
    expect(Math.max(...gg[1].pts.map(p => p[1]))).toBeCloseTo(60 + 2070);
  });
  it('display names: exact library names and size forms follow the current size; user names stay', () => {
    expect(displayOpeningName({ kind: 'door', swing: 'none', width: 900, height: 2120, label: 'Brama garażowa 260 × 212' })).toBe('Sliding door 90 × 212');
    expect(displayOpeningName({ kind: 'door', swing: 'none', width: 3000, height: 2120, label: 'Brama garażowa 260 × 212' }, ['Garage'])).toBe('Garage door 300 × 212');
    expect(displayOpeningName({ kind: 'door', swing: 'L', width: 1000, height: 2070, label: 'Drzwi wewnętrzne 90' })).toBe('Door 100 × 207');
    expect(displayOpeningName({ kind: 'door', swing: 'L', width: 1200, height: 2150, label: 'Drzwi wejściowe 110' })).toBe('Entrance door 120 × 215');
    expect(displayOpeningName({ kind: 'window', width: 2400, height: 2200, label: 'Drzwi tarasowe 240 × 220' })).toBe('Terrace door 240 × 220');
    expect(displayOpeningName({ kind: 'window', width: 1000, height: 1400, label: 'Window 90 × 150' })).toBe('Window 100 × 140');   // size form
    for (const own of ['Okno 1', 'Drzwi 2', 'Door 3', 'Pantry door', 'Drzwi do łazienki'])
      expect(displayOpeningName({ kind: own.startsWith('Okno') ? 'window' : 'door', swing: 'L', width: 800, height: 2000, label: own })).toBe(own);
  });
});

describe('floor plan and interiors kit agree on the swing side', () => {
  for (const side of [-1, 1] as const) for (const swing of ['L', 'R'] as const) {
    it(`side ${side}, hinge ${swing}`, () => {
      const s = solvePlan(plan({ side, swing }));
      const op = s.openings.find(o => o.id === 'D1')!;
      const fp = doorSwing(s, op)!;
      const leafInR01 = fp.leafEnd[0] < 2600;
      const ctx = readRooms({ level: [{ connectorId: 'c', payload: { level: { id: 'L0' }, walls: s.walls.map(w => ({ id: w.id, axis: w.id === 'N' || w.id === 'S' ? 'x' : 'y' })), solution: JSON.parse(JSON.stringify(s)) } }] } as never);
      const r1 = ctx.rooms.find(r => r.id === 'R01')!.openings.find(o => o.id === 'D1')!;
      const r2 = ctx.rooms.find(r => r.id === 'R02')!.openings.find(o => o.id === 'D1')!;
      expect(r1.intoRoom).toBe(leafInR01);
      expect(r2.intoRoom).toBe(!leafInR01);
      // hinge jamb: the kit's sector starts at the same plan point as the floor plan's leaf (on the room face)
      const room = ctx.rooms.find(r => r.id === (leafInR01 ? 'R01' : 'R02'))!;
      const sec = kitSwing(room, leafInR01 ? r1 : r2)!;
      expect(Math.abs(sec[0][1] - fp.hinge[1])).toBeLessThan(1);
    });
  }
  it('a door without a hinged leaf (sliding / garage) has no swing sector in the kit', () => {
    const s = solvePlan(plan({ swing: 'none' }));
    const ctx = readRooms({ level: [{ connectorId: 'c', payload: { level: { id: 'L0' }, walls: [], solution: JSON.parse(JSON.stringify(s)) } }] } as never);
    for (const r of ctx.rooms) { const o = r.openings.find(x => x.id === 'D1'); if (o) expect(kitSwing(r, o)).toBeUndefined(); }
  });
});

describe('door checks (To fix / To consider with basis)', () => {
  it('an ordinary 80 door raises nothing', () => expect(codes(plan({}))).toEqual([]));
  it('an opening ending at the core face of a plastered meeting wall is clear of the junction (rebuild bugs 4, 5)', () => {
    // plastered partitions (15 + 120 + 15): P2 meets P1 at y = 1500, its core spans 1440–1560, its plaster 1425–1575
    const plastered: WallType = { id: 'PART-P', name: 'plastered', priority: 10, layers: [{ name: 'p', material: 'plaster', thickness: P(15), fn: 'finish' }, { name: 'core', material: 'masonry', thickness: P(120), fn: 'core' }, { name: 'p', material: 'plaster', thickness: P(15), fn: 'finish' }] };
    const m = (along: number) => { const x = plan({ from: { along: P(along) } }, [ax('P2', 'partition', 'PART-P', 'x', 1500, att('P1', 1), att('E', -1))]); x.types.push(plastered); x.walls.find(w => w.id === 'P1')!.type = 'PART-P'; return x; };
    expect(codes(m(490))).not.toContain('door-junction');   // door 640–1440 along P1 (P1 starts at y = 150): ends at P2's core
    expect(codes(m(500))).toContain('door-junction');       // 10 mm into the core
    // insulation is not plaster: with 200 mm EPS on P2's other face the tolerance stays 15 mm
    const insulated: WallType = { ...plastered, id: 'PART-I', layers: [...plastered.layers.slice(0, 2), { name: 'eps', material: 'eps', thickness: P(200), fn: 'insulation' }, { name: 'r', material: 'render', thickness: P(10), fn: 'finish' }] };
    const mi = (along: number) => { const x = m(along); x.types.push(insulated); x.walls.find(w => w.id === 'P2')!.type = 'PART-I'; return x; };
    expect(codes(mi(600))).toContain('door-junction');      // 110 mm into P2's core
  });
  it('garage door (garage room, vehicle width) in a partition, across a junction, wider than the room', () => {
    const names: [string, string] = ['Garage', 'Hall'];
    const c = codes(plan({ width: P(2600), swing: 'none', from: { along: P(200) } }, [ax('P2', 'partition', 'PART-120', 'x', 1500, att('P1', 1), att('E', -1))], names));
    expect(c).toContain('door-junction');
    expect(c).toContain('door-garage-interior');
    expect(c).toContain('door-partition-width');                  // not skipped by the garage remark
    const s = solvePlan(plan({ width: P(2900), swing: 'none', from: { along: P(50) } }, [], names));
    const all = doorProblems(s, [{ id: 'D1', swing: 'none' }], 'plan', id => id);
    expect(all.find(p => p.id.startsWith('door-room-width'))?.basis?.kind).toBe('print');
    expect(all.find(p => p.id.startsWith('door-garage-interior'))?.severity).toBe('warning');
  });
  it('a 2.4 m door without a leaf in an exterior wall into a living room is a sliding door: no remark', () => {
    const m = plan({}, [], ['Bathroom', 'Living room']);
    m.openings = [{ id: 'D1', host: 'S', kind: 'door', from: { along: P(3000) }, width: P(2400), sill: P(0), head: P(2200), swing: 'none', side: -1 } as KOpening];
    expect(codes(m)).toEqual([]);
    const s = solvePlan(m);
    expect(doorSwing(s, s.openings[0])).toBeTruthy();
  });
  it('a 2.0 m sliding door in a partition: only the partition-width remark', () => {
    expect(codes(plan({ width: P(2000), swing: 'none', from: { along: P(300) } }))).toEqual(['door-partition-width']);
  });
  it('a wide hinged door in a partition: To consider; its leaf hitting the opposite wall', () => {
    const c = codes(plan({ width: P(2500), from: { along: P(200) }, side: -1 }));
    expect(c).toContain('door-partition-width');
    expect(c).toContain('door-leaf');
  });
});
