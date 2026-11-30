// Bryły ścian z dokumentu: przekrój rdzenia (z przerwami na otwory) wyciągnięty na wysokość ściany
// + wypełnienia pod parapetem i nad nadprożem każdego otworu. Operacje bryłowe: manifold-3d (WASM).
import type { HouseDocument, Opening, Wall } from '../model/schema';
import { bounds } from '../model/schema';

export interface MeshData { positions: Float32Array; indices: Uint32Array }
export interface WallSolid { wallId: string; mesh: MeshData; volume_m3: number; openings: string[] }

// Minimalny typ potrzebnego API manifold-3d.
interface ManifoldApi {
  Manifold: any;
  CrossSection: any;
  setup(): void;
}

let api: Promise<ManifoldApi> | null = null;

/** Ładuje WASM raz. W przeglądarce trzeba podać URL pliku .wasm (Vite: `?url`). */
export function loadManifold(wasmUrl?: string): Promise<ManifoldApi> {
  if (!api) {
    api = import('manifold-3d').then(async mod => {
      const factory = (mod as any).default ?? mod;
      const wasm = await factory(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
      wasm.setup();
      return wasm as ManifoldApi;
    });
  }
  return api;
}

function overlap(a: [number, number, number, number], b: [number, number, number, number]) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w >= -1 && h >= -1 ? Math.max(w, 0) * Math.max(h, 0) + 1 : 0;
}

/** Ściana nośna dla otworu: największe nakładanie obrysu ściany z prostokątem otworu. */
export function hostWalls(doc: HouseDocument): Map<string, string> {
  const host = new Map<string, string>();
  for (const o of doc.openings) {
    const r: [number, number, number, number] = [o.rect_mm[0][0], o.rect_mm[0][1], o.rect_mm[1][0], o.rect_mm[1][1]];
    let best: Wall | null = null, score = 0;
    for (const w of doc.walls) {
      const s = overlap(bounds(w.footprint_mm), r);
      if (s > score) { score = s; best = w; }
    }
    if (best) host.set(o.id, best.id);
  }
  return host;
}

function infills(o: Opening, wall: Wall) {
  const [[x0, y0], [x1, y1]] = o.rect_mm;
  const boxes: { min: [number, number, number]; max: [number, number, number] }[] = [];
  if (o.sill_mm > wall.z_bottom_mm + 1) boxes.push({ min: [x0, y0, wall.z_bottom_mm], max: [x1, y1, o.sill_mm] });
  if (o.top_mm < wall.z_top_mm - 1) boxes.push({ min: [x0, y0, o.top_mm], max: [x1, y1, wall.z_top_mm] });
  return boxes;
}

function toMesh(solid: any): MeshData {
  const mesh = solid.getMesh();
  const n = mesh.numProp, verts = mesh.vertProperties as Float32Array;
  const positions = new Float32Array((verts.length / n) * 3);
  for (let i = 0, j = 0; i < verts.length; i += n, j += 3) {
    positions[j] = verts[i]; positions[j + 1] = verts[i + 1]; positions[j + 2] = verts[i + 2];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

/** Bryły wszystkich ścian (mm, układ dokumentu: x, y w rzucie, z w górę). */
export async function buildWallSolids(doc: HouseDocument, wasmUrl?: string): Promise<WallSolid[]> {
  const { Manifold, CrossSection } = await loadManifold(wasmUrl);
  const host = hostWalls(doc);
  const out: WallSolid[] = [];
  for (const wall of doc.walls) {
    const section = new CrossSection([wall.footprint_mm], 'NonZero');
    let solid = section.extrude(wall.z_top_mm - wall.z_bottom_mm).translate([0, 0, wall.z_bottom_mm]);
    section.delete();
    const hosted = doc.openings.filter(o => host.get(o.id) === wall.id);
    const parts = hosted.flatMap(o => infills(o, wall)).map(b =>
      Manifold.cube([b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]).translate(b.min));
    if (parts.length) {
      const merged = Manifold.union([solid, ...parts]);
      solid.delete(); parts.forEach(p => p.delete());
      solid = merged;
    }
    out.push({ wallId: wall.id, mesh: toMesh(solid), volume_m3: solid.volume() / 1e9, openings: hosted.map(o => o.id) });
    solid.delete();
  }
  return out;
}
