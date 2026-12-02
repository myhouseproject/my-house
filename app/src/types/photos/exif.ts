// Minimal EXIF reader for JPEG (APP1 'Exif'): orientation, DateTimeOriginal / DateTime, pixel size. Pure, bounded,
// never throws on hostile input (returns what it could read). HEIC/PNG: nothing (the upload date is used).
export interface Exif { orientation?: number; takenAt?: string; width?: number; height?: number }

export function readExif(bytes: Uint8Array): Exif {
  const out: Exif = {};
  try {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return out;
    let p = 2;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (p + 4 <= bytes.length) {
      if (bytes[p] !== 0xff) break;
      const marker = bytes[p + 1], len = dv.getUint16(p + 2);
      if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(p + 4, p + 8)) === 'Exif') parseTiff(dv, p + 10, Math.min(bytes.length, p + 2 + len), out);
      else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) { out.height ??= dv.getUint16(p + 5); out.width ??= dv.getUint16(p + 7); }
      if (marker === 0xda) break;                       // start of scan
      p += 2 + len;
    }
  } catch { /* partial result */ }
  return out;
}

function parseTiff(dv: DataView, t: number, end: number, out: Exif) {
  const le = dv.getUint16(t) === 0x4949;
  const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le);
  const ascii = (o: number, n: number) => { let s = ''; for (let i = 0; i < n && o + i < end; i++) { const c = dv.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const ifd = (o: number, depth: number) => {
    if (depth > 2 || o <= 0 || t + o + 2 > end) return;
    const n = Math.min(u16(t + o), 200);
    for (let i = 0; i < n; i++) {
      const e = t + o + 2 + i * 12;
      if (e + 12 > end) return;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4), val = e + 8;
      if (tag === 0x0112 && type === 3) out.orientation = u16(val);
      else if ((tag === 0x9003 || (tag === 0x0132 && !out.takenAt)) && type === 2 && count >= 19) {
        const s = ascii(t + u32(val), count);
        const m = s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (m) out.takenAt = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
      } else if (tag === 0x8769) ifd(u32(val), depth + 1);
    }
  };
  ifd(u32(t + 4), 0);
}

// ───────── location stripping (ux-v2 S6c) ─────────
// Photos are stored without the camera location. JPEG: the GPS IFD of the Exif block is emptied IN PLACE (its entries
// and the values they point to are zeroed, the entry count set to 0) – every other offset stays valid, so orientation,
// date and the image data are untouched; XMP blocks (which may repeat the location) are removed. Other formats are
// re-encoded by the editor through a canvas (photo-clean.ts). Pure, bounded, never reads outside the buffer.

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const XMP_ID = 'http://ns.adobe.com/xap/1.0/';
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;

/** Walk the JPEG segments up to the start of scan: [offset of 0xFF, marker, segment length incl. its 2 length bytes]. */
function segments(b: Uint8Array): [number, number, number][] {
  const out: [number, number, number][] = [];
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    const marker = b[p + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
    const len = (b[p + 2] << 8) | b[p + 3];
    out.push([p, marker, len]);
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return out;
}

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

/** True when the image still carries a camera location (a non-empty GPS IFD or an XMP block with GPS). */
export function hasLocation(bytes: Uint8Array): boolean {
  if (!isJpeg(bytes)) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const [p, marker, len] of segments(bytes)) {
    if (marker !== 0xe1) continue;
    const end = Math.min(bytes.length, p + 2 + len), head = String.fromCharCode(...bytes.subarray(p + 4, Math.min(end, p + 4 + XMP_ID.length)));
    if (head.startsWith('Exif')) {
      const t = p + 10, g = gpsIfd(dv, t, end);
      if (g.at && t + g.at + 2 <= end && dv.getUint16(t + g.at, g.le) > 0) return true;
    } else if (head === XMP_ID && /exif:GPS/i.test(String.fromCharCode(...bytes.subarray(p + 4, end)))) return true;
  }
  return false;
}

/** JPEG without its camera location (GPS IFD emptied, XMP removed). Other bytes are returned unchanged. */
export function stripJpegLocation(input: Uint8Array): { bytes: Uint8Array; removed: boolean } {
  if (!isJpeg(input)) return { bytes: input, removed: false };
  const b = new Uint8Array(input);                      // copy: the caller's buffer is never changed
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let removed = false;
  const drop: [number, number][] = [];
  for (const [p, marker, len] of segments(b)) {
    if (marker !== 0xe1) continue;
    const end = Math.min(b.length, p + 2 + len), head = String.fromCharCode(...b.subarray(p + 4, Math.min(end, p + 4 + XMP_ID.length)));
    if (head === XMP_ID) { drop.push([p, Math.min(b.length, p + 2 + len)]); removed = true; continue; }
    if (!head.startsWith('Exif')) continue;
    const t = p + 10, { le, at } = gpsIfd(dv, t, end);
    if (!at || t + at + 2 > end) continue;
    const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le);
    const n = Math.min(u16(t + at), 500);
    for (let i = 0; i < n; i++) {
      const e = t + at + 2 + i * 12;
      if (e + 12 > end) break;
      const size = (TYPE_SIZE[u16(e + 2)] ?? 1) * u32(e + 4);
      if (size > 4) { const v = t + u32(e + 8); if (v >= t && v + size <= end) b.fill(0, v, v + size); }
      b.fill(0, e, e + 12);
    }
    if (n > 0) removed = true;
    dv.setUint16(t + at, 0, le);
    if (t + at + 2 + 4 <= end) dv.setUint32(t + at + 2, 0, le);   // next-IFD offset of the (now empty) GPS IFD
  }
  if (!drop.length) return { bytes: b, removed };
  const parts: Uint8Array[] = []; let from = 0;
  for (const [s, e] of drop) { parts.push(b.subarray(from, s)); from = e; }
  parts.push(b.subarray(from));
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return { bytes: out, removed };
}
