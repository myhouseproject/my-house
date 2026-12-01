// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Scene3D geometry → flat triangle buffers in viewer space, plus the hard edges for the outline overlay.
// Scene3D is in project axes (x, y = plan, z = up, metres). The viewer is three.js y-up:
//   viewer (X, Y, Z) = project (x, z, y).
// The mapping is a reflection, so triangle winding is fixed per face against the intended outward normal.
import { ShapeUtils, Vector2 } from 'three';
export type P2 = [number, number];
export type P3 = [number, number, number];

export type V3 = [number, number, number];

/** Inline geometry kinds the viewer can build (Scene3D@1.1). */
export type InlineGeometry =
  | { kind: 'box'; min: P3; max: P3 }
  | { kind: 'extrusion'; outline: P2[]; z0: number; z1: number; holes?: P2[][] }
  | { kind: 'polygon'; outline: P2[]; z: number; holes?: P2[][]; pieces?: Piece[] };
/** A clipped tile / board inside a finish polygon (local frame metres), its variation seed and rotation (deg). */
export interface Piece { o: P2[]; s: number; r: number }
/** Column-major 4×4 (metres, project axes) placing a node's local geometry (Scene3D@1.2 `transform`). */
export type Mat4 = number[];

export interface BuiltGeometry {
  position: Float32Array;          // non-indexed triangles, viewer space
  normal: Float32Array;
  edges: Float32Array;             // line-segment pairs, viewer space
  min: V3; max: V3;                // viewer-space bounds
}

/** project → viewer */
export const toViewer = (p: P3 | V3): V3 => [p[0], p[2], p[1]];
/** viewer → project */
export const toProject = (v: V3): P3 => [v[0], v[2], v[1]];

class Builder {
  pos: number[] = []; nrm: number[] = []; edg: number[] = [];
  /** Triangle a, b, c (viewer space) whose normal must point along n. */
  tri(a: V3, b: V3, c: V3, n: V3) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) [b, c] = [c, b];
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.nrm.push(n[0], n[1], n[2]);
  }
  quad(a: V3, b: V3, c: V3, d: V3, n: V3) { this.tri(a, b, c, n); this.tri(a, c, d, n); }
  edge(a: V3, b: V3) { this.edg.push(...a, ...b); }
  done(): BuiltGeometry {
    const position = new Float32Array(this.pos), min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { const v = position[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    if (!position.length) { min.fill(0); max.fill(0); }
    return { position, normal: new Float32Array(this.nrm), edges: new Float32Array(this.edg), min, max };
  }
}

/** Signed area of a plan polygon (positive = counter-clockwise in plan axes). */
export function signedArea(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/** Drop repeated closing vertex and consecutive duplicates. */
export function cleanOutline(p: P2[]): P2[] {
  const out: P2[] = [];
  for (const q of p) { const l = out[out.length - 1]; if (!l || Math.abs(l[0] - q[0]) > 1e-9 || Math.abs(l[1] - q[1]) > 1e-9) out.push([q[0], q[1]]); }
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop(); }
  return out;
}

function capTriangles(b: Builder, outline: P2[], holes: P2[][], z: number, up: boolean) {
  const all = [...outline, ...holes.flat()];
  const tris = ShapeUtils.triangulateShape(outline.map(([x, y]) => new Vector2(x, y)), holes.map(h => h.map(([x, y]) => new Vector2(x, y))));
  const n: V3 = [0, up ? 1 : -1, 0];
  for (const [i, j, k] of tris) b.tri(toViewer([...all[i], z] as P3), toViewer([...all[j], z] as P3), toViewer([...all[k], z] as P3), n);
}

/** Side walls of one loop; `solidOutside` = the loop is a hole (the solid lies outside it). Normals point out of the solid. */
function sides(b: Builder, loop: P2[], z0: number, z1: number, solidOutside: boolean) {
  const ccw = signedArea(loop) > 0;
  // outer loop: outward = right of a CCW edge; hole loop: outward of the solid points into the hole = left of a CCW edge
  const right = ccw !== solidOutside;
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
    if (len < 1e-9) return;
    const nx = right ? dy / len : -dy / len, ny = right ? -dx / len : dx / len;
    b.quad(toViewer([p[0], p[1], z0]), toViewer([q[0], q[1], z0]), toViewer([q[0], q[1], z1]), toViewer([p[0], p[1], z1]), toViewer([nx, ny, 0]));
    b.edge(toViewer([p[0], p[1], z0]), toViewer([q[0], q[1], z0]));
    b.edge(toViewer([p[0], p[1], z1]), toViewer([q[0], q[1], z1]));
    const r = loop[(i + loop.length - 1) % loop.length], ex = p[0] - r[0], ey = p[1] - r[1];
    if (Math.abs(ex * dy - ey * dx) > 1e-9 * Math.max(1, len)) b.edge(toViewer([p[0], p[1], z0]), toViewer([p[0], p[1], z1]));
  });
}

const cleanHoles = (hs: P2[][] | undefined) => (hs ?? []).map(cleanOutline).filter(h => h.length >= 3 && Math.abs(signedArea(h)) > 1e-9);

export function buildGeometry(g: InlineGeometry, transform?: Mat4 | null): BuiltGeometry | null {
  const built = buildLocal(g);
  return built && transform && transform.length === 16 ? transformBuilt(built, transform) : built;
}

function buildLocal(g: InlineGeometry): BuiltGeometry | null {
  const b = new Builder();
  if (g.kind === 'box') {
    const lo = toViewer(g.min), hi = toViewer(g.max);
    for (let k = 0; k < 3; k++) if (!(hi[k] - lo[k] > 1e-9)) return null;
    const c = (x: number, y: number, z: number): V3 => [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]];
    b.quad(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1), [1, 0, 0]);
    b.quad(c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), [-1, 0, 0]);
    b.quad(c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), [0, 1, 0]);
    b.quad(c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1), [0, -1, 0]);
    b.quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1), [0, 0, 1]);
    b.quad(c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0), [0, 0, -1]);
    const ring = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;            // (viewer x, viewer z) corners in order
    ring.forEach(([x, z], i) => {
      const [nx, nz] = ring[(i + 1) % 4];
      b.edge(c(x, 0, z), c(x, 1, z));                                    // verticals
      b.edge(c(x, 0, z), c(nx, 0, nz)); b.edge(c(x, 1, z), c(nx, 1, nz)); // bottom and top rings
    });
    return b.done();
  }
  const outline = cleanOutline(g.outline);
  if (outline.length < 3 || Math.abs(signedArea(outline)) < 1e-9) return null;
  const holes = cleanHoles(g.holes);
  if (g.kind === 'polygon') {
    capTriangles(b, outline, holes, g.z, true);
    for (const loop of [outline, ...holes]) loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length]; b.edge(toViewer([p[0], p[1], g.z]), toViewer([q[0], q[1], g.z])); });
    return b.done();
  }
  const z0 = Math.min(g.z0, g.z1), z1 = Math.max(g.z0, g.z1);
  if (!(z1 - z0 > 1e-9)) return null;
  capTriangles(b, outline, holes, z1, true);
  capTriangles(b, outline, holes, z0, false);
  sides(b, outline, z0, z1, false);
  for (const h of holes) sides(b, h, z0, z1, true);
  return b.done();
}

/** Apply a project-space transform to geometry built in viewer space (positions, normals, edges, bounds). */
function transformBuilt(g: BuiltGeometry, m: Mat4): BuiltGeometry {
  const pt = (a: Float32Array, i: number, dir: boolean) => {
    const p = toProject([a[i], a[i + 1], a[i + 2]]), w = dir ? 0 : 1;
    const q: P3 = [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w, m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w, m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w];
    const v = toViewer(q);
    if (dir) { const l = Math.hypot(...v) || 1; v[0] /= l; v[1] /= l; v[2] /= l; }
    a[i] = v[0]; a[i + 1] = v[1]; a[i + 2] = v[2];
  };
  const position = g.position.slice(), normal = g.normal.slice(), edges = g.edges.slice();
  for (let i = 0; i < position.length; i += 3) { pt(position, i, false); pt(normal, i, true); }
  for (let i = 0; i < edges.length; i += 3) pt(edges, i, false);
  // a mirroring transform flips the winding: swap two vertices of every triangle
  const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
  if (det < 0) for (let t = 0; t < position.length; t += 9) for (let k = 0; k < 3; k++) { const x = position[t + 3 + k]; position[t + 3 + k] = position[t + 6 + k]; position[t + 6 + k] = x; }
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { const v = position[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  return { position, normal, edges, min, max };
}

/** Cheap, stable content key of a geometry (used by the diff to decide "changed"). */
export function geometryKey(g: InlineGeometry): string {
  const f = (v: number) => (Math.round(v * 1e5) / 1e5).toString();
  if (g.kind === 'box') return `b${g.min.map(f).join(',')};${g.max.map(f).join(',')}`;
  const loop = (l: P2[]) => l.map(p => f(p[0]) + ',' + f(p[1])).join(';');
  const o = loop(g.outline) + (g.holes?.length ? '|h' + g.holes.map(loop).join('|') : '');
  if (g.kind !== 'polygon') return `e${f(g.z0)},${f(g.z1)}|${o}`;
  const pk = g.pieces?.length ? `|t${g.pieces.length}:${piecesHash(g.pieces)}` : '';
  return `p${f(g.z)}|${o}${pk}`;
}

function piecesHash(ps: Piece[]): string {
  let h = 2166136261;
  const mix = (v: number) => { h ^= Math.round(v * 1e5); h = Math.imul(h, 16777619) >>> 0; };
  for (const p of ps) { mix(p.s); mix(p.r); for (const q of p.o) { mix(q[0]); mix(q[1]); } }
  return h.toString(36);
}
