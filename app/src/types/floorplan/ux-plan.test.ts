// UX test "drawing a house from scratch" (synthetic plan): rooms split/merge with the wall commands, typed wall
// ends snapping onto walls, closing a chain, default wall types, live typed preview, end handles, setWallEnd.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { planParts, solveParts } from './plan-model';
import type { PlanSolution } from '../../kernel';
import { SpatialIndex, drive, type Emitted, type Pt } from '../../sdk/ui';
import { buildPlanDisplay } from './editor/display';
import { OPENING_PRESETS, WALL_TYPES } from './editor/presets';
import type { PlanToolCtx, ToolOptions } from './editor/tools/context';
import { WallTool } from './editor/tools/wall';
import { endTarget } from './editor/tools/select';
import { elementIds, prunedSelection } from './editor/plan';
import { closesChain, defaultWallType, TYPED_END_SNAP_MM, snapTypedEnd, toNextWall, wallHits } from './editor/walldraw';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'pl' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never) });
const sol = (c: LoadedComponent): PlanSolution => solveParts(c.parts, c.component.settings).solution;
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!;
const codes = (c: LoadedComponent) => sol(c).problems.map(p => p.code);

/** 10 × 8 m outline drawn on the wall axes (Z1 top, Z2 right, Z3 bottom, Z4 left). */
function outline(): LoadedComponent {
  let c = empty();
  const pts: Pt[] = [[0, 0], [10000, 0], [10000, 8000], [0, 8000]];
  for (let i = 0; i < 4; i++) c = run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: pts[i], b: pts[(i + 1) % 4] });
  return c;
}
const withRoom = () => run(outline(), 'floorplan.addRoom', { number: 1, name: 'Salon', seed: [4000, 4000] });

describe('rooms follow wall commands (same command → one undo)', () => {
  it('a partition across a room keeps the room on the larger side and adds a room for the other part', () => {
    const c0 = withRoom();
    expect(sol(c0).rooms.find(r => r.id === 'R01')!.area_m2.v).toBeGreaterThan(50);
    const c = run(c0, 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000] });   // the seed lies on the new wall
    const rooms = planParts(c.parts).rooms.rooms;
    expect(rooms.map(r => [r.id, r.number, r.name])).toEqual([['R01', 1, 'Salon'], ['R02', 2, 'Pomieszczenie']]);
    expect(rooms[0].seed[0]).toBeGreaterThan(4060);                      // moved off the wall into the larger (east) part
    expect(rooms[1].seed[0]).toBeLessThan(3940);
    expect(codes(c)).not.toContain('room-no-face');
    expect(codes(c)).not.toContain('face-no-seed');
    const s = sol(c), a1 = s.rooms.find(r => r.id === 'R01')!.area_m2.v, a2 = s.rooms.find(r => r.id === 'R02')!.area_m2.v;
    expect(a1).toBeGreaterThan(a2);
    expect(a2).toBeGreaterThan(20);
  });
  it('a wall that does not split a room leaves the rooms alone', () => {
    const c = run(withRoom(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [7000, 2000], b: [7000, 5000] });
    expect(planParts(c.parts).rooms.rooms.map(r => r.id)).toEqual(['R01']);
    expect(planParts(c.parts).rooms.rooms[0].seed).toEqual([4000, 4000]);
  });
  it('deleting the wall between two rooms keeps the lower number and removes the other', () => {
    const split = run(withRoom(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000] });
    const id = planParts(split.parts).walls.walls.at(-1)!.id;
    const c = run(split, 'floorplan.deleteElements', { ids: [id] });
    expect(planParts(c.parts).rooms.rooms.map(r => r.id)).toEqual(['R01']);
    expect(codes(c)).not.toContain('room-two-seeds');
    expect(sol(c).rooms[0].area_m2.v).toBeGreaterThan(50);
  });
});

describe('typed wall end near a wall', () => {
  const s = sol(outline());
  it('attaches only when the typed end reaches the wall (plaster tolerance), with the face towards the start', () => {
    const h = wallHits(s, [4000, 0], [0, 1]);
    expect(h[0].wall).toBe('Z3');
    const sn = snapTypedEnd(s, [4000, 0], [0, 1], h[0].tNear - 15)!;           // ends on the plaster face
    expect(sn).toMatchObject({ wall: 'Z3', snap: { wall: 'Z3', side: -1, face: 'core' } });
    expect(sn.at[1]).toBeCloseTo(h[0].tNear);
    expect(snapTypedEnd(s, [4000, 0], [0, 1], (h[0].tNear + h[0].tFar) / 2)!.wall).toBe('Z3');   // inside the wall
  });
  it('a typed length that stops short of a wall or passes it is kept (house test: typed positions were ignored)', () => {
    const h = wallHits(s, [4000, 0], [0, 1]);
    expect(snapTypedEnd(s, [4000, 0], [0, 1], h[0].tNear - 240)).toBeNull();
    expect(snapTypedEnd(s, [4000, 0], [0, 1], h[0].tNear - TYPED_END_SNAP_MM - 1)).toBeNull();
    expect(snapTypedEnd(s, [4000, 0], [0, 1], h[0].tFar + 50)).toBeNull();
    expect(snapTypedEnd(s, [4000, 0], [0, 1], 4000)).toBeNull();
  });
  it('"Do ściany" finds the next wall along the direction; walls containing the start are skipped', () => {
    expect(toNextWall(s, [4000, 0], [0, 1])!.wall).toBe('Z3');
    expect(toNextWall(s, [4000, 4000], [1, 0])!.wall).toBe('Z2');
    expect(toNextWall(s, [4000, 4000], [0, -1])!.wall).toBe('Z1');
    expect(toNextWall(s, [20000, 4000], [1, 0])).toBeNull();
  });
  it('the snapped end attaches (snapB) and the partition reaches the wall', () => {
    const sn = snapTypedEnd(s, [4000, 0], [0, 1], wallHits(s, [4000, 0], [0, 1])[0].tNear)!;
    const c = run(outline(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [4000, 0], b: sn.at, snapB: sn.snap });
    const w = sol(c).walls.at(-1)!;
    expect(Math.max(w.a[1], w.b[1])).toBeCloseTo(sn.at[1], 0);
  });
});

describe('chain closing and default wall type', () => {
  it('closesChain needs two walls and the start within tolerance', () => {
    expect(closesChain([[0, 0], [100, 0]], [0, 0], 10)).toBe(false);
    expect(closesChain([[0, 0], [1000, 0], [1000, 1000]], [6, -4], 10)).toBe(true);
    expect(closesChain([[0, 0], [1000, 0], [1000, 1000]], [30, 0], 10)).toBe(false);
  });
  it('exterior in an empty plan and while the outline is open; partition inside a closed outline', () => {
    expect(defaultWallType(WALL_TYPES, sol(empty()))!.kind).toBe('exterior');
    expect(defaultWallType(WALL_TYPES, sol(empty()))!.id).toBe(EXT.id);
    let c = empty();
    c = run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: [0, 0], b: [10000, 0] });
    c = run(c, 'floorplan.addWall', { kind: 'exterior', type: EXT.id, a: [10000, 0], b: [10000, 8000] });
    expect(defaultWallType(WALL_TYPES, sol(c))!.kind).toBe('exterior');
    const closed = sol(outline());
    expect(defaultWallType(WALL_TYPES, closed)!.kind).toBe('partition');
    expect(defaultWallType(WALL_TYPES, closed, [3000, 3000])!.kind).toBe('partition');
    expect(defaultWallType(WALL_TYPES, closed, [15000, 3000])!.kind).toBe('exterior');
    expect(defaultWallType(WALL_TYPES, closed, [4000, 0])!.kind).toBe('partition');   // on a wall: by the plan
  });
});

function fakeCtx(s: PlanSolution, over: Partial<ToolOptions> = {}) {
  const sent: Emitted[] = [];
  const index = SpatialIndex.of(buildPlanDisplay(s, { urn: id => id, locale: 'en' }), 10);
  let selection: string[] = [];
  const auto: Pt[] = [];
  const ctx: PlanToolCtx = {
    sol: () => s, selection: () => selection, select: ids => { selection = ids; }, emit: c => sent.push(c),
    pick: at => index.pick(at, 20).map(h => h.id), pickBox: (b, m) => index.inBox(b, m),
    tol: () => 20, preview: () => {}, notify: () => {}, locale: () => 'pl', autoWallType: p => auto.push(p),
    options: () => ({ wallType: EXT, location: 'axis', opening: OPENING_PRESETS[0], roomName: '', ...over }),
  };
  return { ctx, sent, auto };
}

describe('wall tool', () => {
  it('a typed rectangle ends the chain when it closes on its start (no 5th wall)', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    drive(t, [['up', [0, 0]], ['move', [500, 0]]]);
    expect(f.auto).toEqual([[0, 0]]);
    for (const [len, ang] of [['10000', '0'], ['8000', '-90'], ['10000', '180'], ['8000', '90']]) expect(t.submit({ length: len, angle: ang }, 'pl')).toBeNull();
    expect(f.sent).toHaveLength(4);
    expect(f.sent[3].payload).toMatchObject({ a: [0, 8000], b: [0, 0] });
    expect(t.busy()).toBe(false);
    expect(t.fields()[0].id).toBe('fix');
  });
  it('a click near the start closes the chain onto the start point', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    drive(t, [['up', [0, 0]], ['up', [3000, 0]], ['up', [3000, 3000]], ['up', [8, 12]]]);
    expect(f.sent.at(-1)!.payload).toMatchObject({ a: [3000, 3000], b: [0, 0] });
    expect(t.busy()).toBe(false);
  });
  it('refuses walls shorter than 50 mm (typed or clicked) and says why', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    drive(t, [['up', [0, 0]], ['move', [500, 0]]]);
    expect(t.submit({ length: '30' }, 'pl')).toMatch(/Za krótka ściana.*50 mm/);
    expect(t.submit({ length: '90', angle: '0' }, 'pl')).toBeNull();   // 90 mm is allowed (≥ 50)
    drive(t, [['up', [120, 0]]]);                                        // 30 mm click → refused, the chain stays
    expect(f.sent).toHaveLength(1);
    expect(t.busy()).toBe(true);
  });
  it('F8 ortho lock: typed lengths and clicks run on the nearest axis (rebuild bug 17)', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    expect(t.actions().map(a => a.key)).toEqual(['F8']);
    try {
      expect(t.action('ortho')).toBeNull();
      expect(t.actions()[0].label.en).toBe('Ortho: on');
      drive(t, [['up', [0, 0]], ['move', [4000, 1000]]]);                // 14° off the axis: beyond the 3° polar snap
      expect(t.submit({ length: '5000' }, 'pl')).toBeNull();
      expect(f.sent[0].payload).toMatchObject({ a: [0, 0], b: [5000, 0] });
      drive(t, [['up', [5600, 3000]]]);                                   // click: projected onto the vertical axis
      expect(f.sent[1].payload).toMatchObject({ a: [5000, 0], b: [5000, 3000] });
      drive(t, [['move', [4000, 4000]]]);                                 // relative length: along the axis (1000), not 1414
      expect(t.submit({ length: '+500' }, 'pl')).toBeNull();
      expect(f.sent[2].payload).toMatchObject({ a: [5000, 3000], b: [3500, 3000] });
    } finally { t.action('ortho'); }
    expect(t.actions().find(a => a.id === 'ortho')!.label.en).toBe('Ortho: off');
  });
  it('Enter on an empty length ends the chain', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    drive(t, [['up', [0, 0]], ['up', [3000, 0]]]);
    expect(t.endChain()).toBe(true);
    expect(t.busy()).toBe(false);
    expect(t.endChain()).toBe(false);
  });
  it('the preview follows the typed length/angle, not the cursor', () => {
    const f = fakeCtx(sol(empty())), t = new WallTool(f.ctx);
    drive(t, [['up', [0, 0]], ['move', [4259.3, 0]]]);
    t.typing({ length: '8000', angle: '-90' });
    const dim = t.overlay().find(i => i.k === 'dim') as { b: Pt; text: string };
    expect(dim.b[0]).toBeCloseTo(0); expect(dim.b[1]).toBeCloseTo(8000);
    expect(dim.text).not.toContain('4259');
    t.typing({});
    expect((t.overlay().find(i => i.k === 'dim') as { b: Pt }).b).toEqual([4259.3, 0]);
  });
  it('a typed length near a wall snaps onto it and says so in the length box; End goes to the next wall', () => {
    const s = sol(outline());
    const f = fakeCtx(s, { wallType: WALL_TYPES.find(w => w.id === 'DZ-12')! }), t = new WallTool(f.ctx);
    drive(t, [['up', [4000, 0]], ['move', [4000, 3000]]]);
    const reach = String(wallHits(s, [4000, 0], [0, 1])[0].tNear - 10);
    t.typing({ length: '7000', angle: '-90' });
    expect(t.fields()[0].label.pl).toBe('Długość');                    // stops short: the typed length wins
    t.typing({ length: reach, angle: '-90' });
    expect(t.fields()[0].label.pl).toBe('Długość · do ściany Z3');
    expect(t.submit({ length: reach, angle: '-90' }, 'pl')).toBeNull();
    expect(f.sent[0].payload).toMatchObject({ a: [4000, 0], snapB: { wall: 'Z3', side: -1, face: 'core' } });
    expect((f.sent[0].payload.b as Pt)[1]).toBeGreaterThan(Number(reach));
    // End: to the next wall in the cursor direction
    drive(t, [['move', [6000, (f.sent[0].payload.b as Pt)[1]]]]);
    expect(t.actions().map(a => a.key)).toEqual(['End', 'F8']);
    expect(t.action('toWall')).toBeNull();
    expect(f.sent[1].payload).toMatchObject({ snapB: { wall: 'Z2', side: -1, face: 'core' } });
  });
});

describe('wall end handles and setWallEnd', () => {
  const part = () => run(outline(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [4000, 2000], b: [4000, 5000] });
  it('the dragged end moves along the wall, snaps onto a wall face, else to the grid', () => {
    const s = sol(part()), w = s.walls.at(-1)!;
    const h = wallHits(s, w.a, [0, 1], new Set([w.id]))[0];
    const free = endTarget(s, { id: w.id, fixed: w.a, dir: [0, 1] }, { at: [4100, 6003], snap: null }, 20);
    expect(free).toEqual({ at: [4000, 6000], snap: undefined });
    const snapped = endTarget(s, { id: w.id, fixed: w.a, dir: [0, 1] }, { at: [4050, h.tNear + w.a[1] - 12], snap: null }, 20);
    expect(snapped.snap).toEqual({ wall: 'Z3', side: -1, face: 'core' });
  });
  it('length keeps the start and sets the solved length (one command)', () => {
    const c = part(), id = planParts(c.parts).walls.walls.at(-1)!.id;
    const d = run(c, 'floorplan.setWallEnd', { wall: id, end: 'end', length: 4500, expression: '450cm' });
    const w = sol(d).walls.find(x => x.id === id)!;
    expect(w.length.v).toBeCloseTo(4500, 0);
    expect(w.a).toEqual(sol(c).walls.find(x => x.id === id)!.a);
    const e = run(c, 'floorplan.setWallEnd', { wall: id, end: 'end', snap: { wall: 'Z3', side: -1, face: 'core' } });
    expect(planParts(e.parts).walls.walls.find(x => x.id === id)!.end).toEqual({ attach: { wall: 'Z3', side: -1, face: 'core' } });
    expect(() => run(c, 'floorplan.setWallEnd', { wall: id, end: 'end', length: 5 })).toThrow();
  });
  it('an end leaving the axis makes a general wall; a joined free end follows', () => {
    let c = run(empty(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [1000, 1000], b: [3000, 2000] });
    c = run(c, 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [3000, 2000], b: [4000, 4000] });
    const [g1, g2] = planParts(c.parts).walls.walls.map(w => w.id);
    const d = run(c, 'floorplan.setWallEnd', { wall: g1, end: 'end', at: [3500, 2500] });
    const ws = planParts(d.parts).walls.walls;
    expect(ws.find(w => w.id === g2)!.start).toMatchObject({ pt: [{ value: 3500 }, { value: 2500 }] });
    const ax = run(empty(), 'floorplan.addWall', { kind: 'partition', type: 'DZ-12', a: [0, 0], b: [3000, 0] });
    const id = planParts(ax.parts).walls.walls[0].id;
    const moved = planParts(run(ax, 'floorplan.setWallEnd', { wall: id, end: 'end', at: [3000, 1000] }).parts).walls.walls[0];
    expect(moved.axis).toBeUndefined();
    expect(moved.end).toMatchObject({ pt: [{ value: 3000 }, { value: 1000 }] });
    const along = planParts(run(ax, 'floorplan.setWallEnd', { wall: id, end: 'end', at: [3600, 0] }).parts).walls.walls[0];
    expect(along).toMatchObject({ axis: 'x', end: { at: { value: 3600 } } });
  });
});

describe('selection after delete', () => {
  it('a deleted wall leaves the selection; ids not solved yet stay', () => {
    const c = outline(), d = run(c, 'floorplan.deleteElements', { ids: ['Z2'] });
    expect(prunedSelection(['Z2'], elementIds(sol(c)), elementIds(sol(d)))).toEqual([]);
    expect(prunedSelection(['Z1', 'NEW'], elementIds(sol(c)), elementIds(sol(d)))).toBeNull();
  });
});
