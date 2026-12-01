// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three + ./ only.
// Rich finish geometry (E19-F03-S02): ONE buffer per finish band – never one mesh per tile. Clipped pieces are
// triangulated into the same buffer with per-piece UVs (one texture repeat = one tile, in the piece's rotated frame),
// a seeded 180° flip and a seeded brightness (vertex colour). Without pieces the band polygon gets UVs = local metres
// / tile size and `aLocal` for the procedural joint shader. Positions are placed with the node transform (project
// metres) and converted to viewer space (y up).
import { ShapeUtils, Vector2 } from 'three';
import type { MaterialDef } from './adapter';
import { cleanOutline, signedArea, toViewer, type InlineGeometry, type Mat4, type P2, type P3, type V3 } from './geometry';

export interface RichGeometry {
  position: Float32Array; normal: Float32Array; uv: Float32Array; color: Float32Array; local: Float32Array;
  min: V3; max: V3; triangles: number; pieces: number;
}

/** Deterministic [0,1) from an integer seed (mulberry32 step). */
export function seeded(seed: number, k = 0): number {
  let t = (Math.imul(seed | 0, 2654435761) + Math.imul(k + 1, 1597334677)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function buildRichGeometry(g: Extract<InlineGeometry, { kind: 'polygon' }>, transform: Mat4 | null, def: MaterialDef | undefined): RichGeometry | null {
  const m = transform && transform.length === 16 ? transform : IDENTITY;
  let lz = g.z;                                    // local z of the face being built (relief tops sit above the surface)
  const P = (x: number, y: number): V3 => toViewer([m[0] * x + m[4] * y + m[8] * lz + m[12], m[1] * x + m[5] * y + m[9] * lz + m[13], m[2] * x + m[6] * y + m[10] * lz + m[14]] as P3);
  const nl = Math.hypot(m[8], m[9], m[10]) || 1;
  const N0 = toViewer([m[8] / nl, m[9] / nl, m[10] / nl]);
  let N = N0;
  const dirOf = (x: number, y: number): V3 => { const d = toViewer([m[0] * x + m[4] * y, m[1] * x + m[5] * y, m[2] * x + m[6] * y] as P3), l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
  const pos: number[] = [], uv: number[] = [], col: number[] = [], loc: number[] = [], nrm: number[] = [];
  const relief = def?.relief ?? 0;
  const tile = def?.tile, variation = def?.variation ?? 0;
  let pieces = 0;
  const tri = (a: P2, b: P2, c: P2, ua: P2, ub: P2, uc: P2, shade: number) => {
    let A = P(a[0], a[1]), B = P(b[0], b[1]), C = P(c[0], c[1]);
    let UA = ua, UB = ub, UC = uc, la = a, lb = b, lc = c;
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * N[0] + cy * N[1] + cz * N[2] < 0) { [B, C] = [C, B]; [UB, UC] = [UC, UB]; [lb, lc] = [lc, lb]; }
    pos.push(...A, ...B, ...C); uv.push(...UA, ...UB, ...UC); loc.push(...la, ...lb, ...lc);
    for (let i = 0; i < 3; i++) { col.push(shade, shade, shade); nrm.push(...N); }
  };
  /** A viewer-space triangle with the current normal N (winding fixed against it). */
  const pushRaw = (A: V3, B: V3, C: V3, ua: P2, ub: P2, uc: P2, shade: number) => {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * N[0] + cy * N[1] + cz * N[2] < 0) { [B, C] = [C, B]; [ub, uc] = [uc, ub]; }
    pos.push(...A, ...B, ...C); uv.push(...ua, ...ub, ...uc); loc.push(0, 0, 0, 0, 0, 0);
    for (let i = 0; i < 3; i++) { col.push(shade, shade, shade); nrm.push(...N); }
  };
  const triangulate = (outline: P2[], holes: P2[][]) => {
    const all = [...outline, ...holes.flat()];
    return { all, tris: ShapeUtils.triangulateShape(outline.map(([x, y]) => new Vector2(x, y)), holes.map(h => h.map(([x, y]) => new Vector2(x, y)))) };
  };
  if (g.pieces?.length && tile) {
    for (const pc of g.pieces) {
      const o = cleanOutline(pc.o);
      if (o.length < 3 || Math.abs(signedArea(o)) < 1e-10) continue;
      pieces++;
      const a = (-pc.r * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
      const rot = o.map(([x, y]) => [ca * x - sa * y, sa * x + ca * y] as P2);
      const ax = Math.min(...rot.map(p => p[0])), ay = Math.min(...rot.map(p => p[1]));
      const flip = seeded(pc.s, 1) < 0.5, shade = 1 + (seeded(pc.s, 2) - 0.5) * 2 * variation;
      // texture anchored at the piece's lower-left corner in its rotated frame (one repeat = one full tile)
      // textured: a texture repeat covering one tile shows a seeded 70 % window, so neighbours never repeat the same
      // pattern; a texture covering several tiles (texSize) shows the tile-sized part at a seeded offset
      const ts = def?.texSize ?? tile;
      const sx = Math.min(1, tile[0] / ts[0]), sy = Math.min(1, tile[1] / ts[1]);
      const one = sx > 0.95 && sy > 0.95;
      const k = def?.map && one ? 0.7 : 1;
      const ou = one ? (1 - k) * seeded(pc.s, 3) : Math.floor(seeded(pc.s, 3) / sx) * sx, ov = one ? (1 - k) * seeded(pc.s, 4) : Math.floor(seeded(pc.s, 4) / sy) * sy;
      const uvOf = (p: P2): P2 => { const u = (p[0] - ax) / tile[0], v = (p[1] - ay) / tile[1]; const fu = flip ? 1 - u : u, fv = flip ? 1 - v : v; return [ou + k * sx * fu, ov + k * sy * fv]; };
      const { all, tris } = triangulate(o, []);
      const uvs = rot.map(uvOf);
      lz = g.z + relief; N = N0;
      for (const [i, j, k] of tris) tri(all[i], all[j], all[k], uvs[i], uvs[j], uvs[k], shade);
      if (relief > 0) {
        // relief sides (slats, panels): one quad per piece edge from the surface to the top, outward normals
        const ccw = signedArea(o) > 0;
        o.forEach((a, i) => {
          const b = o[(i + 1) % o.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
          if (l < 1e-6) return;
          N = dirOf(ccw ? dy / l : -dy / l, ccw ? -dx / l : dx / l);
          const ua: P2 = [0, 0], ub: P2 = [l / tile[0], 0], s2 = shade * 0.92;
          // two triangles per side: (a, base) (b, base) (b, top) / (a, base) (b, top) (a, top)
          lz = g.z; const p0 = P(a[0], a[1]), p1 = P(b[0], b[1]);
          lz = g.z + relief; const p2 = P(b[0], b[1]), p3 = P(a[0], a[1]);
          pushRaw(p0, p1, p2, ua, ub, [ub[0], relief / tile[1]], s2);
          pushRaw(p0, p2, p3, ua, [ub[0], relief / tile[1]], [0, relief / tile[1]], s2);
        });
        N = N0;
      }
    }
  } else {
    const outline = cleanOutline(g.outline);
    if (outline.length < 3 || Math.abs(signedArea(outline)) < 1e-10) return null;
    const holes = (g.holes ?? []).map(cleanOutline).filter(h => h.length >= 3 && Math.abs(signedArea(h)) > 1e-10);
    const { all, tris } = triangulate(outline, holes);
    const org = def?.pattern?.origin ?? [0, 0];
    const rep = def?.texSize ?? tile;
    const uvOf = (p: P2): P2 => (rep ? [(p[0] - org[0]) / rep[0], (p[1] - org[1]) / rep[1]] : [p[0], p[1]]);
    for (const [i, j, k] of tris) tri(all[i], all[j], all[k], uvOf(all[i]), uvOf(all[j]), uvOf(all[k]), 1);
  }
  if (!pos.length) return null;
  const position = new Float32Array(pos), n = position.length / 3;
  const normal = new Float32Array(nrm);
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) { const v = position[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  return { position, normal, uv: new Float32Array(uv), color: new Float32Array(col), local: new Float32Array(loc), min, max, triangles: n / 3, pieces };
}
