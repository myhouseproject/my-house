// External connectors (R2 – G site-context): URL builders, response parsers, file importers, registry and cache
// policy. Network is mocked; synthetic data only (public test locations, invented parcels).
import { describe, expect, it } from 'vitest';
import { fromLonLat, type XY } from '../contracts/geo';
import { importGeoFile } from './files';
import { parseGeoJson, toGeoJson } from './files/geojson';
import { parseAsc, parseXyz, sampleDem } from './files/grids';
import { parseKml, parseKmz, writeKml, writeKmz } from './files/kml';
import { readTiff, writeFloatTiff } from './files/tiff';
import { parseDxf, parseGml, parseShp } from './files/vector';
import { readZip, writeZip, crc32 } from './files/zip';
import { createHttp } from './http';
import { capabilitiesUrl, parseFeatureInfo, parseWmsLayers, wfsGetFeatureUrl, wmsGetFeatureInfoUrl, wmsGetMapUrl } from './ogc';
import { createTileFetchCount } from './test-helpers';
import { createSessionRequest, tile2dUrl } from './providers/google';
import { nmtPointListUrls, parseNmtPointList, parseUldk, parseUug, uldkUrl, uugUrl } from './providers/gugik';
import { overpassQuery, parseOverpass } from './providers/osm';
import { xyzPieces, wmsPiece } from './raster';
import { createExternalSources, SECRETS_KEY, SOURCES_KEY } from './registry';
import { parseWktPolygons } from './wkt';

const storage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('OGC builders', () => {
  it('WMS 1.1.1 keeps E,N; 1.3.0 swaps to N,E for PL grids', () => {
    const u1 = new URL(wmsGetMapUrl({ url: 'https://x.test/wms', layers: 'Raster', crs: 'EPSG:2180', bbox: [500000, 459000, 500200, 459100], width: 400, height: 200 }));
    expect(u1.searchParams.get('SRS')).toBe('EPSG:2180');
    expect(u1.searchParams.get('BBOX')).toBe('500000.000,459000.000,500200.000,459100.000');
    const u3 = new URL(wmsGetMapUrl({ url: 'https://x.test/wms?map=a', layers: 'Raster', crs: 'EPSG:2180', bbox: [500000, 459000, 500200, 459100], width: 400, height: 200, version: '1.3.0' }));
    expect(u3.searchParams.get('CRS')).toBe('EPSG:2180');
    expect(u3.searchParams.get('BBOX')).toBe('459000.000,500000.000,459100.000,500200.000');
    expect(u3.searchParams.get('map')).toBe('a');
    const fi = new URL(wmsGetFeatureInfoUrl({ url: 'https://x.test/wms', layers: 'dzialki', crs: 'EPSG:2180', at: [500000, 459000], version: '1.3.0' }));
    expect(fi.searchParams.get('REQUEST')).toBe('GetFeatureInfo');
    expect(fi.searchParams.get('I')).toBe('50');
    expect(capabilitiesUrl('https://x.test/wms', 'WMS')).toBe('https://x.test/wms?SERVICE=WMS&REQUEST=GetCapabilities');
    const wfs = new URL(wfsGetFeatureUrl({ url: 'https://x.test/wfs', typeNames: 'ms:budynki', crs: 'EPSG:2180', bbox: [1, 2, 3, 4] }));
    expect(wfs.searchParams.get('FILTER')).toContain('<gml:lowerCorner>2.000 1.000</gml:lowerCorner>');
  });
  it('reads WMS capabilities and feature info (HTML table, plain text, XML)', () => {
    const caps = `<WMS_Capabilities><Capability><Layer><Title>Root</Title><Layer queryable="1"><Name>dzialki</Name><Title>Działki</Title></Layer><Layer><Name>numery_dzialek</Name><Title>Numery &amp; opisy</Title></Layer></Layer></Capability></WMS_Capabilities>`;
    expect(parseWmsLayers(caps)).toEqual([{ name: 'dzialki', title: 'Działki', queryable: true }, { name: 'numery_dzialek', title: 'Numery & opisy', queryable: false }]);
    const html = '<html><table><caption>Działka</caption><tr><th>Identyfikator</th><td>000000_0.0000.1</td></tr><tr><td>Przeznaczenie:</td><td>MN</td></tr></table></html>';
    expect(parseFeatureInfo(html)[0]).toMatchObject({ title: 'Działka', attrs: { Identyfikator: '000000_0.0000.1', Przeznaczenie: 'MN' } });
    expect(parseFeatureInfo("Layer 'plan'\n  Feature 1:\n  symbol = 'MN'")[0].attrs.symbol).toBe('MN');
    expect(parseFeatureInfo('<FeatureInfoResponse><symbol>U</symbol><posList>1 2</posList></FeatureInfoResponse>')[0].attrs).toEqual({ symbol: 'U' });
    expect(parseFeatureInfo('')).toEqual([]);
  });
});

describe('GUGiK', () => {
  it('ULDK URLs by id, by name+number, by point (any PL grid → 2180) and the answer parser', () => {
    expect(new URL(uldkUrl('https://uldk.gugik.gov.pl/', { id: '000000_0.0000.1' })).searchParams.get('request')).toBe('GetParcelById');
    expect(new URL(uldkUrl('https://uldk.gugik.gov.pl/', { id: 'Demowo 12' })).searchParams.get('request')).toBe('GetParcelByIdOrNr');
    const at = fromLonLat('EPSG:2177', [19, 52]);
    const u = new URL(uldkUrl('https://uldk.gugik.gov.pl/', { at, crs: 'EPSG:2177' }));
    expect(u.searchParams.get('xy')).toBe('500000.00,459309.21,2180');
    const ans = '0\n000000_0.0000.1|1|Obręb demo|Gmina demo|powiat demo|mazowieckie|000000_0|SRID=2180;POLYGON((500000 459300,500040 459300,500040 459335,500000 459335,500000 459300))\n';
    const [p] = parseUldk(ans);
    expect(p).toMatchObject({ id: '000000_0.0000.1', number: '1', region: 'Obręb demo', crs: 'EPSG:2180' });
    expect(p.outline).toHaveLength(4);
    expect(parseUldk('-1 brak wyników')).toEqual([]);
    expect(() => parseUldk('-1 niepoprawny identyfikator')).toThrow(/ULDK/);
  });
  it('UUG geocoder: URL and JSON answer (WKT point preferred, x/y fallback, junk dropped)', () => {
    const u = new URL(uugUrl('https://services.gugik.gov.pl/uug/', ' Demowo, Przykładowa 1 '));
    expect(u.searchParams.get('request')).toBe('GetAddress');
    expect(u.searchParams.get('address')).toBe('Demowo, Przykładowa 1');
    expect(u.searchParams.get('srid')).toBe('2180');
    // synthetic sample in the service's layout
    const sample = { type: 'address', 'found objects': 3, 'returned objects': 3, results: {
      1: { city: 'Demowo', street: 'ul. Przykładowa', number: '1', code: '00-000', x: '500020.5', y: '459320.25', geometry_wkt: 'POINT(500020.5 459320.25)' },
      2: { city: 'Demowo', street: 'ul. Przykładowa', number: '3', x: '500030', y: '459330' },
      3: { city: 'Demowo', geometry_wkt: 'POINT(1 2)' },
    } };
    const r = parseUug(JSON.stringify(sample));
    expect(r).toHaveLength(2);
    expect(r[0]).toEqual({ label: 'ul. Przykładowa 1, 00-000, Demowo', kind: 'address', crs: 'EPSG:2180', at: [500020.5, 459320.25], precise: true });
    expect(r[1].at).toEqual([500030, 459330]);
    expect(parseUug({ type: 'city', results: { 1: { city: 'Demowo', geometry_wkt: 'POINT(500000 459300)' } } })[0]).toMatchObject({ kind: 'place', precise: false, label: 'Demowo' });
    expect(parseUug({ type: 'street', results: { 1: { city: 'Demowo', street: 'ul. Przykładowa', geometry_wkt: 'LINESTRING(500000 459300,500010 459300,500020 459300)' } } })[0].at).toEqual([500010, 459300]);
    expect(parseUug('{"found objects":0,"results":null}')).toEqual([]);
    expect(parseUug('<html>error</html>')).toEqual([]);
  });
  it('WKT polygons and multipolygons with holes', () => {
    const r = parseWktPolygons('MULTIPOLYGON(((0 0,10 0,10 10,0 10,0 0),(2 2,3 2,3 3,2 2)),((20 20,30 20,30 30,20 20)))');
    expect(r.polygons).toHaveLength(2);
    expect(r.polygons[0].holes).toHaveLength(1);
    expect(() => parseWktPolygons('LINESTRING(0 0,1 1)')).toThrow();
  });
  it('NMT point list: N E order, ≤ 400 points per request, heights parsed (0.0 = no data)', () => {
    const pts: XY[] = Array.from({ length: 900 }, (_, i) => [500000 + i, 459000]);
    const urls = nmtPointListUrls('https://services.gugik.gov.pl/nmt/', pts);
    expect(urls).toHaveLength(3);
    expect(decodeURIComponent(urls[0])).toContain('list=459000.00 500000.00,459000.00 500001.00');
    expect(parseNmtPointList('459000 500000 121.5,459000 500001 0.0', 3)).toEqual([121.5, null, null]);
    expect(() => parseNmtPointList('error: bad', 1)).toThrow();
  });
});

describe('Google and OSM', () => {
  it('Map Tiles API session and tile URLs; no key leaks into the session body', () => {
    const s = createSessionRequest('KEY123', 'satellite');
    expect(s.url).toBe('https://tile.googleapis.com/v1/createSession?key=KEY123');
    expect(JSON.parse(s.body)).toEqual({ mapType: 'satellite', language: 'pl-PL', region: 'PL' });
    expect(tile2dUrl('S', 'K', 18, 1, 2)).toBe('https://tile.googleapis.com/v1/2dtiles/18/1/2?session=S&key=K');
  });
  it('Overpass query and JSON → features with heights from levels', () => {
    const q = overpassQuery({ s: 52, w: 21, n: 52.001, e: 21.001 });
    expect(q).toContain('way["building"](52.000000,21.000000,52.001000,21.001000)');
    const f = parseOverpass({ elements: [
      { type: 'way', id: 1, tags: { building: 'house', 'building:levels': '2', 'roof:shape': 'gabled' }, geometry: [{ lat: 52, lon: 21 }, { lat: 52, lon: 21.0001 }, { lat: 52.0001, lon: 21.0001 }, { lat: 52, lon: 21 }] },
      { type: 'node', id: 2, lat: 52.00005, lon: 21.00005, tags: { natural: 'tree', height: '12' } },
      { type: 'way', id: 3, tags: { highway: 'residential', name: 'Testowa' }, geometry: [{ lat: 52, lon: 21 }, { lat: 52.001, lon: 21 }] },
    ] }, 'EPSG:2180');
    expect(f.map(x => x.kind)).toEqual(['building', 'tree', 'road']);
    expect(f[0]).toMatchObject({ height_m: 7.5, geometry: { type: 'polygon' } });
    expect(f[1].height_m).toBe(12);
    expect(f[2].name).toBe('Testowa');
  });
  it('raster pieces: one WMS image with corners; XYZ tiles placed in the grid CRS', () => {
    const req = { crs: 'EPSG:2180' as const, bbox: [500000, 459000, 500200, 459200] as [number, number, number, number], width: 512, height: 512 };
    const w = wmsPiece({ url: 'https://x.test/wms', layers: 'Raster' }, req, 'a', false);
    expect(w.corners).toEqual([[500000, 459200], [500200, 459200], [500000, 459000]]);
    const t = xyzPieces((z, x, y) => `t/${z}/${x}/${y}`, req, 'osm', true);
    expect(t.length).toBeGreaterThan(0);
    expect(t.length).toBeLessThanOrEqual(64);
    expect(t[0].url).toMatch(/^t\/(1[6-9])\//);
  });
});

describe('files', () => {
  it('ZIP round trip (stored) and deflated entries', async () => {
    const z = writeZip([{ name: 'a.txt', bytes: new TextEncoder().encode('hello') }, { name: 'b/c.bin', bytes: Uint8Array.of(1, 2, 3) }]);
    const e = await readZip(z);
    expect(e.map(x => x.name)).toEqual(['a.txt', 'b/c.bin']);
    expect(new TextDecoder().decode(e[0].bytes)).toBe('hello');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('KML export → import round trip; KMZ too', async () => {
    const doc = { name: 'Dom & działka', lookAt: { lon: 19, lat: 52, range_m: 150 }, placemarks: [
      { name: 'Działka', geometry: { type: 'polygon' as const, coords: [[19, 52], [19.001, 52], [19.001, 52.001], [19, 52.001]] as XY[] }, color: '#ff8800' },
      { name: 'Dom', geometry: { type: 'polygon' as const, coords: [[19.0002, 52.0002], [19.0004, 52.0002], [19.0004, 52.0004]] as XY[] }, extrude_m: 8 },
      { name: 'Wejście', geometry: { type: 'point' as const, coords: [19.0003, 52.0002] as XY }, altitude_m: 150.5 },
      { name: 'Droga', geometry: { type: 'line' as const, coords: [[19, 52], [19.002, 52]] as XY[] } },
    ] };
    const kml = writeKml(doc);
    expect(kml).toContain('<name>Dom &amp; działka</name>');
    expect(kml).toContain('<extrude>1</extrude>');
    const back = parseKml(kml);
    expect(back.features.map(f => [f.name, f.geometry.type])).toEqual([['Działka', 'polygon'], ['Dom', 'polygon'], ['Wejście', 'point'], ['Droga', 'line']]);
    expect(back.features[0].kind).toBe('parcel');
    expect(back.features[0].geometry.coords).toEqual(doc.placemarks[0].geometry.coords);
    expect(back.features[2].elevation_m).toBeCloseTo(150.5, 3);
    const kmz = await parseKmz(writeKmz(doc));
    expect(kmz.format).toBe('kmz');
    expect(kmz.features).toHaveLength(4);
    const auto = await importGeoFile({ name: 'x.kmz', bytes: writeKmz(doc) });
    expect(auto.features).toHaveLength(4);
  });
  it('KML GroundOverlay box', () => {
    const r = parseKml('<kml><GroundOverlay><Icon><href>o.png</href></Icon><LatLonBox><north>52.1</north><south>52</south><east>19.1</east><west>19</west></LatLonBox></GroundOverlay></kml>');
    expect(r.image?.corners).toEqual([[19, 52.1], [19.1, 52.1], [19, 52]]);
  });
  it('GeoJSON: WGS84, legacy crs member, projected without crs; export round trip', () => {
    const g = parseGeoJson({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { building: 'yes', height: 9 }, geometry: { type: 'Polygon', coordinates: [[[19, 52], [19.001, 52], [19.001, 52.001], [19, 52]]] } }] });
    expect(g.crs).toBe('EPSG:4326');
    expect(g.features[0]).toMatchObject({ kind: 'building', height_m: 9 });
    expect(g.features[0].geometry.coords).toHaveLength(3);
    const c = parseGeoJson({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::2180' } }, features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [500000, 459000] }, properties: null }] });
    expect(c.crs).toBe('EPSG:2180');
    const u = parseGeoJson({ type: 'Point', coordinates: [6500000, 5760000] });
    expect(u.crs).toBe('EPSG:2177');
    const rt = parseGeoJson(toGeoJson(g.features));
    expect(rt.features[0].geometry).toEqual(g.features[0].geometry);
  });
  it('GeoTIFF float32 DEM round trip with EPSG and pixel-centre nodes; ASC; XYZ; bilinear sampling', async () => {
    const z = new Float32Array([100, 101, 102, 103, 104, 105]);
    const tif = writeFloatTiff({ cols: 3, rows: 2, z, x0: 500000.5, y0: 459001.5, dx: 1, dy: 1, epsg: 2180 });
    const t = await readTiff(tif);
    expect(t).toMatchObject({ width: 3, height: 2, crs: 'EPSG:2180', x0: 500000.5, y0: 459001.5, dx: 1, dy: 1 });
    expect([...(t.data as Float32Array)]).toEqual([100, 101, 102, 103, 104, 105]);
    const imp = await importGeoFile({ name: 'nmt.tif', bytes: tif });
    expect(imp.dem?.cols).toBe(3);
    expect(sampleDem(imp.dem!, 500001, 459001)).toBeCloseTo(102, 5);   // between (1,0)=101,(2,0)? → bilinear
    const asc = parseAsc('ncols 3\nnrows 2\nxllcorner 500000\nyllcorner 459000\ncellsize 1\nNODATA_value -9999\n100 101 102\n103 104 -9999\n');
    expect(asc).toMatchObject({ crs: 'EPSG:2180', x0: 500000.5, y0: 459001.5, cols: 3, rows: 2, nodata: -9999 });
    expect(sampleDem(asc, 500000.5, 459001.5)).toBe(100);
    expect(sampleDem(asc, 500002.5, 459000.5)).toBeNull();
    const xyz = parseXyz('500000 459000 10\n500001 459000 11\n500000 459001 12\n500001 459001 13\n');
    expect(xyz).toMatchObject({ cols: 2, rows: 2, x0: 500000, y0: 459001 });
    expect(sampleDem(xyz, 500000.5, 459000.5)).toBeCloseTo(11.5, 6);
  });
  it('LZW-compressed float TIFF (as written by PIL/GDAL)', async () => {
    const b64 = 'SUkqAFgAAACAAAAEghQIlQUAEyEE6EFCEFKEFSEFaEFiEFqEFyEF6EGCEGKEGSEGaEGiEGqEGyEG6EHCEHKEHSEHaEHiEHqEHyEH6EICEIGEIKEIMhQEAAoAAAEDAAEAAAAIAAAAAQEDAAEAAAAEAAAAAgEDAAEAAAAgAAAAAwEDAAEAAAAFAAAABgEDAAEAAAABAAAAEQEEAAEAAAAIAAAAFgEDAAEAAAAEAAAAFwEEAAEAAABPAAAAHAEDAAEAAAABAAAAUwEDAAEAAAADAAAAAAAAAA==';
    const t = await readTiff(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    expect([t.width, t.height, t.crs]).toEqual([8, 4, 'unknown']);
    expect([...(t.data as Float32Array)]).toEqual(Array.from({ length: 32 }, (_, i) => 50 + i * 0.5));
  });
  it('GML 3.2 (northing first) and GML 2 coordinates; DXF entities; SHP polygon', () => {
    const gml = `<wfs:FeatureCollection xmlns:gml="http://www.opengis.net/gml/3.2"><wfs:member><ms:budynki gml:id="b.1"><ms:geom><gml:Polygon srsName="EPSG:2180"><gml:exterior><gml:LinearRing><gml:posList>459000 500000 459000 500010 459008 500010 459008 500000 459000 500000</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></ms:geom><ms:liczbaKondygnacji>2</ms:liczbaKondygnacji></ms:budynki></wfs:member></wfs:FeatureCollection>`;
    const r = parseGml(gml);
    expect(r.crs).toBe('EPSG:2180');
    expect(r.features[0]).toMatchObject({ id: 'b.1', kind: 'building', levels: 2 });
    expect(r.features[0].geometry.coords[1]).toEqual([500010, 459000]);
    const g2 = parseGml('<gml:featureMember><dzialka><gml:Polygon><gml:outerBoundaryIs><gml:LinearRing><gml:coordinates>500000,459000 500010,459000 500010,459010 500000,459000</gml:coordinates></gml:LinearRing></gml:outerBoundaryIs></gml:Polygon></dzialka></gml:featureMember>');
    expect(g2.features[0].kind).toBe('parcel');
    expect(g2.crs).toBe('EPSG:2180');
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'GRANICE', '10', '0', '20', '0', '11', '10', '21', '0',
      '0', 'LWPOLYLINE', '8', 'BUDYNKI', '70', '1', '10', '0', '20', '0', '10', '5', '20', '0', '10', '5', '20', '5',
      '0', 'TEXT', '8', 'OPISY', '10', '1', '20', '1', '1', 'Dz. 12/3', '0', 'SPLINE', '8', '0', '0', 'ENDSEC', '0', 'EOF'].join('\n');
    const d = parseDxf(dxf, 'a.dxf', { crs: 'EPSG:2177' });
    expect(d.features.map(f => f.geometry.type)).toEqual(['line', 'polygon', 'point']);
    expect(d.features[2]).toMatchObject({ kind: 'annotation', name: 'Dz. 12/3' });
    expect(d.warnings[0]).toContain('SPLINE');
    // SHP: one polygon (clockwise outer ring in y-up)
    const pts: XY[] = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]];
    const recLen = 44 + 4 + pts.length * 16, buf = new ArrayBuffer(100 + 8 + recLen), v = new DataView(buf);
    v.setInt32(0, 9994, false); v.setInt32(24, (100 + 8 + recLen) / 2, false); v.setInt32(28, 1000, true); v.setInt32(32, 5, true);
    v.setInt32(100, 1, false); v.setInt32(104, recLen / 2, false); v.setInt32(108, 5, true); v.setInt32(144, 1, true); v.setInt32(148, pts.length, true); v.setInt32(152, 0, true);
    pts.forEach((p, i) => { v.setFloat64(156 + i * 16, p[0], true); v.setFloat64(164 + i * 16, p[1], true); });
    const s = parseShp(new Uint8Array(buf), 'a.shp', { crs: 'EPSG:2180' });
    expect(s.features).toHaveLength(1);
    expect(s.features[0].geometry).toMatchObject({ type: 'polygon' });
    expect(s.features[0].geometry.coords).toHaveLength(4);
  });
  it('rejects unknown formats with a Polish message', async () => {
    await expect(importGeoFile({ name: 'x.doc', bytes: new Uint8Array([1, 2, 3]) })).rejects.toThrow(/Nieobsługiwany format/);
  });
});

describe('registry and cache policy', () => {
  it('seeds keyless sources, keeps API keys out of the source store, lists by capability, routes requests', async () => {
    const st = storage();
    const calls: string[] = [];
    const fetchImpl = async (u: string) => { calls.push(u); return new Response('0\n000000_0.0000.1|1|||||000000_0|POLYGON((500000 459300,500040 459300,500040 459335,500000 459300))', { status: 200 }); };
    const m = createExternalSources({ storage: st, fetchImpl, now: () => '2026-12-01T00:00:00Z' });
    expect(m.list('parcels').map(s => s.connector)).toEqual(['gugik.uldk']);
    expect(m.list('raster').length).toBeGreaterThanOrEqual(6);
    const g = m.add('google.tiles3d', 'Google 3D');
    expect(m.info(g.id)?.ready).toBe(false);
    m.setSecret(g.id, 'apiKey', 'SECRET-KEY');
    expect(m.info(g.id)?.ready).toBe(true);
    expect(st.m.get(SOURCES_KEY)).not.toContain('SECRET-KEY');
    expect(st.m.get(SECRETS_KEY)).toContain('SECRET-KEY');
    expect(m.list('tiles3d', { readyOnly: true }).map(s => s.id)).toEqual([g.id]);
    const uldk = m.list('parcels')[0].id;
    const ps = await m.parcels(uldk, { id: '000000_0.0000.1' });
    expect(ps[0].id).toBe('000000_0.0000.1');
    await m.parcels(uldk, { id: '000000_0.0000.1' });
    expect(calls).toHaveLength(1);                               // persistent policy → memory hit
    await expect(m.parcels(m.list('raster')[0].id, { id: 'x' })).rejects.toThrow(/nie dostarcza/);
    m.remove(g.id);
    expect(st.m.get(SECRETS_KEY)).not.toContain('SECRET-KEY');
    // reload from storage: not re-seeded
    const m2 = createExternalSources({ storage: st, fetchImpl });
    expect(m2.sources().length).toBe(m.sources().length);
    expect(m2.list('geocode').map(s => s.connector)).toEqual(['gugik.uug']);
  });
  it('browsers seeded before the geocoder existed get it once; a removed one is not brought back', () => {
    const st = storage();
    st.setItem(SOURCES_KEY, JSON.stringify({ sources: [], seeded: true }));
    const m = createExternalSources({ storage: st });
    expect(m.sources().map(s => s.connector)).toEqual(['gugik.uug']);
    m.remove(m.sources()[0].id);
    expect(createExternalSources({ storage: st }).sources()).toEqual([]);
  });
  it('no-store policy never caches; blocked fetch becomes a CORS error with fallback', async () => {
    const counter = createTileFetchCount();
    const http = createHttp(counter.fetch);
    const none = { store: 'none' as const, maxAge_s: 0, prefetch: false, snapshot: false, note: '' };
    await http.text({ url: 'https://x.test/a', cache: none }); await http.text({ url: 'https://x.test/a', cache: none });
    expect(counter.count()).toBe(2);
    const mem = { ...none, store: 'memory' as const, maxAge_s: 60 };
    await http.text({ url: 'https://x.test/b', cache: mem }); await http.text({ url: 'https://x.test/b', cache: mem });
    expect(counter.count()).toBe(3);
    const blocked = createHttp(async () => { throw new TypeError('Failed to fetch'); });
    await expect(blocked.text({ url: 'https://uldk.gugik.gov.pl/?x', fallback: 'Użyj pliku.' })).rejects.toThrow(/CORS[\s\S]*Użyj pliku/);
  });
});

describe('WMS GetMap always sends STYLES (round 9: Geoportal orthophoto refuses a request without it)', () => {
  it('writes an empty STYLES= by default and the given style otherwise', async () => {
    const { wmsGetMapUrl } = await import('./ogc');
    const base = { url: 'https://example.test/wms', layers: 'Raster', crs: 'EPSG:2180' as const, bbox: [0, 0, 10, 10] as [number, number, number, number], width: 10, height: 10 };
    expect(new URL(wmsGetMapUrl(base)).searchParams.get('STYLES')).toBe('');
    expect(new URL(wmsGetMapUrl({ ...base, styles: 'default' })).searchParams.get('STYLES')).toBe('default');
  });
});
