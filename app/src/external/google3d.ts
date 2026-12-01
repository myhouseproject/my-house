// Google Photorealistic 3D Tiles in a three.js scene (3d-tiles-renderer). Loaded on demand (code-split): only
// when a user with a configured key turns the layer on. The tileset is re-oriented so the geo anchor becomes the
// local origin with +Y up and true north on −Z, then rotated so true north matches the plan's north (scene axes
// follow the project: x = plan x, z = plan y). Nothing is stored: tiles live in memory while displayed.
import * as THREE from 'three';
import type { Tiles3dHandle, Tiles3dMount } from '../contracts/external';
import { root3dUrl } from './providers/google';

export async function mountGoogleTiles(apiKey: string, m: Tiles3dMount): Promise<Tiles3dHandle> {
  const [{ TilesRenderer }, plugins] = await Promise.all([import('3d-tiles-renderer'), import('3d-tiles-renderer/plugins')]);
  const scene = m.scene as THREE.Scene, camera = m.camera as THREE.PerspectiveCamera, renderer = m.renderer as THREE.WebGLRenderer;
  const tiles = new TilesRenderer(root3dUrl(apiKey));
  tiles.registerPlugin(new plugins.GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true }));
  tiles.registerPlugin(new plugins.TileCompressionPlugin());
  tiles.registerPlugin(new plugins.ReorientationPlugin({ lat: m.anchor.lat * THREE.MathUtils.DEG2RAD, lon: m.anchor.lon * THREE.MathUtils.DEG2RAD, height: m.anchor.height_m, recenter: true }));
  tiles.errorTarget = 12;
  const holder = new THREE.Group();
  holder.name = 'google-3d-tiles';
  holder.rotation.y = -m.trueNorthDeg * THREE.MathUtils.DEG2RAD;
  holder.add(tiles.group as unknown as THREE.Object3D);
  scene.add(holder);
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  return {
    update() { camera.updateMatrixWorld(); tiles.setResolutionFromRenderer(camera, renderer); tiles.update(); },
    attributions() {
      const list = tiles.getAttributions().map(a => String(a.value ?? '')).flatMap(v => v.split(/[;,]\s*/)).map(s => s.trim()).filter(Boolean);
      const uniq = [...new Set(list)].sort();
      return ['Google', ...uniq.filter(s => !/^google$/i.test(s))].join(' · ');
    },
    dispose() { scene.remove(holder); tiles.dispose(); },
  };
}
