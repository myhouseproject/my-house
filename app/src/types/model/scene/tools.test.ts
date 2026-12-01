import { describe, expect, it, vi } from 'vitest';
import type { EditorProps } from '../../../sdk';
import { DEMO_LEVEL } from '../fixtures';
import { NAMED_VIEWS, POLE, cellDirection, closestOnAxis, frameDistance, interpolatePose, orbit, pan, positionOf, snapMm, toSpherical, transitionMs, zoom, type Pose } from './camera';
import { floorToFloor, levelExtent, levelsFromInputs } from './levels';
import { defaultRoof, nextId, roofFromModel, roofFromPayload, roofPayload, roofPreview, slabFromModel, slabPayload, toPutRoof } from './roof';
import { canRoute, canRouteUrn, routeCommand, routeExplanation } from './routing';
import { flights, risersFor, stairFromModel, stairPath, stairPayload, stairPreview, type StairDraft } from './stair';
import { CUBE_CELLS, projectCube } from './viewcube';
import { parseStoredViews, viewsInPart, type SavedView } from './views';

const close = (a: number[], b: number[], eps = 1e-6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(eps)));

describe('camera math', () => {
  const p: Pose = { target: [1, 2, 3], dir: [0, 0, 1], distance: 10 };
  it('position = target + dir · distance', () => close(positionOf(p), [1, 2, 13]));
  it('frame distance fits the bounding sphere in the narrower fov', () => {
    const d = frameDistance(5, 45, 16 / 9, 1);
    expect(5 / d).toBeCloseTo(Math.sin((45 * Math.PI) / 360), 6);       // vertical fov is the narrow one
    expect(frameDistance(5, 45, 0.5, 1)).toBeGreaterThan(d);            // portrait: horizontal fov limits
  });
  it('interpolation keeps ends, takes the shortest azimuth, eases distance geometrically', () => {
    const a: Pose = { target: [0, 0, 0], dir: NAMED_VIEWS.left, distance: 1 }, b: Pose = { target: [2, 0, 0], dir: NAMED_VIEWS.front, distance: 100 };
    expect(interpolatePose(a, b, 0)).toBe(a); expect(interpolatePose(a, b, 1)).toBe(b);
    const m = interpolatePose(a, b, 0.5);
    close(m.target, [1, 0, 0]);
    expect(m.distance).toBeCloseTo(10, 6);
    close(m.dir, [-Math.SQRT1_2, 0, Math.SQRT1_2]);                     // halfway between −X and +Z, not through +X
    // from the top pole the azimuth is borrowed from the target view: no spin
    const top = interpolatePose({ ...a, dir: NAMED_VIEWS.top }, { ...a, dir: NAMED_VIEWS.right }, 0.5);
    expect(toSpherical(top.dir).azimuth).toBeCloseTo(Math.PI / 2, 6);
  });
  it('keyboard orbit clamps at the poles; pan moves along screen axes; zoom clamps', () => {
    const up = orbit(p, 0, -10);
    expect(toSpherical(up.dir).polar).toBeCloseTo(POLE, 9);
    const right = pan({ target: [0, 0, 0], dir: [0, 0, 1], distance: 10 }, 0.1, 0, 45);
    expect(right.target[0]).toBeGreaterThan(0); expect(right.target[1]).toBeCloseTo(0); expect(right.target[2]).toBeCloseTo(0);
    const upPan = pan({ target: [0, 0, 0], dir: [0, 0, 1], distance: 10 }, 0, 0.1, 45);
    expect(upPan.target[1]).toBeGreaterThan(0);
    expect(zoom(p, 0.0001).distance).toBe(0.3); expect(zoom(p, 1e9).distance).toBe(500);
  });
  it('reduced motion means instant transitions', () => {
    expect(transitionMs(true, p, { ...p, dir: [1, 0, 0] })).toBe(0);
    expect(transitionMs(false, p, { ...p, dir: [0, 0, -1] })).toBeGreaterThan(transitionMs(false, p, { ...p, dir: [1, 0, 0] }));
  });
  it('closest point on an axis to a pointer ray; snapping', () => {
    // axis = x through origin; ray from (3, 5, 0) straight down hits x = 3
    expect(closestOnAxis([0, 0, 0], [1, 0, 0], [3, 5, 0], [0, -1, 0])).toBeCloseTo(3);
    expect(closestOnAxis([0, 0, 0], [1, 0, 0], [0, 5, 0], [1, 0, 0])).toBeNull();
    expect(snapMm(123.4)).toBe(120); expect(snapMm(123.4, 'fine')).toBe(123); expect(snapMm(123.4, 'coarse')).toBe(100); expect(snapMm(-0.2)).toBe(0);
  });
});

describe('view cube', () => {
  it('has 54 cells mapping to exactly 26 distinct directions (6 faces, 12 edges, 8 corners)', () => {
    expect(CUBE_CELLS).toHaveLength(54);
    const dirs = new Set(CUBE_CELLS.map(c => c.cell.join(',')));
    expect(dirs.size).toBe(26);
    expect(new Set(CUBE_CELLS.filter(c => c.kind === 'corner').map(c => c.cell.join(','))).size).toBe(8);
    expect(new Set(CUBE_CELLS.filter(c => c.kind === 'edge').map(c => c.cell.join(','))).size).toBe(12);
  });
  it('a front view shows only the front face; an iso view shows three faces', () => {
    expect(new Set(projectCube({ dir: [0, 0, 1] }, 100).map(c => c.face))).toEqual(new Set([4]));
    expect(new Set(projectCube({ dir: NAMED_VIEWS.isoSE }, 100).map(c => c.face)).size).toBe(3);
  });
  it('top cell gives the pole view (plan north up), corners normalise', () => {
    expect(cellDirection([0, 1, 0])).toEqual(NAMED_VIEWS.top);
    close(cellDirection([1, 1, 1]), [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)]);
  });
});

describe('levels from inputs', () => {
  it('reads walls/rooms/openings, the owning plan from the connector, sorts by elevation', () => {
    const upper = JSON.parse(JSON.stringify(DEMO_LEVEL)); upper.level = { ...upper.level, id: 'L1', name: 'Piętro', elevation_mm: 3000 };
    const ls = levelsFromInputs({ levels: [{ connectorId: 'c2', payload: upper }, { connectorId: 'c1', payload: DEMO_LEVEL }] },
      [{ id: 'c1', target: { port: 'levels' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }, { id: 'c2', target: { port: 'levels' }, source: { component: 'demo/plan-l1', port: 'level' }, policy: 'live' }]);
    expect(ls.map(l => [l.id, l.owner])).toEqual([['L0', 'plan-l0'], ['L1', 'plan-l1']]);
    expect(ls[0].walls.find(w => w.id === 'N')).toMatchObject({ axis: 'x', thickness: 300 });
    expect(ls[0].openings.find(o => o.id === 'D1')?.host).toBe('P1');
    expect(levelExtent(ls[0])).toEqual([-150, -150, 9150, 6150]);
    expect(floorToFloor(ls, 'L0')).toBe(3000);
    expect(floorToFloor(ls, 'L1')).toBe(2700 + 250);
  });
});

describe('routing by URN', () => {
  const comp = (dispatchTo?: EditorProps['dispatchTo']) => ({
    component: { component: { id: 'model', connectors: [{ id: 'c', target: { port: 'levels' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }] }, parts: {} } as unknown as EditorProps['component'],
    dispatchTo,
  });
  it('routes a wall edit to the owner component with the frozen payload', () => {
    const dispatchTo = vi.fn();
    const r = routeCommand(comp(dispatchTo), 'plan-l0', 'floorplan.moveWall', { wall: 'N', delta: 52.6 }, { label: 'x' });
    expect(r).toEqual({ ok: true, component: 'plan-l0' });
    expect(dispatchTo).toHaveBeenCalledWith('plan-l0', 'floorplan.moveWall', { wall: 'N', delta: 52.6 }, { label: 'x' });
    expect(canRouteUrn(comp(dispatchTo), 'demo/plan-l0#N')).toEqual({ ok: true, component: 'plan-l0' });
  });
  it('explains why an edit cannot be routed', () => {
    expect(canRoute(comp(), 'plan-l0')).toEqual({ ok: false, reason: 'no-dispatchTo', component: 'plan-l0' });
    expect(canRoute(comp(vi.fn()), 'plan-x')).toMatchObject({ ok: false, reason: 'not-upstream' });
    expect(canRouteUrn(comp(vi.fn()), 'N')).toMatchObject({ ok: false, reason: 'no-owner' });
    const t = (pl: string) => pl;
    expect(routeExplanation(canRoute(comp(), 'plan-l0'), t)).toMatch(/dispatchTo/);
    const d = vi.fn();
    expect(routeCommand(comp(d), 'plan-x', 'floorplan.moveWall', { wall: 'N', delta: 1 }).ok).toBe(false);
    expect(d).not.toHaveBeenCalled();
  });
});

describe('roof tool', () => {
  it('maps per-edge drafts to the frozen payload', () => {
    expect(roofPayload(defaultRoof('RF1', 'L1')).ok && roofPayload(defaultRoof('RF1', 'L1'))).toMatchObject({ roof: { id: 'RF1', kind: 'gable', ridgeAxis: 'x', pitchDeg: 38, overhang: 500 } });
    const m = roofPayload(defaultRoof('RF1', 'L1'));
    if (m.ok) expect(toPutRoof(m.roof, 'L1')).toEqual({ id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: 38, overhang_mm: 500, ridgeAxis: 'x' });
    const stored = { id: 'RF1', level: 'L1', kind: 'hip' as const, pitchDeg: { value: 30 }, overhang_mm: { value: 600 } };
    const r = roofPayload(roofFromModel(stored));
    expect(r.ok && toPutRoof(r.roof, 'L1')).toEqual({ id: 'RF1', level: 'L1', kind: 'hip', pitchDeg: 30, overhang_mm: 600 });
    for (const kind of ['hip', 'flat', 'mono', 'gable'] as const) for (const axis of ['x', 'y'] as const) {
      const r = { id: 'R', kind, pitchDeg: kind === 'flat' ? 0 : 30, overhang: 400, ridgeAxis: axis };
      const back = roofPayload(roofFromPayload(r, 'L0'));
      expect(back.ok).toBe(true);
      if (back.ok) { expect(back.roof.kind).toBe(kind); if (kind === 'gable' || kind === 'mono') expect(back.roof.ridgeAxis).toBe(axis); }
    }
  });
  it('refuses what the R1 payload cannot express', () => {
    const d = defaultRoof('RF1', 'L1');
    expect(roofPayload({ ...d, edges: d.edges.map(e => (e.side === 'N' ? { ...e, pitchDeg: 30 } : e)) })).toEqual({ ok: false, reason: 'pitch-differs' });
    expect(roofPayload({ ...d, edges: d.edges.map(e => (e.side === 'E' ? { ...e, overhang: 0 } : e)) })).toEqual({ ok: false, reason: 'overhang-differs' });
    expect(roofPayload({ ...d, edges: d.edges.map(e => ({ ...e, slope: e.side === 'N' || e.side === 'E' })) })).toEqual({ ok: false, reason: 'adjacent-slopes' });
  });
  it('preview: the ridge of a 45° gable over a 6 m deep house rises by half the depth', () => {
    const tris = roofPreview({ id: 'R', kind: 'gable', pitchDeg: 45, overhang: 0, ridgeAxis: 'x' }, [0, 0, 9000, 6000], 2700);
    const zMax = Math.max(...tris.flat().map(p => p[2]));
    expect(zMax).toBeCloseTo(2.7 + 3, 6);
    const withOverhang = roofPreview({ id: 'R', kind: 'hip', pitchDeg: 45, overhang: 500, ridgeAxis: 'x' }, [0, 0, 9000, 6000], 2700);
    expect(Math.min(...withOverhang.flat().map(p => p[2]))).toBeCloseTo(2.2, 6);      // eave drops by the overhang run
  });
  it('slab payloads and ids', () => {
    expect(slabPayload({ id: 'SL1', level: 'L1', thickness: 250, boundary: 'outer-core' })).toEqual({ ok: true, slab: { id: 'SL1', level: 'L1', thickness_mm: 250, follow: 'outer-core' } });
    expect(slabPayload({ id: 'SL1', level: 'L1', thickness: 250, boundary: 'room' })).toEqual({ ok: false, reason: 'no-room' });
    expect(slabPayload({ id: 'SL1', level: 'L1', thickness: 250, boundary: 'room' }, [[0, 0], [1, 0], [1, 1]])).toMatchObject({ ok: true, slab: { loop: [[0, 0], [1, 0], [1, 1]] } });
    const back = slabFromModel({ id: 'SL2', level: 'L1', thickness_mm: { value: 220 }, boundary: { loop: [[0, 0], [1, 0], [1, 1]] }, holes: [[[0, 0], [1, 0], [0, 1]]] });
    expect(slabPayload(back, back.loop)).toEqual({ ok: true, slab: { id: 'SL2', level: 'L1', thickness_mm: 220, loop: [[0, 0], [1, 0], [1, 1]], holes: [[[0, 0], [1, 0], [0, 1]]] } });
    expect(nextId('RF', ['RF1', 'RF3'])).toBe('RF2');
  });
});

describe('stair tool', () => {
  const d: StairDraft = { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', start: [1000, 1000], dir: '+x', turn: 'left', width: 1000, going: 280, risers: risersFor(2950) };
  it('risers ≤ 180 mm; straight path length = treads × going', () => {
    expect(d.risers).toBe(17);
    expect(stairPath(d)).toEqual([[1000, 1000], [1000 + 16 * 280, 1000]]);
    expect(stairPayload(d)).toMatchObject({ ok: true, stair: { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', risers: 17, width_mm: 1000, going_mm: 280 } });
    for (const kind of ['straight', 'L', 'U'] as const) for (const turn of ['left', 'right'] as const) for (const dir of ['+x', '-y'] as const) {
      const x = { ...d, kind, turn, dir }, p = stairPayload(x);
      if (!p.ok) throw new Error('payload');
      expect(p.stair.path).toHaveLength({ straight: 2, L: 3, U: 4 }[kind]);        // model.putStair path rule
      const back = stairFromModel({ ...p.stair, width_mm: { value: p.stair.width_mm }, going_mm: { value: p.stair.going_mm } }, 0);
      expect(stairPayload(back)).toEqual(p);
    }
  });
  it('L and U stairs split the treads around a landing', () => {
    const L = { ...d, kind: 'L' as const }, U = { ...d, kind: 'U' as const, turn: 'right' as const };
    expect(flights(L)).toEqual([8, 7]);                                  // 16 treads = 8 + landing + 7
    const pl = stairPath(L);
    expect(pl).toEqual([[1000, 1000], [1000 + 8 * 280 + 500, 1000], [1000 + 8 * 280 + 500, 1000 - 500 - 7 * 280]]);   // left of +x is −y
    const pu = stairPath(U);
    expect(pu).toHaveLength(4);
    expect(pu[2][1] - pu[1][1]).toBe(1000);                               // the return flight sits one width to the right
    expect(pu[3][0]).toBeLessThan(pu[2][0]);
  });
  it('preview stacks one block per tread (+ landing), top just below the upper floor', () => {
    const blocks = stairPreview({ ...d, kind: 'L' }, 0, 2950);
    expect(blocks).toHaveLength(16);
    expect(Math.max(...blocks.map(b => b.max[2]))).toBeCloseTo((2950 / 17) * 16 / 1000, 6);
  });
  it('validates', () => {
    expect(stairPayload({ ...d, to: 'L0' })).toEqual({ ok: false, reason: 'same-level' });
    expect(stairPayload({ ...d, width: 400 })).toEqual({ ok: false, reason: 'width' });
  });
});

describe('saved views', () => {
  const v: SavedView = { id: 'V1', name: 'Elewacja', camera: { target: [1, 2, 0], position: [10, 20, 5], fovDeg: 45 }, section: null, categories: ['structure'], level: null, cutaway: false };
  it('parses stored views and drops invalid ones', () => {
    expect(parseStoredViews(JSON.stringify([v, { id: 'bad' }]))).toEqual([v]);
    expect(parseStoredViews('not json')).toEqual([]);
  });
  it('detects component storage only when the model part has a views list', () => {
    expect(viewsInPart({ cut_mm: null })).toBeNull();
    expect(viewsInPart({ views: [v] })).toEqual([v]);
  });
});

describe('tool payloads are accepted by the model plugin (model.put*, round trip through model.yaml)', async () => {
  const { applyCommand, computeOutput } = await import('../../../sdk');
  const model = (await import('../index')).default;
  const c = (await model.fixtures!()).cases[1];
  it('roof, slab with a hole, U stair: saved, read back into drafts unchanged, rendered in the scene', () => {
    const roof = roofPayload({ ...defaultRoof('RF2', 'L1', 'hip', 35, 400) });
    if (!roof.ok) throw new Error('roof');
    const slab = slabPayload({ id: 'SL9', level: 'L1', thickness: 220, boundary: 'outer-core', holes: [[[800, 800], [1800, 800], [1800, 3000], [800, 3000]]] });
    const stair = stairPayload({ id: 'ST2', from: 'L0', to: 'L1', kind: 'U', start: [6000, 1000], dir: '+y', turn: 'left', width: 900, going: 260, risers: 17 });
    if (!slab.ok || !stair.ok) throw new Error('payload');
    let parts = applyCommand(model, c.component, 'model.putRoof', toPutRoof(roof.roof, 'L1') as never);
    parts = applyCommand(model, { ...c.component, parts }, 'model.putSlab', slab.slab as never);
    parts = applyCommand(model, { ...c.component, parts }, 'model.putStair', stair.stair as never);
    const m = parts['model.yaml'] as { roofs: Parameters<typeof roofFromModel>[0][]; slabs: Parameters<typeof slabFromModel>[0][]; stairs: Parameters<typeof stairFromModel>[0][] };
    const r2 = roofPayload(roofFromModel(m.roofs.find(r => r.id === 'RF2')!));
    expect(r2.ok && toPutRoof(r2.roof, 'L1')).toEqual(toPutRoof(roof.roof, 'L1'));
    expect(slabPayload(slabFromModel(m.slabs.find(s => s.id === 'SL9')!))).toEqual(slab);
    expect(stairPayload(stairFromModel(m.stairs.find(s => s.id === 'ST2')!, 0))).toEqual(stair);
    const scene = computeOutput(model, { ...c.component, parts }, 'scene', c.inputs) as { nodes: { id: string; owner?: string }[] };
    for (const id of ['RF2', 'SL9', 'ST2']) expect(scene.nodes.some(n => n.id.startsWith(`demo/model#${id}`) && n.owner === 'model')).toBe(true);
    const removed = applyCommand(model, { ...c.component, parts }, 'model.removeElement', { kind: 'roof', id: 'RF2' }) as { 'model.yaml': { roofs: { id: string }[] } };
    expect(removed['model.yaml'].roofs.map(r => r.id)).toEqual(['RF1']);
  });
});

describe('2D plan labels on dense plans', async () => {
  const { roomLabel } = await import('../editor/Plan2D');
  const room = (w: number, h: number, name = 'Pokój dzienny') => ({ polygon: [[0, 0], [w, 0], [w, h], [0, h]] as [number, number][], name, id: 'R07', number: 7 });
  it('name when it fits, number only below the threshold, nothing in slivers', () => {
    const px = 20;                                            // 1 screen px ≈ 20 mm
    expect(roomLabel(room(5000, 4000), px)?.text).toBe('Pokój dzienny');
    expect(roomLabel(room(1200, 2000), px)?.text).toBe('7');
    expect(roomLabel(room(5000, 300), px)).toBeNull();
    expect(roomLabel(room(100, 2000), px)).toBeNull();
  });
});

describe('owner parameter status (protected values before routing)', () => {
  it('reads walls.yaml line / openings.yaml along status of the owning plan', async () => {
    const { ownerParamStatus } = await import('./routing');
    const project = { components: { 'plan-l0': { parts: { 'walls.yaml': { walls: [{ id: 'N', line: { value: 0, status: 'measured' } }] }, 'openings.yaml': { openings: [{ id: 'D1', along: { value: 1, status: 'project' } }] } } } } } as unknown as EditorProps['project'];
    expect(ownerParamStatus(project, 'ws/plan-l0', 'walls.yaml', 'N', 'line')).toBe('measured');
    expect(ownerParamStatus(project, 'plan-l0', 'openings.yaml', 'D1', 'along')).toBe('project');
    expect(ownerParamStatus(project, 'plan-x', 'walls.yaml', 'N', 'line')).toBeNull();
  });
});
