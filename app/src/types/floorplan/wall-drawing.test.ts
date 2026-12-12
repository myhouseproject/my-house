// House test (owner's permit design drawn in the app): typed wall positions were ignored, attached walls changed
// direction, Mirror broke rooms, and an open kitchen + living room could not be split without a wall. Each case is
// driven through the real tools against the live solver (command → re-solve), the way the editor runs them.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { planParts, solveParts } from './plan-model';
import { OPENING_PRESETS, WALL_TYPES } from './editor/presets';
import { WallTool } from './editor/tools/wall';
import { TransformTool } from './editor/tools/transform';
import { SeparatorTool, reachWalls } from './editor/tools/separator';
import { buildPlanDisplay } from './editor/display';
import { storedSeparators } from './editor/fromLegacy';
import { axisDir } from './editor/walldraw';
import type { LocationLine, PlanToolCtx, ToolOptions } from './editor/tools/context';
import type { PointerInfo, Pt } from '../../sdk/ui';
import type { PlanSolution } from '../../kernel/api';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'pl' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!, DZ = WALL_TYPES.find(t => t.id === 'DZ-12')!;

/** An editor session: tools emit commands that are applied and re-solved at once. */
function session() {
  let c = empty(), sel: string[] = [];
  const notes: string[] = [];
  const o: ToolOptions = { wallType: EXT, location: 'finish:out' as LocationLine, opening: OPENING_PRESETS[0], roomName: 'Room' };
  const ctx: PlanToolCtx = {
    sol: () => solveParts(c.parts, {}).solution, selection: () => sel, select: ids => { sel = ids; },
    emit: cmd => { c = { ...c, parts: applyCommand(floorplan, c, cmd.type, cmd.payload as never) }; },
    pick: () => [], pickBox: () => [], tol: () => 20, preview: () => {}, notify: m => notes.push(m), locale: () => 'en', options: () => o,
    separator: id => { const s = storedSeparators(c.parts).find(x => x.id === id); return s ? [s.a, s.b] : null; },
  };
  const run = (type: string, payload: unknown) => ctx.emit({ type, payload: payload as never });
  return { ctx, o, notes, run, get c() { return c; }, sol: () => ctx.sol(), pp: () => planParts(c.parts) };
}
const pi = (at: Pt, face?: { wall: string; side: -1 | 1; face?: string }): PointerInfo =>
  ({ at, world: at, snap: face ? { kind: 'onFace', seg: { data: { face: 'finish', ...face } } } : null } as never);
type S = ReturnType<typeof session>;

/** 12 × 9 m outline drawn clockwise on the exterior face by typed lengths (W1 top, W2 right, W3 bottom, W4 left). */
function outline(s: S = session()) {
  const t = new WallTool(s.ctx);
  t.up(pi([0, 0]));
  for (const [m, l] of [[[5000, 0], 12000], [[12000, 5000], 9000], [[5000, 9000], 12000], [[0, 5000], 9000]] as const) { t.move(pi(m as Pt)); expect(t.submit({ length: String(l) }, 'en')).toBeNull(); }
  s.o.wallType = DZ; s.o.location = 'axis';
  return { s, t };
}
const wall = (sol: PlanSolution, id: string) => sol.walls.find(w => w.id === id)!;
const areas = (sol: PlanSolution) => sol.rooms.map(r => +r.area_m2.v.toFixed(3)).sort((a, b) => a - b);
const bbox = (pts: Pt[]) => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];

describe('typed wall positions are kept', () => {
  it('a typed length that stops well short of a wall ends where it was typed (was: moved onto the wall)', () => {
    const { s, t } = outline();
    t.up(pi([4000, 460], { wall: 'W1', side: 1 }));
    t.move(pi([4000, 3000]));
    expect(t.submit({ length: '7700' }, 'en')).toBeNull();           // inner face of W3 is at 8540: 380 mm short
    const w = s.sol().walls.at(-1)!;
    expect(Math.max(w.a[1], w.b[1])).toBe(8160);
    expect('attach' in s.pp().walls.walls.at(-1)!.end).toBe(false);
  });
  it('a typed length a few centimetres short keeps the typed end but closes the room (round 8, TEE_GAP_MM)', () => {
    const { s, t } = outline();
    t.up(pi([4000, 460], { wall: 'W1', side: 1 }));
    t.move(pi([4000, 3000]));
    expect(t.submit({ length: '8000' }, 'en')).toBeNull();           // 80 mm short of the plaster face
    expect('attach' in s.pp().walls.walls.at(-1)!.end).toBe(false);
    const w = s.sol().walls.at(-1)!;
    expect(Math.max(w.a[1], w.b[1])).toBeGreaterThan(8460);           // solved: tees onto W3
  });
  it('a typed length that reaches the plaster face attaches to the wall', () => {
    const { s, t } = outline();
    t.up(pi([4000, 460], { wall: 'W1', side: 1 }));
    t.move(pi([4000, 3000]));
    t.submit({ length: '8080' }, 'en');                               // exactly to the finish face (8540)
    expect(s.pp().walls.walls.at(-1)!.end).toMatchObject({ attach: { wall: 'W3' } });
  });
  it('a typed length with the cursor 1° off the axis runs on the axis (was: a slanted wall 200 mm off at 12 m)', () => {
    const s = session(), t = new WallTool(s.ctx);
    t.up(pi([0, 0]));
    t.move(pi([5000, 87]));                                           // ≈ 1°
    t.submit({ length: '12000' }, 'en');
    expect(s.sol().walls[0].b).toEqual([12000, 0]);
    expect(s.pp().walls.walls[0].axis).toBe('x');
    expect(axisDir([Math.cos(0.1), Math.sin(0.1)])).not.toEqual([1, 0]);   // 5.7° is a deliberate angle
  });
});

describe('attached walls keep the drawn geometry', () => {
  it('a slanted wall drawn from face to face keeps its direction and joins both walls (was: turned perpendicular)', () => {
    const { s, t } = outline();
    t.up(pi([460, 6000], { wall: 'W4', side: 1 }));
    t.up(pi([3000, 8540], { wall: 'W3', side: -1 }));
    t.endChain();
    const w = s.sol().walls.at(-1)!;
    const d = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
    expect(Math.abs(d[0])).toBeCloseTo(Math.abs(d[1]), 0);            // still 45°
    expect(w.a[0]).toBeGreaterThan(400); expect(w.a[0]).toBeLessThan(460);   // trimmed at W4's core face
    expect(w.b[1]).toBeGreaterThan(8540); expect(w.b[1]).toBeLessThan(8600); // and at W3's
  });
  it('a wall square to its host stays attached and follows the host when it moves', () => {
    const { s, t } = outline();
    t.up(pi([460, 4000], { wall: 'W4', side: 1 }));
    t.up(pi([11540, 4000], { wall: 'W2', side: -1 }));
    t.endChain();
    t.up(pi([6000, 4075], { wall: 'W5', side: 1 }));
    t.move(pi([6000, 6000])); expect(t.toWall()).toBeNull();
    t.endChain();
    s.run('floorplan.moveWall', { wall: 'W5', delta: 500 });
    expect(wall(s.sol(), 'W6').a[1]).toBe(4560);
  });
});

/** The outline with a partition across (W5), a T partition (W6, attached to W5 and W3), three rooms and a door. */
function house() {
  const { s, t } = outline();
  t.up(pi([460, 4000], { wall: 'W4', side: 1 })); t.up(pi([11540, 4000], { wall: 'W2', side: -1 })); t.endChain();
  t.up(pi([6000, 4075], { wall: 'W5', side: 1 })); t.move(pi([6000, 6000])); t.toWall(); t.endChain();
  s.run('floorplan.addRoom', { number: 1, name: 'Living', seed: [3000, 2000] });
  s.run('floorplan.addRoom', { number: 2, name: 'Kitchen', seed: [3000, 6000] });
  s.run('floorplan.addRoom', { number: 3, name: 'Bedroom', seed: [9000, 6000] });
  s.run('floorplan.addOpening', { host: 'W5', kind: 'door', along: 2000, width: 900, sill: 0, head: 2070, swing: 'L', side: 1 });
  s.run('floorplan.addOpening', { host: 'W2', kind: 'window', along: 6000, width: 1200, sill: 850, head: 2350 });
  return s;
}
const hingeOf = (sol: PlanSolution, id: string): Pt => {
  const o = sol.openings.find(x => x.id === id)!, w = wall(sol, o.host);
  const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), d = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L];
  const along = o.swing === 'R' ? o.along.v + o.width.v : o.along.v;
  // a point 100 mm off the hinge on the leaf side (+1 = +y for a horizontal host, kernel side convention)
  return [Math.round(w.a[0] + d[0] * along), Math.round(w.a[1] + d[1] * along + (o.side ?? 1) * 100)];
};

describe('Mirror keeps rooms', () => {
  it('mirroring the whole house keeps every room area, the exterior faces outside and the joins', () => {
    const s = house(), before = s.sol();
    expect(before.problems.filter(p => p.severity === 'error')).toEqual([]);
    s.ctx.select([...before.walls.map(w => w.id), ...before.rooms.map(r => r.id)]);
    const m = new TransformTool(s.ctx, 'mirror');
    m.up(pi([20000, 0])); m.up(pi([20000, 10000]));
    const after = s.sol();
    expect(areas(after)).toEqual(areas(before));
    // the building outline is the exact mirror image: 28 000 … 40 000 (was: grew by the wall thickness)
    expect(bbox(after.walls.flatMap(w => w.outline))).toEqual([28000, 0, 40000, 9000]);
    // insulation stays outside: W2 (now the left wall) has its insulation layer at the smaller x
    const w2 = wall(after, 'W2'), ins = w2.layers.find(l => l.fn === 'insulation')!, core = w2.layers.find(l => l.fn === 'core')!;
    expect(Math.min(...ins.outline.map(p => p[0]))).toBeLessThan(Math.min(...core.outline.map(p => p[0])));
    // attached ends between mirrored walls stay attached
    expect(s.pp().walls.walls.find(w => w.id === 'W6')!.start).toMatchObject({ attach: { wall: 'W5' } });
    expect(after.problems.filter(p => p.severity === 'error')).toEqual([]);
  });
  it('the door hinge goes to the mirror image of its jamb, the leaf stays on the mirrored side', () => {
    const s = house(), before = s.sol(), d0 = before.openings.find(o => o.kind === 'door')!;
    const hinge0 = hingeOf(before, d0.id);
    s.ctx.select(before.walls.map(w => w.id));
    s.run('floorplan.transform', { ids: before.walls.map(w => w.id), op: 'mirror', axis: { a: [20000, 0], b: [20000, 10000] } });
    const hinge1 = hingeOf(s.sol(), d0.id);
    expect(hinge1).toEqual([40000 - hinge0[0], hinge0[1]]);
  });
  it('rotating the house by 90° and 180° keeps every room area and the outline size', () => {
    for (const angleDeg of [90, 180, -90]) {
      const s = house(), before = s.sol();
      s.run('floorplan.transform', { ids: [...before.walls.map(w => w.id), ...before.rooms.map(r => r.id)], op: 'rotate', about: [0, 0], angleDeg });
      const after = s.sol(), b = bbox(after.walls.flatMap(w => w.outline));
      expect(areas(after)).toEqual(areas(before));
      expect([b[2] - b[0], b[3] - b[1]].sort((x, y) => x - y)).toEqual([9000, 12000]);
    }
  });
  it('a copy keeps the joins between the copied walls and openings placed from a room corner', () => {
    const s = house();
    s.run('floorplan.setOpeningFromCorner', { opening: s.pp().openings.openings.find(o => o.kind === 'window')!.id, corner: 'R03.N2', offset: 750 });
    const before = s.sol(), win = before.openings.find(o => o.kind === 'window')!;
    s.run('floorplan.transform', { ids: before.walls.map(w => w.id), op: 'copy', dx: 20000, dy: 0 });
    const pp = s.pp(), copies = pp.walls.walls.slice(before.walls.length);
    expect(copies[4].start).toMatchObject({ attach: { wall: copies[3].id } });   // W5's copy on W4's copy
    expect(copies[5].start).toMatchObject({ attach: { wall: copies[4].id } });   // W6's copy on W5's copy
    const winCopy = s.sol().openings.find(o => o.kind === 'window' && o.id !== win.id)!;
    expect(winCopy.along.v).toBeCloseTo(win.along.v, 1);
  });
});

describe('review findings', () => {
  it('rotating by 30° keeps every room (attached ends of walls that turn slanted become points)', () => {
    const s = house(), before = s.sol();
    s.run('floorplan.transform', { ids: [...before.walls.map(w => w.id), ...before.rooms.map(r => r.id)], op: 'rotate', about: [0, 0], angleDeg: 30 });
    const after = s.sol();
    expect(after.problems.filter(p => p.severity === 'error')).toEqual([]);
    expect(areas(after).map(a => Math.round(a * 10))).toEqual(areas(before).map(a => Math.round(a * 10)));
  });
  it('mirroring one wall about its own line leaves an unselected wall attached to the face that looks at it', () => {
    const s = house();
    const y0 = wall(s.sol(), 'W6').a[1];
    s.run('floorplan.transform', { ids: ['W5'], op: 'mirror', axis: { a: [0, 4000], b: [1, 4000] } });
    expect(wall(s.sol(), 'W6').a[1]).toBe(y0);
  });
  it('a slanted wall ending on a face near a corner stays inside the building', () => {
    const { s, t } = outline();
    t.up(pi([3000, 2840])); t.up(pi([460, 300], { wall: 'W4', side: 1 })); t.endChain();
    const w = s.sol().walls.at(-1)!;
    expect(Math.min(...w.outline.map(p => p[1]))).toBeGreaterThanOrEqual(0);
  });
  it('a separator clicked just outside the building is trimmed back to the wall, without a warning', () => {
    const { s } = outline();
    s.run('floorplan.addRoom', { number: 1, name: 'Open plan', seed: [3000, 3000] });
    const t = new SeparatorTool(s.ctx, () => storedSeparators(s.c.parts));
    t.up(pi([460, 5000])); t.up(pi([12300, 5000]));
    expect(storedSeparators(s.c.parts)[0].b[0]).toBeLessThanOrEqual(12000);
    expect(s.notes).toEqual([]);
    expect(s.sol().rooms).toHaveLength(2);
  });
});

describe('room separator: kitchen and living room without a wall', () => {
  it('a line drawn across an open room divides it into two rooms; the room keeps the larger part', () => {
    const { s } = outline();
    s.run('floorplan.addRoom', { number: 1, name: 'Living + kitchen', seed: [3000, 3000] });
    const t = new SeparatorTool(s.ctx, () => storedSeparators(s.c.parts));
    t.up(pi([4000, 460])); t.up(pi([4000, 8540]));
    const sol = s.sol();
    expect(sol.rooms).toHaveLength(2);
    expect(sol.rooms.find(r => r.name === 'Living + kitchen')!.area_m2.v).toBeGreaterThan(sol.rooms.find(r => r.name !== 'Living + kitchen')!.area_m2.v);
    expect(areas(sol).reduce((a, b) => a + b, 0)).toBeCloseTo(11.08 * 8.08, 1);    // the line has no thickness
    // deleting the line joins them again
    s.run('floorplan.deleteElements', { ids: [storedSeparators(s.c.parts)[0].id] });
    expect(s.sol().rooms).toHaveLength(1);
  });
  it('an end that stops in the open room is carried on to the next wall; a typed length works like the wall tool', () => {
    const { s } = outline();
    s.run('floorplan.addRoom', { number: 1, name: 'Open plan', seed: [3000, 3000] });
    const t = new SeparatorTool(s.ctx, () => storedSeparators(s.c.parts));
    t.up(pi([460, 5000])); t.move(pi([3000, 5000]));
    expect(t.submit({ length: '6000' })).toBeNull();           // stops at x = 6460, in the room
    const sep = storedSeparators(s.c.parts)[0];
    expect(sep.a).toEqual([460, 5000]);
    expect(sep.b[0]).toBeGreaterThan(11500);                          // reached W2
    expect(s.sol().rooms).toHaveLength(2);
    expect(reachWalls(s.sol(), [], [-5000, -5000], [-6000, -5000]).free).toBe(2);   // outside, nothing to reach
  });
  it('is drawn dashed and can be picked, and moves with Mirror', () => {
    const { s } = outline();
    s.run('floorplan.addSeparator', { a: [4000, 460], b: [4000, 8540] });
    const list = buildPlanDisplay(s.sol(), { urn: id => id, locale: 'en', separators: storedSeparators(s.c.parts) });
    const layer = list.layers.find(l => l.id === 'separators')!;
    expect(layer.items[0]).toMatchObject({ id: 'X1', k: 'path' });
    s.run('floorplan.transform', { ids: ['X1'], op: 'mirror', axis: { a: [6000, 0], b: [6000, 1] } });
    expect(storedSeparators(s.c.parts)[0].a).toEqual([8000, 460]);
  });
});
