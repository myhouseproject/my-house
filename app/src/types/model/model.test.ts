import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { R1_STAGED } from '../../contracts/r1';
import type { KProblem } from '../../kernel/api';
import { checkMeasure, evaluateMeasure } from '../../kernel/measure';
import type { SemanticTables } from '../../kernel/api';
import { applyCommand, computeOutput, loadParts, type Json } from '../../sdk';
import model from './index';
import { fuzzCommands, pick, type Rand } from './fuzz';
import type { RoomSet, Scene3D, SemanticModel, SurfaceSet } from './model';

const cases = async () => (await model.fixtures!()).cases;

describe('building model – one level', async () => {
  const c = (await cases())[0];
  it('wall surfaces are net of the openings on that face', () => {
    const s = computeOutput(model, c.component, 'surfaces', c.inputs) as SurfaceSet;
    const r01 = s.surfaces.filter(x => x.room.endsWith('#R01') && x.kind === 'wall');
    // the floor plan's kernel numbering: S1 = the wall with the entrance door (P1), then clockwise
    expect(r01.map(x => [x.urn.split('#')[1], x.netArea_m2])).toEqual([['R01.S1', 12.975], ['R01.S2', 8.974], ['R01.S3', 14.82], ['R01.S4', 12.454]]);
    expect(r01[0].openings).toEqual([{ urn: 'demo/plan-l0#D1', x: 2350, y: 0, w: 900, h: 2050 }]);
    expect(r01[0].holes).toEqual([[[2350, 0], [3250, 0], [3250, 2050], [2350, 2050]]]);
    expect(s.surfaces.filter(x => x.kind === 'reveal').length).toBeGreaterThan(0);        // reveals come from the plan's solution
    expect(s.surfaces.filter(x => x.kind === 'floor')).toHaveLength(2);
  });
  it('rooms pass through with openings; the scene has walls cut at openings, glass, floors and the slab', () => {
    expect((computeOutput(model, c.component, 'rooms', c.inputs) as RoomSet).rooms.map(r => r.openings.length)).toEqual([2, 2]);
    const scene = computeOutput(model, c.component, 'scene', c.inputs) as Scene3D;
    expect(scene.nodes.filter(n => n.material === 'glass')).toHaveLength(2);
    expect(scene.nodes.filter(n => n.material === 'floor')).toHaveLength(2);
    expect(scene.nodes.filter(n => n.kind === 'slab').map(n => n.id)).toEqual(['demo/model#SL-L0', 'demo/model#SL-L0-top', 'demo/model#SL-L0-top:rim']);
    expect(scene.units).toBe('m');
    expect(scene.cut).toBe(1.6);
    expect(scene.bounds).toEqual([[-0.15, -0.15, -0.25], [9.15, 6.15, 2.85]]);
    expect(scene.materials.map(m => m.id)).toEqual([...new Set(scene.nodes.map(n => n.material))].sort());
    // S wall (9.3 m, window O1 1.2 m) → 2 full-height segments + below + above + glass
    expect(scene.nodes.filter(n => n.element === 'demo/plan-l0#S').map(n => n.id)).toEqual(['demo/plan-l0#S:s0', 'demo/plan-l0#O1:below', 'demo/plan-l0#O1:above', 'demo/plan-l0#S:s1']);
  });
  it('a slab on a room reads the room outline from the floor plan (not a copy); a room that is gone leaves no outline', async () => {
    const { roomUrn, poly } = (() => { const lv = (c.inputs.levels as { payload: { rooms: { urn: string; polygon: number[][] }[] } }[])[0].payload.rooms[0]; return { roomUrn: lv.urn, poly: lv.polygon }; })();
    const lvl = (c.inputs.levels as { payload: { level: { id: string } } }[])[0].payload.level.id;
    const withSlab = applyCommand(model, c.component, 'model.putSlab', { id: 'SLR', level: lvl, thickness_mm: 120, room: roomUrn } as never);
    expect(JSON.stringify(withSlab)).not.toContain('"loop"');
    const b = computeOutput(model, { ...c.component, parts: withSlab }, 'building', c.inputs) as { levels: { slabs: { urn: string; outline: number[][] }[] }[] };
    expect(b.levels[0].slabs.find(x => x.urn.endsWith('#SLR'))!.outline).toEqual(poly);
    const gone = { ...c.inputs, levels: (c.inputs.levels as { payload: { rooms: unknown[] } }[]).map(x => ({ ...x, payload: { ...x.payload, rooms: [] } })) };
    const b2 = computeOutput(model, { ...c.component, parts: withSlab }, 'building', gone as never) as { levels: { slabs: { urn: string; outline: number[][] }[] }[] };
    expect(b2.levels[0].slabs.find(x => x.urn.endsWith('#SLR'))?.outline ?? []).toEqual([]);
  });
  it('Geometry.Building carries the model slabs in their storey: floor slab and the ceiling slab over it', () => {
    const b = computeOutput(model, c.component, 'building', c.inputs) as { levels: { slabs: { urn: string; top_mm: number; thickness_mm: number }[] }[] };
    expect(b.levels[0].slabs.map(s => [s.urn, s.top_mm, s.thickness_mm])).toEqual([['demo/model#SL-L0', 0, 250], ['demo/model#SL-L0-top', 2850, 250]]);
    expect(contracts.resolve('Geometry.Building@1.0.0')!.schema.safeParse(b).success).toBe(true);
  });
  it('scene nodes carry element URN, owner component, level, kind and status; ids are unique', () => {
    const scene = computeOutput(model, c.component, 'scene', c.inputs) as Scene3D;
    expect(new Set(scene.nodes.map(n => n.id)).size).toBe(scene.nodes.length);
    for (const n of scene.nodes) { expect(n.element).toBe(n.pick); expect(n.owner).toBeTruthy(); expect(n.level).toBe('L0'); expect(n.kind).toBeTruthy(); expect(n.status).toBeTruthy(); }
    expect(scene.nodes.find(n => n.kind === 'wall')!.owner).toBe('plan-l0');
    expect(scene.nodes.find(n => n.kind === 'slab')!.owner).toBe('model');
    expect(R1_STAGED.Scene3DV1_2.schema.safeParse(scene).success).toBe(true);
  });
  it('levels are ordered by elevation regardless of connector order', () => {
    const upper = JSON.parse(JSON.stringify(c.inputs.levels[0].payload));
    upper.level = { ...upper.level, id: 'L1', elevation_mm: 3000 };
    const rs = computeOutput(model, c.component, 'rooms', { levels: [{ connectorId: 'b', payload: upper }, c.inputs.levels[0]] }) as RoomSet;
    expect(rs.rooms.map(r => r.level)).toEqual(['L0', 'L0', 'L1', 'L1']);
  });
  it('model.yaml v1 migrates to v3 on load (v2 owned elements, v3 saved views)', async () => {
    const legacy = (await cases())[2].component;
    const r = loadParts(model, legacy);
    expect(r.errors).toEqual([]);
    expect(r.migrated).toEqual(['model.yaml: 1 → 3']);
    expect(r.parts['model.yaml']).toMatchObject({ autoSlabs: true, roofs: [], stairs: [], views: [] });
  });
});

describe('building model – two storeys, roof, stair (E16-F01-S01)', async () => {
  const c = (await cases())[1];
  const out = (port: string) => computeOutput(model, c.component, port, c.inputs);
  it('publishes every output valid against the registered contracts', () => {
    for (const o of model.manifest.ports.outputs) {
      const r = contracts.resolve(o.contract)!.schema.safeParse(out(o.name));
      expect(r.success, `${o.name}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
    }
    expect(R1_STAGED.SemanticModelV1_1.schema.safeParse(out('semantic')).success).toBe(true);
  });
  it('LevelDefs come from the model (attic elevation overridden by the model)', () => {
    expect((out('levelDefs') as { levels: { id: string; elevation_mm: number }[] }).levels.map(l => [l.id, l.elevation_mm])).toEqual([['L0', 0], ['L1', 2950]]);
  });
  it('semantic model: roof, stair, slab with stair void, model-owned URNs, attic zones', () => {
    const sm = out('semantic') as SemanticModel;
    expect(sm.tables.Roofs.map(r => r.urn)).toEqual(['demo/model#RF1']);
    expect(sm.tables.Stairs[0]).toMatchObject({ urn: 'demo/model#ST1', risers: 16, to: 'L1' });
    expect(sm.tables.Slabs.map(s => [s.urn, s.holes])).toEqual([['demo/model#SL-L0', 0], ['demo/model#SL-L1', 1]]);
    expect(sm.tables.Roofs[0].status).toBe('assumed');                 // overhang is assumed → weakest
    expect(sm.status).toBe('assumed');
    const attic = sm.tables.Rooms.filter(r => r.level === 'L1');
    expect(attic.every(r => r.area_h140_220_m2 > 0)).toBe(true);
    const T = sm.tables as unknown as SemanticTables;
    expect(evaluateMeasure('sum(Rooms.area_h220_m2) + 0.5 * sum(Rooms.area_h140_220_m2)', T, { by: 'level', key: 'L1' }).value).toBeLessThan(evaluateMeasure('sum(Rooms.area_m2)', T, { by: 'level', key: 'L1' }).value);
    for (const m of sm.measures) expect(checkMeasure(m.expr), m.id).toMatchObject({ ok: true });
    // relationships carry join columns
    expect(sm.relationships.find(r => r.from === 'Rooms' && r.to === 'Surfaces')).toMatchObject({ fromColumn: 'urn', toColumn: 'room' });
  });
  it('scene: roof planes placed by transform, stair treads, gable ends', () => {
    const scene = out('scene') as Scene3D;
    const planes = scene.nodes.filter(n => n.kind === 'roof');
    expect(planes).toHaveLength(2);
    for (const p of planes) { expect(p.transform).toHaveLength(16); expect(p.geometry.kind).toBe('polygon'); expect(p.owner).toBe('model'); }
    expect(scene.nodes.filter(n => n.kind === 'stair')).toHaveLength(15);
    expect(scene.nodes.filter(n => n.kind === 'gable')).toHaveLength(2);
    expect(scene.bounds[1][2]).toBeGreaterThan(2.95 + 1.2);
  });
  it('Geometry.Building: roofs, stairs, voids; kernel problems surface through the check', () => {
    const b = out('building') as { roofs: unknown[]; stairs: { risers: number }[]; voids: unknown[]; problems: KProblem[] };
    expect(b.roofs).toHaveLength(1); expect(b.stairs[0].risers).toBe(16); expect(b.voids).toHaveLength(1);
    // 1.3.0: what the floor plan needs to draw the stair
    const st = b.stairs[0] as unknown as { treads: unknown[]; treadTops_mm: number[]; walk: unknown[]; riser_mm: number };
    expect(st.treads.length).toBeGreaterThan(10); expect(st.walk.length).toBeGreaterThanOrEqual(2); expect(st.riser_mm).toBeGreaterThan(150);
    expect(st.treadTops_mm).toHaveLength(st.treads.length); expect(st.treadTops_mm[0]).toBeCloseTo(st.riser_mm, 0);
    expect(contracts.get('Geometry.Building', '1.3.0')?.schema.safeParse(b).success).toBe(true);
    const narrow = applyCommand(model, c.component, 'model.putStair', { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[700, 900], [700, 2000]], width_mm: 700, going_mm: 260 });
    const b2 = computeOutput(model, { ...c.component, parts: narrow }, 'building', c.inputs) as { problems: KProblem[] };
    const ps = model.checks![0].run({ typeVersion: '1', componentId: 'model', workspace: 'demo', settings: {}, log: () => undefined }, narrow, { building: b2 });
    expect(ps.map(p => p.message).join('\n')).toMatch(/szerokość biegu 700 mm < 800 mm \(WT §68\)/);
    expect(ps.every(p => p.severity !== 'error')).toBe(true);
  });
  it('roof follows the walls: changing the roof pitch changes the slope area, never the footprint', () => {
    const steeper = applyCommand(model, c.component, 'model.putRoof', { id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: 45, overhang_mm: 500, ridgeAxis: 'x' });
    const a = (out('semantic') as SemanticModel).tables.Roofs[0], b = (computeOutput(model, { ...c.component, parts: steeper }, 'semantic', c.inputs) as SemanticModel).tables.Roofs[0];
    expect(b.area_m2).toBeCloseTo(a.area_m2, 6);
    expect(b.slopeArea_m2).toBeGreaterThan(a.slopeArea_m2);
  });
});

describe('building model – 300-step command fuzz', async () => {
  const c = (await cases())[1];
  const num = (r: Rand, lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
  const generate = (type: string, _parts: unknown, r: Rand): Json[] => {
    const lvl = pick(r, ['L0', 'L1', 'L9']);
    switch (type) {
      case 'model.putRoof': return [{ id: pick(r, ['RF1', 'RF2']), level: lvl, kind: pick(r, ['gable', 'hip', 'mono', 'flat']), pitchDeg: num(r, 0, 75), overhang_mm: num(r, 0, 1500), ...(r() < 0.5 ? { ridgeAxis: pick(r, ['x', 'y']) } : {}) }];
      case 'model.putStair': {
        const kind = pick(r, ['straight', 'L', 'U'] as const), x = num(r, 300, 3000), y = num(r, 300, 2000), a = num(r, 1000, 4000);
        const path = kind === 'straight' ? [[x, y], [x, y + a]] : kind === 'L' ? [[x, y], [x, y + a], [x + a, y + a]] : [[x, y], [x, y + a], [x + 1000, y + a], [x + 1000, y]];
        return [{ id: pick(r, ['ST1', 'ST2']), from: 'L0', to: pick(r, ['L1', 'L0', 'LX']), kind, path, width_mm: num(r, 600, 1200), going_mm: num(r, 200, 320), ...(r() < 0.3 ? { risers: num(r, 2, 25) } : {}) }];
      }
      case 'model.putSlab': return [{ id: pick(r, ['SL1', 'SL-L1']), level: lvl, thickness_mm: num(r, 100, 400), ...(r() < 0.5 ? { follow: pick(r, ['outer-core', 'outer-finish']) } : { loop: [[0, 0], [num(r, 1000, 9000), 0], [num(r, 1000, 9000), num(r, 1000, 6000)], [0, num(r, 1000, 6000)]] }), holes: r() < 0.5 ? [[[500, 500], [1500, 500], [1500, 1500], [500, 1500]]] : [] }];
      case 'model.putLevel': return [{ id: pick(r, ['L0', 'L1']), name: 'K', elevation_mm: num(r, -500, 4000), ceiling_mm: num(r, 2000, 3000), wallTop_mm: num(r, 800, 3000) }];
      case 'model.removeElement': return [{ kind: pick(r, ['level', 'slab', 'roof', 'stair']), id: pick(r, ['RF1', 'ST1', 'SL1', 'L1', 'RF2']) }];
      case 'model.setCut': return [{ cut_mm: r() < 0.3 ? null : num(r, 100, 5000) }];
      default: return [];
    }
  };
  it('random commands + undo/redo keep every invariant', () => {
    const rep = fuzzCommands(model, c.component, c.inputs, { steps: 300, seed: 11, generate });
    expect(rep.failures).toEqual([]);
    expect(rep.applied).toBeGreaterThan(120);
    expect(rep.undos + rep.redos).toBeGreaterThan(30);
  }, 60_000);
});
