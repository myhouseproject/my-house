// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Still renderer (E30-F01-S02 renders from saved cameras): a normalised Scene3D drawn off-screen at a chosen
// resolution with the desktop lighting tier (soft shadows + GTAO), sRGB + ACES, waiting for every product texture
// and model, from a saved camera (lens, position, target) with optional two-point perspective correction (the camera
// looks horizontally and the image is shifted vertically, so verticals stay vertical). Returns a PNG blob.
import * as THREE from 'three';
import { defaultOptions, optionVisible, type NormalisedScene, type SceneCamera, type SceneItem } from './adapter';
import { SceneComposer } from './composer';
import { toViewer, type V3 } from './geometry';
import { AmbientOcclusion, Lighting, configureRenderer, type LightTier } from './lighting';
import type { Resolve } from './materials';

export interface StillRequest {
  scene: NormalisedScene;
  camera: SceneCamera;
  width: number; height: number;
  tier?: LightTier;                              // default desktop
  resolve?: Resolve;
  options?: ReadonlyMap<string, string>;         // option per group (default: camera options, then active)
  categories?: string[];                         // visible categories (default: camera categories or all)
  background?: string;
  timeoutMs?: number;                            // max wait for textures / models
}
export interface StillResult { blob: Blob; width: number; height: number; ms: number; textures: { loaded: number; failed: number }; items: number }

/** Vertical lens shift (NDC) that keeps the target at the same screen height when the camera is levelled. */
export function verticalShift(position: V3, target: V3, fovDeg: number): number {
  const dx = target[0] - position[0], dy = target[1] - position[1], dz = target[2] - position[2];
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return Math.tan(pitch) / Math.tan((fovDeg * Math.PI) / 360);
}

/** Place a perspective camera from a saved camera (project metres); with `verticalCorrection` the view is levelled
 *  and shifted (two-point perspective). */
export function placeCamera(cam: THREE.PerspectiveCamera, c: SceneCamera, aspect: number) {
  const p = toViewer(c.position), t = toViewer(c.target);
  cam.fov = c.fovDeg; cam.aspect = aspect;
  const dist = Math.hypot(t[0] - p[0], t[1] - p[1], t[2] - p[2]);
  cam.near = Math.max(0.02, Math.min(0.1, dist / 50)); cam.far = Math.max(200, dist * 40);
  cam.position.set(...p);
  if (c.verticalCorrection) cam.lookAt(t[0], p[1], t[2]); else cam.lookAt(...t);
  cam.updateProjectionMatrix();
  if (c.verticalCorrection) {
    const shift = verticalShift(p, t, c.fovDeg);
    cam.projectionMatrix.elements[9] += shift;              // column 2, row 1: y_ndc += shift · (−z)/(−z)
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  cam.updateMatrixWorld();
}

export async function renderStill(req: StillRequest): Promise<StillResult> {
  const t0 = performance.now();
  const w = Math.max(16, Math.min(8192, Math.round(req.width))), h = Math.max(16, Math.min(8192, Math.round(req.height)));
  const el = document.createElement('canvas'); el.width = w; el.height = h;
  const tier = req.tier ?? 'desktop';
  const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, preserveDrawingBuffer: true, alpha: false });
  let lighting: Lighting | null = null, ao: AmbientOcclusion | null = null, composer: SceneComposer | null = null;
  const scene = new THREE.Scene();
  try {
    renderer.setPixelRatio(1); renderer.setSize(w, h, false);
    configureRenderer(renderer, tier);
    scene.background = new THREE.Color(req.background ?? '#eef1f4');
    lighting = new Lighting(scene, renderer, tier);
    composer = new SceneComposer({ shadows: tier === 'desktop', resolve: req.resolve });
    composer.setEdges(false);
    composer.update(req.scene);
    const cats = new Set(req.categories ?? req.camera.categories ?? ['structure', 'roof', 'openings', 'finishes', 'furniture', 'services', 'site']);
    const chosen = new Map(defaultOptions(req.scene.options));
    for (const [g, o] of Object.entries(req.camera.options ?? {})) chosen.set(g, o);
    for (const [g, o] of req.options ?? []) chosen.set(g, o);
    composer.setVisibility((i: SceneItem) => cats.has(i.category));
    composer.setOptions(chosen);
    scene.add(composer.root);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.16 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.005; ground.receiveShadow = true;
    scene.add(ground);
    lighting.fit(composer.boundsOf());
    const cam = new THREE.PerspectiveCamera(req.camera.fovDeg, w / h, 0.05, 2000);
    placeCamera(cam, req.camera, w / h);
    // wait for textures and product models (bounded)
    const wait = Promise.all([composer.factory.ready(), new Promise(r => setTimeout(r, 50))]);
    await Promise.race([wait, new Promise(r => setTimeout(r, req.timeoutMs ?? 15000))]);
    await new Promise(r => setTimeout(r, 0));
    if (tier === 'desktop') { try { ao = new AmbientOcclusion(renderer, scene, cam, w, h); } catch { ao = null; } }
    if (ao) ao.render(); else renderer.render(scene, cam);
    const blob = await new Promise<Blob>((res, rej) => el.toBlob(b => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
    const items = composer.items().filter(i => composer!.isVisible(i) && optionVisible(i, chosen)).length;
    const st = composer.factory.stats;
    scene.remove(ground); ground.geometry.dispose(); (ground.material as THREE.Material).dispose();
    return { blob, width: w, height: h, ms: Math.round(performance.now() - t0), textures: { loaded: st.texturesLoaded, failed: st.texturesFailed }, items };
  } finally {
    ao?.dispose(); composer?.dispose(); lighting?.dispose();
    renderer.dispose(); renderer.forceContextLoss();
  }
}
