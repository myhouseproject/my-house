import { describe, expect, it } from 'vitest';
import { sceneItemStage } from './stage';

describe('3D stage of a scene item', () => {
  it('own stage, else the kind / category default', () => {
    expect(sceneItemStage({ stage: 'developer', category: 'structure', kind: 'wall' })).toBe('developer');
    expect(sceneItemStage({ stage: null, category: 'structure', kind: 'wall' })).toBe('raw-open');
    expect(sceneItemStage({ stage: null, category: 'roof', kind: 'roof' })).toBe('raw-closed');
    expect(sceneItemStage({ stage: null, category: 'furniture', kind: null })).toBe('interior');
    expect(sceneItemStage({ stage: null, category: 'site', kind: null })).toBe('land');
    expect(sceneItemStage({ stage: null, category: 'annotation', kind: null })).toBeNull();
  });
});
