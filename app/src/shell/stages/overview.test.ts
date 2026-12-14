import { describe, expect, it } from 'vitest';
import { stageOverview } from './overview';
import type { LoadedComponent } from '../../core/model';
import { computeOutput } from '../../sdk';
import costs from '../../types/costs';
import { costsPart, fixtureInputs } from '../../types/costs/fixtures';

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
  it('OUT-COST-008: with a cost estimate, stage costs (gross) sum to the estimate total', () => {
    const withCosts = [...live, comp('costs', 'costs')];
    const o = stageOverview(withCosts, { ...outputs, costs: { budget: { totals: { net: 1450, vat: 116, gross: 1566 }, lines: [
      { quantityRef: 'kitchen#U1', total: 1000, vat: 80 },                    // kitchen item → interior
      { quantityRef: 'model#door:raw-closed', total: 300, vat: 24, stage: 'raw-closed' },
      { quantityRef: 'X1', total: 100, vat: 8, stage: 'developer' },
      { quantityRef: 'X2', total: 50, vat: 4 },                               // own line with no stage
    ] } } });
    const r = (s: string) => o.stages.find(x => x.stage === s)!;
    expect(r('interior').cost).toBe(1080);
    expect(r('raw-closed').cost).toBe(324);
    expect(r('developer').cost).toBe(108);
    expect(o.estimate).toEqual({ gross: 1566, unstaged: 54, unstagedLines: 1 });
    expect(o.stages.reduce((a, x) => a + x.cost, 0) + o.estimate!.unstaged).toBe(1566);
  });
  it('OUT-COST-008: the real estimate output adds up by stage, mixed VAT rates included', () => {
    const part = { ...costsPart(), prices: { 'model#door:interior': 900, 'model#floor:R01': 80 }, vatOf: { 'kitchen#U1': 0.23 } };
    const budget = computeOutput(costs, { component: { id: 'costs' }, parts: { 'costs.yaml': part } } as never, 'budget', fixtureInputs()) as { totals: { gross: number } };
    const o = stageOverview([comp('kitchen', 'kitchen'), comp('tiles', 'cladding'), comp('model', 'model'), comp('costs', 'costs')], { costs: { budget } });
    const sum = o.stages.reduce((a, x) => a + x.cost, 0) + o.estimate!.unstaged;
    expect(Math.round(sum * 100) / 100).toBe(budget.totals.gross);
    expect(o.estimate!.unstagedLines).toBe(1);   // the own line "Tiling labour" has no stage
  });
});
