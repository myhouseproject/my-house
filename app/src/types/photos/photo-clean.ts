// Location-free copies of uploaded photos (ux-v2 S6c): JPEG through the byte-level stripper (quality and orientation
// kept); PNG / WebP / HEIC / anything else is decoded and re-encoded through a canvas, which drops all metadata. A
// photo that cannot be decoded is refused – it is never stored with its location. Editor-only (lazy).
import { stripJpegLocation } from './exif';

export class CannotClean extends Error {}

export async function withoutLocation(file: File): Promise<{ file: File; removed: boolean }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const r = stripJpegLocation(bytes);
    return { file: r.removed ? new File([r.bytes as BlobPart], file.name, { type: 'image/jpeg', lastModified: file.lastModified }) : file, removed: r.removed };
  }
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') throw new CannotClean('no image decoder');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions); }
  catch (e) { throw new CannotClean(`cannot decode ${file.type || file.name}: ${(e as Error).message}`); }
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width; canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CannotClean('no canvas');
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const png = file.type === 'image/png';
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.9));
  if (!blob) throw new CannotClean('encode failed');
  const name = png ? file.name : (file.name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg';
  return { file: new File([blob], name, { type: png ? 'image/png' : 'image/jpeg' }), removed: true };
}
