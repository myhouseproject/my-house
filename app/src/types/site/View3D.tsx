// Terrain 3D preview for the Site editor: terrain mesh (draped with a live orthophoto when the source allows
// CORS), the placed house volume, neighbour buildings, trees, parcel outlines, a sun light with shadows from the
// sun study, and – optionally – Google Photorealistic 3D Tiles as the backdrop (through the external sources port;
// display only). Scene axes follow the project: x = plan x, y = up, z = plan y (metres).
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { externalSources, type Tiles3dHandle } from '../../contracts/external';
import type { GridCrs, XY } from '../../contracts/geo';
import { terrainMesh, type SiteFeatures, type Terrain } from '../../contracts/site';
import { drapeQuad, frameCamera, gableRoof } from './scene3d';

export interface Volume3D { footprint: XY[]; z0: number; z1: number }

export interface View3DProps {
  terrain: Terrain;
  /** Placed house: outline + height; walls/openings (PCS mm, z from ±0) when the plan provides them. */
  house?: { outline: XY[]; height_mm: number; walls?: Volume3D[]; openings?: Volume3D[] };
  parcels: { ring: XY[]; own: boolean }[];
  features: SiteFeatures['features'];
  sun: { azimuth: number; elevation: number; trueNorthDeg: number } | null;
  /** Map layer image on the ground. `flat`: no terrain grid – a plane at ±0 covering bbox (grid CRS) is textured. */
  drape?: { sourceId: string; layer?: string; crs: GridCrs; bbox: [number, number, number, number]; toPcs(p: XY): XY; flat?: boolean };
  /** Points (PCS mm) the camera frames on open and on "Pokaż całość" – own parcel + house. */
  focus: XY[];
  /** Hint + action when there are no context buildings (e.g. fetch EGiB buildings). */
  buildingsAction?: { label: string; run(): void };
  google?: { sourceId: string; anchor: { lon: number; lat: number; height_m: number }; trueNorthDeg: number };
  label: string;
  onAttribution?(text: string): void;
}

const S = (p: XY, z = 0) => new THREE.Vector3(p[0] / 1000, z / 1000, p[1] / 1000);
const MIN_DIST = 2, MAX_DIST = 4000;

function prism(outline: XY[], z0: number, z1: number, mat: THREE.Material): THREE.Mesh {
  // THREE.Shape lives in a 2D (u, v) plane; extrude along +Z then rotate to Y-up with v = −plan y mapped back
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(p[0] / 1000, -p[1] / 1000)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, (z1 - z0) / 1000), bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, z0 / 1000, 0);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function View3D(p: View3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; content: THREE.Group; sun: THREE.DirectionalLight; tiles?: Tiles3dHandle; raf: number } | null>(null);
  const [err, setErr] = useState('');
  const [noDrape, setNoDrape] = useState('');
  const focusRef = useRef<{ pts: XY[]; h: number }>({ pts: [], h: 0 });
  focusRef.current = { pts: p.focus, h: p.house?.height_mm ?? 0 };
  /** Fit the own parcel + house in view ("Pokaż całość"). */
  const frameAll = () => {
    const c = ctx.current;
    if (!c) return;
    const el = host.current, aspect = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.5;
    const f = frameCamera(focusRef.current.pts, c.camera.fov, aspect, focusRef.current.h / 1000);
    c.controls.target.set(...f.target);
    c.camera.position.set(...f.position);
    c.camera.near = Math.max(0.05, f.distance / 2000); c.camera.far = Math.max(5000, f.distance * 50); c.camera.updateProjectionMatrix();
    c.controls.update();
  };
  const focusKey = p.focus.map(q => `${Math.round(q[0])},${Math.round(q[1])}`).join(';');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setErr('The 3D view is not available in this browser (no WebGL). The plan view still works.'); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#dbe7f3');
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 30000);
    camera.up.set(0, 1, 0);   // level horizon
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = MIN_DIST; controls.maxDistance = MAX_DIST;
    controls.enableDamping = true; controls.dampingFactor = 0.12; controls.zoomSpeed = 1.6; controls.zoomToCursor = true; controls.screenSpacePanning = false;
    scene.add(new THREE.HemisphereLight('#ffffff', '#6b705c', 0.9));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 600 });
    scene.add(sun, sun.target);
    const content = new THREE.Group();
    scene.add(content);
    const resize = () => { const w = el.clientWidth || 600, h = el.clientHeight || 400; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(el);
    const c = { renderer, scene, camera, controls, content, sun, raf: 0 } as NonNullable<typeof ctx.current>;
    ctx.current = c;
    frameAll();
    let lastAttr = '';
    const loop = () => {
      c.raf = requestAnimationFrame(loop);
      controls.update();   // damping
      if (c.tiles) { c.tiles.update(); const a = c.tiles.attributions(); if (a !== lastAttr) { lastAttr = a; p.onAttribution?.(a); } }
      renderer.render(scene, camera);
    };
    loop();
    return () => { cancelAnimationFrame(c.raf); ro?.disconnect(); c.tiles?.dispose(); controls.dispose(); renderer.dispose(); el.removeChild(renderer.domElement); ctx.current = null; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // re-frame when the framed things change (parcel loaded, house placed)
  useEffect(() => { frameAll(); }, [focusKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // content
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.content.clear();
    const t = p.terrain, m = terrainMesh(t);
    const pos = new Float32Array(m.positions.length);
    for (let k = 0; k < m.positions.length; k += 3) { pos[k] = m.positions[k] / 1000; pos[k + 1] = m.positions[k + 2] / 1000; pos[k + 2] = m.positions[k + 1] / 1000; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
    geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
    geo.computeVertexNormals();
    const groundMat = new THREE.MeshStandardMaterial({ color: '#9bb07a', roughness: 1, side: THREE.DoubleSide, transparent: !!p.google, opacity: p.google ? 0.35 : 1 });
    const ground = new THREE.Mesh(geo, groundMat);
    ground.receiveShadow = true;
    c.content.add(ground);
    let cancelled = false;
    // drape the visible map layer (needs CORS for WebGL): on the terrain mesh, or on a flat plane at ±0
    const svc = externalSources();
    setNoDrape('');
    if (p.drape && svc) {
      const d = p.drape;
      let target: THREE.MeshStandardMaterial = groundMat;
      if (d.flat) {
        const q = drapeQuad(d.bbox, d.toPcs);
        const pg = new THREE.BufferGeometry();
        pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q.corners.flatMap(cn => [cn[0] / 1000, 0.03, cn[1] / 1000])), 3));
        pg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(q.uv.flat()), 2));
        pg.setIndex([0, 1, 2, 0, 2, 3]);
        pg.computeVertexNormals();
        target = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide, transparent: !!p.google, opacity: p.google ? 0.35 : 1, polygonOffset: true, polygonOffsetFactor: -1 });
        const plane = new THREE.Mesh(pg, target);
        plane.receiveShadow = true; plane.visible = false;
        c.content.add(plane);
        target.userData.plane = plane;
      }
      svc.raster(d.sourceId, { crs: d.crs, bbox: d.bbox, width: 2048, height: 2048, ...(d.layer ? { layer: d.layer } : {}) }).then(async pieces => {
        const N = 2048, canvas = document.createElement('canvas'); canvas.width = N; canvas.height = N;
        const g = canvas.getContext('2d')!;
        const [x0, y0, x1, y1] = d.bbox, sx = (q: XY): XY => [((q[0] - x0) / (x1 - x0)) * N, ((y1 - q[1]) / (y1 - y0)) * N];
        let drawn = 0;
        for (const pc of pieces) {
          const im = await new Promise<HTMLImageElement | null>(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = pc.url; });
          if (!im || cancelled) continue;
          const [tl, tr, bl] = pc.corners.map(sx);
          g.setTransform((tr[0] - tl[0]) / im.width, (tr[1] - tl[1]) / im.width, (bl[0] - tl[0]) / im.height, (bl[1] - tl[1]) / im.height, tl[0], tl[1]);
          g.drawImage(im, 0, 0); drawn++;
        }
        if (cancelled) return;
        if (!drawn) { setNoDrape('The background map cannot be laid on the terrain: its server does not allow it in 3D.'); return; }
        try {
          g.getImageData(0, 0, 1, 1);   // throws on a tainted canvas
          const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = c.renderer.capabilities.getMaxAnisotropy();
          target.map = tex; target.color.set('#ffffff'); target.needsUpdate = true;
          if (target.userData.plane) (target.userData.plane as THREE.Mesh).visible = true;
        } catch { setNoDrape('The background map cannot be laid on the terrain: its server does not allow it in 3D.'); }
      }).catch(() => setNoDrape('The background map could not be loaded in 3D.'));
    }
    if (p.house && p.house.outline.length >= 3) {
      const H = p.house;
      const wallMat = new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.85 });
      const glass = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.2, metalness: 0.3 });
      if (H.walls?.length) {
        for (const w of H.walls) if (w.footprint.length >= 3 && w.z1 > w.z0) c.content.add(prism(w.footprint, w.z0, w.z1, wallMat));
        // floor slab so the house reads as a volume from above
        const slab = prism(H.outline, -150, 0, new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.9 })); c.content.add(slab);
      } else c.content.add(prism(H.outline, 0, H.height_mm, wallMat));
      for (const o of H.openings ?? []) {
        if (o.footprint.length < 3 || o.z1 <= o.z0) continue;
        const cx = o.footprint.reduce((s, q) => s + q[0], 0) / o.footprint.length, cy = o.footprint.reduce((s, q) => s + q[1], 0) / o.footprint.length;
        c.content.add(prism(o.footprint.map(q => [cx + (q[0] - cx) * 1.06, cy + (q[1] - cy) * 1.06] as XY), o.z0, o.z1, glass));
      }
      // roof cue: gable along the long axis
      const tris = gableRoof(H.outline, H.height_mm);
      if (tris.length) {
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat().flatMap(([x, y, z]) => [x / 1000, z / 1000, y / 1000])), 3));
        rg.computeVertexNormals();
        const roof = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.7, side: THREE.DoubleSide }));
        roof.castShadow = true; roof.receiveShadow = true;
        c.content.add(roof);
      }
    }
    const nb = new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.95 }), tree = new THREE.MeshStandardMaterial({ color: '#4d7c3a', roughness: 1 }), trunk = new THREE.MeshStandardMaterial({ color: '#6b4f2a' });
    for (const f of p.features) {
      const base = f.base_mm ?? 0, h = f.height_mm ?? 0;
      if (f.kind === 'building' && f.geometry.type === 'polygon') c.content.add(prism(f.geometry.coords as XY[], base, base + (h > 0 ? h : 6000), nb));
      else if (f.kind === 'tree' && f.geometry.type === 'point') {
        const at = S(f.geometry.coords as XY, base), H = (h || 8000) / 1000;
        const crown = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1.5, H * 0.3), 12, 8), tree); crown.position.copy(at).add(new THREE.Vector3(0, H * 0.7, 0)); crown.castShadow = true;
        const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, H * 0.5, 6), trunk); tr.position.copy(at).add(new THREE.Vector3(0, H * 0.25, 0)); tr.castShadow = true;
        c.content.add(crown, tr);
      }
    }
    for (const pr of p.parcels) {
      const pts = [...pr.ring, pr.ring[0]].map(q => S(q, 50));
      c.content.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: pr.own ? '#d97706' : '#9ca3af' })));
    }
    // sun
    if (p.sun && p.sun.elevation > 0) {
      const b = ((p.sun.trueNorthDeg + p.sun.azimuth) * Math.PI) / 180, el = (p.sun.elevation * Math.PI) / 180;
      const dir = new THREE.Vector3(Math.sin(b) * Math.cos(el), Math.sin(el), -Math.cos(b) * Math.cos(el));
      c.sun.position.copy(c.controls.target).addScaledVector(dir, 300); c.sun.target.position.copy(c.controls.target); c.sun.intensity = 2.2; c.sun.visible = true;
    } else c.sun.visible = false;
    return () => { cancelled = true; };
  }, [p.terrain, p.house, p.parcels, p.features, p.sun, p.drape?.sourceId, p.drape?.layer, p.drape?.flat, p.drape?.bbox.join(','), p.google?.sourceId]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Google Photorealistic 3D Tiles
  useEffect(() => {
    const c = ctx.current, svc = externalSources();
    if (!c || !p.google || !svc?.mountTiles3d) return;
    let handle: Tiles3dHandle | undefined, dead = false;
    svc.mountTiles3d(p.google.sourceId, { scene: c.scene, camera: c.camera, renderer: c.renderer, anchor: p.google.anchor, trueNorthDeg: p.google.trueNorthDeg })
      .then(h => { if (dead) h.dispose(); else { handle = h; c.tiles = h; setErr(''); } })
      .catch(() => setErr('The photorealistic 3D tiles could not be loaded. The terrain view still works.'));
    return () => { dead = true; handle?.dispose(); if (c.tiles === handle) c.tiles = undefined; p.onAttribution?.(''); };
  }, [p.google?.sourceId, p.google?.anchor.lon, p.google?.anchor.lat, p.google?.anchor.height_m, p.google?.trueNorthDeg]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="st-3d" ref={host} role="application" aria-roledescription="3D view" tabIndex={0} data-canvas-focus="" aria-label={p.label}>
      {(err || noDrape) && <div className="st-3d-err" role="status">{err || noDrape}</div>}
      <div className="st-3d-tools">
        <button type="button" className="st-btn" onClick={frameAll}>Fit all</button>
        {p.buildingsAction && !p.features.some(f => f.kind === 'building') && <button type="button" className="st-btn" onClick={p.buildingsAction.run}>{p.buildingsAction.label}</button>}
      </div>
    </div>
  );
}
