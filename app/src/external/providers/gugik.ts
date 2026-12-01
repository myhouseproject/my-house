// Geoportal.gov.pl / GUGiK connectors (endpoints verified against geoportal.gov.pl "Usługi przeglądania WMS i WMTS"
// and uldk.gugik.gov.pl/opis.html, 2026-12). Data of the national geodetic and cartographic resource (PZGiK) is
// shared free of charge (Prawo geodezyjne i kartograficzne art. 40a) – snapshots into the project are allowed;
// show "Źródło: Geoportal.gov.pl (GUGiK)" (and the county for EGiB/KIEG data, which the integration services serve).
// CORS: browser display of WMS images never needs CORS (<img>). GetCapabilities/GetFeatureInfo/ULDK/NMT/WFS need
// CORS; when the browser blocks a request we raise CorsBlockedError with the file-import fallback.
import type { ElevationRequest, FeatureInfoRequest, FeaturesRequest, GeocodeQuery, GeocodeResult, ParcelQuery, ParcelRecord, RasterRequest } from '../../contracts/external';
import { transform, type GridCrs, type XY } from '../../contracts/geo';
import { sampleDem } from '../files/grids';
import { readTiff, tiffToDem } from '../files/tiff';
import { parseGml } from '../files/vector';
import { CorsBlockedError, probeImage, withQuery } from '../http';
import { capabilitiesUrl, parseFeatureInfo, parseWmsLayers, wcsGetCoverageUrl, wfsGetFeatureUrl, wmsGetFeatureInfoUrl, wmsGetMapUrl } from '../ogc';
import { wmsPiece } from '../raster';
import type { CachePolicy, ConnectorContext, ConnectorDef, TestResult } from '../types';
import { parseWktPolygons } from '../wkt';

export const GUGIK_ATTRIBUTION = 'Źródło: Geoportal.gov.pl (GUGiK)';
export const GUGIK_LICENCE = 'Dane PZGiK udostępniane nieodpłatnie (art. 40a ustawy Prawo geodezyjne i kartograficzne); przy publikacji podaj źródło.';
const TERMS = 'Dane z państwowego zasobu geodezyjnego są bezpłatne i można je zapisywać w projekcie (Import). Podawaj źródło „Geoportal.gov.pl (GUGiK)”. Usługi mają limity (ULDK: 200 zapytań/min w dzień, 10 000/dobę z jednego IP) – nie pobieraj masowo.';
const CACHE: CachePolicy = { store: 'persistent', maxAge_s: 7 * 24 * 3600, prefetch: false, snapshot: true, note: 'Odpowiedzi przechowywane lokalnie do 7 dni (dane publiczne PZGiK).' };
const CORS_NOTE = 'Obraz mapy wyświetla się zawsze. Jeśli przeglądarka zablokuje zapytania o dane (CORS), użyj importu pliku: GML/SHP z powiatowego zasobu, ASC/XYZ/GeoTIFF NMT pobrany z Geoportalu.';
const FILE_FALLBACK = 'Zamiast tego zaimportuj plik pobrany z Geoportalu (ASC/XYZ/GeoTIFF, GML, SHP).';

const VERSION_FIELD = { key: 'version', label: 'Wersja WMS', kind: 'select' as const, options: [{ value: '1.1.1', label: '1.1.1 (x = E, y = N)' }, { value: '1.3.0', label: '1.3.0 (oś EPSG: N, E)' }] };

async function discoverLayers(ctx: ConnectorContext, url: string): Promise<string[]> {
  const xml = await ctx.http.text({ url: capabilitiesUrl(url, 'WMS'), cache: CACHE, timeout_ms: 30000 });
  return parseWmsLayers(xml).map(l => l.name);
}

async function wmsTest(ctx: ConnectorContext, url: string, layers: string): Promise<TestResult> {
  try {
    const names = await discoverLayers(ctx, url);
    if (!names.length) return { ok: false, message: 'Usługa nie zwróciła listy warstw (GetCapabilities).', cors: 'ok' };
    const wanted = layers.split(',').map(s => s.trim()).filter(Boolean);
    const missing = wanted.filter(w => !names.includes(w));
    return missing.length
      ? { ok: false, message: `Brak warstw: ${missing.join(', ')}. Dostępne: ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}`, cors: 'ok' }
      : { ok: true, message: `Połączono – ${names.length} warstw w usłudze.`, cors: 'ok' };
  } catch (e) {
    if (e instanceof CorsBlockedError) {
      const img = await probeImage(wmsGetMapUrl({ url, layers: layers || '0', crs: 'EPSG:2180', bbox: [499900, 459200, 500100, 459400], width: 64, height: 64 }));
      return img ? { ok: true, message: 'Obraz mapy działa; zapytania o dane blokuje przeglądarka (CORS) – informacje o obiektach niedostępne.', cors: 'blocked' }
        : { ok: false, message: (e as Error).message, cors: 'blocked' };
    }
    return { ok: false, message: (e as Error).message };
  }
}

async function layersOf(ctx: ConnectorContext, url: string): Promise<string> {
  const configured = (ctx.config.layers ?? '').trim();
  if (configured) return configured;
  try { return (await discoverLayers(ctx, url)).join(','); } catch { return '0'; }
}

interface WmsSpec {
  id: string; title: string; description: string; url: string; layers: string; layerChoices?: { id: string; title: string; url: string; layers: string }[];
  infoFormat?: string; queryable?: boolean; transparent?: boolean; extraFields?: ConnectorDef['fields'];
}
/** A GUGiK WMS raster connector (optionally with GetFeatureInfo). */
function gugikWms(s: WmsSpec): ConnectorDef {
  const urlOf = (cfg: Record<string, string>, layer?: string) => (layer ? s.layerChoices?.find(c => c.id === layer)?.url : undefined) ?? cfg.url ?? s.url;
  return {
    id: s.id, title: s.title, provider: 'geoportal', description: s.description,
    provides: s.queryable ? ['raster', 'featureInfo'] : ['raster'], policies: ['live', 'import'],
    fields: [
      { key: 'url', label: 'Adres usługi WMS', kind: 'url', required: true },
      { key: 'layers', label: 'Warstwy (puste = wszystkie z GetCapabilities)', kind: 'text', help: 'Nazwy warstw rozdzielone przecinkami; „Testuj połączenie” pokazuje dostępne.' },
      VERSION_FIELD, ...(s.extraFields ?? []),
    ],
    defaults: { url: s.url, layers: s.layers, version: '1.1.1' },
    attribution: () => GUGIK_ATTRIBUTION, licence: GUGIK_LICENCE, terms: TERMS, termsUrl: 'https://www.geoportal.gov.pl/', cache: CACHE, corsNote: CORS_NOTE,
    ...(s.layerChoices ? { layers: () => s.layerChoices!.map(c => ({ id: c.id, title: c.title })) } : {}),
    test: ctx => wmsTest(ctx, ctx.config.url ?? s.url, ctx.config.layers ?? s.layers),
    async raster(ctx, req: RasterRequest) {
      const choice = req.layer ? s.layerChoices?.find(c => c.id === req.layer) : undefined;
      const url = urlOf(ctx.config, req.layer), layers = choice?.layers ?? await layersOf(ctx, url);
      return [wmsPiece({ url, layers, version: (ctx.config.version as '1.1.1' | '1.3.0') ?? '1.1.1', transparent: s.transparent ?? true, format: s.transparent === false ? 'image/jpeg' : 'image/png' }, req, GUGIK_ATTRIBUTION, false)];
    },
    ...(s.queryable ? {
      async featureInfo(ctx: ConnectorContext, req: FeatureInfoRequest) {
        const url = urlOf(ctx.config), layers = await layersOf(ctx, url);
        const body = await ctx.http.text({ url: wmsGetFeatureInfoUrl({ url, layers, crs: req.crs, at: req.at, version: (ctx.config.version as '1.1.1') ?? '1.1.1', infoFormat: s.infoFormat ?? 'text/html', pixel_m: 0.25 }), cache: CACHE, fallback: FILE_FALLBACK });
        return parseFeatureInfo(body, s.title);
      },
    } : {}),
  };
}

export const gugikOrto = gugikWms({
  id: 'gugik.orto', title: 'Geoportal – ortofotomapa', description: 'Zdjęcia lotnicze (ortofotomapa) GUGiK: standardowa (25 cm) i wysokiej rozdzielczości (do 5–10 cm w miastach), prawdziwa ortofotomapa.',
  url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution', layers: 'Raster', transparent: false,
  layerChoices: [
    { id: 'standard', title: 'Standardowa', url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution', layers: 'Raster' },
    { id: 'high', title: 'Wysoka rozdzielczość', url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/HighResolution', layers: 'Raster' },
    { id: 'true', title: 'Prawdziwa ortofotomapa', url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/TrueOrtho', layers: 'Raster' },
  ],
});
export const gugikTopo = gugikWms({
  id: 'gugik.topo', title: 'Geoportal – mapa topograficzna i BDOT10k', description: 'Rastrowa mapa topograficzna, kompozycja BDOT10k, cieniowanie NMT – podkład orientacyjny.',
  url: 'https://mapy.geoportal.gov.pl/wss/service/img/guest/TOPO/MapServer/WMSServer', layers: '', transparent: false,
  layerChoices: [
    { id: 'topo', title: 'Mapa topograficzna', url: 'https://mapy.geoportal.gov.pl/wss/service/img/guest/TOPO/MapServer/WMSServer', layers: '0' },
    { id: 'bdot10k', title: 'BDOT10k (kompozycja)', url: 'https://mapy.geoportal.gov.pl/wss/service/pub/guest/kompozycja_BDOT10k_WMS/MapServer/WMSServer', layers: '' },
    { id: 'relief', title: 'Cieniowanie terenu (NMT)', url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WMS/ShadedRelief', layers: '' },
  ],
});
export const gugikKieg = gugikWms({
  id: 'gugik.kieg', title: 'Geoportal – działki ewidencyjne (KIEG)', description: 'Krajowa Integracja Ewidencji Gruntów: granice i numery działek, budynki z ewidencji (dane powiatów). Kliknięcie pokazuje identyfikator działki.',
  url: 'https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow', layers: 'dzialki,numery_dzialek,budynki', queryable: true,
});
export const gugikKiut = gugikWms({
  id: 'gugik.kiut', title: 'Geoportal – uzbrojenie terenu (KIUT)', description: 'Krajowa Integracja Uzbrojenia Terenu: sieci wodociągowe, kanalizacyjne, gazowe, elektroenergetyczne, telekomunikacyjne, ciepłownicze (dane powiatów, o ile udostępnione).',
  url: 'https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaUzbrojeniaTerenu', layers: '', queryable: true,
});
export const gugikMpzp = gugikWms({
  id: 'gugik.mpzp', title: 'Geoportal – plany miejscowe (MPZP)', description: 'Krajowa Integracja Miejscowych Planów Zagospodarowania Przestrzennego: przeznaczenie terenu, linie zabudowy; kliknięcie pokazuje ustalenia planu (o ile gmina udostępnia).',
  url: 'https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego', layers: '', queryable: true,
});

// ---------- ULDK ----------
export const ULDK_URL = 'https://uldk.gugik.gov.pl/';
const ULDK_RESULT = 'id,parcel,region,commune,county,voivodeship,teryt,geom_wkt';

export function uldkUrl(base: string, q: ParcelQuery): string {
  if (q.id) return withQuery(base, { request: /^\d{6}_\d\.\d{4}\./.test(q.id) ? 'GetParcelById' : 'GetParcelByIdOrNr', id: q.id, result: ULDK_RESULT, srid: 2180 });
  if (q.at) {
    const p = q.crs && q.crs !== 'EPSG:2180' ? transform(q.crs, 'EPSG:2180', q.at) : q.at;
    return withQuery(base, { request: 'GetParcelByXY', xy: `${p[0].toFixed(2)},${p[1].toFixed(2)},2180`, result: ULDK_RESULT, srid: 2180 });
  }
  throw new Error('Podaj identyfikator działki albo punkt');
}

/** ULDK answer: line 1 = status ('0' or a count; '-1 …' = error), then one line per parcel, fields '|' separated
 *  in the order of `result`. */
export function parseUldk(text: string): ParcelRecord[] {
  const lines = text.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  if (/^-1/.test(lines[0])) { if (/brak/i.test(lines[0])) return []; throw new Error(`ULDK: ${lines[0].replace(/^-1\s*/, '')}`); }
  const fields = ULDK_RESULT.split(',');
  const out: ParcelRecord[] = [];
  for (const line of lines.slice(/^\d+$/.test(lines[0]) ? 1 : 0)) {
    const v = line.split('|');
    if (v.length < fields.length) continue;
    const rec = Object.fromEntries(fields.map((f, i) => [f, (v[i] ?? '').trim()]));
    let geom;
    try { geom = parseWktPolygons(rec.geom_wkt); } catch { continue; }
    const p = geom.polygons[0];
    if (!p) continue;
    out.push({ id: rec.id, crs: 'EPSG:2180', outline: p.outline, ...(p.holes.length ? { holes: p.holes } : {}),
      ...(rec.parcel ? { number: rec.parcel } : {}), ...(rec.region ? { region: rec.region } : {}), ...(rec.commune ? { commune: rec.commune } : {}),
      ...(rec.county ? { county: rec.county } : {}), ...(rec.voivodeship ? { voivodeship: rec.voivodeship } : {}), ...(rec.teryt ? { teryt: rec.teryt } : {}) });
  }
  return out;
}

export const gugikUldk: ConnectorDef = {
  id: 'gugik.uldk', title: 'Geoportal – wyszukiwarka działek (ULDK)', provider: 'geoportal',
  description: 'Usługa Lokalizacji Działek Katastralnych: granica działki po identyfikatorze (WWPPGG_R.OOOO.NR), po nazwie obrębu i numerze działki albo po kliknięciu na mapie.',
  provides: ['parcels'], policies: ['import'],
  fields: [{ key: 'url', label: 'Adres usługi', kind: 'url', required: true }], defaults: { url: ULDK_URL },
  attribution: () => GUGIK_ATTRIBUTION, licence: GUGIK_LICENCE, terms: TERMS, termsUrl: 'https://uldk.gugik.gov.pl/opis.html', cache: CACHE, corsNote: CORS_NOTE,
  async test(ctx) {
    try {
      const t = await ctx.http.text({ url: withQuery(ctx.config.url ?? ULDK_URL, { request: 'GetVoivodeshipById', id: '14', result: 'voivodeship' }), timeout_ms: 20000 });
      return /mazowieckie/i.test(t) || /^0/.test(t.trim()) ? { ok: true, message: 'ULDK odpowiada.', cors: 'ok' } : { ok: false, message: `Nieoczekiwana odpowiedź: ${t.slice(0, 80)}` };
    } catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async parcels(ctx, q) {
    const text = await ctx.http.text({ url: uldkUrl(ctx.config.url ?? ULDK_URL, q), cache: CACHE, timeout_ms: 30000, fallback: 'Granicę działki możesz też wczytać z pliku GML/DXF/SHP lub obrysować na podkładzie.' });
    return parseUldk(text);
  },
};

// ---------- UUG geocoder (addresses, place names) ----------
// Uniwersalna Usługa Geokodowania (services.gugik.gov.pl/uug, CORS-enabled). GetAddress answers JSON:
//   { "type": "address" | "street" | "city", "found objects": n, "returned objects": n,
//     "results": { "1": { "city", "street", "number", "x", "y", "geometry_wkt": "POINT(x y)", "jednostka", … }, … } | null }
// with coordinates in EPSG:2180 (the srid we ask for). The WKT point is preferred (x = E, y = N as in any WKT);
// the separate x/y fields are the fallback. Field layout cross-checked with public client code (rgugik, QGIS
// plugins); anything unexpected degrades to "no result" with a clear message in the editor.
export const UUG_URL = 'https://services.gugik.gov.pl/uug/';
export const uugUrl = (base: string, text: string): string => withQuery(base, { request: 'GetAddress', address: text.trim(), srid: 2180 });

// EPSG:2180 extent of Poland with a margin – a guard against swapped or garbage coordinates
const inPoland2180 = (p: XY) => p[0] > 100000 && p[0] < 900000 && p[1] > 100000 && p[1] < 820000;

export function parseUug(body: unknown, limit = 10): GeocodeResult[] {
  const j = (typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return null; } })() : body) as Record<string, unknown> | null;
  if (!j || typeof j !== 'object') return [];
  const res = j.results;
  if (!res || typeof res !== 'object') return [];
  const type = String(j.type ?? '');
  const kind: GeocodeResult['kind'] = type === 'address' ? 'address' : type === 'street' ? 'street' : type === 'city' ? 'place' : 'other';
  const out: GeocodeResult[] = [];
  for (const r of Object.values(res as Record<string, unknown>)) {
    if (!r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    const str = (k: string) => (typeof e[k] === 'string' || typeof e[k] === 'number' ? String(e[k]).trim() : '');
    let at: XY | null = null;
    const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(str('geometry_wkt'));
    if (m) at = [Number(m[1]), Number(m[2])];
    else if (str('x') && str('y')) at = [Number(str('x')), Number(str('y'))];
    else if (/(MULTI)?LINESTRING/i.test(str('geometry_wkt'))) {
      // a street: take the middle vertex of its line
      const pts = [...str('geometry_wkt').matchAll(/(-?[\d.]+)\s+(-?[\d.]+)/g)].map(q => [Number(q[1]), Number(q[2])] as XY);
      if (pts.length) at = pts[Math.floor(pts.length / 2)];
    }
    if (!at || !at.every(Number.isFinite) || !inPoland2180(at)) continue;
    const street = [str('street'), str('number')].filter(Boolean).join(' ');
    const label = [street, str('code'), str('city')].filter(Boolean).join(', ') || str('name') || type;
    out.push({ label, kind, crs: 'EPSG:2180', at, precise: kind === 'address' && !!str('number') });
    if (out.length >= limit) break;
  }
  return out;
}

export const gugikUug: ConnectorDef = {
  id: 'gugik.uug', title: 'Geoportal – wyszukiwarka adresów (UUG)', provider: 'geoportal',
  description: 'Uniwersalna Usługa Geokodowania GUGiK: adres (miejscowość, ulica, numer) lub nazwa miejscowości → punkt na mapie. Wyszukiwarka działek używa jej, gdy wpiszesz adres zamiast numeru działki.',
  provides: ['geocode'], policies: ['import'],
  fields: [{ key: 'url', label: 'Adres usługi', kind: 'url', required: true }], defaults: { url: UUG_URL },
  attribution: () => GUGIK_ATTRIBUTION, licence: GUGIK_LICENCE, terms: TERMS, termsUrl: 'https://services.gugik.gov.pl/uug/opis.html', cache: CACHE, corsNote: CORS_NOTE,
  async test(ctx) {
    try {
      const r = parseUug(await ctx.http.text({ url: uugUrl(ctx.config.url ?? UUG_URL, 'Warszawa'), timeout_ms: 20000 }));
      return r.length ? { ok: true, message: 'Wyszukiwarka adresów odpowiada.', cors: 'ok' } : { ok: false, message: 'Usługa nie zwróciła punktu dla zapytania testowego.' };
    } catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async geocode(ctx, q: GeocodeQuery) {
    const text = await ctx.http.text({ url: uugUrl(ctx.config.url ?? UUG_URL, q.text), cache: CACHE, timeout_ms: 20000, fallback: 'Wpisz identyfikator działki albo obręb i numer, albo wskaż działkę na mapie.' });
    const rs = parseUug(text, q.limit ?? 10);
    return q.crs && q.crs !== 'EPSG:2180' ? rs.map(r => ({ ...r, crs: q.crs!, at: transform('EPSG:2180', q.crs!, r.at) })) : rs;
  },
};

// ---------- NMT / NMPT elevation ----------
export const NMT_POINTS_URL = 'https://services.gugik.gov.pl/nmt/';
export const NMT_WCS_URL = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WCS/DigitalTerrainModelFormatTIFF';

/** GetHByPointList: list of "N E" pairs (Polish geodetic order X = northing first) in EPSG:2180, ≤ 500 per request. */
export function nmtPointListUrls(base: string, pts: XY[], order: 'NE' | 'EN' = 'NE', chunk = 400): string[] {
  const urls: string[] = [];
  for (let i = 0; i < pts.length; i += chunk) {
    const list = pts.slice(i, i + chunk).map(p => (order === 'NE' ? `${p[1].toFixed(2)} ${p[0].toFixed(2)}` : `${p[0].toFixed(2)} ${p[1].toFixed(2)}`)).join(',');
    urls.push(withQuery(base, { request: 'GetHByPointList', list }));
  }
  return urls;
}
/** "N E H,N E H,…" → heights (0.0 or non-numeric = no data). */
export function parseNmtPointList(text: string, expected: number): (number | null)[] {
  if (/error|warning|b[łl][ąa]d/i.test(text)) throw new Error(`Usługa NMT: ${text.trim().slice(0, 120)}`);
  const triples = text.trim().split(',').map(s => s.trim().split(/\s+/).map(Number));
  const out = triples.map(t => (t.length >= 3 && Number.isFinite(t[2]) && t[2] !== 0 ? t[2] : null));
  while (out.length < expected) out.push(null);
  return out.slice(0, expected);
}

export const gugikNmt: ConnectorDef = {
  id: 'gugik.nmt', title: 'Geoportal – wysokości terenu (NMT, LIDAR)', provider: 'geoportal',
  description: 'Numeryczny Model Terenu z lotniczego skaningu laserowego (siatka 1 m, PL-EVRF2007-NH): wysokości punktów (usługa GetHByPointList) lub wycinek GeoTIFF (WCS).',
  provides: ['elevation'], policies: ['import'],
  fields: [
    { key: 'mode', label: 'Sposób pobierania', kind: 'select', options: [{ value: 'points', label: 'Punkty (usługa wysokości)' }, { value: 'wcs', label: 'Wycinek GeoTIFF (WCS)' }] },
    { key: 'url', label: 'Adres usługi wysokości', kind: 'url' },
    { key: 'order', label: 'Kolejność współrzędnych w usłudze', kind: 'select', options: [{ value: 'NE', label: 'N E (X geodezyjne, Y)' }, { value: 'EN', label: 'E N' }] },
    { key: 'wcsUrl', label: 'Adres WCS', kind: 'url' },
    { key: 'coverage', label: 'Pokrycie WCS (puste = pierwsze)', kind: 'text' },
  ],
  defaults: { mode: 'points', url: NMT_POINTS_URL, order: 'NE', wcsUrl: NMT_WCS_URL, coverage: '' },
  attribution: () => GUGIK_ATTRIBUTION + ' – NMT', licence: GUGIK_LICENCE, terms: TERMS, cache: CACHE, corsNote: CORS_NOTE,
  async test(ctx) {
    try {
      const [u] = nmtPointListUrls(ctx.config.url ?? NMT_POINTS_URL, [[500000, 459309]], (ctx.config.order as 'NE') ?? 'NE');
      const h = parseNmtPointList(await ctx.http.text({ url: u, timeout_ms: 20000 }), 1)[0];
      return h !== null ? { ok: true, message: `Usługa wysokości odpowiada (punkt testowy: ${h.toFixed(2)} m).`, cors: 'ok' } : { ok: false, message: 'Usługa nie zwróciła wysokości punktu testowego – sprawdź kolejność współrzędnych.' };
    } catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async elevation(ctx, req: ElevationRequest) {
    const pts = req.crs === 'EPSG:2180' ? req.points : req.points.map(p => transform(req.crs, 'EPSG:2180', p));
    if ((ctx.config.mode ?? 'points') === 'wcs') {
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = 2;
      const bbox: [number, number, number, number] = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
      let coverage = ctx.config.coverage ?? '';
      if (!coverage) {
        const caps = await ctx.http.text({ url: capabilitiesUrl(ctx.config.wcsUrl ?? NMT_WCS_URL, 'WCS'), cache: CACHE });
        coverage = /<(?:\w+:)?name>([^<]+)<\/(?:\w+:)?name>/i.exec(caps.split(/CoverageOfferingBrief/i)[1] ?? '')?.[1] ?? 'DTM_PL-EVRF2007-NH';
      }
      const tif = await ctx.http.bytes({ url: wcsGetCoverageUrl({ url: ctx.config.wcsUrl ?? NMT_WCS_URL, coverage, crs: 'EPSG:2180', bbox, res_m: Math.max(1, (bbox[2] - bbox[0]) / 400) }), cache: CACHE, timeout_ms: 90000, fallback: FILE_FALLBACK });
      const dem = tiffToDem(await readTiff(tif));
      return { heights: pts.map(p => sampleDem(dem, p[0], p[1])), datum: 'PL-EVRF2007-NH' };
    }
    const urls = nmtPointListUrls(ctx.config.url ?? NMT_POINTS_URL, pts, (ctx.config.order as 'NE') ?? 'NE');
    const heights: (number | null)[] = [];
    for (let i = 0; i < urls.length; i++) {
      const n = Math.min(400, pts.length - i * 400);
      heights.push(...parseNmtPointList(await ctx.http.text({ url: urls[i], cache: CACHE, timeout_ms: 45000, fallback: FILE_FALLBACK }), n));
    }
    return { heights, datum: 'PL-EVRF2007-NH' };
  },
};

// ---------- EGiB buildings (WFS) ----------
export const EGIB_WFS_URL = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/EGIB/WFS/UslugaZbiorcza';
export const gugikBuildings: ConnectorDef = {
  id: 'gugik.buildings', title: 'Geoportal – budynki z ewidencji (EGiB WFS)', provider: 'geoportal',
  description: 'Obrysy budynków z ewidencji gruntów i budynków (usługa zbiorcza WFS). Wysokość: z atrybutów lub szacowana z liczby kondygnacji.',
  provides: ['features'], policies: ['import'],
  fields: [{ key: 'url', label: 'Adres WFS', kind: 'url' }, { key: 'typeNames', label: 'Typ obiektów', kind: 'text' }],
  defaults: { url: EGIB_WFS_URL, typeNames: 'ms:budynki' },
  attribution: () => GUGIK_ATTRIBUTION + ' – EGiB', licence: GUGIK_LICENCE, terms: TERMS, cache: CACHE, corsNote: CORS_NOTE,
  async test(ctx) {
    try { const x = await ctx.http.text({ url: capabilitiesUrl(ctx.config.url ?? EGIB_WFS_URL, 'WFS'), timeout_ms: 30000 }); return /FeatureType/i.test(x) ? { ok: true, message: 'WFS odpowiada.', cors: 'ok' } : { ok: false, message: 'Brak listy typów obiektów.' }; }
    catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async features(ctx, req: FeaturesRequest) {
    const crs: GridCrs = 'EPSG:2180';
    const [a, b, c, d] = req.bbox;
    const corners = ([[a, b], [c, d], [a, d], [c, b]] as XY[]).map(p => transform(req.crs, crs, p));
    const box: [number, number, number, number] = [Math.min(...corners.map(p => p[0])), Math.min(...corners.map(p => p[1])), Math.max(...corners.map(p => p[0])), Math.max(...corners.map(p => p[1]))];
    const xml = await ctx.http.text({ url: wfsGetFeatureUrl({ url: ctx.config.url ?? EGIB_WFS_URL, typeNames: ctx.config.typeNames ?? 'ms:budynki', crs, bbox: box }), cache: CACHE, timeout_ms: 90000, fallback: FILE_FALLBACK });
    const parsed = parseGml(xml, 'egib.gml', { crs, swapAxes: true });
    return parsed.features.map(f => ({ ...f, kind: 'building' as const, geometry: reproject(f.geometry, crs, req.crs) }));
  },
};

export function reproject<G extends { type: string; coords: unknown; holes?: XY[][] }>(g: G, from: GridCrs, to: GridCrs): G {
  if (from === to) return g;
  const t = (p: XY) => transform(from, to, p);
  if (g.type === 'point') return { ...g, coords: t(g.coords as XY) };
  return { ...g, coords: (g.coords as XY[]).map(t), ...(g.holes ? { holes: g.holes.map(r => r.map(t)) } : {}) };
}

export const GUGIK_CONNECTORS = [gugikOrto, gugikTopo, gugikKieg, gugikUldk, gugikUug, gugikNmt, gugikBuildings, gugikKiut, gugikMpzp];
