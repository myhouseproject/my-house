// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Scene composer (E16-F01-S02): React-free imperative core. Diffs normalised Scene3D items by node id and touches
// only what changed. Geometry is batched per material in a THREE.BatchedMesh (one draw call per material, per-item
// frustum culling, per-item colour for selection, per-item visibility for categories/levels) – picking survives via
// the batch id → item map. Materials are cached by id and disposed when no batch uses them. Every GPU resource
// created is counted, so tests can prove there are no leaks across re-renders.
import * as THREE from 'three';
import { optionVisible, type Category, type MaterialDef, type NormalisedScene, type SceneItem } from './adapter';
import { buildGeometry, toViewer, type V3 } from './geometry';
import { ModelAssets } from './assets';
import { FINISHES, furnitureShape, type Finish } from './furniture';
import { buildRichGeometry } from './finishmesh';
import { MaterialFactory, isRichMaterial, type Resolve } from './materials';

export interface ComposerStats {
  items: number; batches: number;
  geometriesCreated: number; geometriesDisposed: number;     // per-item source geometries
  batchesCreated: number; batchesDisposed: number;           // BatchedMesh objects (incl. capacity rebuilds)
  materialsCreated: number; materialsDisposed: number;
  rich: number;                                              // finish meshes (one per band, uv + colour)
  tiles: number;                                             // tile pieces inside those meshes
}
export interface DiffResult { added: string[]; removed: string[]; updated: string[]; unchanged: number }

interface Entry {
  item: SceneItem; geo: THREE.BufferGeometry; edges: Float32Array; box: THREE.Box3; batch: Batch | null; geomId: number; instId: number;
  mesh?: THREE.Mesh; state?: string;                          // rich finish mesh (own material variant per state)
  model?: THREE.Object3D;                                     // product GLB replacing the box placeholder
  shape?: boolean;                                            // `model` is a drawn furniture shape (furniture.ts)
}
interface Batch { key: string; material: string; mesh: THREE.BatchedMesh; maxVerts: number; maxInst: number; usedVerts: number; liveVerts: number; byInst: Map<number, Entry> }

const WHITE = new THREE.Color(1, 1, 1);
const SELECTED = new THREE.Color(0.25, 0.48, 1.0);
const HOVER = new THREE.Color(0.78, 0.87, 1.0);
const HIGHLIGHT = new THREE.Color(1.0, 0.72, 0.3);          // frame.highlight (hover in Inputs & outputs)
const FALLBACK: MaterialDef = { id: 'default', color: '#dddddd', roughness: 0.9, metalness: 0, opacity: 1 };

export class SceneComposer {
  readonly root = new THREE.Group();
  readonly clippingPlanes: THREE.Plane[];
  readonly stats: ComposerStats = { items: 0, batches: 0, geometriesCreated: 0, geometriesDisposed: 0, batchesCreated: 0, batchesDisposed: 0, materialsCreated: 0, materialsDisposed: 0, rich: 0, tiles: 0 };
  readonly factory: MaterialFactory;
  readonly assets = new ModelAssets();
  private richMats = new Map<string, { mat: THREE.MeshStandardMaterial; users: number; def: string }>();
  private options: ReadonlyMap<string, string> = new Map();
  private resolve: Resolve | undefined;
  private onChange: (() => void) | undefined;
  private entries = new Map<string, Entry>();
  private batches = new Map<string, Batch>();
  private materials = new Map<string, { def: MaterialDef; mat: THREE.MeshStandardMaterial }>();
  private defs = new Map<string, MaterialDef>();
  private visible: (i: SceneItem) => boolean = () => true;
  private selected = new Set<string>();
  private hover: string | null = null;
  private highlighted = new Set<string>();
  private preview: { picks: Set<string>; offset: THREE.Vector3 } | null = null;
  private xray = false;
  private edgesOn = true;
  private edgesDirty = true;
  private edgeLines: THREE.LineSegments;
  private shadows: boolean;
  private matrix = new THREE.Matrix4();
  private shapeMats = new Map<string, THREE.MeshStandardMaterial>();

  constructor(opts: { clippingPlanes?: THREE.Plane[]; shadows?: boolean; resolve?: Resolve; onChange?: () => void } = {}) {
    this.clippingPlanes = opts.clippingPlanes ?? [];
    this.shadows = opts.shadows ?? true;
    this.resolve = opts.resolve; this.onChange = opts.onChange;
    this.factory = new MaterialFactory({ clippingPlanes: this.clippingPlanes, resolve: opts.resolve, onChange: opts.onChange });
    const em = new THREE.LineBasicMaterial({ color: 0x1f2a30, transparent: true, opacity: 0.55, clippingPlanes: this.clippingPlanes, depthWrite: false });
    this.edgeLines = new THREE.LineSegments(new THREE.BufferGeometry(), em);
    this.edgeLines.name = 'edges'; this.edgeLines.renderOrder = 2; this.edgeLines.frustumCulled = false;
    this.root.add(this.edgeLines);
    this.root.name = 'model';
  }

  // ---------- diff ----------
  update(scene: NormalisedScene): DiffResult {
    const res: DiffResult = { added: [], removed: [], updated: [], unchanged: 0 };
    this.defs = scene.materials;
    for (const [id, m] of this.materials) { const d = this.defs.get(id); if (d && JSON.stringify(d) !== JSON.stringify(m.def)) { m.def = d; this.applyMaterial(m.mat, d); } }
    for (const [key, r] of this.richMats) { const d = this.defs.get(key.split('§')[0]); if (d && JSON.stringify(d) !== r.def) { r.def = JSON.stringify(d); this.applyRich(r.mat, d, key.split('§')[1]); } }
    for (const [key, m] of this.shapeMats) this.applyShapeMat(key, m);
    const next = new Set<string>();
    for (const item of scene.items) {
      next.add(item.id);
      const e = this.entries.get(item.id);
      if (!e) { if (this.add(item)) res.added.push(item.id); continue; }
      if (e.item.key === item.key) {
        if (e.item.pick !== item.pick || e.item.level !== item.level || e.item.owner !== item.owner) e.item = item;   // metadata only
        res.unchanged++; continue;
      }
      this.remove(e); this.entries.delete(item.id);
      if (this.add(item)) res.updated.push(item.id);
    }
    for (const [id, e] of [...this.entries]) if (!next.has(id)) { this.remove(e); this.entries.delete(id); res.removed.push(id); }
    this.gcMaterials();
    if (this.shapeMats.size && ![...this.entries.values()].some(e => e.shape)) this.dropShapeMats();
    this.refreshAll();
    this.stats.items = this.entries.size; this.stats.batches = this.batches.size;
    return res;
  }

  private material(id: string): THREE.MeshStandardMaterial {
    const have = this.materials.get(id);
    if (have) return have.mat;
    const d = this.defs.get(id) ?? { ...FALLBACK, id };
    const mat = this.factory.create(d);
    this.applyMaterial(mat, d);
    this.materials.set(id, { def: d, mat });
    this.stats.materialsCreated++;
    return mat;
  }

  private applyMaterial(mat: THREE.MeshStandardMaterial, d: MaterialDef) {
    this.factory.apply(mat, { ...d, map: undefined, pattern: undefined }, { opacity: this.xray ? Math.min(d.opacity, 0.22) : d.opacity });
  }

  /** Rich material variant: state '' | 'sel' | 'hl' | 'hov' tints the emissive channel (selection on textured finishes). */
  private applyRich(mat: THREE.MeshStandardMaterial, d: MaterialDef, state: string) {
    this.factory.apply(mat, d, { vertexColors: true, opacity: this.xray ? Math.min(d.opacity, 0.22) : d.opacity });
    mat.emissive.set(state === 'sel' ? 0x2a55c8 : state === 'hl' ? 0xb36a10 : state === 'hov' ? 0x33507a : 0x000000);
    mat.emissiveIntensity = state ? 0.45 : 0;
  }
  private richMaterial(id: string, state: string): THREE.MeshStandardMaterial {
    const key = `${id}§${state}`, have = this.richMats.get(key);
    if (have) { have.users++; return have.mat; }
    const d = this.defs.get(id) ?? { ...FALLBACK, id };
    const mat = this.factory.create(d, { vertexColors: true });
    this.applyRich(mat, d, state);
    this.richMats.set(key, { mat, users: 1, def: JSON.stringify(d) });
    this.stats.materialsCreated++;
    return mat;
  }
  private releaseRich(id: string, state: string) {
    const key = `${id}§${state}`, r = this.richMats.get(key);
    if (r && --r.users <= 0) { this.factory.release(r.mat); this.richMats.delete(key); this.stats.materialsDisposed++; }
  }

  private gcMaterials() {
    const used = new Set([...this.batches.values()].map(b => b.material));
    for (const [id, m] of this.materials) if (!used.has(id)) { this.factory.release(m.mat); this.materials.delete(id); this.stats.materialsDisposed++; }
  }

  private add(item: SceneItem): boolean {
    if (item.geometry.kind === 'polygon' && isRichMaterial(this.defs.get(item.material))) return this.addRich(item);
    const built = buildGeometry(item.geometry, item.transform);
    if (!built) return false;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(built.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(built.normal, 3));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    this.stats.geometriesCreated++;
    const e: Entry = { item, geo, edges: built.edges, box: new THREE.Box3(new THREE.Vector3(...built.min), new THREE.Vector3(...built.max)), batch: null, geomId: -1, instId: -1 };
    this.entries.set(item.id, e);
    this.place(e);
    this.edgesDirty = true;
    if (item.model) this.loadModel(e);
    else if (item.category === 'furniture') this.addShape(e);
    return true;
  }

  /** Finish band: one plain mesh (uv, vertex colour, aLocal) with a textured / tiled material. */
  private addRich(item: SceneItem): boolean {
    if (item.geometry.kind !== 'polygon') return false;
    const def = this.defs.get(item.material);
    const r = buildRichGeometry(item.geometry, item.transform, def);
    if (!r) return false;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(r.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(r.normal, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(r.color, 3));
    geo.setAttribute('aLocal', new THREE.BufferAttribute(r.local, 2));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    this.stats.geometriesCreated++; this.stats.rich++; this.stats.tiles += r.pieces;
    const mesh = new THREE.Mesh(geo, this.richMaterial(item.material, ''));
    mesh.name = `finish:${item.id}`; mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false;
    mesh.userData.entryId = item.id; mesh.userData.pieces = r.pieces;
    this.root.add(mesh);
    const e: Entry = { item, geo, edges: new Float32Array(0), box: new THREE.Box3(new THREE.Vector3(...r.min), new THREE.Vector3(...r.max)), batch: null, geomId: -1, instId: -1, mesh, state: '' };
    this.entries.set(item.id, e);
    return true;
  }

  /** A furniture box without a product model drawn as its shape (WC, basin, bath, units, bed…); the box comes back
   *  while the item is selected, hovered or moved, so selection reads as before. */
  private addShape(e: Entry) {
    const def = this.defs.get(e.item.material), g = e.item.geometry, t = e.item.transform;
    // a box, or a rectangular plan footprint (PlacementSet 1.1) – an L-shaped counter keeps its extrusion
    const r = g.kind === 'box' ? { min: g.min, max: g.max } : g.kind === 'extrusion' && g.outline.length === 4 && g.outline.every(p => g.outline.filter(q => Math.abs(q[0] - p[0]) < 1e-6 || Math.abs(q[1] - p[1]) < 1e-6).length === 3)
      ? { min: [Math.min(...g.outline.map(p => p[0])), Math.min(...g.outline.map(p => p[1])), g.z0], max: [Math.max(...g.outline.map(p => p[0])), Math.max(...g.outline.map(p => p[1])), g.z1] } : null;
    if (!r || !t) return;
    const mat = (f: Finish) => {
      const key = f === 'body' ? `body:${e.item.material}` : f;
      let m = this.shapeMats.get(key);
      if (!m) { m = new THREE.MeshStandardMaterial({ clippingPlanes: this.clippingPlanes }); this.shapeMats.set(key, m); this.applyShapeMat(key, m); this.stats.materialsCreated++; }
      return m;
    };
    const o = furnitureShape(def?.productName ?? '', [r.max[0] - r.min[0], r.max[2] - r.min[2], r.max[1] - r.min[1]], mat);
    if (!o) return;
    const cx = (r.min[0] + r.max[0]) / 2, cy = (r.min[1] + r.max[1]) / 2;
    o.position.set(...toViewer([t[12] + t[0] * cx + t[4] * cy, t[13] + t[1] * cx + t[5] * cy, t[14] + r.min[2]]));
    o.rotation.y = -Math.atan2(t[1], t[0]);
    o.traverse(x => { if (x instanceof THREE.Mesh) { x.castShadow = this.shadows && !this.xray; x.receiveShadow = true; x.userData.entryId = e.item.id; } });
    e.model = o; e.shape = true; this.root.add(o);
    this.refresh(e);
  }

  /** Colour, roughness and opacity of a shape material – body materials follow their product material (colour edits),
   *  and x-ray makes them see-through like the boxes. */
  private applyShapeMat(key: string, m: THREE.MeshStandardMaterial) {
    const d = key.startsWith('body:') ? this.defs.get(key.slice(5)) : undefined;
    const fx = key.startsWith('body:') ? { color: d?.color ?? '#c4c7cc', roughness: d?.roughness ?? 0.5, metalness: 0, opacity: d?.opacity } : FINISHES[key as Exclude<Finish, 'body'>];
    const op = Math.min(fx.opacity ?? 1, this.xray ? 0.22 : 1);
    m.color.set(fx.color); m.roughness = fx.roughness; m.metalness = fx.metalness;
    m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1; m.needsUpdate = true;
  }

  private dropShapeMats() { for (const m of this.shapeMats.values()) { m.dispose(); this.stats.materialsDisposed++; } this.shapeMats.clear(); }

  private loadModel(e: Entry) {
    const url = e.item.model ? this.resolve?.(e.item.model) : null;
    if (!url || e.item.geometry.kind !== 'box') return;
    const g = e.item.geometry, t = e.item.transform ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const size: [number, number, number] = [g.max[0] - g.min[0], g.max[2] - g.min[2], g.max[1] - g.min[1]];   // viewer (w, h, d)
    void this.assets.load(url).then(src => {
      if (!src || this.entries.get(e.item.id) !== e || e.model) return;
      const o = ModelAssets.fit(src, size);
      o.position.set(...toViewer([t[12], t[13], t[14]]));
      o.rotation.y = -Math.atan2(t[1], t[0]);
      o.traverse(x => { if (x instanceof THREE.Mesh) { x.castShadow = this.shadows; x.receiveShadow = true; x.userData.entryId = e.item.id; (Array.isArray(x.material) ? x.material : [x.material]).forEach(mt => { mt.clippingPlanes = this.clippingPlanes; }); } });
      e.model = o; this.root.add(o);
      this.refresh(e);
      this.onChange?.();
    });
  }

  private remove(e: Entry) {
    if (e.mesh) {
      this.root.remove(e.mesh);
      this.releaseRich(e.item.material, e.state ?? '');
      e.geo.dispose(); this.stats.geometriesDisposed++; this.stats.rich--; this.stats.tiles -= (e.mesh.userData.pieces as number) ?? 0;
      e.mesh = undefined;
      return;
    }
    if (e.model) { this.root.remove(e.model); e.model = undefined; }
    const b = e.batch;
    if (b) {
      b.mesh.deleteGeometry(e.geomId);            // also deletes its instance
      b.byInst.delete(e.instId);
      b.liveVerts -= e.geo.attributes.position.count;
      if (!b.byInst.size) this.dropBatch(b);
    }
    e.geo.dispose(); this.stats.geometriesDisposed++;
    e.batch = null;
    this.edgesDirty = true;
  }

  private batchKey(item: SceneItem) {
    const cast = this.shadows && item.category !== 'finishes' && (this.defs.get(item.material)?.opacity ?? 1) >= 1;
    return `${item.material}|${cast ? 's' : 'n'}`;
  }

  private place(e: Entry) {
    const key = this.batchKey(e.item), verts = e.geo.attributes.position.count;
    let b = this.batches.get(key);
    if (!b) b = this.newBatch(key, e.item.material, Math.max(256, verts * 4), Math.max(64, 16));
    if (b.byInst.size + 1 > b.maxInst || b.usedVerts + verts > b.maxVerts) {
      // grow (and compact) by rebuilding the batch with twice the live need
      b = this.rebuild(b, Math.max(b.maxVerts, (b.liveVerts + verts) * 2), Math.max(b.maxInst, (b.byInst.size + 1) * 2));
    }
    this.insert(b, e);
  }

  private insert(b: Batch, e: Entry) {
    const verts = e.geo.attributes.position.count;
    e.geomId = b.mesh.addGeometry(e.geo);
    e.instId = b.mesh.addInstance(e.geomId);
    b.mesh.setColorAt(e.instId, WHITE);
    b.usedVerts += verts; b.liveVerts += verts;
    b.byInst.set(e.instId, e); e.batch = b;
  }

  private newBatch(key: string, material: string, maxVerts: number, maxInst: number): Batch {
    const mesh = new THREE.BatchedMesh(maxInst, maxVerts, maxVerts * 2, this.material(material));
    mesh.name = `batch:${key}`;
    mesh.castShadow = key.endsWith('|s'); mesh.receiveShadow = true;
    mesh.sortObjects = false;           // opaque architecture: material state matters more than order
    this.root.add(mesh);
    this.stats.batchesCreated++;
    const b: Batch = { key, material, mesh, maxVerts, maxInst, usedVerts: 0, liveVerts: 0, byInst: new Map() };
    this.batches.set(key, b);
    return b;
  }

  private rebuild(old: Batch, maxVerts: number, maxInst: number): Batch {
    const live = [...old.byInst.values()];
    this.dropBatch(old);
    const b = this.newBatch(old.key, old.material, maxVerts, maxInst);
    for (const e of live) this.insert(b, e);
    return b;
  }

  private dropBatch(b: Batch) {
    this.root.remove(b.mesh);
    b.mesh.dispose();
    this.batches.delete(b.key);
    this.stats.batchesDisposed++;
  }

  // ---------- presentation state ----------
  setVisibility(pred: (i: SceneItem) => boolean) { this.visible = pred; this.refreshAll(); this.edgesDirty = true; }
  setSelection(picks: Iterable<string>, hover: string | null = null) { this.selected = new Set(picks); this.hover = hover; this.refreshAll(); }
  setHighlight(picks: Iterable<string>) { this.highlighted = new Set(picks); this.refreshAll(); }
  setHover(hover: string | null) { if (hover !== this.hover) { this.hover = hover; this.refreshAll(); } }
  /** Live preview of a move: translate every item picked as one of `picks` (viewer metres). */
  setPreview(picks: string | string[] | null, offset?: V3) {
    const set = new Set(picks === null ? [] : typeof picks === 'string' ? [picks] : picks);
    this.preview = set.size && offset ? { picks: set, offset: new THREE.Vector3(...offset) } : null;
    this.refreshAll(); this.edgesDirty = true;
  }
  /** Option shown per option group (cladding A/B/C) – a visibility switch, no geometry is rebuilt. */
  setOptions(chosen: ReadonlyMap<string, string>) { this.options = new Map(chosen); this.refreshAll(); this.edgesDirty = true; }
  get chosenOptions(): ReadonlyMap<string, string> { return this.options; }
  setResolve(r: Resolve | undefined) { this.resolve = r; this.factory.setResolve(r); }
  setXray(on: boolean) {
    if (on === this.xray) return;
    this.xray = on;
    for (const m of this.materials.values()) this.applyMaterial(m.mat, m.def);
    for (const [key, r] of this.richMats) { const d = this.defs.get(key.split('§')[0]); if (d) this.applyRich(r.mat, d, key.split('§')[1]); }
    for (const b of this.batches.values()) b.mesh.castShadow = !on && b.key.endsWith('|s');
    for (const [key, m] of this.shapeMats) this.applyShapeMat(key, m);
    for (const e of this.entries.values()) if (e.shape) e.model?.traverse(x => { if (x instanceof THREE.Mesh) x.castShadow = !on && this.shadows; });
  }
  setEdges(on: boolean) { this.edgesOn = on; this.edgeLines.visible = on; this.edgesDirty = true; }
  get xrayOn() { return this.xray; }

  isVisible(i: SceneItem) { return this.visible(i) && optionVisible(i, this.options); }

  private refreshAll() {
    for (const e of this.entries.values()) this.refresh(e);
  }

  private refresh(e: Entry) {
    const vis = this.isVisible(e.item);
    if (e.mesh) {
      e.mesh.visible = vis;
      const state = this.selected.has(e.item.pick) ? 'sel' : this.highlighted.has(e.item.pick) ? 'hl' : this.hover === e.item.pick ? 'hov' : '';
      if (state !== e.state) { const old = e.state ?? ''; e.mesh.material = this.richMaterial(e.item.material, state); this.releaseRich(e.item.material, old); e.state = state; }
      if (this.preview && this.preview.picks.has(e.item.pick)) e.mesh.matrix.makeTranslation(this.preview.offset); else e.mesh.matrix.identity();
      e.mesh.matrixWorldNeedsUpdate = true;
      return;
    }
    const box = !!e.shape && (this.selected.has(e.item.pick) || this.hover === e.item.pick || this.highlighted.has(e.item.pick) || !!this.preview?.picks.has(e.item.pick));
    if (e.model) e.model.visible = vis && !box;
    const b = e.batch; if (!b) return;
    b.mesh.setVisibleAt(e.instId, vis && (!e.model || box));
    const c = this.selected.has(e.item.pick) ? SELECTED : this.highlighted.has(e.item.pick) ? HIGHLIGHT : this.hover === e.item.pick ? HOVER : WHITE;
    b.mesh.setColorAt(e.instId, c);
    if (this.preview && this.preview.picks.has(e.item.pick)) this.matrix.makeTranslation(this.preview.offset);
    else this.matrix.identity();
    b.mesh.setMatrixAt(e.instId, this.matrix);
  }

  /** Rebuild the merged edge overlay if needed (call once per frame before rendering). */
  syncEdges() {
    if (!this.edgesDirty) return;
    this.edgesDirty = false;
    const parts: { a: Float32Array; o: THREE.Vector3 | null }[] = [];
    let n = 0;
    if (this.edgesOn) for (const e of this.entries.values()) {
      if (!this.isVisible(e.item) || e.item.category === 'finishes' || e.mesh || e.model) continue;
      const o = this.preview && this.preview.picks.has(e.item.pick) ? this.preview.offset : null;
      parts.push({ a: e.edges, o }); n += e.edges.length;
    }
    const arr = new Float32Array(n);
    let k = 0;
    for (const p of parts) {
      arr.set(p.a, k);
      if (p.o) for (let i = 0; i < p.a.length; i += 3) { arr[k + i] += p.o.x; arr[k + i + 1] += p.o.y; arr[k + i + 2] += p.o.z; }
      k += p.a.length;
    }
    const old = this.edgeLines.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.edgeLines.geometry = g;
    old.dispose();
  }

  // ---------- queries ----------
  /** Nearest visible, unclipped hit. */
  pick(ray: THREE.Raycaster): { item: SceneItem; point: THREE.Vector3; normal: THREE.Vector3 | null } | null {
    const extra: THREE.Object3D[] = [];
    for (const e of this.entries.values()) { if (e.mesh?.visible) extra.push(e.mesh); if (e.model?.visible) extra.push(e.model); }
    const meshes = [...this.batches.values()].map(b => b.mesh as THREE.Object3D).concat(extra);
    const hits = ray.intersectObjects(meshes, true);
    for (const h of hits) {
      if (!this.clippingPlanes.every(p => p.distanceToPoint(h.point) >= -1e-4)) continue;
      const own = h.object.userData.entryId as string | undefined;
      const b = own ? undefined : [...this.batches.values()].find(x => x.mesh === h.object);
      const e = own ? this.entries.get(own) : b && h.batchId !== undefined ? b.byInst.get(h.batchId) : undefined;
      if (!e || !this.isVisible(e.item)) continue;
      return { item: e.item, point: h.point.clone(), normal: h.face?.normal?.clone() ?? null };
    }
    return null;
  }

  items(): SceneItem[] { return [...this.entries.values()].map(e => e.item); }
  has(id: string) { return this.entries.has(id); }

  /** Viewer-space bounds of the items picked as any of `picks` (all visible items when empty). */
  boundsOf(picks?: Iterable<string>): THREE.Box3 | null {
    const want = picks ? new Set(picks) : null, box = new THREE.Box3();
    for (const e of this.entries.values()) {
      if (want ? !want.has(e.item.pick) : !this.isVisible(e.item)) continue;
      box.union(e.box);
    }
    return box.isEmpty() ? null : box;
  }

  /** Items of a category / predicate (used by section caps). */
  visibleItems(filter?: (c: Category) => boolean): SceneItem[] {
    return [...this.entries.values()].filter(e => this.isVisible(e.item) && (!filter || filter(e.item.category))).map(e => e.item);
  }

  dispose() {
    for (const e of this.entries.values()) this.remove(e);
    this.entries.clear();
    for (const b of [...this.batches.values()]) this.dropBatch(b);
    this.gcMaterials();
    for (const [key, r] of this.richMats) { this.factory.release(r.mat); this.richMats.delete(key); this.stats.materialsDisposed++; }
    this.edgeLines.geometry.dispose();
    (this.edgeLines.material as THREE.Material).dispose();
    this.factory.dispose(); this.assets.dispose();
    this.dropShapeMats();
    this.root.clear();
    this.stats.items = 0; this.stats.batches = 0;
  }
}
