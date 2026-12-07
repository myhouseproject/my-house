// S6c review: an underlay crop is drawn as a source rectangle of the image (canvas) / a clipped viewport (SVG).
import { describe, expect, it } from 'vitest';
import { renderCanvas } from './canvas';
import { renderSvg } from './svg';
import { imageCorners, type DisplayList, type ImageItem } from './display';

const item = (crop?: [number, number, number, number]): ImageItem => ({ k: 'image', src: 'blobs/r/p1.png', width: 600, height: 400, transform: [10, 0, 0, 10, 0, 0], ...(crop ? { crop } : {}) });
function fakeCtx() {
  const calls: unknown[][] = [];
  const noop = () => undefined;
  const ctx = new Proxy({ drawImage: (...a: unknown[]) => { calls.push(a); } } as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : typeof k === 'string' && /^[a-z]/.test(k) ? noop : undefined), set: () => true,
  });
  return { ctx, calls };
}
const list = (it: ImageItem): DisplayList => ({ layers: [{ id: 'u', items: [it] }] });
const img = { naturalWidth: 1200, naturalHeight: 800 } as unknown as CanvasImageSource;

describe('image crop', () => {
  it('canvas: draws only the crop rectangle, scaled from image units to the bitmap', () => {
    const { ctx, calls } = fakeCtx();
    renderCanvas(ctx as never, list(item([100, 50, 200, 100])), { x: 0, y: 0, k: 0.01 } as never, { width: 100, height: 100, image: () => img });
    expect(calls.at(-1)).toEqual([img, 200, 100, 400, 200, 100, 50, 200, 100]);
    const plain = fakeCtx();
    renderCanvas(plain.ctx as never, list(item()), { x: 0, y: 0, k: 0.01 } as never, { width: 100, height: 100, image: () => img });
    expect(plain.calls.at(-1)).toEqual([img, 0, 0, 600, 400]);
  });
  it('the bounds follow the crop; SVG export clips to it', () => {
    expect(imageCorners(item([100, 50, 200, 100]))).toEqual([[1000, 500], [3000, 500], [3000, 1500], [1000, 1500]]);
    expect(renderSvg(list(item([100, 50, 200, 100])))).toContain('viewBox="100 50 200 100"');
  });
});
