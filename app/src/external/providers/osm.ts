// OpenStreetMap connectors. Data © OpenStreetMap contributors, ODbL 1.0 (opendatacommons.org/licenses/odbl):
// attribution "© OpenStreetMap contributors" wherever shown; imported snapshots stay ODbL (share-alike for a
// derived database). Tile usage policy (operations.osmfoundation.org/policies/tiles): light interactive use only,
// no bulk download / prefetch / offline packs, honour HTTP caching headers, identify the app (browsers send a
// Referer). Overpass API: fair use (≈ 10 000 queries/day, small boxes), CORS enabled.
import type { FeaturesRequest, GeoFeature, RasterRequest } from '../../contracts/external';
import { fromLonLat, toLonLat, type GridCrs, type XY } from '../../contracts/geo';
import { CorsBlockedError } from '../http';
import { xyzPieces } from '../raster';
import type { CachePolicy, ConnectorDef } from '../types';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
const TILE_CACHE: CachePolicy = { store: 'none', maxAge_s: 0, prefetch: false, snapshot: false, note: 'Kafelki pobiera przeglądarka zgodnie z nagłówkami cache serwera; bez pobierania z wyprzedzeniem (zasady OSMF).' };
const DATA_CACHE: CachePolicy = { store: 'memory', maxAge_s: 3600, prefetch: false, snapshot: true, note: 'Wyniki Overpass w pamięci karty do 1 h; import do projektu dozwolony (ODbL – podaj źródło).' };

export const osmTiles: ConnectorDef = {
  id: 'osm.tiles', title: 'OpenStreetMap – mapa', provider: 'osm',
  description: 'Standardowa mapa OpenStreetMap jako podkład orientacyjny (ulice, nazwy).',
  provides: ['raster'], policies: ['live'],
  fields: [{ key: 'template', label: 'Szablon adresu kafelków', kind: 'url', help: '{z}/{x}/{y}; domyślnie serwer OSMF – przy intensywnym użyciu wybierz komercyjnego dostawcę.' }],
  defaults: { template: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' },
  attribution: () => OSM_ATTRIBUTION, licence: 'ODbL 1.0 (dane), CC BY-SA 2.0 (kartografia)',
  terms: 'Dozwolone lekkie, interaktywne użycie. Zakaz masowego pobierania i trybu offline. Na mapie zawsze „© OpenStreetMap contributors”.',
  termsUrl: 'https://operations.osmfoundation.org/policies/tiles/', cache: TILE_CACHE,
  async test() { return { ok: true, message: 'Kafelki wyświetlane bezpośrednio przez przeglądarkę.', cors: 'unknown' }; },
  async raster(ctx, req: RasterRequest) {
    const t = ctx.config.template ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    return xyzPieces((z, x, y) => t.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), req, OSM_ATTRIBUTION, true, 19, 48);
  },
};

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

/** Overpass QL for buildings, roads, trees, water, fences, power lines in a lon/lat box (s, w, n, e). */
export function overpassQuery(box: { s: number; w: number; n: number; e: number }, kinds: GeoFeature['kind'][] = ['building', 'road', 'tree', 'water', 'fence', 'utility']): string {
  const b = `(${box.s.toFixed(6)},${box.w.toFixed(6)},${box.n.toFixed(6)},${box.e.toFixed(6)})`;
  const parts: string[] = [];
  if (kinds.includes('building')) parts.push(`way["building"]${b};relation["building"]${b};`);
  if (kinds.includes('road')) parts.push(`way["highway"]${b};`);
  if (kinds.includes('tree')) parts.push(`node["natural"="tree"]${b};way["natural"="tree_row"]${b};`);
  if (kinds.includes('water')) parts.push(`way["natural"="water"]${b};way["waterway"]${b};`);
  if (kinds.includes('fence')) parts.push(`way["barrier"~"fence|wall|hedge"]${b};`);
  if (kinds.includes('utility')) parts.push(`way["power"="line"]${b};way["power"="minor_line"]${b};node["power"~"pole|tower"]${b};way["man_made"="pipeline"]${b};`);
  return `[out:json][timeout:25];(${parts.join('')});out tags geom 2000;`;
}

interface OsmEl { type: 'node' | 'way' | 'relation'; id: number; lat?: number; lon?: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[]; members?: { role: string; geometry?: { lat: number; lon: number }[] }[] }

/** Overpass JSON → features in `crs` (heights from height / building:levels, 3 m per level, +1.5 m roof when only levels are known). */
export function parseOverpass(json: { elements?: OsmEl[] }, crs: GridCrs): GeoFeature[] {
  const out: GeoFeature[] = [];
  const P = (g: { lat: number; lon: number }): XY => fromLonLat(crs, [g.lon, g.lat]);
  for (const el of json.elements ?? []) {
    const t = el.tags ?? {};
    const kind: GeoFeature['kind'] = t.building || t['building:part'] ? 'building' : t.highway ? 'road' : t.natural === 'tree' || t.natural === 'tree_row' ? 'tree'
      : t.natural === 'water' || t.waterway ? 'water' : t.barrier ? 'fence' : t.power || t.man_made === 'pipeline' ? 'utility' : 'other';
    const h = parseFloat(t.height ?? t['building:height'] ?? t.est_height ?? ''), lv = parseFloat(t['building:levels'] ?? '');
    const height_m = Number.isFinite(h) ? h : Number.isFinite(lv) ? lv * 3 + (t['roof:shape'] && t['roof:shape'] !== 'flat' ? 1.5 : 0) : undefined;
    const base = { id: `osm-${el.type[0]}${el.id}`, kind, attrs: Object.fromEntries(Object.entries(t).slice(0, 30)), ...(t.name ? { name: t.name } : {}), ...(height_m !== undefined ? { height_m } : {}), ...(Number.isFinite(lv) ? { levels: lv } : {}) };
    if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) out.push({ ...base, geometry: { type: 'point', coords: P({ lat: el.lat, lon: el.lon }) } });
    else if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
      const pts = el.geometry.map(P);
      const closed = pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
      const area = closed && (kind === 'building' || kind === 'water' || t.area === 'yes' || t.landuse);
      out.push({ ...base, geometry: area ? { type: 'polygon', coords: pts.slice(0, -1) } : { type: 'line', coords: pts } });
    } else if (el.type === 'relation' && el.members) {
      const outer = el.members.find(m => m.role === 'outer' && m.geometry && m.geometry.length >= 4);
      if (outer) out.push({ ...base, geometry: { type: 'polygon', coords: outer.geometry!.map(P).slice(0, -1), holes: el.members.filter(m => m.role === 'inner' && m.geometry && m.geometry.length >= 4).map(m => m.geometry!.map(P).slice(0, -1)) } });
    }
  }
  return out;
}

export const osmOverpass: ConnectorDef = {
  id: 'osm.overpass', title: 'OpenStreetMap – budynki, drogi, drzewa (Overpass)', provider: 'osm',
  description: 'Obiekty OSM w otoczeniu działki: obrysy i wysokości budynków, drogi, pojedyncze drzewa, wody, ogrodzenia, linie energetyczne.',
  provides: ['features'], policies: ['import'],
  fields: [{ key: 'url', label: 'Adres Overpass API', kind: 'url' }], defaults: { url: OVERPASS_URL },
  attribution: () => OSM_ATTRIBUTION, licence: 'ODbL 1.0',
  terms: 'Dane OSM na licencji ODbL: podawaj „© OpenStreetMap contributors”; baza pochodna udostępniana dalej na tej samej licencji. Overpass: małe obszary, umiarkowana liczba zapytań.',
  termsUrl: 'https://www.openstreetmap.org/copyright', cache: DATA_CACHE,
  async test(ctx) {
    try { const j = await ctx.http.json<{ elements?: unknown[] }>({ url: ctx.config.url ?? OVERPASS_URL, method: 'POST', body: 'data=' + encodeURIComponent('[out:json];node(1);out ids;'), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout_ms: 20000 }); return Array.isArray(j.elements) ? { ok: true, message: 'Overpass odpowiada.', cors: 'ok' } : { ok: false, message: 'Nieoczekiwana odpowiedź' }; }
    catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async features(ctx, req: FeaturesRequest) {
    const [a, b, c, d] = req.bbox;
    const ll = ([[a, b], [c, b], [c, d], [a, d]] as XY[]).map(p => toLonLat(req.crs, p));
    const box = { s: Math.min(...ll.map(p => p[1])), w: Math.min(...ll.map(p => p[0])), n: Math.max(...ll.map(p => p[1])), e: Math.max(...ll.map(p => p[0])) };
    if ((box.n - box.s) * (box.e - box.w) > 0.0025) throw new Error('Obszar zbyt duży dla Overpass – zmniejsz zasięg (≈ 2 km × 2 km).');
    const json = await ctx.http.json<{ elements?: OsmEl[] }>({ url: ctx.config.url ?? OVERPASS_URL, method: 'POST', body: 'data=' + encodeURIComponent(overpassQuery(box, req.kinds)), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, cache: DATA_CACHE, timeout_ms: 60000 });
    return parseOverpass(json, req.crs);
  },
};

export const OSM_CONNECTORS = [osmTiles, osmOverpass];
