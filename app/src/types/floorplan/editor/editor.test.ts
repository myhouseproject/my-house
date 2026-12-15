import { describe, expect, it } from 'vitest';
import type { PlanSolution } from '../../../kernel/api';
import { SpatialIndex, drive, renderSvg, type Emitted, type Pt } from '../../../sdk/ui';
import { demoParts } from '../fixtures';
import { buildPlanDisplay } from './display';
import { solvePlanView } from './fromLegacy';
import { regionAt } from './loops';
import { frame, neighbours, wallOf } from './plan';
import { OPENING_PRESETS, WALL_TYPES } from './presets';
import { planSnapSources } from './snapsource';
import type { PlanToolCtx, ToolOptions } from './tools/context';
import { DimensionTool, TextTool } from './tools/annotate';
import { OpeningTool } from './tools/opening';
import { RoomTool } from './tools/room';
import { SelectTool, snapWallDelta } from './tools/select';
import { MatchTool, TransformTool } from './tools/transform';
import { WallTool } from './tools/wall';
import { SnapEngine } from '../../../sdk/ui';
import { underlayPages, measureLines, measurementItems } from './overlays';
import { prepare } from './emit';

const sol = () => solvePlanView(demoParts(), { level: 'L0' });
const urn = (id: string) => `ws/plan#${id}`;

function fakeCtx(s: PlanSolution = sol(), over: Partial<ToolOptions> = {}) {
  const sent: Emitted[] = [];
  let selection: string[] = [];
  const previews: (Emitted | null)[] = [];
  const index = SpatialIndex.of(buildPlanDisplay(s, { urn: id => id, locale: 'en' }), 10);
  const ctx: PlanToolCtx = {
    sol: () => s, selection: () => selection, select: ids => { selection = ids; }, emit: c => sent.push(c),
    pick: at => index.pick(at, 20).map(h => h.id), pickBox: (b, m) => index.inBox(b, m),
    tol: () => 20, preview: c => previews.push(c), notify: () => {}, locale: () => 'en',
    options: () => ({ wallType: WALL_TYPES.find(w => w.id === 'DZ-12')!, location: 'axis', opening: OPENING_PRESETS.find(o => o.id === 'DRZWI-80')!, roomName: 'Kuchnia', ...over }),
  };
  return { ctx, sent, previews, sel: () => selection, setSel: (ids: string[]) => { selection = ids; } };
}

describe('kernel solution view', () => {
  it('kernel solution: side +1 at the larger coordinate, named room corners', () => {
    const s = sol();
    const p1 = wallOf(s, 'P1')!;
    expect(p1.a).toEqual([5000, 150]); expect(p1.b).toEqual([5000, 5850]);
    expect(p1.faces['core:1'].v).toBe(60);
    expect(frame(p1).n).toEqual([1, 0]);          // kernel convention: side +1 = larger x for Y walls
    expect(s.rooms.find(r => r.id === 'R01')!.area_m2.v).toBeCloseTo(4.79 * 5.7, 3);
    expect(s.rooms[0].corners[0]).toEqual({ name: 'N1', at: [4940, 150] });
  });
  it('finds facing neighbours with clear distances', () => {
    const s = sol(), nb = neighbours(s, wallOf(s, 'P1')!);
    expect(nb.map(n => [n.side, n.wall.id, n.distance])).toEqual([[-1, 'W', 4790], [1, 'E', 3790]]);
  });
});

describe('display list', () => {
  it('has URN pick ids, layers and a deterministic SVG', () => {
    const list = buildPlanDisplay(sol(), { urn, locale: 'pl' });
    expect(list.layers.map(l => l.id)).toEqual(['rooms', 'walls', 'openings', 'tags']);
    expect(list.layers[1].items.map(i => i.id)).toContain('ws/plan#P1');
    const svg = renderSvg(list);
    expect(svg).toBe(renderSvg(buildPlanDisplay(sol(), { urn, locale: 'pl' })));
    expect(svg).toContain('R01 · Pokój dzienny');
  });
  it('rebuilds 200 walls in < 8 ms (median of 15)', () => {
    const base = sol();
    const walls = Array.from({ length: 200 }, (_, i) => { const w = base.walls[i % base.walls.length], dx = (i % 20) * 10000, dy = Math.floor(i / 20) * 8000; return { ...w, id: 'W' + i, a: [w.a[0] + dx, w.a[1] + dy] as Pt, b: [w.b[0] + dx, w.b[1] + dy] as Pt, outline: w.outline.map(p => [p[0] + dx, p[1] + dy] as Pt) }; });
    const big: PlanSolution = { ...base, walls, rooms: Array.from({ length: 60 }, (_, i) => ({ ...base.rooms[i % 2], id: 'R' + i })) };
    const times: number[] = [];
    for (let k = 0; k < 15; k++) { const t0 = performance.now(); buildPlanDisplay(big, { urn, locale: 'pl' }); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    expect(times[7]).toBeLessThan(process.env.CI ? 16 : 8); // shared CI runners vary ~2×; the real budget is checked by the bench job
  });
  it('ghost level is drawn at 15 % and not pickable; measurements show Δ beyond tolerance', () => {
    const s = sol();
    const lines = measureLines({ measurements: [{ connectorId: 'k1', payload: { readings: [{ key: 'm1', label: 'R01 width', value_mm: 4780, status: 'measured', between: [{ wall: 'W', side: 1 }, { wall: 'P1', side: -1 }] }] } }] }, s);
    expect(lines[0].model).toBeCloseTo(4790); expect(lines[0].delta).toBeCloseTo(10);
    const items = measurementItems(lines, urn, 5, 'pl');
    expect(items.some(i => i.id === urn('meas:m1'))).toBe(true);
    expect(measurementItems(lines, urn, 20, 'pl').some(i => i.id)).toBe(false);
    const list = buildPlanDisplay(s, { urn, locale: 'pl', ghost: s });
    expect(list.layers[0]).toMatchObject({ id: 'ghost', opacity: 0.15, pickable: false });
  });
  it('reads a ScaledUnderlay payload (Mat3 px→mm) as a locked image layer', () => {
    const pages = underlayPages({ underlay: [{ connectorId: 'u', payload: { blob: 'blobs/a.png', page: 1, transform: [2, 0, 100, 0, 2, 50, 0, 0, 1], opacity: 0.4, calibration: {}, width_px: 800, height_px: 600 } }] });
    expect(pages[0].transform).toEqual([2, 0, 0, 2, 100, 50]);
    const list = buildPlanDisplay(sol(), { urn, locale: 'pl', underlay: [{ k: 'image', src: 'x', width: 800, height: 600, transform: pages[0].transform }] });
    expect(list.layers[0]).toMatchObject({ id: 'underlay', pickable: false, opacity: 0.4 });
  });
});

describe('select / move tool', () => {
  it('drag a wall commits one moveWall on pointer-up with a face-aligned / 10 mm snapped delta', () => {
    const f = fakeCtx();
    const t = new SelectTool(f.ctx);
    drive(t, [['down', [5000, 3000], { hit: 'P1' }], ['move', [5033, 3100], { hit: 'P1' }], ['move', [5047, 3100]], ['up', [5047, 3100]]]);
    expect(f.sent).toEqual([{ type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 50 } }]);
    expect(f.previews.at(-1)).toBeNull();
    expect(f.sel()).toEqual(['P1']);
  });
  it('typed delta during the drag replaces the drag; afterwards the last value stays editable', () => {
    const f = fakeCtx();
    const t = new SelectTool(f.ctx);
    drive(t, [['down', [5000, 3000], { hit: 'P1' }], ['move', [5100, 3000]]]);
    expect(t.fields()[0].id).toBe('delta');
    t.submit({ delta: '+52,6' }, 'pl');
    expect(f.sent.at(-1)).toEqual({ type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 52.6, expression: '+52,6' } });
    expect(t.fields()[0].id).toBe('redo');
    t.submit({ redo: '60' }, 'pl');
    expect(f.sent.at(-1)!.payload).toMatchObject({ wall: 'P1', delta: 7.4 });
  });
  it('with one wall selected: signed entry moves, unsigned sets the axis', () => {
    const f = fakeCtx(); f.setSel(['P1']);
    const t = new SelectTool(f.ctx);
    t.submit({ move: '-10cm' }, 'pl'); t.submit({ move: '4 950' }, 'pl');
    expect(f.sent).toEqual([{ type: 'floorplan.moveWall', payload: { wall: 'P1', delta: -100, expression: '-10cm' } }, { type: 'floorplan.setWallLine', payload: { wall: 'P1', value: 4950, expression: '4 950' } }]);
  });
  it('snaps to align with a parallel face', () => {
    const s = sol();
    // P1 core face +1 at 5060; E core face -1 at 8850 → aligning would need +3790; take a near value
    expect(snapWallDelta(s, 'P1', 3785, false, 20)).toBe(3790);
    expect(snapWallDelta(s, 'P1', 1234, false, 20)).toBe(1230);
    expect(snapWallDelta(s, 'P1', 1234, true, 20)).toBe(1234);
  });
  it('opening drag moves along the host', () => {
    const f = fakeCtx(); const t = new SelectTool(f.ctx);
    drive(t, [['down', [5000, 2900], { hit: 'D1' }], ['move', [5000, 3021]], ['up', [5000, 3021]]]);
    expect(f.sent).toEqual([{ type: 'floorplan.moveOpening', payload: { opening: 'D1', delta: 120 } }]);
  });
  it('click with shift adds, band selection window vs crossing', () => {
    const f = fakeCtx(); const t = new SelectTool(f.ctx);
    drive(t, [['down', [2000, 3000], { hit: 'R01' }], ['up', [2000, 3000], { hit: 'R01' }]]);
    drive(t, [['down', [7000, 3000], { hit: 'R02', shift: true }], ['up', [7000, 3000], { hit: 'R02', shift: true }]]);
    expect(f.sel()).toEqual(['R01', 'R02']);
    drive(t, [['down', [4800, -400], { hit: null }], ['move', [6000, 6400]], ['up', [6000, 6400]]]);
    expect(f.sel()).toEqual(['D1', 'P1']);
    drive(t, [['down', [5200, 1000], { hit: null }], ['move', [4800, 1100]], ['up', [4800, 1100]]]);
    expect(f.sel()).toEqual(['P1', 'R01', 'R02']);
  });
  it('read-only (#845): dragging a wall, an opening or a room and clicking a dimension each say why once, nothing is sent', () => {
    const f = fakeCtx(); let told = 0;
    f.ctx.readOnly = () => true; f.ctx.blocked = () => { told++; };
    const t = new SelectTool(f.ctx);
    drive(t, [['down', [5000, 3000], { hit: 'P1' }], ['move', [5100, 3000], { hit: 'P1' }], ['move', [5200, 3000]], ['up', [5200, 3000]]]);
    expect(told).toBe(1);
    drive(t, [['down', [5000, 2900], { hit: 'D1' }], ['move', [5000, 3021]], ['up', [5000, 3021]]]);
    drive(t, [['down', [2000, 3000], { hit: 'R01' }], ['move', [2300, 3000]], ['up', [2300, 3000]]]);
    expect(told).toBe(3);
    drive(t, [['down', [2000, 3000], { hit: 'R01' }], ['up', [2000, 3000], { hit: 'R01' }]]);   // a plain click selects, silently
    expect(told).toBe(3);
    expect(f.sel()).toEqual(['R01']);
    drive(t, [['down', [2500, 3000], { hit: 'dim:W:1' }], ['up', [2500, 3000], { hit: 'dim:W:1' }]]);
    expect(told).toBe(4);
    expect(t.dim).toBeNull();
    expect(f.sent).toEqual([]);
  });
  it('clicking a dimension and typing moves the lower-priority end (partition before structural)', () => {
    const f = fakeCtx(); f.setSel(['W']);
    const t = new SelectTool(f.ctx);
    drive(t, [['down', [2500, 3000], { hit: 'dim:W:1' }], ['up', [2500, 3000], { hit: 'dim:W:1' }]]);
    expect(t.dim).toMatchObject({ value: 4790, moving: 'b' });
    t.submit({ dim: '4800' }, 'pl');
    expect(f.sent).toEqual([{ type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 10, expression: '4800' } }]);
    drive(t, [['down', [2500, 3000], { hit: 'dim:W:1' }], ['up', [2500, 3000], { hit: 'dim:W:1' }]]);
    t.setMoving('a'); t.submit({ dim: '4800' }, 'pl');
    expect(f.sent.at(-1)!.payload).toMatchObject({ wall: 'W', delta: -10 });
  });
});

describe('wall tool', () => {
  it('click-chain with typed length and angle, ends snapped to faces carry snapA/snapB', () => {
    const f = fakeCtx(); const t = new WallTool(f.ctx);
    const face = { kind: 'onFace' as const, seg: { a: [0, 0] as Pt, b: [1, 0] as Pt, kind: 'face' as const, data: { wall: 'N', side: 1 as const, face: 'core' as const } } };
    drive(t, [['up', [2000, 150], { snap: { ...face, pt: [2000, 150], color: '', glyph: 'diamond', label: { pl: '', en: '' }, guides: [] } }], ['move', [2000, 1000]]]);
    expect(t.fields().map(x => x.id)).toEqual(['length', 'angle']);
    expect(t.submit({ length: '2,5m', angle: '270' }, 'pl')).toBeNull();
    expect(f.sent).toEqual([{ type: 'floorplan.addWall', payload: { id: 'W1', group: 'W1', kind: 'partition', type: 'DZ-12', a: [2000, 150], b: [2000, 2650], reference: 'axis', snapA: { wall: 'N', side: 1, face: 'core' } } }]);
    drive(t, [['up', [3000, 2650]]]);
    expect(f.sent[1].payload).toMatchObject({ id: 'W2', a: [2000, 2650], b: [3000, 2650] });
    drive(t, [['up', [3000, 2650]]]);     // click on the last point ends the chain
    expect(t.busy()).toBe(false);
    expect(t.fields()[0].id).toBe('fix');
    t.submit({ fix: '1200' }, 'pl');
    expect(f.sent.slice(2)).toEqual([   // one command (one undo): the end moves along the wall
      { type: 'floorplan.setWallEnd', payload: { wall: 'W2', end: 'end', length: 1200, expression: '1200' } },
    ]);
  });
  it('inference engine gives ortho and endpoint snaps for wall drawing', () => {
    const eng = new SnapEngine(planSnapSources(sol()));
    expect(eng.infer([9145, 6140], { tol: 20 })!.kind).toBe('endpoint');
    const s = eng.infer([3000, 2400], { tol: 20, from: [1000, 2000], ortho: true })!;
    expect(s.pt[1]).toBe(2000);
  });
});

describe('opening, room, transform, match, annotate tools', () => {
  it('opening: hover a wall, type offset from the corner → addOpening at that position', () => {
    const f = fakeCtx(); const t = new OpeningTool(f.ctx);
    drive(t, [['move', [2000, 6000], { hit: 'S' }]]);
    expect(t.fields().map(x => x.id)).toEqual(['offset', 'width']);
    expect(t.fields()[0].label.en).toContain('R01.N');
    t.submit({ offset: '750' }, 'en');
    expect(f.sent[0]).toMatchObject({ type: 'floorplan.addOpening', payload: { id: 'D2', host: 'S', kind: 'door', along: 1050, width: 900, sill: 0, head: 2070 } });
    expect(f.sent[1]).toMatchObject({ type: 'floorplan.setOpeningFromCorner', payload: { opening: 'D2', offset: 750, expression: '750' } });
  });
  it('opening: click places centred on the cursor (10 mm grid)', () => {
    const f = fakeCtx(); const t = new OpeningTool(f.ctx);
    drive(t, [['up', [3004, 0], { hit: 'N' }]]);
    expect(f.sent[0].payload).toMatchObject({ host: 'N', along: 2700, width: 900 });   // along from the host start (−150)
  });
  it('room: click inside a closed loop seeds a new room; inside an existing room selects it', () => {
    const s = sol(), noRooms: PlanSolution = { ...s, rooms: [] };
    expect(regionAt(noRooms, [2000, 3000])!.closed).toBe(true);
    expect(regionAt(noRooms, [2000, 3000])!.area_m2).toBeGreaterThan(26);
    expect(regionAt(noRooms, [-3000, 3000])?.closed ?? false).toBe(false);
    const f = fakeCtx(noRooms); const t = new RoomTool(f.ctx);
    drive(t, [['up', [2000, 3000]]]);
    expect(f.sent).toEqual([{ type: 'floorplan.addRoom', payload: { id: 'R01', number: 1, name: 'Kuchnia', seed: [2000, 3000] } }]);
    t.submit({ name: 'Salon', number: '7' });
    expect(f.sent[1]).toEqual({ type: 'floorplan.setRoom', payload: { room: 'R01', name: 'Salon', number: 7 } });
    const g = fakeCtx(); const t2 = new RoomTool(g.ctx);
    drive(t2, [['up', [7000, 3000]]]);
    expect(g.sent).toEqual([]); expect(g.sel()).toEqual(['R02']);
  });
  it('move / copy / rotate / mirror / array emit floorplan.transform with typed values', () => {
    const f = fakeCtx(); f.setSel(['P1', 'D1']);
    const mv = new TransformTool(f.ctx, 'move');
    drive(mv, [['up', [0, 0]], ['move', [100, 0]]]);
    mv.submit({ dist: '500' }, 'pl');
    const cp = new TransformTool(f.ctx, 'copy');
    drive(cp, [['up', [0, 0]], ['up', [0, 300]]]);
    const ro = new TransformTool(f.ctx, 'rotate');
    drive(ro, [['up', [1000, 1000]]]); ro.submit({ angle: '90' }, 'pl');
    const mi = new TransformTool(f.ctx, 'mirror');
    drive(mi, [['up', [0, 3000]], ['up', [9000, 3000]]]);
    const ar = new TransformTool(f.ctx, 'array');
    drive(ar, [['up', [0, 0]], ['move', [0, 10]]]); ar.submit({ dist: '1200', count: '4', angle: '0' }, 'pl');
    expect(f.sent.map(c => c.payload)).toEqual([
      { ids: ['P1', 'D1'], op: 'move', dx: 500, dy: 0 },
      { ids: ['P1', 'D1'], op: 'copy', dx: 0, dy: 300 },
      { ids: ['P1', 'D1'], op: 'rotate', about: [1000, 1000], angleDeg: 90 },
      { ids: ['P1', 'D1'], op: 'mirror', axis: { a: [0, 3000], b: [9000, 3000] } },
      { ids: ['P1', 'D1'], op: 'array', dx: 1200, dy: 0, count: 4 },
    ]);
  });
  it('#908: a wall moved past the parallel wall across the room asks first; the same move again does it', () => {
    const f = fakeCtx(), notes: string[] = []; f.ctx.notify = m => { notes.push(m); };
    f.setSel(['P1']);
    const mv = new TransformTool(f.ctx, 'move');
    drive(mv, [['up', [5000, 3000]], ['move', [4000, 3000]]]);
    mv.submit({ dist: '1000' }, 'en');                 // 1 m left: stays between the walls
    expect(f.sent).toHaveLength(1); expect(notes).toEqual([]);
    drive(mv, [['up', [5000, 3000]], ['move', [4000, 3000]]]);
    mv.submit({ dist: '7000' }, 'en');                 // 7 m left: past the left exterior wall
    expect(f.sent).toHaveLength(1);
    expect(notes[0]).toMatch(/takes P1 past \S+, to the other side/);
    mv.submit({ dist: '7000' }, 'en');                 // given again: done
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1].payload).toMatchObject({ op: 'move', dx: -7000, dy: 0 });
  });
  it('#908: a base point far from the selected wall is named', () => {
    const f = fakeCtx(), notes: string[] = []; f.ctx.notify = m => { notes.push(m); };
    f.setSel(['P1']);
    const mv = new TransformTool(f.ctx, 'move');
    drive(mv, [['up', [5000, 3000]]]);
    expect(notes).toEqual([]);
    mv.cancel();
    drive(mv, [['up', [2000, 3000]]]);
    expect(notes[0]).toMatch(/base point is 2[.,]9\d? m from the selected wall/);
  });
  it('a room moves with its walls (round 8); a wall shared with another room asks for both rooms', () => {
    const f = fakeCtx(), notes: string[] = []; f.ctx.notify = m => { notes.push(m); };
    f.setSel(['R01']);
    const mv = new TransformTool(f.ctx, 'move');
    drive(mv, [['up', [0, 0]]]);
    expect(notes[0]).toMatch(/shares a wall with R02/); expect(f.sent).toEqual([]);
    f.setSel(['R01', 'R02']);
    drive(mv, [['up', [0, 0]], ['up', [2000, 0]]]);
    const ids = f.sent[0].payload.ids as string[];
    expect(ids.slice(0, 2)).toEqual(['R01', 'R02']);
    expect(ids).toEqual(expect.arrayContaining(['P1', ...sol().walls.filter(w => w.kind === 'exterior').map(w => w.id)]));
    // drag: press on a room, move, release – one transform with the walls, on the 10 mm grid
    const g = fakeCtx(), t = new SelectTool(g.ctx); g.setSel(['R01', 'R02']);
    drive(t, [['down', [2000, 3000], { hit: 'R01' }], ['move', [4003, 3004], { hit: 'R01' }], ['up', [4003, 3004], { hit: 'R01' }]]);
    expect(g.sent).toHaveLength(1);
    expect(g.sent[0]).toMatchObject({ type: 'floorplan.transform', payload: { op: 'move', dx: 2000, dy: 0 } });
    expect(g.sent[0].payload.ids).toEqual(ids);
    // a click on a room still only selects it
    const h = fakeCtx(), c = new SelectTool(h.ctx);
    drive(c, [['down', [2000, 3000], { hit: 'R01' }], ['up', [2000, 3000], { hit: 'R01' }]]);
    expect(h.sent).toEqual([]); expect(h.sel()).toEqual(['R01']);
  });
  it('match properties copies type/thickness between walls and sizes between openings', () => {
    const f = fakeCtx(); const t = new MatchTool(f.ctx);
    drive(t, [['up', [0, 0], { hit: 'N' }], ['up', [5000, 0], { hit: 'P1' }], ['up', [0, 0], { hit: 'O1' }]]);
    expect(f.sent).toEqual([{ type: 'floorplan.setWallType', payload: { wall: 'P1', type: 'RDZEN-MUR-300' } }, { type: 'floorplan.setThickness', payload: { wall: 'P1', value: 300 } }]);
    expect(f.sent.length).toBe(2);
  });
  it('text and dimension annotations', () => {
    const f = fakeCtx();
    const tx = new TextTool(f.ctx); drive(tx, [['up', [100, 200]], ['submit', { text: 'Uwaga: pion' }]]);
    const dm = new DimensionTool(f.ctx); drive(dm, [['up', [150, 3000]], ['up', [4940, 3000]]]);
    expect(f.sent).toEqual([
      { type: 'floorplan.addAnnotation', payload: { kind: 'text', at: [100, 200], text: 'Uwaga: pion' } },
      { type: 'floorplan.addAnnotation', payload: { kind: 'dimension', at: [150, 3000], to: [4940, 3000] } },
    ]);
  });
});

describe('command preparation', () => {
  it('moves the typed expression into the claim where the payload has no slot', () => {
    expect(prepare({ type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 52.6, expression: '+52,6' } })).toEqual({
      cmd: { type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 52.6 } }, claim: { status: 'assumed', expression: '+52,6' }, expression: '+52,6' });
    expect(prepare({ type: 'floorplan.setWallLine', payload: { wall: 'P1', value: 5000, expression: '5m' } }, 'measured').cmd.payload).toEqual({ wall: 'P1', value: 5000, expression: '5m' });
    expect(prepare({ type: 'floorplan.setWallLine', payload: { wall: 'P1', value: 5000 } }, 'measured').claim).toEqual({ status: 'measured' });
  });
});

describe('driving dimensions', () => {
  it('keeps a clicked wall↔wall dimension (addDimension) and edits a stored one (setDimension, drives)', () => {
    const f = fakeCtx(); f.setSel(['W']);
    const t = new SelectTool(f.ctx);
    drive(t, [['down', [2500, 3000], { hit: 'dim:W:1' }], ['up', [2500, 3000], { hit: 'dim:W:1' }]]);
    expect(t.saveDriving()).toBe(true);
    expect(f.sent[0]).toEqual({ type: 'floorplan.addDimension', payload: { a: { wall: 'W', side: 1, face: 'finish' }, b: { wall: 'P1', side: -1, face: 'finish' }, axis: 'x', target: 4790, drives: 'walls/P1/line' } });
    const dims = [{ id: 'WYM1', a: { wall: 'W', side: 1 as const, face: 'core' as const }, b: { wall: 'P1', side: -1 as const, face: 'core' as const }, axis: 'x' as const, target: { value: 4790, status: 'measured' }, drives: 'walls/P1/line' }];
    const g = fakeCtx(); g.ctx.dimensions = () => dims;
    const t2 = new SelectTool(g.ctx);
    drive(t2, [['down', [2500, 3000], { hit: 'ddim:WYM1' }], ['up', [2500, 3000], { hit: 'ddim:WYM1' }]]);
    expect(t2.dim).toMatchObject({ value: 4790, moving: 'b' });
    t2.submit({ dim: '480cm' }, 'pl');
    expect(g.sent.at(-1)).toEqual({ type: 'floorplan.setDimension', payload: { dimension: 'WYM1', target: 4800, expression: '480cm' } });
    drive(t2, [['down', [2500, 3000], { hit: 'ddim:WYM1' }], ['up', [2500, 3000], { hit: 'ddim:WYM1' }]]);
    t2.setMoving('a'); t2.submit({ dim: '4810' }, 'pl');
    expect(g.sent.at(-1)!.payload).toMatchObject({ dimension: 'WYM1', target: 4810, drives: 'walls/W/line' });
  });
  it('draws stored dimensions with a residual warning', () => {
    const s = sol();
    const items = buildPlanDisplay(s, { urn, locale: 'pl', dimensions: [{ id: 'WYMX', a: { wall: 'W', side: 1, face: 'core' }, b: { wall: 'P1', side: -1, face: 'core' }, axis: 'x', target: { value: 4800, status: 'measured' } }] }).layers.find(l => l.id === 'dimensions')!.items;
    expect(items[0]).toMatchObject({ k: 'dim', id: urn('ddim:WYMX'), color: '#B91C1C' });
    expect((items[0] as { text: string }).text).toContain('≠');
  });
});

import { roomTags } from './display';
describe('room label decluttering', () => {
  it('full tags when zoomed in, id only or hidden when zoomed out, never overlapping', () => {
    const s = sol();
    const near = roomTags(s, { locale: 'pl', k: 0.2 }).map(i => (i as { text: string }).text);
    expect(near).toContain('R01 · Pokój dzienny');
    const far = roomTags(s, { locale: 'pl', k: 0.012 }).map(i => (i as { text: string }).text);
    expect(far.every(t => !t.includes('·'))).toBe(true);
    expect(roomTags(s, { locale: 'pl', k: 0.001 })).toEqual([]);
  });
  it('a long name keeps showing (two lines or smaller) where "number · name" no longer fits (round 9)', () => {
    const s = sol();
    for (const k of [0.012, 0.016, 0.02, 0.03]) {
      const texts = roomTags(s, { locale: 'pl', k }).map(i => (i as { text: string }).text);
      const wordsShown = texts.some(t => /Pokój|dzienny/.test(t));
      const onlyNumber = texts.some(t => /^R01$/.test(t));
      if (onlyNumber) expect(wordsShown, `k=${k}`).toBe(false);
    }
    const mid = roomTags(s, { locale: 'pl', k: 0.016 }).map(i => (i as { text: string }).text);
    expect(mid.some(t => /Pokój|dzienny/.test(t))).toBe(true);
  });
});

describe('underlay from ScaledUnderlay 1.2 (S6c review)', () => {
  it('a PDF page is drawn from its raster `image`, with the page size and the crop; without a raster it is not drawn as a broken image', async () => {
    const { underlayPages, underlayItems } = await import('./overlays');
    const page = { blob: 'blobs/a/plan.pdf', kind: 'pdf', page: 1, size: [595, 842], width: 595, height: 842, transform: [10, 0, 0, 0, 10, 0, 0, 0, 1], crop: [10, 20, 300, 400] };
    const items = underlayItems(underlayPages({ underlay: [{ connectorId: 'c', payload: { ...page, pages: [{ ...page, image: 'blobs/a/plan-p1.png' }] } }] } as never));
    expect(items).toEqual([expect.objectContaining({ src: 'blobs/a/plan-p1.png', width: 595, height: 842, crop: [10, 20, 300, 400] })]);
    expect(underlayPages({ underlay: [{ connectorId: 'c', payload: { ...page, pages: [page] } }] } as never)).toEqual([]);
  });
});

describe('#905: a selected wall dimensions the room size (finish faces)', () => {
  it('two walls with 15 mm plaster 2530 mm apart core to core read 2500, the room size', () => {
    const w = (id: string, y: number) => ({ id, group: id, kind: 'partition', a: [0, y], b: [3000, y], thickness: { v: 200 },
      faces: { 'core:1': { v: 100 }, 'core:-1': { v: -100 }, 'finish:1': { v: 115 }, 'finish:-1': { v: -115 } } });
    const s = { walls: [w('W1', 0), w('W2', 2730)] } as unknown as PlanSolution;
    const [nb] = neighbours(s, wallOf(s, 'W1')!);
    expect(nb).toMatchObject({ side: 1, distance: 2500, face: 'finish' });
    expect(neighbours(s, wallOf(s, 'W1')!, 'core')[0].distance).toBe(2530);
  });
});
