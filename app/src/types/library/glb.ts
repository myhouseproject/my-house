// GLB/glTF product import (E31-F01-S06) – loaded on demand from the editor (never in the initial bundle).
// Loads the file with three's GLTFLoader (meshopt decoder and Draco decoder fetched only when the file needs them),
// bakes world transforms, normalises to metres / Y up / pivot at the floor centre (geometry.ts), writes the
// normalised scene back as GLB (GLTFExporter) plus a decimated LOD GLB when the model is heavy.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { analyse, type Unit } from './geometry';

export interface ImportedModel {
  glb: Uint8Array; lod: Uint8Array | null;
  analysis: ReturnType<typeof analyse>;
  needed: { meshopt: boolean; draco: boolean };
}

function extensionsUsed(buf: ArrayBuffer): string[] {
  const dv = new DataView(buf);
  try {
    if (dv.getUint32(0, true) === 0x46546c67) {           // 'glTF' binary
      const len = dv.getUint32(12, true);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
      return [...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])];
    }
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf)));
    return [...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])];
  } catch { return []; }
}

async function loaderFor(exts: string[]): Promise<GLTFLoader> {
  const loader = new GLTFLoader();
  if (exts.includes('EXT_meshopt_compression') || exts.includes('KHR_meshopt_compression')) {
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  if (exts.includes('KHR_draco_mesh_compression')) {
    const [{ DRACOLoader }, wrapper, wasm] = await Promise.all([
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'),
      import('three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'),
    ]);
    const urls: Record<string, string> = { 'draco_wasm_wrapper.js': wrapper.default, 'draco_decoder.wasm': wasm.default };
    // hashed asset names: map the decoder's fixed file names to the bundled URLs (same origin – CSP friendly)
    class BundledDraco extends DRACOLoader {
      _loadLibrary(url: string, responseType: string) {
        const l = new THREE.FileLoader(this.manager);
        l.setResponseType(responseType as 'text');
        return new Promise((res, rej) => l.load(urls[url] ?? url, res, undefined, rej));
      }
    }
    const draco = new BundledDraco();
    draco.setDecoderConfig({ type: 'wasm' });
    loader.setDRACOLoader(draco);
  }
  return loader;
}

/** World-space positions + indices of every mesh of a scene (merged). */
function bake(root: THREE.Object3D): { pos: Float32Array; index: Uint32Array } {
  root.updateMatrixWorld(true);
  const pos: number[] = [], index: number[] = [];
  const v = new THREE.Vector3();
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    const g = m.geometry, p = g.attributes.position, base = pos.length / 3;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z); }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) index.push(base + i);
  });
  return { pos: new Float32Array(pos), index: new Uint32Array(index) };
}

async function exportGlb(obj: THREE.Object3D): Promise<Uint8Array> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const out = await new GLTFExporter().parseAsync(obj, { binary: true });
  return new Uint8Array(out as ArrayBuffer);
}

export async function importModel(file: File, opts: { unit?: Unit; up?: 'y' | 'z' } = {}): Promise<ImportedModel> {
  const buf = await file.arrayBuffer();
  const exts = extensionsUsed(buf);
  const loader = await loaderFor(exts);
  const gltf = await loader.parseAsync(buf, '');
  return normalise(gltf.scene, opts, { meshopt: exts.some(e => e.includes('meshopt')), draco: exts.includes('KHR_draco_mesh_compression') });
}

/** A glTF from a URL with its side files next to it (open libraries, e.g. Poly Haven's 1k glTF). */
export async function importModelUrl(url: string, opts: { unit?: Unit; up?: 'y' | 'z' } = {}): Promise<ImportedModel> {
  const loader = await loaderFor([]);
  loader.setCrossOrigin('anonymous');
  const gltf = await loader.loadAsync(url);
  return normalise(gltf.scene, opts, { meshopt: false, draco: false });
}

/** An OBJ file (geometry only; materials become plain grey). */
export async function importObj(file: File, opts: { unit?: Unit; up?: 'y' | 'z' } = {}): Promise<ImportedModel> {
  const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
  const root = new OBJLoader().parse(await file.text());
  root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: 0xcccccc }); });
  return normalise(root, opts, { meshopt: false, draco: false });
}

async function normalise(root: THREE.Object3D, opts: { unit?: Unit; up?: 'y' | 'z' }, needed: ImportedModel['needed']): Promise<ImportedModel> {
  const { pos, index } = bake(root);
  if (!pos.length) throw new Error('Plik nie zawiera siatek / the file has no meshes');
  const analysis = analyse(pos, index, opts);
  const wrapper = new THREE.Group();
  wrapper.matrixAutoUpdate = false;
  wrapper.matrix.fromArray(analysis.matrix);
  wrapper.add(root);
  const scene = new THREE.Scene();
  scene.add(wrapper);
  const glb = await exportGlb(scene);
  let lod: Uint8Array | null = null;
  if (analysis.lod) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(analysis.lod.positions, 3));
    g.setIndex(new THREE.BufferAttribute(analysis.lod.indices, 1));
    g.computeVertexNormals();
    lod = await exportGlb(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcccccc })));
  }
  return { glb, lod, analysis, needed };
}
