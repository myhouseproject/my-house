// 3D view of the furniture, one click away from the plan and loaded only when opened (three.js stays out of the
// editor's first load). Draws the rooms (floor + see-through walls) and every item in the chosen look – blocks,
// generic shapes, or the real products in their spaces – from the same boxes as the scene output (compute lookNodes).
// Scene axes: x = plan x, y = up, z = plan y (metres).
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Analysis } from './compute';
import { lookNodes, materialColour } from './compute';
import type { Pt, RoomGeo } from './kit';
import type { Look } from './model';

function prism(outline: Pt[], z0: number, z1: number, mat: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(p[0] / 1000, -p[1] / 1000)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.005, (z1 - z0) / 1000), bevelEnabled: false });
  geo.rotateX(-Math.PI / 2); geo.translate(0, z0 / 1000, 0);
  return new THREE.Mesh(geo, mat);
}

export default function View3D({ a, rooms, look, style, selected }: { a: Analysis; rooms: RoomGeo[]; look: Look; style?: string; selected?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; content: THREE.Group; raf: number } | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    const el = host.current; if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setErr('The 3D view is not available in this browser (no WebGL). The plan and the wall view still work.'); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#EEF2F6');
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
    scene.add(new THREE.HemisphereLight('#ffffff', '#8a8f98', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(8, 14, 6); scene.add(sun);
    const content = new THREE.Group(); scene.add(content);
    const resize = () => { const w = el.clientWidth || 600, h = el.clientHeight || 400; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null; ro?.observe(el);
    const c = { renderer, scene, camera, controls, content, raf: 0 }; ref.current = c;
    let framed = false;
    const loop = () => { c.raf = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); };
    loop();
    (c as unknown as { frame: () => void }).frame = () => {
      if (framed) return;
      const b = new THREE.Box3().setFromObject(content); if (b.isEmpty()) return;
      framed = true;
      const ctr = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()), r = Math.max(size.x, size.z, 2);
      controls.target.copy(ctr); camera.position.set(ctr.x + r * 0.6, ctr.y + r * 0.9, ctr.z + r * 1.0); controls.update();
    };
    return () => { cancelAnimationFrame(c.raf); ro?.disconnect(); controls.dispose(); renderer.dispose(); el.removeChild(renderer.domElement); ref.current = null; };
  }, []);

  useEffect(() => {
    const c = ref.current; if (!c) return;
    const free = () => c.content.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach(x => x.dispose()); });
    c.content.clear();
    c.content.clear();
    const floor = new THREE.MeshStandardMaterial({ color: '#F5F1EA', roughness: 0.9 });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9, transparent: true, opacity: 0.35, depthWrite: false });
    const ids = new Set(rooms.map(r => r.id));
    for (const room of rooms) {
      c.content.add(prism(room.polygon, room.elevation - 40, room.elevation, floor));
      for (const w of room.walls) {
        const t = 60, nx = -w.n[0] * t, ny = -w.n[1] * t;
        c.content.add(prism([w.a, w.b, [w.b[0] + nx, w.b[1] + ny], [w.a[0] + nx, w.a[1] + ny]], room.elevation, room.elevation + room.clearHeight, wallMat));
      }
    }
    const mats = new Map<string, THREE.Material>();
    const mat = (id: string, sel: boolean) => {
      const k = `${id}${sel ? '*' : ''}`;
      if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: sel ? '#3B82F6' : materialColour(id, style), roughness: 0.75, ...(look === 'block' ? { transparent: true, opacity: 0.8 } : {}) }));
      return mats.get(k)!;
    };
    const edge = new THREE.LineBasicMaterial({ color: '#374151' });
    for (const r of a.resolved) {
      if (!r.placed || !r.room || !ids.has(r.room.id)) continue;
      for (const n of lookNodes(r, look)) {
        const m = prism(n.outline, r.room.elevation + n.z0, r.room.elevation + n.z1, mat(n.material, r.item.id === selected));
        c.content.add(m);
        c.content.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), edge));
      }
      // the space a real product fills, as a wire box
      if (look === 'product' && r.fill) {
        const box = prism(r.footprint, r.room.elevation + r.z0, r.room.elevation + r.z1, edge);
        c.content.add(new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineDashedMaterial({ color: '#0F766E', dashSize: 0.05, gapSize: 0.04 })).computeLineDistances());
        box.geometry.dispose();
      }
    }
    (c as unknown as { frame: () => void }).frame();
    return free;
  }, [a, rooms, look, style, selected]);

  return <div className="fu-3d" data-testid="fu-3d">
    {err ? <p className="ik-muted" role="status">{err}</p> : <div ref={host} className="fu-3d__host" role="img" aria-label={`3D view of the furniture (${look === 'block' ? 'blocks' : look === 'shape' ? 'generic shapes' : 'products'}). Drag to orbit, scroll to zoom.`} />}
  </div>;
}
