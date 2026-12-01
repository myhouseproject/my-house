// PDF vector snap layer (E14-F01-S07). The editor extracts line segments from the page's operator list in the
// render worker (pdf-core.ts pageVectors), cleans them (cleanSegments) and stores them on the page as a compact
// base64 string of int32 centi-points (encodeSegments) via `underlay.setVectors`. Compute decodes them, maps px → mm
// with the page transform, drops segments outside the crop and publishes ScaledUnderlay 1.1 `vectors` (mm), which the
// plan editor snaps to ('PDF vector' glyph) and traces walls from.
import { z } from 'zod';

export const MAX_SEGMENTS = 20000;
export const PageVectors = z.object({
  data: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/),     // base64 of little-endian int32 [x1,y1,x2,y2]… in 1/100 pt (page px)
  count: z.number().int().nonnegative(),
  truncated: z.boolean().default(false),
  minLength_pt: z.number().nonnegative().default(1),
});
export type PageVectors = z.infer<typeof PageVectors>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return s;
}
function fromB64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, ''), out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1] ?? 'A') << 12) | (Math.max(0, B64.indexOf(clean[i + 2] ?? 'A')) << 6) | Math.max(0, B64.indexOf(clean[i + 3] ?? 'A'));
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function encodeSegments(segs: ArrayLike<number>): string {
  const n = segs.length - (segs.length % 4), buf = new ArrayBuffer(n * 4), dv = new DataView(buf);
  for (let i = 0; i < n; i++) dv.setInt32(i * 4, Math.round(segs[i] * 100), true);
  return toB64(new Uint8Array(buf));
}
export function decodeSegments(data: string): number[] {
  const b = fromB64(data), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out: number[] = [];
  for (let i = 0; i + 4 <= b.length; i += 4) out.push(dv.getInt32(i, true) / 100);
  return out.slice(0, out.length - (out.length % 4));
}

/** Drop very short segments, duplicates (either direction) and merge collinear touching segments; longest first,
 *  capped at MAX_SEGMENTS (truncated flag). Input/output: flat [x1,y1,x2,y2] in page px. */
export function cleanSegments(segs: ArrayLike<number>, minLength = 1): { segments: number[]; truncated: boolean } {
  const q = (v: number) => Math.round(v * 100) / 100;
  type S = [number, number, number, number];
  const seen = new Set<string>(), list: S[] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    let s: S = [q(segs[i]), q(segs[i + 1]), q(segs[i + 2]), q(segs[i + 3])];
    if (!s.every(Number.isFinite)) continue;
    if (Math.hypot(s[2] - s[0], s[3] - s[1]) < minLength) continue;
    if (s[0] > s[2] || (s[0] === s[2] && s[1] > s[3])) s = [s[2], s[3], s[0], s[1]];
    const k = s.join(',');
    if (seen.has(k)) continue;
    seen.add(k); list.push(s);
  }
  // merge collinear axis-aligned segments that overlap or touch (drawings repeat wall lines per hatch/layer)
  const merged: S[] = [], rest: S[] = [];
  const groups = new Map<string, S[]>();
  for (const s of list) {
    if (Math.abs(s[1] - s[3]) < 0.01) { const k = `h${s[1]}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(s); }
    else if (Math.abs(s[0] - s[2]) < 0.01) { const k = `v${s[0]}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(s); }
    else rest.push(s);
  }
  for (const [k, g] of groups) {
    const horiz = k[0] === 'h';
    const iv = g.map(s => (horiz ? [s[0], s[2]] : [Math.min(s[1], s[3]), Math.max(s[1], s[3])])).sort((a, b) => a[0] - b[0]);
    let [a, b] = iv[0];
    const flush = () => merged.push(horiz ? [a, g[0][1], b, g[0][1]] : [g[0][0], a, g[0][0], b]);
    for (let i = 1; i < iv.length; i++) { if (iv[i][0] <= b + 0.01) b = Math.max(b, iv[i][1]); else { flush(); [a, b] = iv[i]; } }
    flush();
  }
  const all = [...merged, ...rest].sort((s, t) => Math.hypot(t[2] - t[0], t[3] - t[1]) - Math.hypot(s[2] - s[0], s[3] - s[1]) || s[0] - t[0] || s[1] - t[1] || s[2] - t[2] || s[3] - t[3]);
  const truncated = all.length > MAX_SEGMENTS;
  return { segments: all.slice(0, MAX_SEGMENTS).flat(), truncated };
}

/** Row-major Mat3 px → mm applied to flat segments, optional crop (px) filter (a segment is kept when either end is
 *  inside the crop). Rounded to 0.1 mm. */
export function segmentsToMm(px: number[], m: number[], crop?: [number, number, number, number]): number[] {
  const out: number[] = [];
  const inCrop = (x: number, y: number) => !crop || (x >= crop[0] && y >= crop[1] && x <= crop[0] + crop[2] && y <= crop[1] + crop[3]);
  const r = (v: number) => { const x = Math.round(v * 10) / 10; return Object.is(x, -0) ? 0 : x; };
  for (let i = 0; i + 3 < px.length; i += 4) {
    const [x1, y1, x2, y2] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (!inCrop(x1, y1) && !inCrop(x2, y2)) continue;
    out.push(r(m[0] * x1 + m[1] * y1 + m[2]), r(m[3] * x1 + m[4] * y1 + m[5]), r(m[0] * x2 + m[1] * y2 + m[2]), r(m[3] * x2 + m[4] * y2 + m[5]));
  }
  return out;
}
