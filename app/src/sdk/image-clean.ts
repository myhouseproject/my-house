// Location-free images (ux-v2 S6c, privacy): every image a component type stores (Photos, Documents, survey evidence)
// goes through `withoutLocation` before `stageFile`. Lives in sdk/ because types may not import each other.
//
// JPEG, byte level (quality and orientation kept):
//   · the GPS IFD of the Exif block is emptied in place (entries and the values they point to are zeroed);
//   · every APP1 that is not Exif (XMP, extended XMP …), APP13 (Photoshop / IPTC), APP2 MPF (multi-picture index)
//     and COM segments are removed;
//   · everything after the main image's EOI is cut (MPF secondary images, motion-photo / depth-map trailers).
//   When the structure cannot be followed to the main EOI, the caller re-encodes through a canvas instead.
// Other formats (PNG, WebP, HEIC …) are always re-encoded through a canvas, which drops all metadata.
// A file that cannot be cleaned is refused (CannotClean) – it is never stored as it came.

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
const ascii = (b: Uint8Array, from: number, n: number) => String.fromCharCode(...b.subarray(from, Math.min(b.length, from + n)));

interface Seg { at: number; marker: number; end: number }   // [at, end) = the whole segment incl. FF xx and length
/** Segments of a JPEG up to the main image's EOI. `eoi` = index after FF D9, or -1 when it was not found. */
export function jpegSegments(b: Uint8Array): { segs: Seg[]; eoi: number } {
  const segs: Seg[] = [];
  let p = 2;
  while (p + 1 < b.length) {
    if (b[p] !== 0xff) return { segs, eoi: -1 };
    const marker = b[p + 1];
    if (marker === 0xff) { p++; continue; }                          // fill byte
    if (marker === 0xd9) return { segs, eoi: p + 2 };
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
    if (p + 4 > b.length) return { segs, eoi: -1 };
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2 || p + 2 + len > b.length) return { segs, eoi: -1 };
    segs.push({ at: p, marker, end: p + 2 + len });
    p += 2 + len;
    if (marker === 0xda) {                                            // entropy-coded data until the next marker
      while (p + 1 < b.length) {
        if (b[p] === 0xff) { const n = b[p + 1]; if (n === 0x00 || (n >= 0xd0 && n <= 0xd7) || n === 0xff) { p += n === 0xff ? 1 : 2; continue; } break; }
        p++;
      }
    }
  }
  return { segs, eoi: -1 };
}

const kindOf = (b: Uint8Array, s: Seg): 'exif' | 'drop' | 'keep' => {
  if (s.marker === 0xe1) return ascii(b, s.at + 4, 6) === 'Exif\0\0' ? 'exif' : 'drop';   // XMP, extended XMP, others
  if (s.marker === 0xed || s.marker === 0xfe) return 'drop';                               // APP13 IPTC, COM
  if (s.marker === 0xe2 && ascii(b, s.at + 4, 4) === 'MPF\0') return 'drop';               // multi-picture index
  return 'keep';
};

/** Offset (from the TIFF start) of the GPS IFD in an Exif APP1 block, or 0. */
function gpsIfd(dv: DataView, t: number, end: number): { le: boolean; at: number } {
  if (t + 8 > end) return { le: false, at: 0 };
  const le = dv.getUint16(t) === 0x4949;
  const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le);
  const o = u32(t + 4);
  if (o <= 0 || t + o + 2 > end) return { le, at: 0 };
  const n = Math.min(u16(t + o), 500);
  for (let i = 0; i < n; i++) {
    const e = t + o + 2 + i * 12;
    if (e + 12 > end) break;
    if (u16(e) === 0x8825) return { le, at: u32(e + 8) };
  }
  return { le, at: 0 };
}

/** What a JPEG carries besides the main image (for tests and for the "needs cleaning" decision). */
export function hiddenData(bytes: Uint8Array): { gps: boolean; xmp: boolean; iptc: boolean; mpf: boolean; trailer: boolean; unparsable: boolean } {
  const out = { gps: false, xmp: false, iptc: false, mpf: false, trailer: false, unparsable: false };
  if (!isJpeg(bytes)) return out;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { segs, eoi } = jpegSegments(bytes);
  out.unparsable = eoi < 0;
  out.trailer = eoi > 0 && eoi < bytes.length;
  for (const s of segs) {
    const k = kindOf(bytes, s);
    if (s.marker === 0xed) out.iptc = true;
    else if (s.marker === 0xe2 && k === 'drop') out.mpf = true;
    else if (s.marker === 0xe1 && k === 'drop') out.xmp = true;
    else if (k === 'exif') { const t = s.at + 10, g = gpsIfd(dv, t, s.end); if (g.at && t + g.at + 2 <= s.end && dv.getUint16(t + g.at, g.le) > 0) out.gps = true; }
  }
  return out;
}
export const hasLocation = (b: Uint8Array) => { const h = hiddenData(b); return h.gps || h.xmp || h.iptc || h.mpf || h.trailer; };

/** JPEG without location and hidden extras. `reencode` = the structure could not be followed: use the canvas path. */
export function cleanJpeg(input: Uint8Array): { bytes: Uint8Array; changed: boolean; reencode: boolean } {
  if (!isJpeg(input)) return { bytes: input, changed: false, reencode: true };
  const { segs, eoi } = jpegSegments(input);
  if (eoi < 0) return { bytes: input, changed: false, reencode: true };
  const b = new Uint8Array(input.subarray(0, eoi));                  // copy, cut after the main EOI
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let changed = eoi < input.length, exifSeen = false;
  const drop: [number, number][] = [];
  for (const s of segs) {
    let k = kindOf(b, s);
    if (k === 'exif' && exifSeen) k = 'drop';                         // a second Exif block is never needed
    if (k === 'drop') { drop.push([s.at, s.end]); changed = true; continue; }
    if (k !== 'exif') continue;
    exifSeen = true;
    const t = s.at + 10, { le, at } = gpsIfd(dv, t, s.end);
    if (!at || t + at + 2 > s.end) continue;
    const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le);
    const n = Math.min(u16(t + at), 500);
    for (let i = 0; i < n; i++) {
      const e = t + at + 2 + i * 12;
      if (e + 12 > s.end) break;
      const size = (TYPE_SIZE[u16(e + 2)] ?? 1) * u32(e + 4);
      if (size > 4) { const v = t + u32(e + 8); if (v >= t && v + size <= s.end) b.fill(0, v, v + size); }
      b.fill(0, e, e + 12);
    }
    if (n > 0) changed = true;
    dv.setUint16(t + at, 0, le);
    if (t + at + 6 <= s.end) dv.setUint32(t + at + 2, 0, le);
  }
  if (!drop.length) return { bytes: b, changed, reencode: false };
  const parts: Uint8Array[] = []; let from = 0;
  for (const [s, e] of drop) { parts.push(b.subarray(from, s)); from = e; }
  parts.push(b.subarray(from));
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return { bytes: out, changed: true, reencode: false };
}

export class CannotClean extends Error {}

/** Is this file an image we must clean before storing it? (PDFs and other documents are stored as they are.) */
export const isImageFile = (f: { type?: string; name?: string }) => /^image\//i.test(f.type ?? '') || /\.(jpe?g|png|webp|gif|heic|heif|tiff?|bmp|avif)$/i.test(f.name ?? '');

/** A copy of an image without its camera location and hidden extras. Never returns the input unchecked: a JPEG is
 *  parsed (and re-encoded when it cannot be followed); everything else is re-encoded. `removed` = something was
 *  dropped or the file was re-encoded. */
export async function withoutLocation(file: File, opts: { maxSide?: number } = {}): Promise<{ file: File; removed: boolean }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isJpeg(bytes) && !opts.maxSide) {
    const r = cleanJpeg(bytes);
    if (!r.reencode) return { file: r.changed ? new File([r.bytes as BlobPart], file.name, { type: 'image/jpeg', lastModified: file.lastModified }) : file, removed: r.changed };
  }
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') throw new CannotClean('no image decoder');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions); }
  catch (e) { throw new CannotClean(`cannot decode ${file.type || file.name}: ${(e as Error).message}`); }
  const k = opts.maxSide ? Math.min(1, opts.maxSide / Math.max(bmp.width, bmp.height)) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CannotClean('no canvas');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const png = file.type === 'image/png' && !opts.maxSide;
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.9));
  if (!blob) throw new CannotClean('encode failed');
  const name = png ? file.name : (file.name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg';
  return { file: new File([blob], name, { type: png ? 'image/png' : 'image/jpeg' }), removed: true };
}
