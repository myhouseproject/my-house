import { describe, expect, it } from 'vitest';
import { assembleBuilding } from '../building/assemble';
import { AUTHORED, twoStoreys } from '../building/fixtures';
import { rect } from '../building/geom';
import { semantic } from './index';
import { heightZones, semanticEx } from './semantic';
import { CONTRACT_RELATIONSHIPS, RELATIONSHIPS, TABLES } from './schema';

const b = assembleBuilding(twoStoreys(), AUTHORED);
const t = semanticEx(b, l => `demo/plan-${l.toLowerCase()}`);

describe('semantic model (E11-F05-S01)', () => {
  it('publishes every table; every row carries a status and only declared columns', () => {
    for (const [name, schema] of Object.entries(TABLES)) {
      const rows = (t as unknown as Record<string, Record<string, unknown>[]>)[name];
      expect(rows.length, name).toBeGreaterThan(0);
      for (const r of rows) {
        expect(typeof r.status, `${name} status`).toBe('string');
        expect(Object.keys(r).sort(), name).toEqual(Object.keys(schema.columns).sort());
      }
    }
    expect(semantic(b, () => 'x').Rooms).toHaveLength(4);
  });
  it('URNs are prefixed per level and relationships resolve', () => {
    expect(t.Rooms.map(r => r.urn)).toEqual(['demo/plan-l0#R01', 'demo/plan-l0#R02', 'demo/plan-l1#R11', 'demo/plan-l1#R12']);
    const keys = (table: string, col: string) => new Set((t as unknown as Record<string, Record<string, unknown>[]>)[table].flatMap(r => [r[col]].flat()));
    for (const r of RELATIONSHIPS) {
      if (r.cardinality !== 'n:1') continue;
      const target = keys(r.to, r.toColumn);
      for (const v of keys(r.from, r.fromColumn)) if (v !== '') expect(target.has(v), `${r.from}.${r.fromColumn} → ${r.to}: ${v}`).toBe(true);
    }
    expect(CONTRACT_RELATIONSHIPS.find(r => r.from === 'Rooms' && r.to === 'Surfaces')).toMatchObject({ cardinality: '1:n', fromColumn: 'urn', toColumn: 'room' });
  });
  it('roof planes (OUT-SCHED-008): one row per plane, sloped areas add up to the roof, pitch as modelled', () => {
    expect(t.Roofs.length).toBeGreaterThan(0);
    for (const r of t.Roofs) {
      const planes = t.RoofPlanes.filter(p => p.roof === r.urn);
      expect(planes.length, r.id).toBeGreaterThan(1);
      expect(planes.reduce((a, p) => a + p.slopeArea_m2, 0)).toBeCloseTo(r.slopeArea_m2, 1);
      expect(planes.reduce((a, p) => a + p.area_m2, 0)).toBeCloseTo(r.area_m2, 2);
      for (const p of planes) expect(p.pitchDeg).toBeCloseTo(r.pitchDeg, 0);
      expect(new Set(planes.map(p => p.id)).size).toBe(planes.length);
    }
  });
  it('walls: net area and per-layer volumes add up', () => {
    const s = t.Walls.find(w => w.id === 'L0.S')!;
    expect(s.grossArea_m2).toBeCloseTo(10.4 * 2.8, 4);
    expect(s.netArea_m2).toBeCloseTo(10.4 * 2.8 - 1.2 * 1.2 - 1.5 * 1.2, 4);
    const layers = t.WallLayers.filter(l => l.wall === s.urn);
    expect(layers.map(l => l.fn)).toEqual(['finish', 'insulation', 'core', 'finish']);
    expect(layers.reduce((a, l) => a + l.volume_m3, 0)).toBeCloseTo(s.volume_m3, 3);
    expect(s.volume_m3).toBeCloseTo(s.netArea_m2 * 0.4, 3);
  });
  it('surfaces know the wall face they lie on', () => {
    const s1 = t.Surfaces.find(s => s.urn.endsWith('#R01.S2'))!;      // edge (400,400)→(5000,400) = inside face of the south wall
    expect(s1).toMatchObject({ wall: 'demo/plan-l0#L0.S', side: 1, kind: 'wall' });
    expect(s1.netArea_m2).toBeCloseTo(4.6 * 2.6 - 1.2 * 1.2, 4);
  });
  it('slabs, roofs, stairs', () => {
    expect(t.Slabs.map(s => s.id)).toEqual(['SL-L0', 'SL-L1']);
    expect(t.Slabs[1].holes).toBe(1);
    expect(t.Roofs[0]).toMatchObject({ id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: 40 });
    expect(t.Roofs[0].area_m2).toBeCloseTo(11.4 * 9.4, 3);
    expect(t.Stairs[0]).toMatchObject({ id: 'ST1', level: 'L0', to: 'L1', risers: 17, width_mm: 900 });
  });
  it('attic height zones (PN-ISO 9836 rule 1.40 / 2.20 m)', () => {
    const r11 = t.Rooms.find(r => r.id === 'R11')!, tan = Math.tan((40 * Math.PI) / 180);
    const full = 4.6 * (8400 - 2 * (1000 / tan) - 0) / 1000;
    expect(r11.area_h220_m2).toBeCloseTo(full, 2);
    expect(r11.area_h140_220_m2).toBeCloseTo(4.6 * 7.6 - full, 2);
    expect(r11.area_h0_140_m2).toBeCloseTo(0, 3);
    const r01 = t.Rooms.find(r => r.id === 'R01')!;
    expect(r01.area_h220_m2).toBeCloseTo(r01.area_m2, 3);
  });
  it('height zones: low ceiling and no roof', () => {
    const sq = rect(0, 0, 1000, 1000);
    expect(heightZones(sq, 0, 2500, [])).toEqual({ h220: 1, h140: 0, h0: 0 });
    expect(heightZones(sq, 0, 1500, [])).toEqual({ h220: 0, h140: 1, h0: 0 });
    // a mono plane rising 1 mm per mm from 1000 at x = 0
    const z = heightZones(sq, 0, 5000, [{ plan: sq, eq: [1, 0, 1000] }]);
    expect(z.h0).toBeCloseTo(0.4, 6); expect(z.h140).toBeCloseTo(0.6, 6); expect(z.h220).toBeCloseTo(0, 6);
  });
});

describe('wall types in the semantic model (round 9)', () => {
  it('a wall with mirrored layers ("~") is the same wall type, not a type of its own', () => {
    const plans = twoStoreys();
    const g = plans[1] as unknown as { walls: { type: string }[] };
    g.walls[1] = { ...g.walls[1], type: `${g.walls[1].type}~` };
    const rows = semanticEx(assembleBuilding(plans, AUTHORED), l => `demo/plan-${l.toLowerCase()}`).Walls;
    expect(rows.filter(w => w.type.endsWith('~'))).toEqual([]);
    expect(new Set(rows.filter(w => w.kind === 'exterior').map(w => w.type)).size).toBe(1);
  });
});
