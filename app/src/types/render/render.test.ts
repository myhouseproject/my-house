import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { applyCommand, computeOutput } from '../../sdk';
import { formatReport, runConformance } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import planned from './index';
import plugin from './plugin';
import { RENDER, type RenderPart } from './model';
import { normaliseScene, optionVisible, defaultOptions } from './scene/shared/adapter';
import { verticalShift } from './scene/shared/still';

const here = dirname(fileURLToPath(import.meta.url));
const cases = async () => (await plugin.fixtures!()).cases;

describe('render – shared scene core', () => {
  it('scene/shared is byte-identical to the building model copy (drift guard until F moves it to sdk/three)', () => {
    const mine = join(here, 'scene/shared'), theirs = join(here, '../model/scene/shared');
    const files = readdirSync(theirs).filter(f => f.endsWith('.ts')).sort();
    expect(readdirSync(mine).filter(f => f.endsWith('.ts')).sort()).toEqual(files);
    for (const f of files) expect(readFileSync(join(mine, f), 'utf8'), f).toBe(readFileSync(join(theirs, f), 'utf8'));
  });
  it('two-point correction: a camera looking down shifts the image so the target stays centred', () => {
    expect(verticalShift([0, 1.5, 0], [0, 1.5, -3], 60)).toBeCloseTo(0, 9);
    const s = verticalShift([0, 1.6, 0], [0, 1.0, -2.6], 55);
    expect(s).toBeLessThan(0);
    expect(s).toBeCloseTo(Math.tan(Math.atan2(-0.6, 2.6)) / Math.tan((55 * Math.PI) / 360), 9);
  });
  it('fixture scene: cameras, options and pieces survive normalisation; option visibility', async () => {
    const s = normaliseScene((await cases())[0].inputs.scene[0].payload);
    expect(s.cameras.map(c => [c.id, c.verticalCorrection])).toEqual([['V1', true]]);
    const chosen = defaultOptions(s.options);
    expect([...chosen]).toEqual([['c-tiles', 'A']]);
    const shown = s.items.filter(i => optionVisible(i, chosen)).map(i => i.id);
    expect(shown).toContain('fin:A:W'); expect(shown).not.toContain('fin:B:W');
    const b = s.items.find(i => i.id === 'fin:B:W')!;
    expect(b.geometry.kind === 'polygon' && b.geometry.pieces!.length).toBeGreaterThan(50);
    expect(s.materials.get('tileA')).toMatchObject({ tile: [0.598, 0.598], map: 'blobs/demo/tex-stone-light.png', kind: 'tile' });
  });
});

describe('render – type', () => {
  it('the catalogue registers the real plugin', () => {
    expect(planned).toBe(plugin);
    expect(plugin.manifest.maturity).toBe('preview');
    expect(plugin.manifest.ports.outputs[0]).toMatchObject({ name: 'image', contract: 'Image@1.0.0' });
  });
  it('image output: the published shot as Image@1; what is published stays published; nothing rendered → no payload', async () => {
    const c = (await cases())[0];
    const img = computeOutput(plugin, c.component, 'image', c.inputs);
    expect(contracts.resolve('Image@1.0.0')!.schema.safeParse(img).success).toBe(true);
    expect(img).toMatchObject({ blob: 'blobs/demo/render-S1.png', width_px: 1920, height_px: 1080, mime: 'image/png' });
    const none = applyCommand(plugin, c.component, 'render.removeShot', { id: 'S1' });
    expect(computeOutput(plugin, { ...c.component, parts: none }, 'image', c.inputs)).toMatchObject({ blob: 'blobs/demo/render-S1.png' });   // kept
    const resized = applyCommand(plugin, c.component, 'render.putShot', { id: 'S1', name: 'x', camera: 'V1', width: 800, height: 600, options: { 'c-tiles': 'B' } });
    expect(computeOutput(plugin, { ...c.component, parts: resized }, 'image', c.inputs)).toMatchObject({ blob: 'blobs/demo/render-S1.png' });
    const blank = { ...c.component, parts: plugin.definition.create({} as never, {}) };
    expect(computeOutput(plugin, blank, 'image', c.inputs)).toBeUndefined();
  });
  it('changing camera, size or option drops the stale image; renaming keeps it', async () => {
    const c = (await cases())[0];
    const shot = (parts: unknown) => (parts as Record<string, RenderPart>)[RENDER].shots[0];
    const renamed = applyCommand(plugin, c.component, 'render.putShot', { id: 'S1', name: 'Nowa nazwa', camera: 'V1', width: 1920, height: 1080, options: { 'c-tiles': 'B' } });
    expect(shot(renamed).image).toBeDefined();
    const bigger = applyCommand(plugin, c.component, 'render.putShot', { id: 'S1', name: 'x', camera: 'V1', width: 3840, height: 2160, options: { 'c-tiles': 'B' } });
    expect(shot(bigger).image).toBeUndefined();
    const otherOption = applyCommand(plugin, c.component, 'render.putShot', { id: 'S1', name: 'x', camera: 'V1', width: 1920, height: 1080, options: { 'c-tiles': 'A' } });
    expect(shot(otherOption).image).toBeUndefined();
    expect(() => applyCommand(plugin, { ...c.component, parts: bigger }, 'render.publish', { shot: 'S1' })).toThrow(/no image/);
  });
  it('conformance kit', async () => {
    const r = await runConformance(plugin);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 30_000);
  it('300-step command fuzz (outputs always valid: the published image is kept)', async () => {
    const c = (await cases())[0];
    const r = runFuzz(plugin, { fixture: { component: c.component, inputs: c.inputs }, steps: 300, seed: 5 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.applied).toBeGreaterThan(50);
  }, 60_000);
});
