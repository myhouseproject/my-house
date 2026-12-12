import { describe, expect, it } from 'vitest';
import { defaultElementStage, defaultItemStage, defaultLayerStage, elementStage, inStage, itemStage, STAGE_SETTING, wallLayerStages } from './stages';

describe('construction stages', () => {
  it('defaults follow the owner list', () => {
    expect(defaultElementStage('exterior')).toBe('raw-open');
    expect(defaultElementStage('slab')).toBe('raw-open');
    expect(defaultElementStage('roof')).toBe('raw-closed');
    expect(defaultElementStage('window')).toBe('raw-closed');
    expect(defaultElementStage('door', 'exterior')).toBe('raw-closed');
    expect(defaultElementStage('door', 'partition')).toBe('interior');
    expect(defaultElementStage('floor')).toBe('interior');
    expect(defaultLayerStage('core')).toBe('raw-open');
    expect(defaultLayerStage('insulation')).toBe('developer');
    expect(defaultLayerStage('finish')).toBe('developer');
  });
  it('an authored stage wins over the default', () => {
    expect(elementStage('door', 'raw-open', 'partition')).toBe('raw-open');
    expect(elementStage('door', 'nonsense', 'partition')).toBe('interior');
  });
  it('wall layers: the core run follows the wall, others take their side override', () => {
    const layers = [{ fn: 'finish' }, { fn: 'core' }, { fn: 'core' }, { fn: 'insulation' }, { fn: 'finish' }];
    expect(wallLayerStages({ layers })).toEqual(['developer', 'raw-open', 'raw-open', 'developer', 'developer']);
    expect(wallLayerStages({ layers, stage: 'raw-closed', layerStages: { 'insulation:1': 'raw-closed', 'finish:-1': 'interior' } }))
      .toEqual(['interior', 'raw-closed', 'raw-closed', 'raw-closed', 'developer']);
  });
  it('items: type default or own setting', () => {
    expect(defaultItemStage('myhouse.garden')).toBe('land');
    expect(defaultItemStage('myhouse.plumbing')).toBe('developer');
    expect(defaultItemStage('myhouse.kitchen')).toBe('interior');
    expect(defaultItemStage('myhouse.floorplan')).toBeNull();
    expect(itemStage('myhouse.kitchen', { [STAGE_SETTING]: 'developer' })).toBe('developer');
  });
  it('slicer: up to a stage, or only it; things of no stage always show', () => {
    expect(inStage({ stage: 'raw-closed', mode: 'upTo' }, 'raw-open')).toBe(true);
    expect(inStage({ stage: 'raw-closed', mode: 'upTo' }, 'developer')).toBe(false);
    expect(inStage({ stage: 'raw-closed', mode: 'only' }, 'raw-open')).toBe(false);
    expect(inStage({ stage: 'raw-closed', mode: 'only' }, null)).toBe(true);
    expect(inStage(null, 'interior')).toBe(true);
  });
});
