// AI image of a render (feature 10): the prompt from the style, the provider size, and the AI image kept with its
// shot (stored beside the render, kept while the shot stays the same, removable, never the published image).
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import plugin from './plugin';
import { RENDER, type RenderPart } from './model';
import { aiPrompt, aiSize } from './ai';

const ai = { blob: 'blobs/x/ai.png', width_px: 1184, height_px: 672, at: '2026-12-10T10:00:00Z', provider: 'fal.ai flux-pro/v1/canny', style: 'japandi', prompt: 'p' };
const base = () => ({ [RENDER]: { shots: [{ id: 'S1', name: 'A', camera: 'V1', width: 1920, height: 1080, options: {}, tier: 'desktop', image: { blob: 'blobs/x/r.png', width_px: 1920, height_px: 1080, at: '2026-12-10T09:00:00Z' } }], published: 'S1', kept: null } });
const run = (parts: Record<string, unknown>, type: string, payload: unknown) => applyCommand(plugin, { component: { id: 'r', type: { id: 'myhouse.render' }, name: 'R' }, parts } as never, type, payload as never) as Record<string, unknown>;
const shot = (parts: Record<string, unknown>) => (parts[RENDER] as RenderPart).shots[0];

describe('AI image', () => {
  it('prompt carries the style and the person’s words and asks to keep the layout', () => {
    const p = aiPrompt('japandi', 'evening light');
    expect(p).toMatch(/Japandi/); expect(p).toMatch(/evening light/); expect(p).toMatch(/exactly where it is/);
  });
  it('provider size keeps the aspect at about one megapixel, multiples of 16', () => {
    const s = aiSize(1920, 1080);
    expect(s.width % 16).toBe(0); expect(s.height % 16).toBe(0);
    expect(Math.abs(s.width / s.height - 16 / 9)).toBeLessThan(0.02);
    expect(s.width * s.height).toBeLessThan(1_100_000);
  });
  it('stored with the shot, kept on a rename, dropped with a new camera, removable; the published image stays the render', () => {
    let parts = run(base(), 'render.setAiImage', { shot: 'S1', ai });
    expect(shot(parts).ai).toEqual(ai);
    expect((parts[RENDER] as RenderPart).published).toBe('S1');
    parts = run(parts, 'render.putShot', { id: 'S1', name: 'B', camera: 'V1', width: 1920, height: 1080, options: {}, tier: 'desktop' });
    expect(shot(parts).ai).toEqual(ai);
    const other = run(parts, 'render.putShot', { id: 'S1', name: 'B', camera: 'V2', width: 1920, height: 1080 });
    expect(shot(other).ai).toBeUndefined();
    parts = run(parts, 'render.setAiImage', { shot: 'S1', ai: null });
    expect(shot(parts).ai).toBeUndefined();
    expect(() => run(parts, 'render.setAiImage', { shot: 'S9', ai })).toThrow();
  });
});
