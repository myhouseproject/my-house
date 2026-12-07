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

