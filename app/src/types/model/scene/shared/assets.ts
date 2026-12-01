// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Product models (furniture GLB from the library, R2): loaded once per URL, cloned per placement, scaled to the
// placement's box (the product size the furnishing plan is checked against) and seated on its floor. glTF is y-up
// like the viewer, so a model is placed in viewer space: position = toViewer(project), rotation about viewer Y.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class ModelAssets {
  private cache = new Map<string, Promise<THREE.Object3D | null>>();
  private loader = new GLTFLoader();
  loaded = 0; failed = 0;
  load(url: string): Promise<THREE.Object3D | null> {
    let p = this.cache.get(url);
    if (!p) {
      p = this.loader.loadAsync(url).then(g => { this.loaded++; return g.scene as THREE.Object3D; }).catch(() => { this.failed++; return null; });
      this.cache.set(url, p);
    }
    return p;
  }
  /** A clone fitted into a viewer-space box size (w, h, d) with its base at y = 0 and centred on x/z. */
  static fit(src: THREE.Object3D, size: [number, number, number]): THREE.Object3D {
    const o = src.clone(true);
    const box = new THREE.Box3().setFromObject(o), s = box.getSize(new THREE.Vector3());
    const k = Math.min(size[0] / (s.x || 1), size[1] / (s.y || 1), size[2] / (s.z || 1));
    const g = new THREE.Group();
    o.scale.setScalar(Number.isFinite(k) && k > 0 ? k : 1);
    const b2 = new THREE.Box3().setFromObject(o), c = b2.getCenter(new THREE.Vector3());
    o.position.sub(new THREE.Vector3(c.x, b2.min.y, c.z));
    g.add(o);
    return g;
  }
  dispose() {
    for (const p of this.cache.values()) void p.then(o => o?.traverse(x => {
      if (x instanceof THREE.Mesh) { x.geometry.dispose(); (Array.isArray(x.material) ? x.material : [x.material]).forEach(mt => { for (const v of Object.values(mt)) if (v instanceof THREE.Texture) v.dispose(); mt.dispose(); }); }
    }));
    this.cache.clear();
  }
}
