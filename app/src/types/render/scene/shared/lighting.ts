// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Lighting tiers (E16-F02-S04) and colour pipeline (E30-F01-S01):
//   phone   – hemisphere + image-based environment (RoomEnvironment, PMREM), no shadow maps, no post-processing;
//   desktop – the same plus a soft-shadow sun (PCF soft, 2048²) and screen-space ambient occlusion (GTAO).
// Both: sRGB output, ACES filmic tone mapping (applied once – by the renderer, or by OutputPass when composing).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';

export type LightTier = 'phone' | 'desktop';

export function configureRenderer(r: THREE.WebGLRenderer, tier: LightTier) {
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = tier === 'desktop'; r.shadowMap.type = THREE.PCFSoftShadowMap;
}

export class Lighting {
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.0);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0xddd6ca, 0.85);   // warm bounce lights ceilings from below
  private env: THREE.Texture | null = null;
  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer, readonly tier: LightTier) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      this.env = pmrem.fromScene(room, 0.04).texture;
      room.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      pmrem.dispose();
      scene.environment = this.env;
      scene.environmentIntensity = tier === 'desktop' ? 0.5 : 0.65;
    } catch { /* no environment (headless without float textures) – hemisphere still lights the scene */ }
    this.hemi.intensity = tier === 'desktop' ? 0.75 : 1.0;
    this.sun.castShadow = tier === 'desktop';
    this.sun.intensity = tier === 'desktop' ? 2.0 : 1.6;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.02; this.sun.shadow.radius = 4;
    scene.add(this.hemi, this.sun, this.sun.target);
  }
  /** Aim the sun and its shadow camera at a viewer-space box. */
  fit(box: THREE.Box3 | null) {
    if (!box || box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 4);
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -r * 1.4, right: r * 1.4, top: r * 1.4, bottom: -r * 1.4, near: 0.5, far: r * 8 });
    cam.updateProjectionMatrix();
    this.sun.target.position.copy(c);
    this.sun.position.set(c.x + r * 1.4, c.y + r * 2.6, c.z + r * 1.9);
  }
  /** Image-based lighting on / off (lite drawing on phones); the hemisphere light is raised to compensate. */
  setEnvironment(on: boolean) {
    this.scene.environment = on ? this.env : null;
    this.hemi.intensity = on ? (this.tier === 'desktop' ? 0.75 : 1.0) : 1.6;
  }
  dispose() {
    this.scene.remove(this.hemi, this.sun, this.sun.target);
    this.sun.shadow.map?.dispose(); this.sun.dispose(); this.hemi.dispose();
    if (this.scene.environment === this.env) this.scene.environment = null;
    this.env?.dispose();
  }
}

/** Desktop post-processing: render → GTAO (honours the clipping planes) → OutputPass (tone mapping + sRGB). */
export class AmbientOcclusion {
  readonly composer: EffectComposer;
  private gtao: GTAOPass;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, w: number, h: number, planes: THREE.Plane[] = []) {
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(scene, camera));
    this.gtao = new GTAOPass(scene, camera, w, h);
    // section caps lie exactly on the clipping planes: the AO pass clips 2 mm further out so caps are not cut in it
    const loose = planes.map(() => new THREE.Plane());
    this.gtao.normalMaterial.clippingPlanes = loose;
    const syncPlanes = () => planes.forEach((p, i) => loose[i].set(p.normal, p.constant + 0.002));
    this.gtao.normalMaterial.side = THREE.DoubleSide;
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1, scale: 1, samples: 16 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 16 });
    // lines (edges, grid, handles) must not write into the AO normal/depth pass – they would darken what they cross
    const gtao = this.gtao as unknown as { renderOverride: (...a: unknown[]) => void };
    const original = gtao.renderOverride.bind(this.gtao);
    gtao.renderOverride = (...a: unknown[]) => {
      const hidden: THREE.Object3D[] = [];
      scene.traverseVisible(o => { if ((o as THREE.Line).isLine || (o as THREE.Points).isPoints || o.userData.noAO) hidden.push(o); });
      for (const o of hidden) o.visible = false;
      syncPlanes();
      try { original(...a); } finally { for (const o of hidden) o.visible = true; }
    };
    this.composer.addPass(this.gtao);
    this.composer.addPass(new OutputPass());
  }
  setSize(w: number, h: number) { this.composer.setSize(w, h); }
  render() { this.composer.render(); }
  dispose() {
    for (const p of this.composer.passes) (p as { dispose?: () => void }).dispose?.();
    this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    this.composer.dispose();
  }
}
