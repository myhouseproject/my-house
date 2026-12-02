// Site photos for a reading (E26-F01-S03): the picture is decoded and re-encoded through a canvas before it is stored,
// which drops EXIF (camera location included) by default. A photo that cannot be decoded is refused – it is never
// stored with its metadata. Photos stay in the project on this device (runtime.stageFile), never in the repository.
const MAX = 2560;

export async function withoutLocation(file: File): Promise<File> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') throw new Error('no image decoder');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('encode failed');
  const name = (file.name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}
