// ModelViewer: the imperative three.js host of the building model editor (React-free). Owns renderer, camera,
// orbit controls (CAD habits: left orbit, right/Shift pan, wheel zoom to cursor; touch: one finger orbit, two
// fingers pan + pinch), smooth pose transitions, picking, section box with six handles, the wall move gizmo,
// tool previews (ghosts), section caps and on-demand rendering (no frame is drawn while nothing changes).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { P3 } from '../model';
import type { NormalisedScene, SceneItem } from './adapter';
import { AmbientOcclusion, Lighting, configureRenderer, type LightTier } from './shared/lighting';
import type { Resolve } from './shared/materials';
import { easeInOut, frameDistance, interpolatePose, norm, closestOnAxis, orbit as orbitPose, pan as panPose, positionOf, sphereOf, transitionMs, zoom as zoomPose, type Pose } from './camera';
import { capPoints, capsOf, isOpen, type ClipBox } from './caps';
import { SceneComposer } from './composer';
import { toViewer, type V3 } from './geometry';
import type { TerrainGeometry } from './site';

/** 'high' = desktop tier (soft shadows + SSAO), 'low' = phone tier (hemisphere + environment, no shadows). */
export type Tier = 'high' | 'low';
export const lightTierOf = (t: Tier): LightTier => (t === 'high' ? 'desktop' : 'phone');
export interface ViewerEvents {
  onPick?(item: SceneItem | null, point: P3 | null, e: { shift: boolean; ctrl: boolean }): void;
  onHover?(item: SceneItem | null): void;
  onPose?(pose: Pose): void;
  onBoxDrag?(box: ClipBox, done: boolean): void;
  onGizmoDrag?(deltaMm: number, done: boolean, e: { shift: boolean; alt: boolean }): void;
  onContextLost?(): void;
}
export interface Gizmo { origin: P3; axis: 'x' | 'y' | 'z'; reach: number }   // project metres; reach = arrow length

const BIG = 1e5;
const axisVec = (a: 'x' | 'y' | 'z'): P3 => (a === 'x' ? [1, 0, 0] : a === 'y' ? [0, 1, 0] : [0, 0, 1]);
const FOV = 45;

export class ModelViewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2000);
  readonly controls: OrbitControls;
  readonly composer: SceneComposer;
  readonly planes = Array.from({ length: 6 }, () => new THREE.Plane());
  private host: HTMLElement;
  private events: ViewerEvents;
  private lighting: Lighting;
  private ao: AmbientOcclusion | null = null;
  private ground: THREE.Mesh;
  private grid: THREE.GridHelper;
  private caps: THREE.Mesh;
  private capsDirty = true;
  private clip: ClipBox = { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] };
  private boxHandles = new THREE.Group();
  private boxFrame: THREE.LineSegments;
  private sectionBox: ClipBox | null = null;
  private gizmo = new THREE.Group();
  private gizmoSpec: Gizmo | null = null;
  private ghost = new THREE.Group();
  private dims = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1e4e8c, depthTest: false, transparent: true, opacity: 0.95 }));
  private site = new THREE.Group();
  private terrain: THREE.Mesh | null = null;
  private hooks = new Set<() => void>();
  // Frames are drawn on demand: the loop runs while something moves (camera damping, an animation, a backdrop hook)
  // and stops when the view is still, so an open 3D view costs nothing (phones: battery, heat, other apps).
  private _dirty = true;
  private get dirty() { return this._dirty; }
  private set dirty(v: boolean) { this._dirty = v; if (v) this.kick(); }
  private kick() { if (!this.raf && !this.disposed) this.raf = requestAnimationFrame(this.loop); }
  private raf = 0;
  private anim: { from: Pose; to: Pose; t0: number; ms: number } | null = null;
  private ro: ResizeObserver;
  private disposed = false;
  private reducedMotion: boolean;
  private drag: { kind: 'box'; face: number; s0: number; box0: ClipBox } | { kind: 'gizmo'; s0: number } | null = null;
  private down: { x: number; y: number; id: number } | null = null;
  private ray = new THREE.Raycaster();
  private framed = false;
  private navigated = false;                 // user moved the camera since the last automatic framing
  private lastSize: [number, number] = [0, 0];
  private refit = false;
  private hoverItem: string | null = null;
  private lastHover = 0;
  readonly tier: Tier;

  constructor(host: HTMLElement, opts: { tier: Tier; reducedMotion: boolean; events: ViewerEvents; resolve?: Resolve }) {
    this.host = host; this.events = opts.events; this.tier = opts.tier; this.reducedMotion = opts.reducedMotion;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: opts.tier === 'high' || (window.devicePixelRatio || 1) < 2, powerPreference: opts.tier === 'high' ? 'high-performance' : 'low-power', preserveDrawingBuffer: false });
    // phone tier: cap the pixel ratio (fill rate and memory); desktop: up to 2
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.tier === 'high' ? 2 : 1.5));   // = sharpDpr()
    r.localClippingEnabled = true;
    configureRenderer(r, lightTierOf(opts.tier));
    r.domElement.setAttribute('aria-hidden', 'true');
    host.append(r.domElement);
    try {
      r.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); this.events.onContextLost?.(); });

      this.scene.background = new THREE.Color(0xeef1f4);
      this.lighting = new Lighting(this.scene, r, lightTierOf(opts.tier));

      this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.16 }));
      this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.005; this.ground.receiveShadow = true;
      this.grid = new THREE.GridHelper(200, 200, 0xd3d8dd, 0xe2e6ea);
      (this.grid.material as THREE.Material).transparent = true; (this.grid.material as THREE.Material).opacity = 0.6;
      this.grid.position.y = -0.01;
      this.scene.add(this.ground, this.grid);

      this.composer = new SceneComposer({ clippingPlanes: this.planes, shadows: opts.tier === 'high', resolve: opts.resolve, onChange: () => { this.dirty = true; } });
      if (opts.tier === 'high') {
        try { this.ao = new AmbientOcclusion(r, this.scene, this.camera, Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), this.planes); } catch { this.ao = null; }
      }
      this.scene.add(this.composer.root);
      this.site.name = 'site-context';
      this.scene.add(this.site);
      this.caps = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0x4d575e, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      this.caps.name = 'caps';
      this.scene.add(this.caps);
      this.boxFrame = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1e4e8c, transparent: true, opacity: 0.8, depthTest: false }));
      this.boxFrame.renderOrder = 10;
      this.boxHandles.add(this.boxFrame);
      this.dims.renderOrder = 13; this.dims.frustumCulled = false; this.dims.name = 'dims';
      this.scene.add(this.boxHandles, this.gizmo, this.ghost, this.dims);
      this.boxHandles.visible = false;
      this.setClip(null, null);

      const c = this.controls = new OrbitControls(this.camera, r.domElement);
      c.enableDamping = !opts.reducedMotion; c.dampingFactor = 0.12;
      c.zoomToCursor = true; c.screenSpacePanning = true;
      c.minDistance = 0.3; c.maxDistance = 600; c.maxPolarAngle = Math.PI * 0.98;
      c.addEventListener('change', () => { this.dirty = true; this.events.onPose?.(this.pose()); });
      c.addEventListener('start', () => { this.anim = null; this.navigated = true; this.interact(true); });
      c.addEventListener('end', () => { this.interact(false); });

      const el = r.domElement;
      el.addEventListener('pointerdown', this.onDown, { capture: true });
      el.addEventListener('pointermove', this.onMove);
      el.addEventListener('pointerup', this.onUp);
      el.addEventListener('pointerleave', this.onLeave);
      el.addEventListener('contextmenu', e => e.preventDefault());

      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
      this.resize();
      this.camera.position.set(12, 10, 14); c.target.set(0, 0, 0); c.update();
      this.loop();
    } catch (e) {
      // never leave an orphan canvas / WebGL context behind ("Try again" creates a new viewer)
      const part = this as unknown as { ro?: ResizeObserver; controls?: OrbitControls };
      try { cancelAnimationFrame(this.raf); part.ro?.disconnect(); part.controls?.dispose(); } catch { /* partial init */ }
      try { r.forceContextLoss(); } catch { /* no context */ }
      r.dispose(); r.domElement.remove();
      throw e;
    }
  }

  // ---------- scene ----------
  setScene(s: NormalisedScene) {
    this.composer.update(s);
    this.capsDirty = true; this.dirty = true;
    if (!this.framed && this.composer.items().length) { this.framed = true; this.fitSun(); this.frame(undefined, false); }
  }
  setSelection(picks: string[]) { this.composer.setSelection(picks, this.hoverItem); this.dirty = true; }
  setHighlight(picks: string[]) { this.composer.setHighlight(picks); this.dirty = true; }
  setVisibility(pred: (i: SceneItem) => boolean) { this.composer.setVisibility(pred); this.capsDirty = true; this.dirty = true; }
  setXray(on: boolean) { this.composer.setXray(on); this.dirty = true; }
  setEdges(on: boolean) { this.composer.setEdges(on); this.dirty = true; }
  setPreview(picks: string | string[] | null, offsetProject?: P3) { this.composer.setPreview(picks, offsetProject ? toViewer(offsetProject) : undefined); this.dirty = true; }
  setReducedMotion(v: boolean) { this.reducedMotion = v; this.controls.enableDamping = !v; }
  /** Cladding option shown per option group (≤ 300 ms on the phone profile: a visibility switch + one frame). */
  setOptions(chosen: ReadonlyMap<string, string>) { this.composer.setOptions(chosen); this.capsDirty = true; this.dirty = true; }
  setResolve(r: Resolve | undefined) { this.composer.setResolve(r); }
  /** Resolves when every texture requested so far has loaded (or failed). */
  whenReady() { return this.composer.factory.ready(); }
  /** Frames drawn so far (perf probes). */
  frames = 0;

  private fitSun() { this.lighting.fit(this.buildingBounds()); }
  /** Bounds of the building (site context – neighbours, parcels, trees – left out, so framing stays on the house). */
  private buildingBounds(): THREE.Box3 | null {
    const picks = this.composer.visibleItems(c => c !== 'site').map(i => i.pick);
    return (picks.length ? this.composer.boundsOf(picks) : null) ?? this.composer.boundsOf();
  }

  // ---------- site context (G-06): terrain mesh; 3D tiles hook in via frame hooks ----------
  /** Terrain (project metres, z up) under the building; null removes it. Clipped by the section box like the rest. */
  setTerrain(g: TerrainGeometry | null) {
    if (this.terrain) { this.site.remove(this.terrain); this.terrain.geometry.dispose(); (this.terrain.material as THREE.Material).dispose(); this.terrain = null; }
    this.grid.visible = !g;
    if (g) {
      const pos = new Float32Array(g.positions.length);
      for (let k = 0; k < g.positions.length; k += 3) { pos[k] = g.positions[k]; pos[k + 1] = g.positions[k + 2] - 0.02; pos[k + 2] = g.positions[k + 1]; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
      geo.computeVertexNormals(); geo.computeBoundingSphere();
      const mat = new THREE.MeshStandardMaterial({ color: g.kind === 'dsm' ? 0xb8b3a6 : 0xa9b98f, roughness: 1, metalness: 0, side: THREE.DoubleSide, clippingPlanes: this.planes, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const m = this.terrain = new THREE.Mesh(geo, mat);
      m.name = 'terrain'; m.receiveShadow = this.tier === 'high'; m.userData.site = true;
      this.site.add(m);
    }
    this.dirty = true;
  }
  /** Run `fn` every frame (and keep rendering) until the returned function is called – 3D tiles streaming. */
  addFrameHook(fn: () => void): () => void { this.hooks.add(fn); this.dirty = true; return () => { this.hooks.delete(fn); this.dirty = true; }; }
  /** Request a redraw (external content changed). */
  invalidate() { this.dirty = true; }

  /** Clip region (project metres): section box ∩ level cutaway; `box` (if any) also shows the six handles. */
  setClip(region: ClipBox | null, box: ClipBox | null) {
    const c = region ?? { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] };
    this.clip = c;
    const lo = toViewer(c.min.map(v => (Number.isFinite(v) ? v : -BIG)) as P3), hi = toViewer(c.max.map(v => (Number.isFinite(v) ? v : BIG)) as P3);
    // kept where n·p + d ≥ 0
    for (let k = 0; k < 3; k++) {
      const n = [0, 0, 0] as V3; n[k] = 1;
      this.planes[k * 2].set(new THREE.Vector3(...n), -lo[k]);
      this.planes[k * 2 + 1].set(new THREE.Vector3(-n[0], -n[1], -n[2]), hi[k]);
    }
    this.sectionBox = box;
    this.updateBoxHandles();
    this.capsDirty = true; this.dirty = true;
  }

  private updateBoxHandles() {
    const b = this.sectionBox;
    this.boxHandles.visible = !!b;
    for (const h of [...this.boxHandles.children]) if (h !== this.boxFrame) { this.boxHandles.remove(h); (h as THREE.Mesh).geometry.dispose(); ((h as THREE.Mesh).material as THREE.Material).dispose(); }
    if (!b) return;
    const lo = toViewer(b.min), hi = toViewer(b.max);
    const corners: V3[] = [];
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) corners.push([x, y, z]);
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const pos = new Float32Array(E.flatMap(([a, b2]) => [...corners[a], ...corners[b2]]));
    this.boxFrame.geometry.dispose();
    this.boxFrame.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const size = Math.max(0.12, Math.min(0.45, new THREE.Vector3(...hi).sub(new THREE.Vector3(...lo)).length() * 0.02));
    const mid: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    for (let face = 0; face < 6; face++) {
      const k = face >> 1, max = face & 1, p = [...mid] as V3; p[k] = max ? hi[k] : lo[k];
      const m = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 14), new THREE.MeshBasicMaterial({ color: 0x1e4e8c, depthTest: false, transparent: true, opacity: 0.9 }));
      m.position.set(...p); m.renderOrder = 11; m.userData.face = face;
      this.boxHandles.add(m);
    }
  }

  private rebuildCaps() {
    this.capsDirty = false;
    const pos: number[] = [];
    if (!isOpen(this.clip)) {
      for (const item of this.composer.visibleItems(c => c === 'structure')) {
        if (item.transform) continue;                              // placed planar parts (gables) have no volume
        for (const cap of capsOf(item.geometry, this.clip)) {
          const loops = [cap.loop, ...(cap.holes ?? [])];
          const pts = loops.flatMap(l => capPoints({ ...cap, loop: l })).map(toViewer);
          const v2 = (l: [number, number][]) => l.map(([a, b]) => new THREE.Vector2(a, b));
          for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v2(cap.loop), (cap.holes ?? []).map(v2))) pos.push(...pts[i], ...pts[j], ...pts[k]);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.caps.geometry.dispose(); this.caps.geometry = g;
    this.caps.visible = pos.length > 0;
  }

  // ---------- tool previews ----------
  setGhost(tris: [P3, P3, P3][] | null, boxes: { min: P3; max: P3 }[] = []) {
    for (const o of [...this.ghost.children]) { this.ghost.remove(o); (o as THREE.Mesh).geometry.dispose(); ((o as THREE.Mesh).material as THREE.Material).dispose(); }
    const pos: number[] = [];
    for (const t of tris ?? []) for (const p of t) pos.push(...toViewer(p));
    for (const b of boxes) {
      const lo = toViewer(b.min), hi = toViewer(b.max);
      const g = new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]).translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).toNonIndexed();
      pos.push(...(g.attributes.position.array as Float32Array)); g.dispose();
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb4553a, roughness: 0.8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      m.renderOrder = 5; this.ghost.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), new THREE.LineBasicMaterial({ color: 0x7a2e18 }));
      this.ghost.add(e);
    }
    this.dirty = true;
  }

  /** Move gizmo: a double arrow at the element, along a plan axis. null hides it. */
  setGizmo(g: Gizmo | null) {
    this.gizmoSpec = g;
    for (const o of [...this.gizmo.children]) { this.gizmo.remove(o); (o as THREE.Mesh).geometry.dispose(); ((o as THREE.Mesh).material as THREE.Material).dispose(); }
    if (g) {
      // built at unit size around the origin; scaled every frame to a constant screen size
      const o = toViewer(g.origin), axis = toViewer(axisVec(g.axis)), dir = new THREE.Vector3(...axis);
      const mat = () => new THREE.MeshBasicMaterial({ color: 0xd9480f, depthTest: false, transparent: true, opacity: 0.95 });
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2, 10), mat());
      shaft.quaternion.copy(q);
      this.gizmo.add(shaft);
      for (const s of [1, -1]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.34, 16), mat());
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().multiplyScalar(s));
        cone.position.copy(dir).multiplyScalar(s);
        this.gizmo.add(cone);
      }
      const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.5, 8), new THREE.MeshBasicMaterial({ visible: false }));
      grab.quaternion.copy(q);
      this.gizmo.add(grab);
      this.gizmo.position.set(...o);
      this.gizmo.children.forEach(c => { c.renderOrder = 12; c.userData.gizmo = true; });
      this.scaleGizmo();
    }
    this.dirty = true;
  }

  /** Keep the gizmo at a constant on-screen size (≈ 7 % of the view height per arm, never shorter than `reach`). */
  private scaleGizmo() {
    if (!this.gizmoSpec) return;
    const d = this.camera.position.distanceTo(this.gizmo.position);
    const s = Math.max(this.gizmoSpec.reach * 0.5, d * Math.tan((this.camera.fov * Math.PI) / 360) * 0.14);
    if (Math.abs(this.gizmo.scale.x - s) > 1e-4) this.gizmo.scale.setScalar(s);
  }

  /** Height dimension lines (project metres): a vertical line with end ticks per entry, drawn on top. */
  setDims(lines: { a: P3; b: P3 }[]) {
    const pos: number[] = [];
    const tick = 0.12;
    for (const l of lines) {
      const a = toViewer(l.a), b = toViewer(l.b);
      pos.push(...a, ...b);
      for (const p of [a, b]) pos.push(p[0] - tick, p[1], p[2], p[0] + tick, p[1], p[2], p[0], p[1], p[2] - tick, p[0], p[1], p[2] + tick);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.dims.geometry.dispose(); this.dims.geometry = g;
    this.dims.visible = pos.length > 0;
    this.dirty = true;
  }
  /** Canvas CSS-pixel position of a project point (labels over the 3D view); null when behind the camera. */
  toScreen(p: P3): { x: number; y: number } | null {
    const v = new THREE.Vector3(...toViewer(p)).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const el = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight };
  }

  /** Screen box (canvas CSS px) of the given picks – the on-object toolbar anchor; null when nothing is in front. */
  screenBoxOf(picks: string[]): { x: number; y: number; width: number; height: number } | null {
    const b = picks.length ? this.composer.boundsOf(picks) : null;
    if (!b || b.isEmpty()) return null;
    const el = this.renderer.domElement, w = el.clientWidth, h = el.clientHeight;
    const xs: number[] = [], ys: number[] = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const v = new THREE.Vector3(x, y, z).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      xs.push(((v.x + 1) / 2) * w); ys.push(((1 - v.y) / 2) * h);
    }
    if (!xs.length) return null;
    const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(w, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(h, Math.max(...ys));
    return x1 >= x0 && y1 >= y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
  }

  // ---------- camera ----------
  pose(): Pose {
    const t = this.controls.target, p = this.camera.position;
    const d: V3 = [p.x - t.x, p.y - t.y, p.z - t.z];
    return { target: [t.x, t.y, t.z], dir: norm(d), distance: Math.hypot(...d) };
  }
  get fov() { return this.camera.fov; }
  /** The lens field of view (landscape vertical fov) – a saved camera's lens; null = the default 45°. */
  get lens() { return this.lensFov ?? FOV; }
  private lensFov: number | null = null;
  setLens(fovDeg: number | null) { this.lensFov = fovDeg; this.resize(); }

  setPose(to: Pose, animate = true) {
    const from = this.pose();
    const ms = animate ? transitionMs(this.reducedMotion, from, to) : 0;
    if (ms <= 0) { this.applyPose(to); this.anim = null; return; }
    this.anim = { from, to, t0: performance.now(), ms };
    this.dirty = true;
  }
  private applyPose(p: Pose) {
    this.controls.target.set(...p.target);
    this.camera.position.set(...positionOf(p));
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.dirty = true;
    this.events.onPose?.(p);
  }
  /** Frame the given viewer-space box (default: everything visible), keeping the view direction unless `dir`. */
  frame(box?: THREE.Box3 | null, animate = true, dir?: V3) {
    const b = box ?? this.buildingBounds();
    const cur = this.pose();
    if (!b) { this.setPose({ ...cur, dir: dir ?? cur.dir }, animate); return; }
    const { center, radius } = sphereOf(b.min.toArray() as V3, b.max.toArray() as V3);
    this.setPose({ target: center, dir: dir ?? (this.framed && cur.distance > 0 ? cur.dir : norm([0.55, 0.62, 0.95])), distance: frameDistance(radius, this.camera.fov, this.camera.aspect) }, animate);
  }
  frameSelection(picks: string[], animate = true) { this.frame(picks.length ? this.composer.boundsOf(picks) : null, animate); }
  view(dir: V3, animate = true) {
    const b = this.buildingBounds();
    if (!b) { this.setPose({ ...this.pose(), dir }, animate); return; }
    this.frame(b, animate, dir);
  }
  orbitBy(dAz: number, dPol: number) { this.setPose(orbitPose(this.pose(), dAz, dPol), false); }
  panBy(dx: number, dy: number) { this.setPose(panPose(this.pose(), dx, dy, this.camera.fov), false); }
  zoomBy(f: number) { this.setPose(zoomPose(this.pose(), f), false); }

  // ---------- pointer ----------
  private ndc(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray;
  }
  private axisParam(e: PointerEvent, origin: V3, axis: V3): number | null {
    const ray = this.ndc(e);
    return closestOnAxis(origin, axis, ray.ray.origin.toArray() as V3, ray.ray.direction.toArray() as V3);
  }

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (e.button !== 0) return;
    const ray = this.ndc(e);
    // handles first: section box, then gizmo
    if (this.sectionBox) {
      const hit = ray.intersectObjects(this.boxHandles.children.filter(c => c !== this.boxFrame), false)[0];
      if (hit) {
        const face = hit.object.userData.face as number, k = face >> 1, axis = [0, 0, 0] as V3; axis[k] = 1;
        const s0 = this.axisParam(e, hit.object.position.toArray() as V3, axis);
        if (s0 !== null) { this.startDrag(e); this.drag = { kind: 'box', face, s0, box0: { min: [...this.sectionBox.min] as P3, max: [...this.sectionBox.max] as P3 } }; }
        return;
      }
    }
    if (this.gizmoSpec) {
      const hit = ray.intersectObjects(this.gizmo.children, false)[0];
      if (hit) {
        const g = this.gizmoSpec, s0 = this.axisParam(e, toViewer(g.origin), toViewer(axisVec(g.axis)));
        if (s0 !== null) { this.startDrag(e); this.drag = { kind: 'gizmo', s0 }; }
      }
    }
  };
  private startDrag(e: PointerEvent) {
    e.stopImmediatePropagation(); e.preventDefault();
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(e.pointerId);
  }

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (d?.kind === 'box' && this.sectionBox) {
      const k = d.face >> 1, axis = [0, 0, 0] as V3; axis[k] = 1;
      const b0 = d.box0, lo = toViewer(b0.min), hi = toViewer(b0.max);
      const origin = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] as V3; origin[k] = d.face & 1 ? hi[k] : lo[k];
      const s = this.axisParam(e, origin, axis);
      if (s === null) return;
      const box = this.movedBox(b0, d.face, s - d.s0);
      this.events.onBoxDrag?.(box, false);
      return;
    }
    if (d?.kind === 'gizmo' && this.gizmoSpec) {
      const g = this.gizmoSpec, s = this.axisParam(e, toViewer(g.origin), toViewer(axisVec(g.axis)));
      if (s !== null) {
        const o = toViewer(g.origin), a = toViewer(axisVec(g.axis)), k = s - d.s0;
        this.gizmo.position.set(o[0] + a[0] * k, o[1] + a[1] * k, o[2] + a[2] * k); this.dirty = true;
        this.events.onGizmoDrag?.(k * 1000, false, { shift: e.shiftKey, alt: e.altKey });
      }
      return;
    }
    if (e.pointerType === 'mouse' && !e.buttons && this.events.onHover && performance.now() - this.lastHover > 40) {
      this.lastHover = performance.now();
      const hit = this.composer.pick(this.ndc(e));
      const id = hit?.item.pick ?? null;
      if (id !== this.hoverItem) { this.hoverItem = id; this.composer.setHover(id); this.dirty = true; this.events.onHover(hit?.item ?? null); }
    }
  };

  /** Viewer-space drag on a face → project box (minimum 10 cm thickness kept). */
  private movedBox(b0: ClipBox, face: number, deltaViewer: number): ClipBox {
    const vk = face >> 1, max = face & 1;
    const pk = vk === 0 ? 0 : vk === 1 ? 2 : 1;              // viewer axis → project axis
    const box: ClipBox = { min: [...b0.min] as P3, max: [...b0.max] as P3 };
    if (max) box.max[pk] = Math.max(box.min[pk] + 0.1, b0.max[pk] + deltaViewer);
    else box.min[pk] = Math.min(box.max[pk] - 0.1, b0.min[pk] + deltaViewer);
    return box;
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (d) {
      this.drag = null; this.controls.enabled = true;
      try { this.renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
      if (d.kind === 'box' && this.sectionBox) {
        const k = d.face >> 1, axis = [0, 0, 0] as V3; axis[k] = 1;
        const lo = toViewer(d.box0.min), hi = toViewer(d.box0.max);
        const origin = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] as V3; origin[k] = d.face & 1 ? hi[k] : lo[k];
        const s = this.axisParam(e, origin, axis);
        this.events.onBoxDrag?.(this.movedBox(d.box0, d.face, s === null ? 0 : s - d.s0), true);
      }
      if (d.kind === 'gizmo' && this.gizmoSpec) {
        const g = this.gizmoSpec, s = this.axisParam(e, toViewer(g.origin), toViewer(axisVec(g.axis)));
        this.events.onGizmoDrag?.(s === null ? 0 : (s - d.s0) * 1000, true, { shift: e.shiftKey, alt: e.altKey });
        this.gizmo.position.set(...toViewer(g.origin));
      }
      this.down = null;
      return;
    }
    const dn = this.down; this.down = null;
    if (!dn || e.button !== 0 || Math.hypot(e.clientX - dn.x, e.clientY - dn.y) > 5) return;
    const ray = this.ndc(e), hit = this.composer.pick(ray);
    // nothing hit: the point on the ground (±0.00), so a stair start or a terrace railing can be placed outside the walls
    const g = hit ? null : ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    const at = hit?.point ?? (g && g.distanceTo(ray.ray.origin) < 300 ? g : null);   // not far out at the horizon
    this.events.onPick?.(hit?.item ?? null, at ? [at.x, at.z, at.y] : null, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
  };
  private onLeave = () => { if (this.hoverItem) { this.hoverItem = null; this.composer.setHover(null); this.dirty = true; this.events.onHover?.(null); } };

  // ---------- frame loop ----------
  requestRender() { this.dirty = true; }
  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    // fit the house to the visible pane on open and when the pane changes (split ratio, phone sheet): always while the
    // user has not navigated, and after navigation only for a real change of the pane (> 15 % in width or height)
    const [w0, h0] = this.lastSize;
    if (this.framed && (w !== w0 || h !== h0) && (!this.navigated || Math.abs(w - w0) > 0.15 * w0 || Math.abs(h - h0) > 0.15 * h0)) this.refit = true;
    this.lastSize = [w, h];
    this.renderer.setSize(w, h, false);
    this.ao?.setSize(w, h);
    this.camera.aspect = w / h;
    // portrait (phone): widen the vertical field so the horizontal view stays usable
    const f = this.lensFov ?? FOV;
    this.camera.fov = w >= h ? f : Math.min(90, (2 * Math.atan(Math.tan((f * Math.PI) / 360) / Math.pow(w / h, 0.6)) * 180) / Math.PI);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  /** Phones: draw at 1× pixel ratio while the camera moves (fill rate is what drops frames there), full sharpness
   *  ~150 ms after it stops (damping included). */
  private moveDpr = { held: false, until: 0, low: false };
  private sharpDpr(): number { return this.lite ? 1 : Math.min(window.devicePixelRatio || 1, this.tier === 'high' ? 2 : 1.5); }
  /** Lite drawing (phones by default): pixel ratio 1 and no image-based lighting – the cheapest look that still reads. */
  private lite = false;
  setLite(on: boolean) {
    if (this.lite === on) return;
    this.lite = on; this.lighting.setEnvironment(!on);
    if (!this.moveDpr.low) this.renderer.setPixelRatio(this.sharpDpr());
    this.dirty = true;
  }
  /** What the person's device is doing (shown on request, to compare phones): GPU, resolution, recent frame rate. */
  private frameTimes: number[] = [];
  renderInfo() {
    const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? '?');
    const t = this.frameTimes, span = t.length > 1 ? t[t.length - 1] - t[0] : 0;
    const el = this.renderer.domElement;
    return { gpu, tier: this.tier, lite: this.lite, dpr: this.renderer.getPixelRatio(), canvas: `${el.width}×${el.height}`,
      fps: span > 0 ? Math.round(((t.length - 1) * 1000) / span) : null, triangles: this.renderer.info.render.triangles, calls: this.renderer.info.render.calls };
  }
  private interact(on: boolean) {
    if (this.tier === 'high') return;
    this.moveDpr.held = on; this.moveDpr.until = performance.now() + 150;
    if (on && !this.moveDpr.low && this.sharpDpr() > 1) { this.moveDpr.low = true; this.renderer.setPixelRatio(1); this.dirty = true; }
  }
  private loop = () => {
    if (this.disposed) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (this.anim || this.refit || (this.moveDpr.low && !this.moveDpr.held)) this.kick();   // keep going until these settle
    if (this.anim) {
      const k = Math.min(1, (performance.now() - this.anim.t0) / this.anim.ms);
      this.applyPose(interpolatePose(this.anim.from, this.anim.to, easeInOut(k)));
      if (k >= 1) this.anim = null;
    }
    if (this.refit) { this.refit = false; this.navigated = false; this.frame(undefined, false); }
    if (this.controls.update()) { this.dirty = true; this.moveDpr.until = performance.now() + 150; }
    if (this.moveDpr.low && !this.moveDpr.held && performance.now() > this.moveDpr.until) { this.moveDpr.low = false; this.renderer.setPixelRatio(this.sharpDpr()); this.dirty = true; }
    if (this.hooks.size) { for (const h of this.hooks) { try { h(); } catch { /* a backdrop must never break the model view */ } } this.dirty = true; }
    if (!this.dirty) return;
    this.dirty = false;
    // keep near/far tight for depth precision
    const dist = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(0.02, dist / 400); this.camera.far = Math.max(this.hooks.size ? 6000 : 200, dist * 30); this.camera.updateProjectionMatrix();
    if (this.capsDirty) this.rebuildCaps();
    this.scaleGizmo();
    this.composer.syncEdges();
    this.draw();
  };
  private draw() {
    this.frames++;
    const now = performance.now(), ft = this.frameTimes;
    if (ft.length && now - ft[ft.length - 1] > 250) ft.length = 0;   // a pause starts a new measurement
    ft.push(now); if (ft.length > 60) ft.shift();
    if (this.ao) this.ao.render(); else this.renderer.render(this.scene, this.camera);
  }
  /** Render synchronously now (screenshots/tests). */
  renderNow() { this.dirty = true; if (this.capsDirty) this.rebuildCaps(); this.composer.syncEdges(); this.draw(); }
  /** PNG of the current view (rendered now, read back in the same task). */
  capture(): string { this.renderNow(); return this.renderer.domElement.toDataURL('image/png'); }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown, { capture: true });
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointerleave', this.onLeave);
    this.controls.dispose();
    this.hooks.clear(); this.setTerrain(null);
    this.setGhost(null); this.setGizmo(null); this.sectionBox = null; this.updateBoxHandles();
    this.composer.dispose();
    this.ao?.dispose();
    this.lighting.dispose();
    this.scene.traverse(o => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : [m]).forEach(x => x.dispose()); }
    });
    this.renderer.dispose();
    el.remove();
  }
}

export const deviceTier = (): Tier => (isPhone() ? 'low' : 'high');
/** A phone: a touch screen whose short side is under 600 CSS px. The screen size is read too, not only the window:
 *  Chrome's "Desktop site" widens the window to 980 px on a phone, which must not switch on shadows and SSAO there;
 *  a phone browser that says it is mobile counts as well. */
export function isPhone(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = !!window.matchMedia?.('(pointer: coarse)').matches;
  const scr = typeof screen !== 'undefined' && screen.width > 0 ? Math.min(screen.width, screen.height) : Infinity;
  const small = Math.min(window.innerWidth, window.innerHeight, scr) < 600;
  const mobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true || /Android.+Mobile|iPhone|iPod/.test(navigator.userAgent ?? '');
  return (coarse && small) || mobile;
}
export const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
