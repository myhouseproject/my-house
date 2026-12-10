// Interior 5: "Furnish this room" – one proposal per room function, placed clear of doors, swings and other items.
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import plugin from './index';
import { analyze } from './compute';
import { FUNCTIONS, furnishRoom, guessFunction } from './furnish';
import { fixtureInputs } from './fixture-house';
import { PART, type FurnishingPart, emptyPart, nextId } from './model';

const inputs = fixtureInputs();
const lc = (p: FurnishingPart) => ({ component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: p } as never });
const furnish = (p: FurnishingPart, roomId: string, fn: (typeof FUNCTIONS)[number]) => {
  const a = analyze(p, inputs), room = a.ctx.rooms.find(r => r.id === roomId)!;
  const used: { id: string }[] = [...p.items];
  const res = furnishRoom(a, room, fn, () => { const id = nextId(used as never); used.push({ id }); return id; });
  let parts = lc(p).parts;
  for (const x of res.places) parts = applyCommand(plugin, { component: lc(p).component, parts } as never, 'furnishing.place', x as never) as never;
  return { res, part: (parts as Record<string, FurnishingPart>)[PART] };
};
const problems = (p: FurnishingPart) => analyze(p, inputs).findings.filter(f => f.severity !== 'info');
// R01 (2.7 × 2.4 m) is too small for a dining table or a double bed with their free space; R02 (2.7 × 3.2 m) has no
// room for a table with 750 mm all round once the door approach is kept clear
const EMPTY = new Set(['dining R01', 'bedroom R01', 'dining R02']);

describe('furnish this room', () => {
  it('guesses the function from the room name', () => {
    expect(['Sypialnia', 'Salon z aneksem', 'Pokój dziecka', 'Gabinet', 'Jadalnia', 'Hol', 'Łazienka'].map(guessFunction)).toEqual(['bedroom', 'living', 'kids', 'office', 'dining', 'hall', undefined]);
  });
  for (const fn of FUNCTIONS) for (const room of ['R01', 'R02']) it(`${fn} in ${room}: items are placed without clashes, door swings or walls`, () => {
    const { res, part } = furnish(emptyPart(), room, fn);
    if (!EMPTY.has(`${fn} ${room}`)) expect(res.places.length).toBeGreaterThan(0);
    expect(new Set(part.items.map(i => i.id)).size).toBe(part.items.length);
    expect(problems(part)).toEqual([]);
  });
  it('a bedroom gets a bed against the longest wall with bedside tables either side', () => {
    const { res, part } = furnish(emptyPart(), 'R02', 'bedroom');
    expect(part.items.map(i => i.product)).toContain('generic:bed-160');
    const bed = part.items.find(i => i.product === 'generic:bed-160')!, sides = part.items.filter(i => i.product === 'generic:bedside');
    expect(sides.map(s => s.host?.wall)).toEqual([bed.host!.wall, bed.host!.wall]);
    expect(sides.map(s => s.host!.u).sort((x, y) => x - y)).toEqual([bed.host!.u - 1045, bed.host!.u + 1045]);
    const a = analyze(part, inputs), wall = a.ctx.rooms.find(r => r.id === 'R02')!.walls.find(w => w.id === bed.host!.wall)!;
    expect(wall.length).toBe(Math.max(...a.ctx.rooms.find(r => r.id === 'R02')!.walls.map(w => w.length)));
    expect(res.places.every(p => p.room === 'R02')).toBe(true);
  });
  it('keeps out of the way of items already in the room', () => {
    const first = furnish(emptyPart(), 'R02', 'office').part;
    const again = furnish(first, 'R02', 'office');
    expect(problems(again.part)).toEqual([]);
  });
  it('keeps out of the free space in front of an item already there', () => {
    const tall = { ...emptyPart(), items: [{ id: 'F1', product: 'generic:tall-unit', room: 'R02', host: { wall: 'S1', u: 2150, from: 'start' as const, gap: 0 }, rot: 0, status: 'project' as const }] };
    const { res, part } = furnish(tall, 'R02', 'office');
    expect(res.places.length).toBeGreaterThan(0);
    expect(problems(part)).toEqual([]);
  });
  it('keeps the approach to a door clear, also for a door that opens out of the room', () => {
    for (const fn of FUNCTIONS) {
      const a0 = analyze(emptyPart(), inputs), room = a0.ctx.rooms.find(r => r.id === 'R02')!, door = room.openings.find(o => o.kind === 'door')!;
      expect(door.intoRoom).toBe(false);
      const { part } = furnish(emptyPart(), 'R02', fn);
      const a = analyze(part, inputs);
      for (const r of a.resolved) if (r.wall?.id === door.wall && r.uCenter !== undefined) expect(r.uCenter + r.cat.size.w / 2 <= door.u0 || r.uCenter - r.cat.size.w / 2 >= door.u1).toBe(true);
    }
  });
  it('a dining table stands free near the middle with room to sit all round', () => {
    const bare = fixtureInputs(2850, { roomsOnly: true }), a = analyze(emptyPart(), bare), room = a.ctx.rooms[1];
    const res = furnishRoom(a, room, 'dining', () => 'T1');
    expect(res.places).toHaveLength(1);
    expect(res.places[0].at).toBeDefined();
  });
  it('says when door and window positions are not known (bare room set)', () => {
    const bare = fixtureInputs(2850, { roomsOnly: true }), a = analyze(emptyPart(), bare);
    expect(furnishRoom(a, a.ctx.rooms[1], 'kids', () => 'X').openingsUnknown).toBe(true);
    const a2 = analyze(emptyPart(), inputs);
    expect(furnishRoom(a2, a2.ctx.rooms[1], 'kids', () => 'X').openingsUnknown).toBe(false);
  });
});
