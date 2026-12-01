// KML / KMZ (Google Earth) – import (Placemark Polygon/LineString/Point/MultiGeometry, GroundOverlay) and export
// (polygons with extrusion, lines, points, LookAt). KML coordinates are lon,lat[,alt] in WGS84.
import type { GeoFeature, GeoGeometry, ImportedFile, KmlExport } from '../../contracts/external';
import type { XY } from '../../contracts/geo';
import { decodeXml } from '../ogc';
import { isZip, readZip, writeZip } from './zip';

const tag = (name: string) => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${name}>`, 'g');
const first = (xml: string, name: string) => { const m = tag(name).exec(xml); return m ? m[1] : undefined; };
const all = (xml: string, name: string) => [...xml.matchAll(tag(name))].map(m => m[1]);
const text = (s: string | undefined) => (s === undefined ? undefined : decodeXml(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim());

function coords(s: string | undefined): { xy: XY[]; alt: number[] } {
  const xy: XY[] = [], alt: number[] = [];
  for (const tok of (s ?? '').trim().split(/\s+/)) {
    if (!tok) continue;
    const [lon, lat, h] = tok.split(',').map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat)) { xy.push([lon, lat]); alt.push(Number.isFinite(h) ? h : 0); }
  }
  return { xy, alt };
}
const open = (r: XY[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

function geometries(xml: string): { g: GeoGeometry; alt?: number }[] {
  const out: { g: GeoGeometry; alt?: number }[] = [];
  for (const poly of all(xml, 'Polygon')) {
    const outer = coords(first(first(poly, 'outerBoundaryIs') ?? '', 'coordinates'));
    const holes = all(poly, 'innerBoundaryIs').map(h => open(coords(first(h, 'coordinates')).xy)).filter(h => h.length >= 3);
    const ring = open(outer.xy);
    if (ring.length >= 3) out.push({ g: { type: 'polygon', coords: ring, ...(holes.length ? { holes } : {}) }, alt: Math.max(0, ...outer.alt) });
  }
  for (const ls of all(xml, 'LineString')) { const c = coords(first(ls, 'coordinates')); if (c.xy.length >= 2) out.push({ g: { type: 'line', coords: c.xy } }); }
  for (const pt of all(xml, 'Point')) { const c = coords(first(pt, 'coordinates')); if (c.xy.length) out.push({ g: { type: 'point', coords: c.xy[0] }, alt: c.alt[0] }); }
  return out;
}

export function parseKml(xml: string, name = 'plik.kml'): ImportedFile {
  const features: GeoFeature[] = [], warnings: string[] = [];
  let n = 0;
  for (const pm of all(xml, 'Placemark')) {
    const nm = text(first(pm, 'name'));
    const desc = text(first(pm, 'description'));
    const data: Record<string, string> = {};
    for (const m of pm.matchAll(/<(?:\w+:)?(?:Data|SimpleData)\b[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?(?:Data|SimpleData)>/g)) data[m[1]] = text(first(m[2], 'value') ?? m[2]) ?? '';
    for (const { g, alt } of geometries(pm)) {
      n++;
      features.push({ id: `kml-${n}`, kind: g.type === 'point' ? 'annotation' : g.type === 'line' ? 'other' : /dzia[łl]k|parcel/i.test(nm ?? '') ? 'parcel' : 'other', geometry: g, ...(nm ? { name: nm } : {}), ...(alt ? { elevation_m: alt } : {}), attrs: { ...data, ...(desc ? { description: desc } : {}) } });
    }
  }
  let image: ImportedFile['image'];
  const go = first(xml, 'GroundOverlay');
  if (go) {
    const box = first(go, 'LatLonBox');
    if (box) {
      const v = (k: string) => Number(text(first(box, k)));
      const [N, S, Ea, W] = [v('north'), v('south'), v('east'), v('west')];
      if ([N, S, Ea, W].every(Number.isFinite)) image = { mime: 'image/*', bytes: new Uint8Array(), corners: [[W, N], [Ea, N], [W, S]] };
      if (first(box, 'rotation')) warnings.push('GroundOverlay z obrotem – obrót pominięto.');
      const href = text(first(first(go, 'Icon') ?? '', 'href'));
      if (href) warnings.push(`Nakładka obrazu: ${href}`);
    }
  }
  if (!features.length && !image) warnings.push('Plik KML nie zawiera obiektów (Placemark).');
  return { name, format: 'kml', crs: 'EPSG:4326', features, ...(image ? { image } : {}), warnings };
}

export async function parseKmz(bytes: Uint8Array, name = 'plik.kmz'): Promise<ImportedFile> {
  if (!isZip(bytes)) throw new Error('KMZ nie jest archiwum ZIP');
  const entries = await readZip(bytes);
  const doc = entries.find(e => /(^|\/)doc\.kml$/i.test(e.name)) ?? entries.find(e => /\.kml$/i.test(e.name));
  if (!doc) throw new Error('W archiwum KMZ nie ma pliku .kml');
  const xml = new TextDecoder().decode(doc.bytes);
  const r = parseKml(xml, name);
  if (r.image) {
    const href = text(first(first(first(xml, 'GroundOverlay') ?? '', 'Icon') ?? '', 'href'));
    const img = href ? entries.find(e => e.name === href || e.name.endsWith('/' + href)) : undefined;
    if (img) r.image = { ...r.image, mime: /\.png$/i.test(img.name) ? 'image/png' : 'image/jpeg', bytes: img.bytes };
  }
  return { ...r, format: 'kmz' };
}

// ---------- export ----------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const c3 = (xy: XY[], h: number) => xy.map(([x, y]) => `${x.toFixed(8)},${y.toFixed(8)},${h.toFixed(3)}`).join(' ');
const closed = (r: XY[]) => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);
/** KML colour aabbggrr from #rrggbb + alpha. */
export function kmlColor(hex = '#3b82f6', alpha = 0.6): string {
  const h = hex.replace('#', '').padEnd(6, '0');
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `${a}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
}

export function writeKml(doc: KmlExport): string {
  const pms = doc.placemarks.map((p, i) => {
    const style = `<Style><LineStyle><color>${kmlColor(p.color, 1)}</color><width>2</width></LineStyle><PolyStyle><color>${kmlColor(p.color, 0.55)}</color></PolyStyle></Style>`;
    const alt = p.altitude_m ?? 0, ext = p.extrude_m ?? 0, mode = p.altitude_m !== undefined ? 'absolute' : 'clampToGround';
    let g = '';
    if (p.geometry.type === 'polygon') {
      const h = alt + ext;
      const holes = (p.geometry.holes ?? []).map(r => `<innerBoundaryIs><LinearRing><coordinates>${c3(closed(r), h)}</coordinates></LinearRing></innerBoundaryIs>`).join('');
      g = `<Polygon>${ext > 0 ? '<extrude>1</extrude>' : ''}<altitudeMode>${ext > 0 && p.altitude_m === undefined ? 'relativeToGround' : mode}</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${c3(closed(p.geometry.coords), ext > 0 && p.altitude_m === undefined ? ext : h)}</coordinates></LinearRing></outerBoundaryIs>${holes}</Polygon>`;
    } else if (p.geometry.type === 'line') g = `<LineString><altitudeMode>${mode}</altitudeMode><coordinates>${c3(p.geometry.coords, alt)}</coordinates></LineString>`;
    else g = `<Point><altitudeMode>${mode}</altitudeMode><coordinates>${c3([p.geometry.coords], alt)}</coordinates></Point>`;
    return `<Placemark id="p${i + 1}"><name>${esc(p.name)}</name>${p.description ? `<description>${esc(p.description)}</description>` : ''}${style}${g}</Placemark>`;
  }).join('\n');
  const look = doc.lookAt ? `<LookAt><longitude>${doc.lookAt.lon.toFixed(8)}</longitude><latitude>${doc.lookAt.lat.toFixed(8)}</latitude><altitude>0</altitude><heading>${doc.lookAt.heading_deg ?? 0}</heading><tilt>${doc.lookAt.tilt_deg ?? 45}</tilt><range>${doc.lookAt.range_m}</range><altitudeMode>relativeToGround</altitudeMode></LookAt>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(doc.name)}</name>${look}\n${pms}\n</Document></kml>\n`;
}

export function writeKmz(doc: KmlExport): Uint8Array {
  return writeZip([{ name: 'doc.kml', bytes: new TextEncoder().encode(writeKml(doc)) }]);
}
