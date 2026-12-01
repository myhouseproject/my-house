// Google connectors – Map Tiles API (2D roadmap/satellite tiles, Photorealistic 3D Tiles) and Google Earth (KML/KMZ
// via the file connector). Terms (developers.google.com/maps/documentation/tile/policies, read 2026-12):
//   • the user's own API key (Map Tiles API enabled, billing on the user's Google Cloud project); kept only in this
//     browser's local settings, never in the project or the repository;
//   • display only: no pre-fetching, indexing, storing or caching outside the service except as the Cache-Control
//     headers allow; no extraction of geodata, no image analysis, no offline use → Live policy only, no Import,
//     no snapshots of Google imagery into the project, no derived measurements;
//   • attribution: the Google Maps logo (or the text "Google Maps" where space is limited) plus the data
//     attributions – for 2D from the viewport-information endpoint, for 3D aggregated from the visible tiles'
//     copyright fields, sorted, on one line; the logo must not cover the attributions.
import type { RasterRequest, Tiles3dHandle, Tiles3dMount } from '../../contracts/external';
import { toLonLat } from '../../contracts/geo';
import { CorsBlockedError, withQuery } from '../http';
import { xyzPieces } from '../raster';
import type { CachePolicy, ConnectorContext, ConnectorDef } from '../types';

const NO_STORE: CachePolicy = { store: 'none', maxAge_s: 0, prefetch: false, snapshot: false, note: 'Treści Google nie są zapisywane ani pobierane z wyprzedzeniem (warunki Map Tiles API); tylko podgląd na żywo.' };
const TERMS = 'Wymaga własnego klucza API Google (Map Tiles API) – klucz zostaje tylko w tej przeglądarce. Wyłącznie podgląd: bez zapisywania obrazów w projekcie, bez pobierania z wyprzedzeniem, bez odczytywania danych z obrazów. Na widoku zawsze logo Google i atrybucje danych.';
const TERMS_URL = 'https://developers.google.com/maps/documentation/tile/policies';
export const TILE_API = 'https://tile.googleapis.com';
const KEY_FIELD = { key: 'apiKey', label: 'Klucz API Google (Map Tiles API)', kind: 'secret' as const, required: true, help: 'Zapisany tylko w tej przeglądarce (ustawienia lokalne). Ogranicz klucz do swojej domeny w Google Cloud Console.' };

interface Session { session: string; expiry: number; imageFormat?: string }
const sessions = new Map<string, Session>();

export function createSessionRequest(key: string, mapType: string, language = 'pl-PL', region = 'PL') {
  return { url: withQuery(`${TILE_API}/v1/createSession`, { key }), method: 'POST' as const, body: JSON.stringify({ mapType, language, region, ...(mapType === 'satellite' ? {} : { layerTypes: [] }) }), headers: { 'Content-Type': 'application/json' } };
}
export const tile2dUrl = (session: string, key: string, z: number, x: number, y: number) => `${TILE_API}/v1/2dtiles/${z}/${x}/${y}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`;
export const viewportUrl = (session: string, key: string, z: number, box: { north: number; south: number; east: number; west: number }) =>
  withQuery(`${TILE_API}/tile/v1/viewport`, { session, key, zoom: z, north: box.north.toFixed(6), south: box.south.toFixed(6), east: box.east.toFixed(6), west: box.west.toFixed(6) });
export const root3dUrl = (key: string) => withQuery(`${TILE_API}/v1/3dtiles/root.json`, { key });

async function session(ctx: ConnectorContext, mapType: string): Promise<Session> {
  const key = ctx.secret('apiKey');
  if (!key) throw new Error('Brak klucza API Google – uzupełnij w „Źródła danych”.');
  const id = `${key.slice(-6)}|${mapType}`, cur = sessions.get(id);
  if (cur && cur.expiry * 1000 > Date.now() + 60_000) return cur;
  const s = await ctx.http.json<{ session: string; expiry: string; imageFormat?: string }>({ ...createSessionRequest(key, mapType), cache: NO_STORE });
  const out = { session: s.session, expiry: Number(s.expiry), ...(s.imageFormat ? { imageFormat: s.imageFormat } : {}) };
  sessions.set(id, out);
  return out;
}

export const googleTiles2d: ConnectorDef = {
  id: 'google.tiles2d', title: 'Google Maps – mapa i zdjęcia satelitarne (2D)', provider: 'google',
  description: 'Kafelki Google Map Tiles API: zdjęcia satelitarne lub mapa drogowa jako podkład podglądowy.',
  provides: ['raster'], policies: ['live'],
  fields: [KEY_FIELD, { key: 'mapType', label: 'Rodzaj mapy', kind: 'select', options: [{ value: 'satellite', label: 'Satelita' }, { value: 'roadmap', label: 'Mapa drogowa' }, { value: 'terrain', label: 'Teren' }] }],
  defaults: { mapType: 'satellite' },
  attribution: () => 'Google Maps', licence: 'Google Maps Platform Terms of Service', terms: TERMS, termsUrl: TERMS_URL, cache: NO_STORE,
  corsNote: 'Kafelki wyświetlane bez zapisu; wymagany klucz API.',
  layers: () => [{ id: 'satellite', title: 'Satelita' }, { id: 'roadmap', title: 'Mapa drogowa' }],
  async test(ctx) {
    try { const s = await session(ctx, ctx.config.mapType ?? 'satellite'); return { ok: true, message: `Sesja Map Tiles API utworzona (ważna do ${new Date(s.expiry * 1000).toLocaleString('pl-PL')}).`, cors: 'ok' }; }
    catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async raster(ctx, req: RasterRequest) {
    const mapType = req.layer ?? ctx.config.mapType ?? 'satellite', key = ctx.secret('apiKey')!;
    const s = await session(ctx, mapType);
    const pieces = xyzPieces((z, x, y) => tile2dUrl(s.session, key, z, x, y), req, 'Google', false, 22, 48);
    // data attribution for the view (viewport info) – shown with the logo
    let copyright = '';
    try {
      const [a, b, c, d] = req.bbox, sw = toLonLat(req.crs, [a, b]), ne = toLonLat(req.crs, [c, d]);
      const z = Number(/\/2dtiles\/(\d+)\//.exec(pieces[0]?.url ?? '')?.[1] ?? 18);
      copyright = (await ctx.http.json<{ copyright?: string }>({ url: viewportUrl(s.session, key, z, { north: ne[1], south: sw[1], east: ne[0], west: sw[0] }), cache: NO_STORE })).copyright ?? '';
    } catch { /* attribution falls back to "Google" */ }
    const attribution = copyright ? `Google · ${copyright}` : 'Google';
    return pieces.map(p => ({ ...p, attribution }));
  },
};

export const googleTiles3d: ConnectorDef = {
  id: 'google.tiles3d', title: 'Google – fotorealistyczne kafelki 3D', provider: 'google',
  description: 'Photorealistic 3D Tiles (Map Tiles API): fotorealistyczne otoczenie 3D jako tło modelu budynku. Tylko podgląd.',
  provides: ['tiles3d'], policies: ['live'],
  fields: [KEY_FIELD], defaults: {},
  attribution: () => 'Google', licence: 'Google Maps Platform Terms of Service', terms: TERMS, termsUrl: TERMS_URL, cache: NO_STORE,
  corsNote: 'Renderowane w przeglądarce (three.js + 3d-tiles-renderer) bez zapisu kafelków.',
  async test(ctx) {
    const key = ctx.secret('apiKey');
    if (!key) return { ok: false, message: 'Brak klucza API Google.' };
    try { const j = await ctx.http.json<{ root?: unknown; asset?: unknown }>({ url: root3dUrl(key), cache: NO_STORE }); return j.root || j.asset ? { ok: true, message: 'Kafelki 3D dostępne dla tego klucza.', cors: 'ok' } : { ok: false, message: 'Nieoczekiwana odpowiedź root.json' }; }
    catch (e) { return { ok: false, message: (e as Error).message, cors: e instanceof CorsBlockedError ? 'blocked' : 'unknown' }; }
  },
  async tiles3d(ctx, mount: Tiles3dMount): Promise<Tiles3dHandle> {
    const key = ctx.secret('apiKey');
    if (!key) throw new Error('Brak klucza API Google – uzupełnij w „Źródła danych”.');
    const { mountGoogleTiles } = await import('../google3d');
    return mountGoogleTiles(key, mount);
  },
};

export const GOOGLE_CONNECTORS = [googleTiles2d, googleTiles3d];
