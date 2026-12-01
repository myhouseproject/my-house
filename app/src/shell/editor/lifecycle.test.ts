import { describe, expect, it } from 'vitest';
import { lifecycles } from './lifecycle';

describe('tab lifecycle contract (E01-F01-S04)', () => {
  it('caches view state on deactivate, restores it, and asks before closing uncommitted tool state', () => {
    let pending = true, committed = false;
    const off = lifecycles.register('ws/plan', {
      onDeactivate: () => ({ camera: { x: 1, y: 2, k: 1.5 }, tool: 'wall' }),
      hasUncommittedToolState: () => pending,
      commitToolState: () => { committed = true; pending = false; },
      canDeactivate: () => true,
    });
    expect(lifecycles.isMounted('ws/plan')).toBe(true);
    expect(lifecycles.needsPrompt('ws/plan')).toBe(true);
    lifecycles.commit('ws/plan');
    expect(committed).toBe(true);
    expect(lifecycles.needsPrompt('ws/plan')).toBe(false);
    lifecycles.deactivate('ws/plan');                 // editor unmounted: WebGL released, state cached
    off();
    expect(lifecycles.isMounted('ws/plan')).toBe(false);
    expect(lifecycles.restored('ws/plan')).toEqual({ camera: { x: 1, y: 2, k: 1.5 }, tool: 'wall' });
    lifecycles.forget('ws/plan');
    expect(lifecycles.restored('ws/plan')).toBeUndefined();
  });
  it('an editor bug in a hook never blocks navigation', () => {
    lifecycles.register('ws/x', { canDeactivate: () => { throw new Error('boom'); }, onDeactivate: () => { throw new Error('boom'); } });
    expect(lifecycles.canDeactivate('ws/x')).toBe(true);
    expect(() => lifecycles.deactivate('ws/x')).not.toThrow();
  });
});
