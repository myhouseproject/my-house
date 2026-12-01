import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import model from './index';
import type { RoomSet, Scene3D, SurfaceSet } from './model';

describe('building model', async () => {
  const c = (await model.fixtures!()).cases[0];
  it('wall surfaces are net of the openings on that face', () => {
    const s = computeOutput(model, c.component, 'surfaces', c.inputs) as SurfaceSet;
    const r01 = s.surfaces.filter(x => x.room.endsWith('#R01') && x.kind === 'wall');
    expect(r01.map(x => [x.urn.split('#')[1], x.netArea_m2])).toEqual([['R01.S1', 14.82], ['R01.S2', 12.454], ['R01.S3', 12.975], ['R01.S4', 11.014]]);
    expect(r01[2].holes).toEqual([{ urn: 'demo/plan-l0#D1', x: 2350, y: 0, w: 900, h: 2050 }]);
    expect(s.surfaces.filter(x => x.kind === 'floor')).toHaveLength(2);
  });
  it('rooms pass through with openings; the scene has walls, fills, glass and floors', () => {
    expect((computeOutput(model, c.component, 'rooms', c.inputs) as RoomSet).rooms.map(r => r.openings.length)).toEqual([2, 2]);
    const scene = computeOutput(model, c.component, 'scene', c.inputs) as Scene3D;
    expect(scene.nodes.filter(n => n.material === 'glass')).toHaveLength(2);
    expect(scene.nodes.filter(n => n.material === 'floor')).toHaveLength(2);
    expect(scene.cut_mm).toBe(1600);
    expect(scene.bounds).toEqual([[-150, -150, 0], [9150, 6150, 2700]]);
  });
  it('levels are ordered by elevation regardless of connector order', () => {
    const upper = JSON.parse(JSON.stringify(c.inputs.levels[0].payload));
    upper.level = { ...upper.level, id: 'L1', elevation_mm: 3000 };
    const rs = computeOutput(model, c.component, 'rooms', { levels: [{ connectorId: 'b', payload: upper }, c.inputs.levels[0]] }) as RoomSet;
    expect(rs.rooms.map(r => r.level)).toEqual(['L0', 'L0', 'L1', 'L1']);
  });
});
