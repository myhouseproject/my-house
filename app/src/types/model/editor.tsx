// Building model viewer (ported from ui/Scene3D.tsx): renders the component's own Scene3D output with
// three.js; geometry is replaced on change while the camera stays; pick → selection (URN); horizontal cut.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { EditorProps } from '../../sdk';
import { readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { MODEL, type ModelPart, type Scene3D, type SceneNode } from './model';

const M = 1 / 1000;
const COLORS: Record<string, number> = { wall_core: 0xe9e5dd, partition: 0xf2efe9, column: 0xd9d4ca, frozen: 0xd8cfc0, floor: 0xcdbfa8, glass: 0x9fc6d8 };

interface Ctx { scene: THREE.Scene; group: THREE.Group; clip: THREE.Plane; pickable: THREE.Mesh[]; base: Map<THREE.Mesh, number>; camera: THREE.PerspectiveCamera; controls: OrbitControls; framed: boolean; sun: THREE.DirectionalLight }

/** Scene node (project mm, z up) → three mesh (metres, y up). */
function meshOf(n: SceneNode, mat: THREE.Material): THREE.Mesh {
  const g = n.geometry;
  if (g.kind === 'box') {
    const geo = new THREE.BoxGeometry((g.max[0] - g.min[0]) * M, (g.max[2] - g.min[2]) * M, (g.max[1] - g.min[1]) * M);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((g.min[0] + g.max[0]) / 2 * M, (g.min[2] + g.max[2]) / 2 * M, (g.min[1] + g.max[1]) / 2 * M);
    return mesh;
  }
  const shape = new THREE.Shape(g.outline.map(([x, y]) => new THREE.Vector2(x * M, y * M)));
  if (g.kind === 'prism') {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: (g.z1 - g.z0) * M, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); geo.translate(0, g.z1 * M, 0);
    return new THREE.Mesh(geo, mat);
  }
  const geo = new THREE.ShapeGeometry(shape); geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.position.y = g.z * M;
  return mesh;
}

function build(ctx: Ctx, s: Scene3D) {
  const { group, clip, pickable, base } = ctx;
  for (const child of [...group.children]) { group.remove(child); if (child instanceof THREE.Mesh) { child.geometry.dispose(); (child.material as THREE.Material).dispose(); } }
  pickable.length = 0; base.clear();
  for (const n of s.nodes) {
    const color = COLORS[n.material] ?? 0xdddddd;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: n.material === 'glass' ? 0.05 : 0.9, clippingPlanes: n.layer === 'finishes' ? [] : [clip], side: THREE.DoubleSide,
      ...(n.material === 'glass' ? { transparent: true, opacity: 0.45 } : {}) });
    const mesh = meshOf(n, mat);
    mesh.userData.pick = n.pick; mesh.castShadow = n.material !== 'glass' && n.layer !== 'finishes'; mesh.receiveShadow = true;
    group.add(mesh); pickable.push(mesh); base.set(mesh, color);
  }
  if (!ctx.framed && s.nodes.length) {
    ctx.framed = true;
    const [lo, hi] = s.bounds, center = new THREE.Vector3((lo[0] + hi[0]) / 2 * M, 0, (lo[1] + hi[1]) / 2 * M);
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], 1000) * M;
    const sc = ctx.sun.shadow.camera as THREE.OrthographicCamera;
    Object.assign(sc, { left: -span, right: span, top: span, bottom: -span, far: span * 6 }); sc.updateProjectionMatrix();
    ctx.sun.position.copy(center).add(new THREE.Vector3(span * 0.6, span * 1.2, span * 0.9)); ctx.sun.target.position.copy(center);
    const dir = new THREE.Vector3(0.55, 0.85, 0.95).normalize();
    ctx.camera.position.copy(center).addScaledVector(dir, (span * 0.55) / Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov) / 2) / Math.min(Math.max(ctx.camera.aspect, 0.3), 1));
    ctx.controls.target.copy(center); ctx.controls.update();
  }
}

export default function ModelEditor({ component, outputs, locale, dispatch, selection, select }: EditorProps) {
  const t = L(locale);
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const selRef = useRef(selection);
  const scene = outputs.scene as Scene3D | undefined;
  const cut = readPart<ModelPart>(component.parts, MODEL).cut_mm;

  const paint = () => {
    const c = ctx.current; if (!c) return;
    const sel = new Set(selRef.current);
    for (const [mesh, color] of c.base) {
      const m = mesh.material as THREE.MeshStandardMaterial, on = sel.has(mesh.userData.pick as string);
      m.color.setHex(on ? 0x2a7de1 : color); m.emissive.setHex(on ? 0x0a2a55 : 0);
    }
  };

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.append(renderer.domElement);
    const s = new THREE.Scene(); s.background = new THREE.Color(0xeef2f3);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
    s.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a5, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    s.add(sun, sun.target);
    const group = new THREE.Group(); s.add(group);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0xdfe4e2 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true; s.add(ground);
    ctx.current = { scene: s, group, clip: new THREE.Plane(new THREE.Vector3(0, -1, 0), 100), pickable: [], base: new Map(), camera, controls, framed: false, sun };

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) { down = null; return; }
      down = null;
      const r = renderer.domElement.getBoundingClientRect(), c = ctx.current!;
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(c.pickable).find(h => !(c.clip.constant < 50 && h.point.y > c.clip.constant));
      select(hit ? [hit.object.userData.pick as string] : []);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix(); };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    let frame = 0;
    const loop = () => { frame = requestAnimationFrame(loop); controls.update(); renderer.render(s, camera); };
    loop();
    return () => {
      cancelAnimationFrame(frame); ro.disconnect(); controls.dispose();
      s.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose(); renderer.domElement.remove(); ctx.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ctx.current && scene) { build(ctx.current, scene); paint(); } }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { selRef.current = selection; paint(); }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ctx.current) ctx.current.clip.constant = cut ? cut * M : 100; }, [cut]);

  return (
    <div className="view3d" ref={host}>
      <div className="view-tools">
        <label><input type="checkbox" checked={!!cut} onChange={e => dispatch('model.setCut', { cut_mm: e.target.checked ? 1600 : null })} /> {t('Przekrój 1,6 m', 'Cut at 1.6 m')}</label>
        {!scene && <span className="meta">{t('Podłącz kondygnację (rzut) do wejścia „Kondygnacje”.', 'Connect a level (floor plan) to the “Levels” input.')}</span>}
      </div>
    </div>);
}
