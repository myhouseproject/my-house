// Wall geometry fixes found while redrawing a plan (synthetic houses only): axis position of every wall (B4) with an
// unambiguous absolute / relative entry (M11), ends that attach to the wall they start or end on (B5), typed length
// keeps the attached wall in place (B6), "To wall" stops at the near face (M12), exact mirror (B8), positions along
// a wall measured from the wall's start as drawn (M13) and room separators drawn with a tool (L1).
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { planParts, solveParts } from './plan-model';
import type { PlanSolution } from '../../kernel';
import { drive, SpatialIndex, type Emitted, type Pt } from '../../sdk/ui';
import { buildPlanDisplay } from './editor/display';
import { OPENING_PRESETS, WALL_TYPES } from './editor/presets';
import type { PlanToolCtx, ToolOptions } from './editor/tools/context';
import { WallTool } from './editor/tools/wall';
import { SelectTool } from './editor/tools/select';
import { OpeningTool } from './editor/tools/opening';
import { SeparatorTool } from './editor/tools/separator';
import { alongToLegacy, faceOffset, frame, legacyAlong, openingSpan } from './editor/plan';
import { toNextWall } from './editor/walldraw';
import { alongCommand, axisCommand, axisParse } from './editor/PropsPane';
import { listGroups } from './editor/ListPane';
import { doorStrokes } from './doorSymbol';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'en' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never) });
const send = (c: LoadedComponent, cmds: Emitted[]) => cmds.reduce((x, m) => run(x, m.type, m.payload), c);
const sol = (c: LoadedComponent): PlanSolution => solveParts(c.parts, c.component.settings).solution;
const wall = (c: LoadedComponent, id: string) => sol(c).walls.find(w => w.id === id)!;
const stored = (c: LoadedComponent, id: string) => planParts(c.parts).walls.walls.find(w => w.id === id)!;
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!;
const DZ = WALL_TYPES.find(t => t.id === 'DZ-12')!;

/** 10 × 8 m outline on the wall axes: Z1 top, Z2 right (drawn downward), Z3 bottom, Z4 left. */
function outline(): LoadedComponent {
  let c = empty();
  const pts: Pt[] = [[0, 0], [10000, 0], [10000, 8000], [0, 8000]];
  for (let i = 0; i < 4; i++) c = run(c, 'floorplan.addWall', { id: `Z${i + 1}`, kind: 'exterior', type: EXT.id, a: pts[i], b: pts[(i + 1) % 4] });
  return c;
}
/** A general wall (no axis in the model) that runs straight down at x: drawn oblique, then its end moved. */
function generalDown(c: LoadedComponent, id: string, x: number, y0 = 1500, y1 = 6000): LoadedComponent {
  c = run(c, 'floorplan.addWall', { id, kind: 'partition', type: 'DZ-12', a: [x, y0], b: [x + 700, y1] });
  return run(c, 'floorplan.setWallEnd', { wall: id, end: 'end', at: [x, y1] });
}

function fakeCtx(s: PlanSolution, over: Partial<ToolOptions> = {}, selection: string[] = []) {
  const sent: Emitted[] = [];
  const index = SpatialIndex.of(buildPlanDisplay(s, { urn: id => id, locale: 'en' }), 10);
  const ctx: PlanToolCtx = {
    sol: () => s, selection: () => selection, select: ids => { selection = ids; }, emit: c => sent.push(c),
    pick: at => index.pick(at, 20).map(h => h.id), pickBox: (b, m) => index.inBox(b, m),
    tol: () => 20, preview: () => {}, notify: () => {}, locale: () => 'en',
    options: () => ({ wallType: EXT, location: 'axis', opening: OPENING_PRESETS[0], roomName: '', ...over }),
  };
  return { ctx, sent };
}

describe('B4 / M11: axis position', () => {
  it('a general wall drawn downward has an axis position: an absolute value moves it there, + moves it right', () => {
    const c = generalDown(outline(), 'G1', 4000);
    expect(stored(c, 'G1').axis).toBeUndefined();
    const at = run(c, 'floorplan.setWallLine', { wall: 'G1', value: 4600 });          // was: refused (no axis wall)
    expect(wall(at, 'G1').a[0]).toBe(4600);
    expect(wall(at, 'G1').b[0]).toBe(4600);
    const plus = send(c, [axisCommand('G1', 4000, 500, true, '+500')]);
    expect(wall(plus, 'G1').a[0]).toBe(4500);
    // the editor's sides are the kernel's: side +1 of a general wall drawn downward is −x
    expect(frame(wall(c, 'G1')).n).toEqual([-1, 0]);
    // the canvas value box: +500 moves right as well
    const f = fakeCtx(sol(c), {}, ['G1']), t = new SelectTool(f.ctx);
    expect(t.submit({ move: '+500' }, 'en')).toBeNull();
    expect(wall(send(c, f.sent), 'G1').a[0]).toBe(4500);
  });
  it('a wall snapped at both ends a fraction off the axis is an axis wall: both ends attach, the axis position works', () => {
    let c = run(outline(), 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000.4, 8000],
      snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
    expect(stored(c, 'P1')).toMatchObject({ axis: 'y', start: { attach: { wall: 'Z1' } }, end: { attach: { wall: 'Z3' } } });
    expect(wall(run(c, 'floorplan.setWallLine', { wall: 'P1', value: 5000 }), 'P1').a[0]).toBe(5000);
    const y0 = wall(c, 'P1').a[1];
    c = run(c, 'floorplan.setWallLine', { wall: 'Z1', value: -1000 });
    expect(wall(c, 'P1').a[1]).toBeCloseTo(y0 - 1000, 1);                              // the start follows Z1
  });
  it('M11: a negative axis position is absolute; a distance is typed only with "Move by" on', () => {
    expect(axisParse(false)('-1200', 'mm')).toMatchObject({ ok: true, mm: -1200, relative: false });
    expect(axisParse(false)('+300', 'mm')).toMatchObject({ ok: true, mm: 300, relative: false });
    expect(axisParse(true)('500', 'mm')).toMatchObject({ ok: true, mm: 500, relative: true });
    expect(axisParse(true)('-50', 'cm')).toMatchObject({ ok: true, mm: -500, relative: true });
    const c = send(outline(), [axisCommand('Z4', 0, -1200, false, '-1200')]);
    expect(wall(c, 'Z4').a[0]).toBe(-1200);
    expect(wall(send(outline(), [axisCommand('Z4', 0, -1200, true, '-1200')]), 'Z4').a[0]).toBe(-1200);
  });
});

describe('B5: drawn ends attach to the wall they lie on', () => {
  it('a chain started inside a wall (no face snap) attaches its start; the wall follows when that wall moves', () => {
    const c0 = outline(), f = fakeCtx(sol(c0), { wallType: DZ });
    const t = new WallTool(f.ctx);
    drive(t, [['up', [5000, 30]], ['up', [5000, 4000]]]);
    expect(f.sent[0].payload).toMatchObject({ snapA: { wall: 'Z1', side: 1, face: 'core' } });
    const c = send(c0, f.sent), id = f.sent[0].payload.id as string;
    const moved = run(c, 'floorplan.setWallLine', { wall: 'Z1', value: -1000 });
    expect(wall(moved, id).a[1]).toBeCloseTo(wall(c, id).a[1] - 1000, 1);
  });
  it('a chain started on an exterior corner keeps the wall on the building side (no 0.5 m step outside)', () => {
    const c0 = outline(), s = sol(c0), z1 = wall(c0, 'Z1'), z4 = wall(c0, 'Z4');
    const ys = z1.outline.map(p => p[1]), top = Math.min(...ys), bottom = Math.max(...ys), left = Math.min(...z4.outline.map(p => p[0]));
    const f = fakeCtx(s, { location: 'finish:out' }), t = new WallTool(f.ctx);
    drive(t, [['up', [left, top]], ['up', [left - 4000, top]]]);
    const w = sol(send(c0, f.sent)).walls.find(x => x.id === f.sent[0].payload.id)!, wy = w.outline.map(p => p[1]);
    expect(Math.min(...wy)).toBeCloseTo(top, 0);
    expect(Math.max(...wy)).toBeCloseTo(bottom, 0);
  });
});

describe('B6: typed length of a wall attached to another wall', () => {
  const house = () => {
    let c = outline();
    c = run(c, 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000], snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
    return run(c, 'floorplan.addWall', { id: 'P2', kind: 'partition', type: 'DZ-12', a: [4000, 3000], b: [10000, 3000], snapA: { wall: 'P1', side: 1, face: 'core' }, snapB: { wall: 'Z2', side: -1, face: 'core' } });
  };
  it('shortening at the attached end keeps the other wall in place and detaches the end', () => {
    const c = house(), L = wall(c, 'P2').length.v;
    const d = run(c, 'floorplan.setWallEnd', { wall: 'P2', end: 'start', length: L - 1000 });
    expect(wall(d, 'P1').a).toEqual(wall(c, 'P1').a);                                 // was: P1 dragged 1 m east
    expect(wall(d, 'P2').length.v).toBeCloseTo(L - 1000, 0);
    expect(stored(d, 'P2').start).toHaveProperty('at');
  });
  it('an end that now lies in another wall attaches to it; the other wall does not move', () => {
    let c = house();
    c = run(c, 'floorplan.addWall', { id: 'P3', kind: 'partition', type: 'DZ-12', a: [6000, 1000], b: [6000, 2500] });
    const p2 = wall(c, 'P2').a;
    const d = run(c, 'floorplan.setWallEnd', { wall: 'P3', end: 'end', length: 2000 });
    expect(stored(d, 'P3').end).toEqual({ attach: { wall: 'P2', side: -1, face: 'core' } });
    expect(wall(d, 'P2').a).toEqual(p2);
    expect(Math.max(wall(d, 'P3').a[1], wall(d, 'P3').b[1])).toBeCloseTo(3000 - 60, 0);   // stops at P2's near face
  });
});

describe('M12: "To wall" stops at the near face of the first wall hit', () => {
  it('a general host drawn downward: the end stops at the face towards the start, not the far one', () => {
    const c0 = generalDown(outline(), 'G1', 7000, 1000, 7000), s = sol(c0);
    const hit = toNextWall(s, [5000, 4000], [1, 0])!;
    expect(hit.wall).toBe('G1');
    expect(hit.at[0]).toBeCloseTo(7000 - 60, 0);
    const c = run(c0, 'floorplan.addWall', { id: 'P9', kind: 'partition', type: 'DZ-12', a: [5000, 4000], b: hit.at, snapB: hit.snap });
    expect(Math.max(wall(c, 'P9').a[0], wall(c, 'P9').b[0])).toBeCloseTo(7000 - 60, 0);   // was: 7060 (far face)
  });
});

describe('M13: positions along a wall are measured from its start as drawn', () => {
  const plan = () => {
    let c = run(outline(), 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000] });   // ends on the Z1 / Z3 axes
    c = run(c, 'floorplan.addRoom', { number: 1, name: 'Hall', seed: [2000, 4000] });
    c = run(c, 'floorplan.addRoom', { number: 2, name: 'Kitchen', seed: [7000, 4000] });
    return run(c, 'floorplan.addOpening', { id: 'D1', host: 'P1', kind: 'door', along: 1000, width: 900, sill: 0, head: 2000, swing: 'L', side: 1 });
  };
  it('the door symbol, the gap and the typed value agree', () => {
    const c = plan(), s = sol(c), o = s.openings[0], host = wall(c, 'P1');
    expect(host.a[1]).toBeGreaterThan(0);                                              // drawn from the Z1 face
    const span = openingSpan(s, o)!;
    expect(span.s[1]).toBeCloseTo(Math.min(...o.gap.map(p => p[1])), 1);                 // was: 120 mm lower than the gap
    expect(legacyAlong(host, o.along.v)).toBeCloseTo(1000 - host.a[1], 1);
    expect(alongToLegacy(host, legacyAlong(host, 1000))).toBeCloseTo(1000, 6);
  });
  it('the door tool places the door where it shows it', () => {
    const c0 = run(plan(), 'floorplan.deleteElements', { ids: ['D1'] }), f = fakeCtx(sol(c0), { opening: OPENING_PRESETS.find(p => p.kind === 'door')! });
    const t = new OpeningTool(f.ctx), w = f.ctx.options().opening.width;
    drive(t, [['up', [4000, 3000], { hit: 'P1' }]]);
    const g = sol(send(c0, f.sent)).openings[0].gap.map(p => p[1]);
    expect((Math.min(...g) + Math.max(...g)) / 2).toBeCloseTo(3000, -1);
    expect(Math.max(...g) - Math.min(...g)).toBeCloseTo(w, 0);
  });
  it('List pane: room names next to an opening follow renames and the door position', () => {
    let c = plan();
    expect(listGroups(sol(c), 'en').find(g => g.id === 'doors')!.rows[0].label).toBe('D1, Hall, Kitchen');
    c = run(c, 'floorplan.setRoom', { room: 'R02', name: 'Dining' });
    expect(listGroups(sol(c), 'en').find(g => g.id === 'doors')!.rows[0].label).toBe('D1, Hall, Dining');
  });
});

describe('B8: mirror is exact', () => {
  /** 12 × 9 m house on the exterior face (asymmetric exterior type), a partition attached at both ends, a wall
   *  attached to the partition, windows, doors, two rooms and a room separator in the larger one. */
  function house(): LoadedComponent {
    let c = empty();
    const pts = [[0, 0], [12000, 0], [12000, 9000], [0, 9000]];
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], hor = a[1] === b[1], kSide = hor ? (b[0] > a[0] ? 1 : -1) : (b[1] > a[1] ? -1 : 1);
      c = run(c, 'floorplan.addWall', { id: `Z${i + 1}`, kind: 'exterior', type: kSide === 1 ? `${EXT.id}~` : EXT.id, a, b, reference: `finish:${-kSide}` });
    }
    c = run(c, 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [7000, 0], b: [7000, 9000], snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
    c = run(c, 'floorplan.addWall', { id: 'P2', kind: 'partition', type: 'DZ-12', a: [7000, 5000], b: [12000, 5000], reference: 'core:1', snapA: { wall: 'P1', side: 1, face: 'core' }, snapB: { wall: 'Z2', side: -1, face: 'core' } });
    c = run(c, 'floorplan.addRoom', { number: 1, name: 'Living', seed: [3000, 2000] });
    c = run(c, 'floorplan.addRoom', { number: 2, name: 'Garage', seed: [9500, 2000] });
    c = run(c, 'floorplan.addRoom', { number: 3, name: 'Store', seed: [9500, 7000] });
    c = run(c, 'floorplan.addSeparator', { a: [0, 6000], b: [7000, 6000] });
    for (const [host, along, w] of [['Z1', 1500, 1500], ['Z2', 3000, 900], ['Z4', 3000, 1500]] as const)
      c = run(c, 'floorplan.addOpening', { host, kind: 'window', along, width: w, sill: 850, head: 2350 });
    c = run(c, 'floorplan.addOpening', { host: 'Z3', kind: 'door', along: 6500, width: 1000, sill: 0, head: 2150, swing: 'L', side: -1 });
    c = run(c, 'floorplan.addOpening', { host: 'P1', kind: 'door', along: 1000, width: 900, sill: 0, head: 2070, swing: 'R', side: 1 });
    return run(c, 'floorplan.addOpening', { host: 'P2', kind: 'door', along: 1500, width: 800, sill: 0, head: 2070, swing: 'L', side: 1 });
  }
  const X = 20000, M = (p: Pt): string => `${Math.round(2 * X - p[0])},${Math.round(p[1])}`, K = (p: Pt) => `${Math.round(p[0])},${Math.round(p[1])}`;
  const leaf = (s: PlanSolution, id: string) => {
    const o = s.openings.find(x => x.id === id)!, sp = openingSpan(s, o)!, f = frame(sp.host);
    return doorStrokes({ s: sp.s, e: sp.e, dir: f.dir, n: f.n, faceOff: sd => faceOffset(sp.host, sd) }, o)[0].pts as Pt[];
  };
  it('walls, openings, door leaves, rooms and the separator land exactly mirrored', () => {
    const c0 = house(), s0 = sol(c0);
    expect(s0.rooms.length).toBeGreaterThanOrEqual(3);
    const ids = [...s0.walls, ...s0.openings, ...s0.rooms].map(x => x.id);              // as "Select all" without the separator
    const c = run(c0, 'floorplan.transform', { ids, op: 'mirror', axis: { a: [X, 0], b: [X, 1] } }), s = sol(c);
    expect(s.problems.filter(p => p.severity === 'error')).toEqual([]);
    for (const w of s0.walls) expect(s.walls.find(x => x.id === w.id)!.outline.map(K).sort()).toEqual(w.outline.map(M).sort());
    for (const o of s0.openings) expect(s.openings.find(x => x.id === o.id)!.gap.map(K).sort()).toEqual(o.gap.map(M).sort());
    for (const id of ['D1', 'D2', 'D3']) expect(leaf(s, id).map(K)).toEqual(leaf(s0, id).map(M));
    expect(s.rooms.map(r => [r.id, r.area_m2.v]).sort()).toEqual(s0.rooms.map(r => [r.id, r.area_m2.v]).sort());
    for (const r of s0.rooms) expect(s.rooms.find(x => x.id === r.id)!.polygon.map(K).sort()).toEqual(r.polygon.map(M).sort());
    const sep = planParts(c.parts).rooms.separators[0];
    expect([sep.a, sep.b].map(K).sort()).toEqual([[0, 6000], [7000, 6000]].map(p => M(p as Pt)).sort());
    // the attached walls stay attached
    expect(stored(c, 'P2').start).toEqual({ attach: expect.objectContaining({ wall: 'P1' }) });
  });
});

describe('L1: room separator tool', () => {
  it('two clicks (or a typed length) add a separator; the cut-off part becomes a room; Delete merges them back', () => {
    let c0 = run(outline(), 'floorplan.addRoom', { number: 1, name: 'Living', seed: [3000, 3000] });
    const f = fakeCtx(sol(c0)), t = new SeparatorTool(f.ctx), ys = sol(c0).rooms[0].polygon.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    expect(t.busy()).toBe(false);
    drive(t, [['up', [6000, y0]], ['move', [6000, 3000]]]);                                // on the inner face of Z1
    expect(t.busy()).toBe(true);
    expect(t.fields().map(x => x.id)).toEqual(['length', 'angle']);
    expect(t.submit({ length: String(y1 - y0), angle: '-90' }, 'en')).toBeNull();          // to the inner face of Z3
    expect(f.sent).toEqual([{ type: 'floorplan.addSeparator', payload: { a: [6000, y0], b: [6000, y1] } }]);
    c0 = send(c0, f.sent);
    expect(sol(c0).rooms).toHaveLength(2);
    const id = planParts(c0.parts).rooms.separators[0].id;
    expect(sol(run(c0, 'floorplan.deleteElements', { ids: [id] })).rooms).toHaveLength(1);
    expect(t.busy()).toBe(false);
    drive(t, [['up', [1000, 1000]]]);
    expect(t.cancel()).toBe(true);
  });
  it('the plan shows separators as pickable dashed lines', () => {
    const c = run(run(outline(), 'floorplan.addRoom', { number: 1, name: 'Living', seed: [3000, 3000] }), 'floorplan.addSeparator', { a: [6000, 0], b: [6000, 8000] });
    const seps = planParts(c.parts).rooms.separators;
    const d = buildPlanDisplay(sol(c), { urn: x => x, locale: 'en', separators: seps });
    const layer = d.layers.find(l => l.id === 'separators')!;
    expect(layer.items).toMatchObject([{ k: 'path', id: seps[0].id, style: { dash: [8, 4] } }]);
    expect(SpatialIndex.of(d, 10).pick([6000, 4000], 20).map(h => h.id)).toContain(seps[0].id);
  });
});

describe('B6: a typed length at an L corner still moves the corner', () => {
  it('lengthening the top wall of an outline by 200 mm gives 200 mm more (the corner wall follows, no re-attach)', () => {
    const c = outline(), L = wall(c, 'Z1').length.v;
    const d = run(c, 'floorplan.setWallEnd', { wall: 'Z1', end: 'end', length: L + 200 });
    expect(wall(d, 'Z1').length.v).toBeCloseTo(L + 200, 0);
    expect(stored(d, 'Z1').end).toHaveProperty('at');
    expect(wall(d, 'Z2').a[0]).toBeCloseTo(10200, 0);
  });
});

describe('review fixes', () => {
  const withP1 = () => run(outline(), 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [4000, 0], b: [4000, 8000], snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
  it('1: turning only Z1 over in place (rotate 180° about its centre, mirror about its own line) leaves the attached P1 where it is', () => {
    const c = withP1(), p1 = wall(c, 'P1');
    for (const pl of [{ op: 'rotate', angleDeg: 180, about: [5000, 0] }, { op: 'mirror', axis: { a: [0, 0], b: [10000, 0] } }]) {
      const d = run(c, 'floorplan.transform', { ids: ['Z1'], ...pl });
      expect(stored(d, 'P1').start).toEqual({ attach: { wall: 'Z1', side: 1, face: 'core' } });
      expect(wall(d, 'P1').a).toEqual(p1.a);
      expect(wall(d, 'P1').b).toEqual(p1.b);
    }
  });
  it('2: rotating everything by 45° and back restores the walls, their types and the attached ends', () => {
    const c = withP1(), ids = sol(c).walls.map(w => w.id);
    const back = run(run(c, 'floorplan.transform', { ids, op: 'rotate', angleDeg: 45, about: [5000, 4000] }), 'floorplan.transform', { ids, op: 'rotate', angleDeg: -45, about: [5000, 4000] });
    for (const id of ids) {
      const a = stored(c, id), b = stored(back, id);
      expect([b.axis, b.line?.value, b.type, b.reference]).toEqual([a.axis, a.line?.value, a.type, a.reference]);
      expect(wall(back, id).outline.map(p => p.map(Math.round)).sort()).toEqual(wall(c, id).outline.map(p => p.map(Math.round)).sort());
    }
    expect(stored(back, 'P1').start).toEqual({ attach: { wall: 'Z1', side: 1, face: 'core' } });
    expect(stored(back, 'P1').end).toEqual({ attach: { wall: 'Z3', side: -1, face: 'core' } });
  });
  it('3: a +/− "Start along the wall" moves the opening and keeps its corner rule; an absolute value sets it', () => {
    let c = run(withP1(), 'floorplan.addRoom', { number: 1, name: 'Hall', seed: [2000, 4000] });
    c = run(c, 'floorplan.addOpening', { id: 'D1', host: 'P1', kind: 'door', along: 1000, width: 900, sill: 0, head: 2000 });
    c = run(c, 'floorplan.setOpeningFromCorner', { opening: 'D1', corner: 'R01.N1', offset: 500 });
    const host = wall(c, 'P1'), o = planParts(c.parts).openings.openings[0];
    const rel = alongCommand('D1', host, 50, true, '+50');
    expect(rel).toEqual({ type: 'floorplan.moveOpening', payload: { opening: 'D1', delta: 50 } });
    const d = send(c, [rel]), o2 = planParts(d.parts).openings.openings[0];
    expect(o2.corner).toEqual(expect.objectContaining({ corner: o.corner!.corner, offset: expect.objectContaining({ value: 550 }) }));
    expect(o2.corner!.offset.claims.at(-1)).not.toHaveProperty('expression');
    expect(alongCommand('D1', host, 2000, false, '2000')).toMatchObject({ type: 'floorplan.setOpeningParam', payload: { param: 'along', value: alongToLegacy(host, 2000) } });
  });
  it('4: a room made by a split is called "Room" (Polish plans keep "Pomieszczenie")', () => {
    const c = run(outline(), 'floorplan.addRoom', { number: 1, name: 'Living', seed: [3000, 3000] });
    expect(sol(run(c, 'floorplan.addSeparator', { a: [6000, 0], b: [6000, 8000] })).rooms.map(r => r.name).sort()).toEqual(['Living', 'Room']);
    const pl = { ...c, component: { ...c.component, settings: { locale: 'pl' } } } as LoadedComponent;
    expect(sol(run(pl, 'floorplan.addSeparator', { a: [6000, 0], b: [6000, 8000] })).rooms.map(r => r.name).sort()).toEqual(['Living', 'Pomieszczenie']);
  });
});
