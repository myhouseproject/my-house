// Screenshot / perf harness (dev only, never in the app bundle): the synthetic bathroom fixture (tiles in two
// options, WC + basin, a saved camera) in the real ModelViewer and the still renderer. Driven by shoot.mjs.
import { computeOutput } from '../../../sdk';
import model from '../index';
import { defaultOptions, normaliseScene } from '../scene/adapter';
import { toViewer, type V3 } from '../scene/geometry';
import { renderStill } from '../scene/shared/still';
import { ModelViewer, type Tier } from '../scene/viewer';
import { syntheticTexture } from './textures';

const q = new URLSearchParams(location.search);
const tier = (q.get('tier') ?? 'high') as Tier;
const textures = q.get('textures') !== '0';
const resolve = (p: string) => (textures ? syntheticTexture(p) : null);
const cases = (await model.fixtures!()).cases;
const c = cases[3];
// ?scene=<url>: a Scene3D dumped by chain.test.ts (E_DUMP) – the real producers' output
const raw = q.get('scene') ? await (await fetch(q.get('scene')!)).json() : computeOutput(model, c.component, 'scene', c.inputs);
const scene = normaliseScene(raw, [{ id: 'L0', elevation: 0 }]);
const v = new ModelViewer(document.getElementById('host')!, { tier, reducedMotion: true, events: {}, resolve });
v.setScene(scene);
v.setEdges(q.get('edges') === '1');
const chosen = defaultOptions(scene.options);
v.setOptions(chosen);
const cam = scene.cameras.find(c => c.id === q.get('cam')) ?? scene.cameras[0];
const poseOf = (pos: V3, tgt: V3) => { const p = toViewer(pos), t = toViewer(tgt), d: V3 = [p[0] - t[0], p[1] - t[1], p[2] - t[2]], l = Math.hypot(...d); return { target: t, dir: [d[0] / l, d[1] / l, d[2] / l] as V3, distance: l }; };
if (q.get('pos') && q.get('tgt')) { const P = (k: string) => q.get(k)!.split(',').map(Number) as V3; v.setLens(62); v.setPose(poseOf(P('pos'), P('tgt')), false); }
else if (q.get('view') === 'camera' && cam) { v.setLens(cam.fovDeg); v.setPose(poseOf(cam.position, cam.target), false); }
if (q.get('opt')) v.setOptions(new Map(scene.options.map(g => [g.group, q.get('opt')!])));
if (q.get('view') === 'cut') v.setClip({ min: [-1e5, -1e5, -1e5], max: [1e5, 1e5, 2.0] }, null);
await v.whenReady();
v.renderNow();
const api = {
  ready: true, items: scene.items.length, stats: () => ({ ...v.composer.stats, textures: v.composer.factory.stats, frames: v.frames }),
  /** Switch the option of the (single) group and resolve after the next drawn frame: returns ms. */
  switchOption: (id: string) => new Promise<number>(res => {
    const t0 = performance.now(); const f0 = v.frames;
    v.setOptions(new Map([[scene.options[0].group, id]]));
    // resolves one animation frame after the switched frame was drawn (GPU work included)
    const wait = () => (v.frames > f0 ? requestAnimationFrame(() => res(performance.now() - t0)) : requestAnimationFrame(wait));
    requestAnimationFrame(wait);
  }),
  /** Same wait for a plain redraw (no change): the frame cost on this device, to separate it from the switch. */
  redraw: () => new Promise<number>(res => {
    const t0 = performance.now(); const f0 = v.frames;
    v.requestRender();
    const wait = () => (v.frames > f0 ? requestAnimationFrame(() => res(performance.now() - t0)) : requestAnimationFrame(wait));
    requestAnimationFrame(wait);
  }),
  /** JS cost of the switch alone (visibility update, no frame). */
  switchCpu: (id: string) => { const t0 = performance.now(); v.setOptions(new Map([[scene.options[0].group, id]])); return performance.now() - t0; },
  still: async (w: number, h: number, option?: string) => {
    const r = await renderStill({ scene, camera: cam, width: w, height: h, resolve, ...(option ? { options: new Map(scene.options.map(g => [g.group, option])) } : {}) });
    const url = await new Promise<string>(res => { const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.readAsDataURL(r.blob); });
    return { url, ms: r.ms, items: r.items, textures: r.textures };
  },
};
(window as unknown as { __h: typeof api }).__h = api;
