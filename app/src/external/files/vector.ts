// Basic vector formats from geodesy and CAD:
//   GML (GML 2/3.2 from GUGiK WFS, EGiB/BDOT10k/"Budynki 3D" exports, mapa do celów projektowych in GML):
//       polygons (posList/coordinates, exterior/interior), lines, points; attributes from leaf elements.
//   DXF (ASCII): LINE, LWPOLYLINE, POLYLINE/VERTEX, POINT, CIRCLE (as point), TEXT/MTEXT (as annotation),
//       INSERT ignored; layer name kept. Coordinates as drawn (CRS chosen by the user; geodetic DXF use PL-2000
//       with X = easting – typical of Polish CAD exports – or the "swap" option).
//   SHP (ESRI Shapefile .shp, optional .dbf): Point, PolyLine, Polygon (+Z/M variants, first ring outer).
import type { GeoFeature, GeoGeometry, ImportedFile } from '../../contracts/external';
import { isCrs, polygonArea, type Crs, type XY } from '../../contracts/geo';
import { decodeXml } from '../ogc';
import { guessGridCrs } from './grids';

const open = (r: XY[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

// ---------- GML ----------
function posList(s: string, dim: number, swap: boolean): XY[] {
  const v = s.trim().split(/[\s,]+/).map(Number);
  const out: XY[] = [];
  for (let i = 0; i + 1 < v.length; i += dim) out.push(swap ? [v[i + 1], v[i]] : [v[i], v[i + 1]]);
  return out;
}
function ringOf(xml: string, swap: boolean): XY[] {
  const pl = /<(?:\w+:)?posList\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?posList>/.exec(xml);
  if (pl) { const dim = Number(/srsDimension="(\d)"/.exec(pl[1])?.[1] ?? 2); return posList(pl[2], dim, swap); }
  const co = /<(?:\w+:)?coordinates\b[^>]*>([\s\S]*?)<\/(?:\w+:)?coordinates>/.exec(xml);
  if (co) return co[1].trim().split(/\s+/).map(t => { const [a, b] = t.split(',').map(Number); return (swap ? [b, a] : [a, b]) as XY; });
  const pos = [...xml.matchAll(/<(?:\w+:)?pos\b[^>]*>([\s\S]*?)<\/(?:\w+:)?pos>/g)].map(m => posList(m[1], m[1].trim().split(/\s+/).length, swap)[0]);
  return pos;
}

/** `swapAxes`: GML 3.2 in EPSG:2180/2176–2179 lists northing first (EPSG axis order) – the default for those. */
export function parseGml(xml: string, name = 'plik.gml', opts: { crs?: Crs; swapAxes?: boolean } = {}): ImportedFile {
  const srs = /srsName="([^"]+)"/.exec(xml)?.[1] ?? '';
  const code = /(\d{4,5})\s*$/.exec(srs)?.[1];
  let crs: Crs | 'unknown' = opts.crs ?? (code && isCrs(`EPSG:${code}`) ? (`EPSG:${code}` as Crs) : 'unknown');
  const gml32 = /gml\/3\.2|<gml:posList/.test(xml);
  const swap = opts.swapAxes ?? (gml32 && crs !== 'unknown' && crs !== 'EPSG:3857');
  const features: GeoFeature[] = [], warnings: string[] = [];
  const members = xml.match(/<(?:\w+:)?(?:featureMember|member)\b[^>]*>[\s\S]*?<\/(?:\w+:)?(?:featureMember|member)>/g) ?? [xml];
  members.forEach((m, i) => {
    const ftype = /<(?:\w+:)?(?:featureMember|member)\b[^>]*>\s*<(?:(\w+):)?(\w+)/.exec(m)?.[2] ?? 'obiekt';
    const fid = /gml:id="([^"]+)"/.exec(m)?.[1] ?? `g${i + 1}`;
    const attrs: Record<string, string> = { typ: ftype };
    for (const a of m.matchAll(/<(?:\w+:)?(\w+)>([^<>]{1,300})<\/(?:\w+:)?\1>/g)) if (!/^(posList|pos|coordinates|lowerCorner|upperCorner)$/.test(a[1])) attrs[a[1]] = decodeXml(a[2].trim());
    const geoms: GeoGeometry[] = [];
    for (const p of m.match(/<(?:\w+:)?Polygon\b[\s\S]*?<\/(?:\w+:)?Polygon>/g) ?? []) {
      const ext = /<(?:\w+:)?(?:exterior|outerBoundaryIs)\b[\s\S]*?<\/(?:\w+:)?(?:exterior|outerBoundaryIs)>/.exec(p)?.[0] ?? p;
      const holes = (p.match(/<(?:\w+:)?(?:interior|innerBoundaryIs)\b[\s\S]*?<\/(?:\w+:)?(?:interior|innerBoundaryIs)>/g) ?? []).map(h => open(ringOf(h, swap))).filter(h => h.length >= 3);
      const ring = open(ringOf(ext, swap));
      if (ring.length >= 3) geoms.push({ type: 'polygon', coords: ring, ...(holes.length ? { holes } : {}) });
    }
    if (!geoms.length) for (const l of m.match(/<(?:\w+:)?(?:LineString|Curve)\b[\s\S]*?<\/(?:\w+:)?(?:LineString|Curve)>/g) ?? []) { const c = ringOf(l, swap); if (c.length >= 2) geoms.push({ type: 'line', coords: c }); }
    if (!geoms.length) for (const pt of m.match(/<(?:\w+:)?Point\b[\s\S]*?<\/(?:\w+:)?Point>/g) ?? []) { const c = ringOf(pt, swap); if (c.length) geoms.push({ type: 'point', coords: c[0] }); }
    const kind: GeoFeature['kind'] = /budyn|building/i.test(ftype) ? 'building' : /dzialk|parcel/i.test(ftype) ? 'parcel' : /drog|jezdn|road/i.test(ftype) ? 'road' : /przewod|uzbroj|siec/i.test(ftype) ? 'utility' : 'other';
    const h = Number(attrs.wysokosc ?? attrs.height ?? attrs.measuredHeight);
    const lv = Number(attrs.liczbaKondygnacji ?? attrs.liczbaKondygnacjiNadziemnych ?? attrs.storeysAboveGround);
    geoms.forEach((g, j) => features.push({ id: fid + (j ? `-${j}` : ''), kind, geometry: g, attrs, ...(Number.isFinite(h) && h > 0 ? { height_m: h } : {}), ...(Number.isFinite(lv) && lv > 0 ? { levels: lv } : {}) }));
  });
  if (crs === 'unknown' && features.length) {
    const g = features[0].geometry, p = g.type === 'point' ? g.coords : g.coords[0];
    crs = guessGridCrs(p[0], p[1]);
    if (crs !== 'unknown') warnings.push(`Brak srsName – przyjęto ${crs}.`);
  }
  if (!features.length) warnings.push('Nie znaleziono geometrii w pliku GML.');
  return { name, format: 'gml', crs, features, warnings };
}

// ---------- DXF ----------
export function parseDxf(text: string, name = 'rysunek.dxf', opts: { crs?: Crs; swapAxes?: boolean } = {}): ImportedFile {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  const sw = (x: number, y: number): XY => (opts.swapAxes ? [y, x] : [x, y]);
  const features: GeoFeature[] = [], warnings: string[] = [];
  let k = 0, inEntities = false, n = 0;
  const unsupported = new Set<string>();
  while (k < pairs.length) {
    const [c, v] = pairs[k];
    if (c === 2 && v === 'ENTITIES') { inEntities = true; k++; continue; }
    if (c === 0 && v === 'ENDSEC') { inEntities = false; k++; continue; }
    if (!inEntities || c !== 0) { k++; continue; }
    const type = v; k++;
    const grp: [number, string][] = [];
    while (k < pairs.length && pairs[k][0] !== 0) grp.push(pairs[k++]);
    const g = (code: number) => grp.find(p => p[0] === code)?.[1];
    const layer = g(8) ?? '0';
    const add = (geometry: GeoGeometry, extra: Partial<GeoFeature> = {}) => features.push({ id: `dxf-${++n}`, kind: 'other', geometry, attrs: { layer, entity: type }, ...extra });
    if (type === 'LINE') add({ type: 'line', coords: [sw(Number(g(10)), Number(g(20))), sw(Number(g(11)), Number(g(21)))] });
    else if (type === 'LWPOLYLINE') {
      const xs = grp.filter(p => p[0] === 10).map(p => Number(p[1])), ys = grp.filter(p => p[0] === 20).map(p => Number(p[1]));
      const pts = xs.map((x, i) => sw(x, ys[i]));
      const closed = (Number(g(70) ?? 0) & 1) === 1;
      if (pts.length >= 2) add(closed && pts.length >= 3 ? { type: 'polygon', coords: open(pts) } : { type: 'line', coords: pts });
    } else if (type === 'POLYLINE') {
      const closed = (Number(g(70) ?? 0) & 1) === 1, pts: XY[] = [];
      while (k < pairs.length && !(pairs[k][0] === 0 && pairs[k][1] === 'SEQEND')) {
        if (pairs[k][0] === 0 && pairs[k][1] === 'VERTEX') {
          k++; let x = NaN, y = NaN;
          while (k < pairs.length && pairs[k][0] !== 0) { if (pairs[k][0] === 10) x = Number(pairs[k][1]); if (pairs[k][0] === 20) y = Number(pairs[k][1]); k++; }
          if (Number.isFinite(x) && Number.isFinite(y)) pts.push(sw(x, y));
        } else k++;
      }
      k++;
      if (pts.length >= 2) add(closed && pts.length >= 3 ? { type: 'polygon', coords: open(pts) } : { type: 'line', coords: pts });
    } else if (type === 'POINT' || type === 'CIRCLE') add({ type: 'point', coords: sw(Number(g(10)), Number(g(20))) }, type === 'CIRCLE' ? { attrs: { layer, entity: type, radius: g(40) ?? '' } } : {});
    else if (type === 'TEXT' || type === 'MTEXT') add({ type: 'point', coords: sw(Number(g(10)), Number(g(20))) }, { kind: 'annotation', name: (g(1) ?? '').replace(/\\P/g, ' ') });
    else unsupported.add(type);
  }
  if (unsupported.size) warnings.push(`Pominięto obiekty DXF: ${[...unsupported].slice(0, 8).join(', ')}`);
  let crs: Crs | 'unknown' = opts.crs ?? 'unknown';
  if (crs === 'unknown' && features.length) { const f = features[0].geometry; const p = f.type === 'point' ? f.coords : f.coords[0]; crs = guessGridCrs(p[0], p[1]); }
  return { name, format: 'dxf', crs, features, warnings };
}

// ---------- SHP ----------
function readDbf(b: Uint8Array): Record<string, string>[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
  const fields: { name: string; len: number }[] = [];
  for (let o = 32; o < hl - 1 && b[o] !== 0x0d; o += 32) fields.push({ name: new TextDecoder().decode(b.subarray(o, o + 11)).replace(/\0.*$/, ''), len: b[o + 16] });
  const dec = new TextDecoder('utf-8');
  const out: Record<string, string>[] = [];
  for (let r = 0; r < n; r++) {
    let o = hl + r * rl + 1; const rec: Record<string, string> = {};
    for (const f of fields) { rec[f.name] = dec.decode(b.subarray(o, o + f.len)).trim(); o += f.len; }
    out.push(rec);
  }
  return out;
}

export function parseShp(shp: Uint8Array, name = 'plik.shp', opts: { dbf?: Uint8Array; crs?: Crs } = {}): ImportedFile {
  const dv = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
  if (dv.getInt32(0, false) !== 9994) throw new Error('To nie jest plik SHP');
  const len = dv.getInt32(24, false) * 2;
  const attrs = opts.dbf ? readDbf(opts.dbf) : [];
  const features: GeoFeature[] = [], warnings: string[] = [];
  let o = 100, rec = 0;
  while (o + 8 <= Math.min(len, shp.length)) {
    const clen = dv.getInt32(o + 4, false) * 2, t = dv.getInt32(o + 8, true), base = o + 8;
    const a = attrs[rec] ?? {};
    const push = (g: GeoGeometry) => features.push({ id: `shp-${rec + 1}`, kind: /budyn|build/i.test(JSON.stringify(a)) ? 'building' : g.type === 'polygon' ? 'other' : g.type === 'line' ? 'other' : 'annotation', geometry: g, attrs: a });
    if (t === 1 || t === 11 || t === 21) push({ type: 'point', coords: [dv.getFloat64(base + 4, true), dv.getFloat64(base + 12, true)] });
    else if ([3, 5, 13, 15, 23, 25].includes(t)) {
      const np = dv.getInt32(base + 36, true), npts = dv.getInt32(base + 40, true);
      const parts = Array.from({ length: np }, (_, i) => dv.getInt32(base + 44 + i * 4, true));
      const p0 = base + 44 + np * 4;
      const pts: XY[] = Array.from({ length: npts }, (_, i) => [dv.getFloat64(p0 + i * 16, true), dv.getFloat64(p0 + i * 16 + 8, true)]);
      const rings = parts.map((s, i) => pts.slice(s, parts[i + 1] ?? npts));
      if (t % 10 === 3) rings.forEach(r => push({ type: 'line', coords: r }));
      else {
        // outer rings are clockwise in SHP (negative shoelace in y-up); holes counter-clockwise
        let cur: { coords: XY[]; holes: XY[][] } | null = null;
        const flush = () => { if (cur) push({ type: 'polygon', coords: cur.coords, ...(cur.holes.length ? { holes: cur.holes } : {}) }); };
        for (const r of rings) { const ring = open(r); if (polygonArea(ring) <= 0 || !cur) { flush(); cur = { coords: ring, holes: [] }; } else cur.holes.push(ring); }
        flush();
      }
    } else if (t !== 0) warnings.push(`Pominięto typ geometrii SHP ${t}`);
    o += 8 + clen; rec++;
  }
  let crs: Crs | 'unknown' = opts.crs ?? 'unknown';
  if (crs === 'unknown' && features.length) { const f = features[0].geometry; const p = f.type === 'point' ? f.coords : f.coords[0]; crs = guessGridCrs(p[0], p[1]); }
  return { name, format: 'shp', crs, features, warnings: [...new Set(warnings)] };
}
