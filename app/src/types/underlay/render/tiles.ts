// Zoom-dependent raster tiles (E14-F01-S01): level z renders the page at 2^z device px per page px; tiles are
// TILE × TILE device px. Pure helpers + an LRU used by the in-memory cache (ImageBitmaps are closed on eviction).
export const TILE = 512;
export const Z_MIN = -4, Z_MAX = 5;

/** Level for a view: the smallest z whose resolution covers screen px per page px × devicePixelRatio. */
export function levelFor(screenPxPerPagePx: number, dpr = 1): number {
  const need = Math.max(1e-6, screenPxPerPagePx * dpr);
  return Math.min(Z_MAX, Math.max(Z_MIN, Math.ceil(Math.log2(need) - 1e-9))) || 0;
}

export const scaleOf = (z: number) => 2 ** z;

export interface TileKey { key: string; z: number; tx: number; ty: number }
export const tileId = (source: string, page: number, z: number, tx: number, ty: number) => `${source}#${page}@${z}/${tx},${ty}`;

/** Tiles of level z covering the page rectangle [x0, y0, x1, y1] (page px), clamped to the page. */
export function tilesFor(size: [number, number], z: number, rect: [number, number, number, number]): { tx: number; ty: number }[] {
  const s = scaleOf(z), nx = Math.ceil((size[0] * s) / TILE), ny = Math.ceil((size[1] * s) / TILE);
  const tx0 = Math.max(0, Math.floor((rect[0] * s) / TILE)), ty0 = Math.max(0, Math.floor((rect[1] * s) / TILE));
  const tx1 = Math.min(nx - 1, Math.floor((rect[2] * s) / TILE)), ty1 = Math.min(ny - 1, Math.floor((rect[3] * s) / TILE));
  const out: { tx: number; ty: number }[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) out.push({ tx, ty });
  return out;
}

/** Device size of tile (tx, ty) at level z (edge tiles are smaller). */
export function tileSize(size: [number, number], z: number, tx: number, ty: number): [number, number] {
  const s = scaleOf(z), W = Math.ceil(size[0] * s), H = Math.ceil(size[1] * s);
  return [Math.max(1, Math.min(TILE, W - tx * TILE)), Math.max(1, Math.min(TILE, H - ty * TILE))];
}

/** Whole page fits one canvas at this level → render once and slice (fewer pdf.js passes). */
export const fitsWhole = (size: [number, number], z: number, max = 4096) => Math.ceil(size[0] * scaleOf(z)) <= max && Math.ceil(size[1] * scaleOf(z)) <= max;

export class Lru<K, V> {
  private map = new Map<K, V>();
  constructor(private max: number, private onEvict?: (v: V, k: K) => void) {}
  get(k: K): V | undefined { const v = this.map.get(k); if (v !== undefined) { this.map.delete(k); this.map.set(k, v); } return v; }
  has(k: K) { return this.map.has(k); }
  set(k: K, v: V) {
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) { const [ok, ov] = this.map.entries().next().value as [K, V]; this.map.delete(ok); this.onEvict?.(ov, ok); }
  }
  get size() { return this.map.size; }
  clear() { for (const [k, v] of this.map) this.onEvict?.(v, k); this.map.clear(); }
}

/** Nearest snap point within `radius` (page px) – vector endpoints are [x0, y0, x1, y1, …]. */
export function nearest(endpoints: ArrayLike<number> | undefined, p: [number, number], radius: number): [number, number] | null {
  if (!endpoints) return null;
  let best: [number, number] | null = null, bd = radius * radius;
  for (let i = 0; i + 1 < endpoints.length; i += 2) {
    const dx = endpoints[i] - p[0], dy = endpoints[i + 1] - p[1], d = dx * dx + dy * dy;
    if (d <= bd) { bd = d; best = [endpoints[i], endpoints[i + 1]]; }
  }
  return best;
}
