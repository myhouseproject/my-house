import { describe, expect, it } from 'vitest';
import { stageOverview } from './overview';
import type { LoadedComponent } from '../../core/model';

const comp = (id: string, type: string, settings: Record<string, unknown> = {}) =>
  ({ component: { id, name: id, type: { id: `myhouse.${type}` }, settings, lifecycle: {} } } as unknown as LoadedComponent);

describe('Stages overview', () => {
  const live = [comp('plan', 'floorplan'), comp('model', 'model'), comp('kitchen', 'kitchen'), comp('pipes', 'plumbing', { 'myhouse.stage': 'raw-closed' })];
  const outputs = {
    model: { semantic: { tables: {
      Walls: [{ urn: 'W1', stage: 'raw-open', netArea_m2: 20 }],
      WallLayers: [{ urn: 'W1.L1', fn: 'core', material: 'Block', stage: 'raw-open', area_m2: 20 }, { urn: 'W1.L2', fn: 'insulation', material: 'EPS', stage: 'developer', area_m2: 20 }],
      Openings: [{ urn: 'O1', kind: 'window', stage: 'raw-closed' }], Slabs: [], Roofs: [],
    } } },
    kitchen: { quantities: { lines: [{ qty: 2, unitPrice: { amount: 100 } }, { qty: 1 }] } },
  };
  const ov = stageOverview(live, outputs);
  const row = (s: string) => ov.stages.find(r => r.stage === s)!;
  it('puts items by their stage, building items apart', () => {
    expect(row('interior').items.map(i => i.id)).toEqual(['kitchen']);
    expect(row('raw-closed').items.map(i => i.id)).toEqual(['pipes']);
    expect(ov.mixed.map(i => i.id)).toEqual(['plan', 'model']);
  });
  it('sums quantities by element stage and cost by item stage', () => {
    expect(row('raw-open').quantities).toEqual([{ label: 'Walls', value: 20, unit: 'm²' }, { label: 'Wall layer · Block', value: 20, unit: 'm²' }]);
    expect(row('developer').quantities).toEqual([{ label: 'Wall layer · EPS', value: 20, unit: 'm²' }]);
    expect(row('raw-closed').quantities).toEqual([{ label: 'Windows', value: 1, unit: 'pcs' }]);
    expect(row('interior')).toMatchObject({ cost: 200, unpriced: 1 });
  });
  it('lists what is missing', () => {
    expect(row('raw-open').missing).toContain('No ceilings or slabs');
    expect(row('raw-closed').missing).toEqual(['No roof', 'No external door']);
    expect(row('developer').missing).toContain('No electrics');
    expect(row('land').missing).toEqual(['No plot yet']);
  });
});
