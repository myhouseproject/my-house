// ModelViewer construction failure (S4a review): when anything after the canvas was attached throws, the viewer
// disposes the renderer and removes the canvas before rethrowing – "Try again" never leaves orphan WebGL contexts.
import { describe, expect, it, vi } from 'vitest';

const made: { removed: number; disposed: number; lost: number }[] = [];
vi.mock('three', async orig => {
  const real = await orig<typeof import('three')>();
  class FakeRenderer {
    stats = { removed: 0, disposed: 0, lost: 0 };
    shadowMap = { enabled: false, type: 0 };
    domElement = { setAttribute() {}, addEventListener() {}, removeEventListener() {}, style: {}, remove: () => { this.stats.removed++; } };
    constructor() { made.push(this.stats); }
    setPixelRatio() {}
    setSize() {}
    dispose() { this.stats.disposed++; }
    forceContextLoss() { this.stats.lost++; }
  }
  return { ...real, WebGLRenderer: FakeRenderer };
});

describe('ModelViewer – failed start', () => {
  it('removes the canvas and disposes the renderer when the start fails after attaching it', async () => {
    const g = globalThis as unknown as { window?: unknown };
    const hadWindow = 'window' in g;
    if (!hadWindow) g.window = { devicePixelRatio: 1 };
    try {
      const { ModelViewer } = await import('./viewer');
      const appended: unknown[] = [];
      const host = { append: (el: unknown) => appended.push(el), clientWidth: 0, clientHeight: 0 } as unknown as HTMLElement;
      // the node test runner has no DOM: lighting, controls or the resize observer throw after the canvas is attached
      expect(() => new ModelViewer(host, { tier: 'low', reducedMotion: true, events: {} })).toThrow();
      expect(appended).toHaveLength(1);
      expect(made.at(-1)).toEqual({ removed: 1, disposed: 1, lost: 1 });
    } finally { if (!hadWindow) delete g.window; }
  });
});
