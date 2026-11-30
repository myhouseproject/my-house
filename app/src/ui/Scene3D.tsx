// Widok 3D: scena budowana z pochodnych dokumentu; po każdej komendzie wymieniana jest tylko geometria,
// kamera zostaje. Układ: dokument (x, y w rzucie, z w górę, mm) → three (x, z, y) w metrach.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Doc } from '../doc/schema';
import { derive, wallById } from '../doc/derive';
import { store } from '../doc/store';

const M = 1 / 1000;
const COLORS: Record<string, number> = { wall_core: 0xe9e5dd, partition: 0xf2efe9, column: 0xd9d4ca, frozen: 0xd8cfc0, floor: 0xcdbfa8, glass: 0x9fc6d8 };

interface Ctx { scene: THREE.Scene; group: THREE.Group; clip: THREE.Plane; pickable: THREE.Mesh[]; base: Map<THREE.Mesh, number> }

function box(min: [number, number, number], max: [number, number, number], mat: THREE.Material) {
  // min/max w mm układu dokumentu → three
  const geo = new THREE.BoxGeometry((max[0] - min[0]) * M, (max[2] - min[2]) * M, (max[1] - min[1]) * M);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((min[0] + max[0]) / 2 * M, (min[2] + max[2]) / 2 * M, (min[1] + max[1]) / 2 * M);
  return mesh;
}

function buildGeometry(ctx: Ctx, doc: Doc) {
  const { group, clip, pickable, base } = ctx;
  for (const child of [...group.children]) {
    group.remove(child);
    if (child instanceof THREE.Mesh) { child.geometry.dispose(); (child.material as THREE.Material).dispose(); }
  }
  pickable.length = 0; base.clear();
  const d = derive(doc), level = doc.levels[0];
  const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.9, clippingPlanes: [clip], ...extra });
  const add = (mesh: THREE.Mesh, id: string, color: number) => {
    mesh.userData.id = id; mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh); pickable.push(mesh); base.set(mesh, color);
  };
  for (const w of doc.walls) {
    const r = d.walls.get(w.id)!;
    if (r[2] - r[0] < 0.5 || r[3] - r[1] < 0.5) continue;
    add(box([r[0], r[1], w.z_bottom_mm], [r[2], r[3], w.z_top_mm], mat(COLORS[w.kind])), w.id, COLORS[w.kind]);
  }
  for (const o of doc.openings) {
    const r = d.openings.get(o.id)!, host = wallById(doc, o.host)!;
    if (o.sill.value > host.z_bottom_mm + 1) add(box([r[0], r[1], host.z_bottom_mm], [r[2], r[3], o.sill.value], mat(COLORS[host.kind])), o.host, COLORS[host.kind]);
    if (o.head.value < host.z_top_mm - 1) add(box([r[0], r[1], o.head.value], [r[2], r[3], host.z_top_mm], mat(COLORS[host.kind])), o.host, COLORS[host.kind]);
    if (o.type === 'window') {
      const horizontal = r[2] - r[0] >= r[3] - r[1], c = horizontal ? (r[1] + r[3]) / 2 : (r[0] + r[2]) / 2;
      const glass = horizontal ? box([r[0], c - 10, o.sill.value], [r[2], c + 10, o.head.value], mat(COLORS.glass, { transparent: true, opacity: 0.45, roughness: 0.05 }))
        : box([c - 10, r[1], o.sill.value], [c + 10, r[3], o.head.value], mat(COLORS.glass, { transparent: true, opacity: 0.45, roughness: 0.05 }));
      glass.castShadow = false; add(glass, o.id, COLORS.glass);
    }
  }
  for (const w of doc.frozen_walls) {
    const shape = new THREE.Shape(w.footprint_mm.map(([x, y]) => new THREE.Vector2(x * M, y * M)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: (w.z_top_mm - w.z_bottom_mm) * M, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); geo.translate(0, w.z_top_mm * M, 0);
    add(new THREE.Mesh(geo, mat(COLORS.frozen, { side: THREE.DoubleSide })), w.id, COLORS.frozen);
  }
  for (const room of doc.rooms) {
    const p = d.rooms.get(room.id)!.polygon;
    const geo = new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x * M, y * M))));
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COLORS.floor, side: THREE.DoubleSide, roughness: 0.8 }));
    mesh.position.y = level.elevation_mm * M + 0.002; mesh.castShadow = false;
    add(mesh, room.id, COLORS.floor);
  }
}

export function Scene3D({ doc }: { doc: Doc }) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const [cut, setCut] = useState(true);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.append(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xeef2f3);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a5, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    const group = new THREE.Group(); scene.add(group);
    const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.6);
    ctx.current = { scene, group, clip, pickable: [], base: new Map() };

    // kadr i światło z obrysu ścian (raz – przy edycji kamera zostaje)
    const d = derive(doc), xs: number[] = [], ys: number[] = [];
    for (const r of d.walls.values()) { xs.push(r[0], r[2]); ys.push(r[1], r[3]); }
    const center = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2 * M, 0, (Math.min(...ys) + Math.max(...ys)) / 2 * M);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * M;
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    Object.assign(sc, { left: -span, right: span, top: span, bottom: -span, far: span * 6 }); sc.updateProjectionMatrix();
    sun.position.copy(center).add(new THREE.Vector3(span * 0.6, span * 1.2, span * 0.9)); sun.target.position.copy(center);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(span * 4, span * 4), new THREE.MeshStandardMaterial({ color: 0xdfe4e2 }));
    ground.rotation.x = -Math.PI / 2; ground.position.copy(center).setY(-0.02); ground.receiveShadow = true; scene.add(ground);

    const paint = () => {
      const { selected, hovered } = store.get(), c = ctx.current!;
      for (const [mesh, color] of c.base) {
        const id = mesh.userData.id as string, m = mesh.material as THREE.MeshStandardMaterial;
        m.color.setHex(id === selected ? 0x2a7de1 : id === hovered ? 0x7fb2ee : color);
        m.emissive.setHex(id === selected ? 0x0a2a55 : 0);
      }
    };
    const unsub = store.subscribe(paint);
    (el as HTMLElement & { __paint?: () => void }).__paint = paint;

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) { down = null; return; }
      down = null;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(ctx.current!.pickable).find(h => !(clip.constant < 50 && h.point.y > clip.constant));
      store.select(hit ? (hit.object.userData.id as string) : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix(); };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    const dir = new THREE.Vector3(0.55, 0.85, 0.95).normalize();
    camera.position.copy(center).addScaledVector(dir, (span * 0.55) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.min(Math.max(camera.aspect, 0.3), 1));
    controls.target.copy(center); controls.update();
    let frame = 0;
    const loop = () => { frame = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); };
    loop();
    return () => {
      cancelAnimationFrame(frame); ro.disconnect(); unsub(); controls.dispose();
      scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose(); renderer.domElement.remove(); ctx.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ctx.current) return;
    buildGeometry(ctx.current, doc);
    (host.current as HTMLElement & { __paint?: () => void })?.__paint?.();
  }, [doc]);
  useEffect(() => { if (ctx.current) ctx.current.clip.constant = cut ? 1.6 : 100; }, [cut]);

  return (
    <div className="view3d" ref={host}>
      <div className="view-tools"><label><input type="checkbox" checked={cut} onChange={e => setCut(e.target.checked)} /> Przekrój 1,6 m</label></div>
    </div>);
}
