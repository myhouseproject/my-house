// GeoJSON import (RFC 7946 is WGS84 lon/lat; legacy "crs" members naming EPSG:2180/2176–2179 are honoured, and
// projected coordinates without a crs member are detected by magnitude) and export.
import type { GeoFeature, GeoGeometry, ImportedFile } from '../../contracts/external';
import { isCrs, type Crs, type XY } from '../../contracts/geo';

type Pos = number[];
interface GJGeom { type: string; coordinates?: unknown; geometries?: GJGeom[] }
interface GJFeature { type: 'Feature'; id?: string | number; geometry: GJGeom | null; properties?: Record<string, unknown> | null }

const xy = (p: Pos): XY => [Number(p[0]), Number(p[1])];
const ring = (r: Pos[]): XY[] => { const o = r.map(xy); return o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1] ? o.slice(0, -1) : o; };

function geoms(g: GJGeom | null): GeoGeometry[] {
  if (!g) return [];
  const c = g.coordinates as never;
  switch (g.type) {
    case 'Point': return [{ type: 'point', coords: xy(c) }];
    case 'MultiPoint': return (c as Pos[]).map(p => ({ type: 'point' as const, coords: xy(p) }));
    case 'LineString': return [{ type: 'line', coords: (c as Pos[]).map(xy) }];
    case 'MultiLineString': return (c as Pos[][]).map(l => ({ type: 'line' as const, coords: l.map(xy) }));
    case 'Polygon': { const [o, ...h] = c as Pos[][]; return [{ type: 'polygon', coords: ring(o), ...(h.length ? { holes: h.map(ring) } : {}) }]; }
    case 'MultiPolygon': return (c as Pos[][][]).map(([o, ...h]) => ({ type: 'polygon' as const, coords: ring(o), ...(h.length ? { holes: h.map(ring) } : {}) }));
    case 'GeometryCollection': return (g.geometries ?? []).flatMap(geoms);
    default: return [];
  }
}

const kindOf = (p: Record<string, unknown>): GeoFeature['kind'] =>
  p.building ? 'building' : p.highway ? 'road' : p.natural === 'tree' ? 'tree' : p.waterway || p.natural === 'water' ? 'water' : p.barrier ? 'fence' : p.landuse ? 'landuse'
    : /dzialk|parcel/i.test(String(p.kind ?? p.type ?? p.rodzaj ?? '')) || p.ID_DZIALKI || p.id_dzialki ? 'parcel' : /budyn/i.test(String(p.kind ?? p.rodzaj ?? '')) ? 'building' : 'other';

export function parseGeoJson(textOrObj: string | unknown, name = 'plik.geojson'): ImportedFile {
  const doc = (typeof textOrObj === 'string' ? JSON.parse(textOrObj) : textOrObj) as { type: string; features?: GJFeature[]; crs?: { properties?: { name?: string } } } & GJGeom;
  const feats: GJFeature[] = doc.type === 'FeatureCollection' ? doc.features ?? [] : doc.type === 'Feature' ? [doc as unknown as GJFeature] : [{ type: 'Feature', geometry: doc, properties: {} }];
  const warnings: string[] = [];
  let crs: Crs | 'unknown' = 'EPSG:4326';
  const named = doc.crs?.properties?.name;
  if (named) {
    const m = /EPSG:{1,2}(\d+)/i.exec(named), c = m ? `EPSG:${m[1]}` : named;
    if (c === 'EPSG:4326' || /CRS84/i.test(named)) crs = 'EPSG:4326';
    else if (isCrs(c)) crs = c; else { crs = 'unknown'; warnings.push(`Nieobsługiwany układ ${named}`); }
  }
  const features: GeoFeature[] = [];
  feats.forEach((f, i) => {
    const props = f.properties ?? {};
    const attrs = Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => [k, String(v)]));
    const h = Number(props.height ?? props.wysokosc), lv = Number(props['building:levels'] ?? props.kondygnacje);
    geoms(f.geometry).forEach((g, j) => features.push({
      id: String(f.id ?? props.id ?? `f${i + 1}`) + (j ? `-${j}` : ''), kind: kindOf(props), geometry: g, attrs,
      ...(typeof props.name === 'string' ? { name: props.name } : {}), ...(Number.isFinite(h) && h > 0 ? { height_m: h } : {}), ...(Number.isFinite(lv) && lv > 0 ? { levels: lv } : {}),
    }));
  });
  if (!named && features.length) {
    const p = features[0].geometry.type === 'point' ? features[0].geometry.coords : features[0].geometry.coords[0];
    if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) {
      crs = p[0] > 5e6 ? (`EPSG:${2171 + Math.floor(p[0] / 1e6)}` as Crs) : 'EPSG:2180';
      warnings.push(`Brak deklaracji układu – przyjęto ${crs} na podstawie wartości współrzędnych.`);
    }
  }
  return { name, format: 'geojson', crs, features, warnings };
}

export function toGeoJson(features: GeoFeature[]): string {
  const g = (x: GeoGeometry) => x.type === 'point' ? { type: 'Point', coordinates: x.coords }
    : x.type === 'line' ? { type: 'LineString', coordinates: x.coords }
      : { type: 'Polygon', coordinates: [[...x.coords, x.coords[0]], ...(x.holes ?? []).map(h => [...h, h[0]])] };
  return JSON.stringify({ type: 'FeatureCollection', features: features.map(f => ({ type: 'Feature', id: f.id, geometry: g(f.geometry), properties: { kind: f.kind, ...(f.name ? { name: f.name } : {}), ...(f.height_m ? { height: f.height_m } : {}), ...f.attrs } })) });
}
