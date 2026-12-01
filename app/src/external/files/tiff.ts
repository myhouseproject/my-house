// GeoTIFF / Cloud-Optimised GeoTIFF reader for DEMs (NMT/NMPT from GUGiK WCS or downloads) and RGB orthophotos.
// Supports: little/big endian classic TIFF, strips or tiles, chunky planar, compression none / LZW / Deflate
// (Adobe + zlib), predictor 1/2 (and 3 for floats), 8/16/32-bit ints and 32/64-bit floats, GDAL_NODATA, the
// GeoTIFF tags ModelPixelScale + ModelTiepoint (or ModelTransformation) and ProjectedCSTypeGeoKey/GeographicTypeGeoKey.
// BigTIFF and JPEG compression are reported as unsupported (convert with gdal_translate).
import type { DemGrid } from '../../contracts/external';
import { isCrs, type Crs } from '../../contracts/geo';

export interface TiffImage {
  width: number; height: number; samples: number; bits: number; format: 1 | 2 | 3;
  data: Float32Array | Uint8Array;                     // DEM: Float32 single band; RGB(A): Uint8 interleaved
  crs: Crs | 'unknown'; x0: number; y0: number; dx: number; dy: number; nodata?: number;
}

function lzwDecode(src: Uint8Array, expected: number): Uint8Array {
  const out = new Uint8Array(expected);
  let op = 0, bitPos = 0, codeLen = 9;
  let dict: Uint8Array[] = [];
  const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict.push(Uint8Array.of(i)); dict.push(new Uint8Array(), new Uint8Array()); codeLen = 9; };
  const read = () => {
    let v = 0;
    for (let i = 0; i < codeLen; i++) { const byte = src[(bitPos + i) >> 3] ?? 0; v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1); }
    bitPos += codeLen;
    return v;
  };
  reset();
  let prev: Uint8Array | null = null;
  while (bitPos + codeLen <= src.length * 8) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { reset(); prev = null; continue; }
    let entry: Uint8Array;
    if (code < dict.length) entry = dict[code];
    else if (prev) { entry = new Uint8Array(prev.length + 1); entry.set(prev); entry[prev.length] = prev[0]; }
    else throw new Error('LZW: uszkodzone dane');
    for (let i = 0; i < entry.length && op < expected; i++) out[op++] = entry[i];
    if (prev) { const ne = new Uint8Array(prev.length + 1); ne.set(prev); ne[prev.length] = entry[0]; dict.push(ne); }
    prev = entry;
    if (dict.length + 1 >= 1 << codeLen && codeLen < 12) codeLen++;   // TIFF "early change"
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([data.slice().buffer]).stream().pipeThrough(ds)).arrayBuffer());
}

export const isTiff = (b: Uint8Array) => b.length > 8 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42));

export async function readTiff(b: Uint8Array): Promise<TiffImage> {
  if (b.length > 8 && ((b[0] === 0x49 && b[2] === 43) || (b[0] === 0x4d && b[3] === 43))) throw new Error('BigTIFF nie jest obsługiwany – przekonwertuj plik (gdal_translate -co BIGTIFF=NO).');
  if (!isTiff(b)) throw new Error('To nie jest plik TIFF');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49;
  const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le);
  const ifd = u32(4), n = u16(ifd);
  const tags = new Map<number, number[] | string>();
  const SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = (SIZES[type] ?? 1) * count;
    const off = size <= 4 ? e + 8 : u32(e + 8);
    if (type === 2) { tags.set(tag, new TextDecoder().decode(b.subarray(off, off + count)).replace(/\0+$/, '')); continue; }
    const vals: number[] = [];
    for (let k = 0; k < count; k++) {
      const o = off + k * (SIZES[type] ?? 1);
      vals.push(type === 3 ? u16(o) : type === 4 ? u32(o) : type === 12 ? dv.getFloat64(o, le) : type === 11 ? dv.getFloat32(o, le) : type === 8 ? dv.getInt16(o, le) : type === 9 ? dv.getInt32(o, le) : type === 16 ? Number(dv.getBigUint64(o, le)) : b[o]);
    }
    tags.set(tag, vals);
  }
  const num = (t: number, d?: number) => { const v = tags.get(t); return Array.isArray(v) ? v[0] : d; };
  const arr = (t: number) => { const v = tags.get(t); return Array.isArray(v) ? v : undefined; };
  const width = num(256)!, height = num(257)!, samples = num(277, 1)!, bits = (arr(258) ?? [1])[0], comp = num(259, 1)!, pred = num(317, 1)!;
  const format = (num(339, 1) ?? 1) as 1 | 2 | 3, planar = num(284, 1);
  if (planar === 2 && samples > 1) throw new Error('TIFF z planarnym układem kanałów nie jest obsługiwany');
  if (![1, 5, 8, 32946].includes(comp)) throw new Error(`Kompresja TIFF ${comp} nie jest obsługiwana (obsługiwane: brak, LZW, Deflate)`);
  const tiled = tags.has(322);
  const tw = tiled ? num(322)! : width, th = tiled ? num(323)! : num(278, height)!;
  const offsets = arr(tiled ? 324 : 273)!, counts = arr(tiled ? 325 : 279)!;
  const bps = bits / 8, px = samples * bps;
  const raw = new Uint8Array(width * height * px);
  const across = Math.ceil(width / tw);
  for (let c = 0; c < offsets.length; c++) {
    let chunk = b.subarray(offsets[c], offsets[c] + counts[c]);
    const rowsHere = tiled ? th : Math.min(th, height - c * th);
    const expected = tw * rowsHere * px;
    if (comp === 5) chunk = lzwDecode(chunk, expected);
    else if (comp === 8 || comp === 32946) chunk = await inflate(chunk);
    // predictor
    if (pred === 2) {
      for (let r = 0; r < rowsHere; r++) {
        if (bps === 1) for (let x = samples; x < tw * samples; x++) chunk[r * tw * samples + x] = (chunk[r * tw * samples + x] + chunk[r * tw * samples + x - samples]) & 255;
        else if (bps === 2) { const v = new DataView(chunk.buffer, chunk.byteOffset); for (let x = samples; x < tw * samples; x++) { const o = (r * tw * samples + x) * 2; v.setUint16(o, (v.getUint16(o, le) + v.getUint16(o - samples * 2, le)) & 0xffff, le); } }
      }
    } else if (pred === 3 && format === 3) {
      const out = new Uint8Array(chunk.length), rowBytes = tw * px;
      for (let r = 0; r < rowsHere; r++) {
        const row = chunk.subarray(r * rowBytes, (r + 1) * rowBytes);
        for (let i = samples; i < rowBytes; i++) row[i] = (row[i] + row[i - samples]) & 255;
        const w = tw * samples;
        for (let s = 0; s < w; s++) for (let k = 0; k < bps; k++) out[r * rowBytes + s * bps + (le ? bps - 1 - k : k)] = row[k * w + s];
      }
      chunk = out;
    }
    const ox = tiled ? (c % across) * tw : 0, oy = tiled ? Math.floor(c / across) * th : c * th;
    for (let r = 0; r < rowsHere && oy + r < height; r++) {
      const cols = Math.min(tw, width - ox);
      raw.set(chunk.subarray(r * tw * px, r * tw * px + cols * px), ((oy + r) * width + ox) * px);
    }
  }
  // georeferencing
  const scale = arr(33550), tie = arr(33922), mt = arr(34264);
  let x0 = 0, y0 = 0, dx = 1, dy = 1;
  if (scale && tie) { dx = scale[0]; dy = scale[1]; x0 = tie[3] - tie[0] * dx; y0 = tie[4] + tie[1] * dy; }
  else if (mt) { dx = mt[0]; dy = -mt[5]; x0 = mt[3]; y0 = mt[7]; }
  const keys = arr(34735);
  let crs: Crs | 'unknown' = 'unknown', pointMode = false;
  if (keys) for (let k = 4; k + 3 < keys.length; k += 4) {
    if (keys[k] === 3072 || keys[k] === 2048) { const c = `EPSG:${keys[k + 3]}`; if (isCrs(c)) crs = c; }
    if (keys[k] === 1025 && keys[k + 3] === 2) pointMode = true;     // RasterPixelIsPoint
  }
  if (!pointMode) { x0 += dx / 2; y0 -= dy / 2; }                   // node at pixel centre
  const nd = tags.get(42113), nodata = typeof nd === 'string' && nd.trim() ? Number(nd) : undefined;
  let data: Float32Array | Uint8Array;
  if (samples === 1 || format === 3) {
    const f = new Float32Array(width * height), v = new DataView(raw.buffer);
    for (let i = 0; i < width * height; i++) {
      const o = i * px;
      f[i] = format === 3 ? (bits === 64 ? v.getFloat64(o, le) : v.getFloat32(o, le))
        : bits === 8 ? (format === 2 ? v.getInt8(o) : raw[o]) : bits === 16 ? (format === 2 ? v.getInt16(o, le) : v.getUint16(o, le)) : (format === 2 ? v.getInt32(o, le) : v.getUint32(o, le));
    }
    data = f;
  } else data = raw;
  return { width, height, samples, bits, format, data, crs, x0, y0, dx, dy, ...(nodata !== undefined && Number.isFinite(nodata) ? { nodata } : {}) };
}

export const tiffToDem = (t: TiffImage): DemGrid => ({ crs: t.crs, x0: t.x0, y0: t.y0, dx: t.dx, dy: t.dy, cols: t.width, rows: t.height, z: t.data as Float32Array, ...(t.nodata !== undefined ? { nodata: t.nodata } : {}) });

/** Writes a minimal uncompressed single-band float32 GeoTIFF (tests and DEM export). */
export function writeFloatTiff(g: { cols: number; rows: number; z: Float32Array; x0: number; y0: number; dx: number; dy: number; epsg: number }): Uint8Array {
  const entries: [number, number, number[]][] = [];   // tag, type, values
  const dataOff = 8, dataLen = g.cols * g.rows * 4;
  const extraOff = dataOff + dataLen;
  entries.push([256, 4, [g.cols]], [257, 4, [g.rows]], [258, 3, [32]], [259, 3, [1]], [262, 3, [1]], [273, 4, [dataOff]], [277, 3, [1]], [278, 4, [g.rows]], [279, 4, [dataLen]], [339, 3, [3]]);
  const scale = [g.dx, g.dy, 0], tie = [0, 0, 0, g.x0 - g.dx / 2, g.y0 + g.dy / 2, 0];
  const keys = [1, 1, 0, 2, 1024, 0, 1, 1, 3072, 0, 1, g.epsg];
  const ifdOff = extraOff + 9 * 8 + keys.length * 2;
  const total = ifdOff + 2 + (entries.length + 3) * 12 + 4;
  const out = new Uint8Array(total), v = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); v.setUint32(4, ifdOff, true);
  for (let i = 0; i < g.z.length; i++) v.setFloat32(dataOff + i * 4, g.z[i], true);
  [...scale, ...tie].forEach((d, i) => v.setFloat64(extraOff + i * 8, d, true));
  keys.forEach((k, i) => v.setUint16(extraOff + 72 + i * 2, k, true));
  const all: [number, number, number, number][] = entries.map(([t, ty, vals]) => [t, ty, vals.length, vals[0]]);
  all.push([33550, 12, 3, extraOff], [33922, 12, 6, extraOff + 24], [34735, 3, keys.length, extraOff + 72]);
  all.sort((a, b) => a[0] - b[0]);
  v.setUint16(ifdOff, all.length, true);
  all.forEach(([t, ty, cnt, val], i) => {
    const e = ifdOff + 2 + i * 12;
    v.setUint16(e, t, true); v.setUint16(e + 2, ty, true); v.setUint32(e + 4, cnt, true);
    if (ty === 3 && cnt === 1) v.setUint16(e + 8, val, true); else v.setUint32(e + 8, val, true);
  });
  return out;
}
