// Widok 3D (three.js). Ściany z brył manifold, posadzki z obrysów pomieszczeń, szyby w oknach.
// Układ: dokument (x, y w rzucie, z w górę, mm) → three (x, z, y) w metrach – rzut z góry zgodny z 2D.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import type { HouseDocument } from '../model/schema';
import { bounds } from '../model/schema';
import { store } from '../model/store';
import { buildWallSolids } from '../geometry/walls';

const M = 1 / 1000;
const COLORS = { wall: 0xe9e5dd, partition: 0xf2efe9, column: 0xd9d4ca, floor: 0xcdbfa8, glass: 0x9fc6d8, sel: 0x2a7de1, hov: 0x7fb2ee };

export function View3D({ doc }: { doc: HouseDocument }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Buduję model 3D…');
  const [cut, setCut] = useState(true);
  const api = useRef<{ setCut(v: boolean): void } | null>(null);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f3);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.495;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a5, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);

    const [x0, y0, x1, y1] = bounds(doc.walls.flatMap(w => w.footprint_mm));
    const center = new THREE.Vector3((x0 + x1) / 2 * M, 0, (y0 + y1) / 2 * M);
    const span = Math.max(x1 - x0, y1 - y0) * M;
    const cam = sun.shadow.camera as THREE.OrthographicCamera;
    Object.assign(cam, { left: -span, right: span, top: span, bottom: -span, far: span * 6 }); cam.updateProjectionMatrix();
    sun.position.copy(center).add(new THREE.Vector3(span * 0.6, span * 1.2, span * 0.9)); sun.target.position.copy(center);
    const fit = () => {
      // cała bryła w kadrze niezależnie od proporcji okna
      const dir = new THREE.Vector3(0.55, 0.85, 0.95).normalize();
      const fov = THREE.MathUtils.degToRad(camera.fov), aspect = Math.max(camera.aspect, 0.3);
      const dist = (span * 0.55) / Math.tan(fov / 2) / Math.min(aspect, 1);
      camera.position.copy(center).addScaledVector(dir, dist);
      controls.target.copy(center); controls.update();
    };

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(span * 4, span * 4), new THREE.MeshStandardMaterial({ color: 0xdfe4e2 }));
    ground.rotation.x = -Math.PI / 2; ground.position.copy(center).setY(-0.02); ground.receiveShadow = true;
    scene.add(ground);

    const level = doc.levels[0];
    const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.6);
    const pickable: THREE.Mesh[] = [];
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    const base = new Map<string, number>();
    const register = (mesh: THREE.Mesh, id: string, color: number) => {
      const mat = (mesh.material as THREE.MeshStandardMaterial);
      mesh.userData.id = id; pickable.push(mesh); materials.set(id, mat); base.set(id, color);
    };

    // posadzki
    for (const r of doc.rooms) {
      const shape = new THREE.Shape(r.polygon_mm.map(([x, y]) => new THREE.Vector2(x * M, y * M)));
      const geo = new THREE.ShapeGeometry(shape); geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COLORS.floor, side: THREE.DoubleSide, roughness: 0.8 }));
      mesh.position.y = level.elevation_mm * M + 0.002; mesh.receiveShadow = true;
      register(mesh, r.id, COLORS.floor); scene.add(mesh);
    }
    // szyby
    for (const o of doc.openings) if (o.type === 'window') {
      const [[a, b], [c, d]] = o.rect_mm, horizontal = c - a >= d - b;
      const geo = new THREE.BoxGeometry(horizontal ? (c - a) * M : 0.02, (o.top_mm - o.sill_mm) * M, horizontal ? 0.02 : (d - b) * M);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COLORS.glass, transparent: true, opacity: 0.45, roughness: 0.05, clippingPlanes: [clip] }));
      mesh.position.set((a + c) / 2 * M, (o.sill_mm + o.top_mm) / 2 * M, (b + d) / 2 * M);
      register(mesh, o.id, COLORS.glass); scene.add(mesh);
    }

    let disposed = false;
    buildWallSolids(doc, wasmUrl).then(solids => {
      if (disposed) return;
      for (const s of solids) {
        const wall = doc.walls.find(w => w.id === s.wallId)!;
        const p = s.mesh.positions, out = new Float32Array(p.length);
        for (let i = 0; i < p.length; i += 3) { out[i] = p[i] * M; out[i + 1] = p[i + 2] * M; out[i + 2] = p[i + 1] * M; }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
        // zamiana osi odwraca orientację trójkątów – przywracamy kolejność
        const idx = s.mesh.indices.slice();
        for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
        geo.setIndex(new THREE.BufferAttribute(idx, 1));
        const flat = geo.toNonIndexed(); geo.dispose(); flat.computeVertexNormals();
        const color = COLORS[wall.kind === 'wall_core' ? 'wall' : wall.kind];
        const mesh = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ color, roughness: 0.9, clippingPlanes: [clip], side: THREE.DoubleSide }));
        mesh.castShadow = mesh.receiveShadow = true;
        register(mesh, wall.id, color); scene.add(mesh);
      }
      setStatus('');
      paint();
    }).catch(e => setStatus('Błąd geometrii: ' + e.message));

    const paint = () => {
      const { selected, hovered } = store.get();
      for (const [id, mat] of materials) {
        mat.color.setHex(id === selected ? COLORS.sel : id === hovered ? COLORS.hov : base.get(id)!);
        mat.emissive.setHex(id === selected ? 0x0a2a55 : 0x000000);
      }
    };
    const unsub = store.subscribe(paint);
    api.current = { setCut: v => { clip.constant = v ? 1.6 : 100; } };

    // zaznaczanie kliknięciem / dotknięciem (bez przeciągania)
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) { down = null; return; }
      down = null;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(pickable).find(h => !(clip.constant < 50 && h.point.y > clip.constant));
      store.select(hit ? (hit.object.userData.id as string) : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize(); fit();
    let frame = 0;
    const loop = () => { frame = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); };
    loop();
    (window as any).__view3d = { scene, camera, renderer };
    return () => {
      disposed = true; cancelAnimationFrame(frame); ro.disconnect(); unsub(); controls.dispose();
      scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [doc]);

  useEffect(() => { api.current?.setCut(cut); }, [cut]);

  return (
    <div className="view3d" ref={host}>
      {status && <div className="overlay">{status}</div>}
      <div className="view-tools">
        <label><input type="checkbox" checked={cut} onChange={e => setCut(e.target.checked)} /> Przekrój 1,6 m</label>
      </div>
    </div>);
}
