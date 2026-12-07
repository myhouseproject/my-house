// S6c: one PNG of a whole PDF page for plans (the floor plan draws `image` from ScaledUnderlay 1.2 – a PDF cannot be
// drawn as an image). Composited from the render worker's tiles at the largest level whose longer side stays within
// `maxSide` device px. Editor-only (lazy).
import type { SourceRef, TileClient } from './client';
import { TILE, scaleOf, tileSize, tilesFor } from './tiles';

/** Level for a raster of at most `maxSide` px on the longer side (pure). */
export function rasterLevel(size: [number, number], maxSide = 2400): number {
  return Math.max(-4, Math.min(3, Math.floor(Math.log2(maxSide / Math.max(1, size[0], size[1])))));
}

export async function renderRaster(client: TileClient, source: SourceRef, size: [number, number], maxSide = 2400): Promise<{ blob: Blob; size: [number, number] }> {
  const z = rasterLevel(size, maxSide), s = scaleOf(z);
  const W = Math.ceil(size[0] * s), H = Math.ceil(size[1] * s);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  for (const { tx, ty } of tilesFor(size, z, [0, 0, size[0], size[1]])) {
    const bmp = await client.tile(source, z, tx, ty), [tw, th] = tileSize(size, z, tx, ty);
    ctx.drawImage(bmp, tx * TILE, ty * TILE, tw, th);
  }
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('encode failed');
  return { blob, size: [W, H] };
}
