// Synthetic fixture for the Render type: a 3 × 2.4 m room (box walls, a floor), one tiled wall in two options
// (pieces in the wall's local frame), a saved camera, and a render component with one rendered + published shot.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { RenderPart } from './model';

type P2 = [number, number];
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function pieces(w: number, h: number, tw: number, th: number, j: number, brick: boolean) {
  const out: { o: P2[]; s: number; r: number }[] = [];
  let row = 0;
  for (let y = 0; y < h; y += th + j, row++) {
    const shift = brick && row % 2 ? (tw + j) / 2 : 0;
    for (let x = -shift, col = 0; x < w; x += tw + j, col++) {
      const x0 = Math.max(0, x), x1 = Math.min(w, x + tw), y1 = Math.min(h, y + th);
      if (x1 - x0 > 0.001) out.push({ o: rect(+x0.toFixed(4), +y.toFixed(4), +x1.toFixed(4), +y1.toFixed(4)), s: row * 31 + col, r: 0 });
    }
  }
  return out;
}

/** Scene3D (R2 fields: pieces, option, cameras, options, textured materials). Metres, z up. */
export function demoScene() {
  const wall = (id: string, min: [number, number, number], max: [number, number, number]) => ({ id, pick: `demo/plan#${id}`, layer: 'structure', material: 'wall', geometry: { kind: 'box', min, max } });
  const T = [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0.003, 0, 0, 1];          // wall x = 0, u = +y, v = +z, n = +x
  return {
    units: 'm',
    nodes: [
      wall('W', [-0.2, -0.2, 0], [0, 2.2, 2.4]), wall('N', [-0.2, -0.2, 0], [3.2, 0, 2.4]), wall('E', [3, -0.2, 0], [3.2, 2.2, 2.4]),
      { id: 'R1.F', pick: 'demo/plan#R1', layer: 'finishes', material: 'floor', geometry: { kind: 'polygon', outline: rect(0, 0, 3, 2.2), z: 0.002 } },
      { id: 'fin:A:W:j', pick: 'demo/plan#R1.S1', layer: 'finishes', material: 'joint', option: { group: 'c-tiles', id: 'A' }, transform: T, geometry: { kind: 'polygon', outline: rect(0, 0, 2.2, 1.2), z: -0.001 } },
      { id: 'fin:A:W', pick: 'demo/plan#R1.S1', layer: 'finishes', material: 'tileA', option: { group: 'c-tiles', id: 'A' }, transform: T, geometry: { kind: 'polygon', outline: rect(0, 0, 2.2, 1.2), z: 0, pieces: pieces(2.2, 1.2, 0.598, 0.598, 0.002, false) } },
      { id: 'fin:B:W:j', pick: 'demo/plan#R1.S1', layer: 'finishes', material: 'joint', option: { group: 'c-tiles', id: 'B' }, transform: T, geometry: { kind: 'polygon', outline: rect(0, 0, 2.2, 2.4), z: -0.001 } },
      { id: 'fin:B:W', pick: 'demo/plan#R1.S1', layer: 'finishes', material: 'tileB', option: { group: 'c-tiles', id: 'B' }, transform: T, geometry: { kind: 'polygon', outline: rect(0, 0, 2.2, 2.4), z: 0, pieces: pieces(2.2, 2.4, 0.298, 0.098, 0.002, true) } },
    ],
    materials: [
      { id: 'wall', color: '#e9e5dd', roughness: 0.9 }, { id: 'floor', color: '#b9a88e', roughness: 0.8 }, { id: 'joint', color: '#cfcac2', roughness: 0.95, kind: 'joint' },
      { id: 'tileA', color: '#e3ded4', roughness: 0.4, kind: 'tile', tile: [0.598, 0.598], joint: { width: 0.002, color: '#cfcac2' }, variation: 0.05, productName: 'Gres demo 60×60', map: 'blobs/demo/tex-stone-light.png' },
      { id: 'tileB', color: '#6f8f86', roughness: 0.15, kind: 'tile', tile: [0.298, 0.098], joint: { width: 0.002, color: '#f0eee9' }, variation: 0.08, productName: 'Płytka demo 10×30' },
    ],
    bounds: [[-0.2, -0.2, 0], [3.2, 2.2, 2.4]],
    options: [{ group: 'c-tiles', label: 'Łazienka', options: [{ id: 'A', name: 'A · 60×60', active: true }, { id: 'B', name: 'B · 10×30', active: false }] }],
    cameras: [{ id: 'V1', name: 'Ściana z płytkami', position: [2.6, 1.6, 1.5], target: [0, 0.9, 1.0], fovDeg: 55, lens_mm: 23, verticalCorrection: true, categories: ['structure', 'finishes'], level: null, section: null }],
  };
}

export const RENDER_PART: RenderPart = {
  shots: [{ id: 'S1', name: 'Ściana – wariant B', camera: 'V1', width: 1920, height: 1080, options: { 'c-tiles': 'B' }, tier: 'desktop',
    image: { blob: 'blobs/demo/render-S1.png', sha256: 'b'.repeat(64), width_px: 1920, height_px: 1080, at: '2026-12-01T10:00:00Z', camera: 'Ściana z płytkami' } }],
  published: 'S1',
  kept: null,
};

const comp = (plugin: ComponentTypePlugin, render: Json): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'render', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Wizualizacje',
    parts: partRefs(plugin), settings: {}, connectors: [{ id: 'c-scene', target: { port: 'scene' }, source: { component: 'model', port: 'scene' }, policy: 'live' as const }],
    lifecycle: { created: { at: '2026-12-01T09:00:00Z', by: 'owner' }, modified: { at: '2026-12-01T09:00:00Z', by: 'owner' } },
  },
  parts: { 'render.yaml': render, 'notes.yaml': { notes: '' } },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'one published shot of a tiled wall (option B)', component: comp(plugin, RENDER_PART as unknown as Json), inputs: { scene: [{ connectorId: 'c-scene', payload: demoScene() }] } },
  ],
});
