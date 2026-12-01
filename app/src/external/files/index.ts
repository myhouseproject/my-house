// File importers for the "files" capability (authoring mode File → site context): one entry point that detects
// the format by content and extension. ZIP archives (GUGiK NMT sheets, shapefile bundles) are unpacked.
import type { ImportedFile } from '../../contracts/external';
import type { Crs } from '../../contracts/geo';
import { parseGeoJson } from './geojson';
import { parseAsc, parseXyz } from './grids';
import { parseKml, parseKmz } from './kml';
import { isTiff, readTiff, tiffToDem } from './tiff';
import { parseDxf, parseGml, parseShp } from './vector';
import { isZip, readZip } from './zip';

export const ACCEPT = '.kml,.kmz,.geojson,.json,.tif,.tiff,.asc,.xyz,.txt,.dxf,.gml,.xml,.shp,.zip';
export const FORMATS_PL = 'KML/KMZ (Google Earth), GeoJSON, GeoTIFF/COG (NMT, ortofotomapa), ASC/XYZ (NMT z Geoportalu), DXF, GML (geodezja, EGiB, BDOT10k), SHP, ZIP';

const ext = (n: string) => /\.([a-z0-9]+)$/i.exec(n)?.[1]?.toLowerCase() ?? '';

export async function importGeoFile(file: { name: string; bytes: Uint8Array }, opts: { crs?: Crs; swapAxes?: boolean } = {}): Promise<ImportedFile> {
  const { name, bytes } = file, e = ext(name);
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (e === 'kmz' || (isZip(bytes) && e !== 'zip')) return parseKmz(bytes, name);
  if (isZip(bytes)) {
    const entries = await readZip(bytes);
    const shp = entries.find(x => /\.shp$/i.test(x.name));
    if (shp) { const dbf = entries.find(x => x.name.replace(/\.dbf$/i, '') === shp.name.replace(/\.shp$/i, '') && /\.dbf$/i.test(x.name)); return parseShp(shp.bytes, shp.name, { ...(dbf ? { dbf: dbf.bytes } : {}), ...(opts.crs ? { crs: opts.crs } : {}) }); }
    const inner = entries.find(x => /\.(asc|xyz|tif|tiff|kml|geojson|gml|dxf)$/i.test(x.name));
    if (!inner) throw new Error('W archiwum ZIP nie ma obsługiwanego pliku');
    const r = await importGeoFile(inner, opts);
    return { ...r, warnings: [...r.warnings, ...(entries.length > 1 ? [`Z archiwum użyto pliku ${inner.name}`] : [])] };
  }
  if (isTiff(bytes)) {
    const t = await readTiff(bytes);
    if (t.samples >= 3 && t.format !== 3) {
      const rgba = new Uint8Array(t.width * t.height * 4), src = t.data as Uint8Array;
      for (let i = 0; i < t.width * t.height; i++) { for (let c = 0; c < 3; c++) rgba[i * 4 + c] = src[i * t.samples + c]; rgba[i * 4 + 3] = t.samples > 3 ? src[i * t.samples + 3] : 255; }
      const x0 = t.x0 - t.dx / 2, y0 = t.y0 + t.dy / 2;
      return { name, format: 'geotiff', crs: opts.crs ?? t.crs, features: [], image: { mime: 'image/x-raw-rgba', bytes: rgba, width: t.width, height: t.height, corners: [[x0, y0], [x0 + t.width * t.dx, y0], [x0, y0 - t.height * t.dy]] }, warnings: t.crs === 'unknown' ? ['GeoTIFF bez kodu EPSG – wybierz układ.'] : [] };
    }
    const dem = tiffToDem(t);
    return { name, format: 'geotiff', crs: opts.crs ?? t.crs, features: [], dem: opts.crs ? { ...dem, crs: opts.crs } : dem, warnings: t.crs === 'unknown' ? ['GeoTIFF bez kodu EPSG – wybierz układ.'] : [] };
  }
  const text = new TextDecoder().decode(bytes);
  if (e === 'kml' || /^<\?xml[\s\S]{0,200}<kml|^<kml/i.test(head)) return parseKml(text, name);
  if (e === 'geojson' || (e === 'json' && /"type"\s*:/.test(head)) || /^\{\s*"type"\s*:\s*"(FeatureCollection|Feature)/.test(head)) return parseGeoJson(text, name);
  if (e === 'gml' || (head.startsWith('<') && /gml/i.test(head))) return parseGml(text, name, opts);
  if (e === 'dxf' || /^0\s*\r?\nSECTION/.test(head)) return parseDxf(text, name, opts);
  if (e === 'shp') return parseShp(bytes, name, opts.crs ? { crs: opts.crs } : {});
  if (e === 'asc' || /^ncols/i.test(head)) { const dem = parseAsc(text, opts.crs); return { name, format: 'asc', crs: dem.crs, features: [], dem, warnings: dem.crs === 'unknown' ? ['Nieznany układ – wybierz.'] : [] }; }
  if (e === 'xyz' || e === 'txt') { const dem = parseXyz(text, opts.crs); return { name, format: 'xyz', crs: dem.crs, features: [], dem, warnings: [] }; }
  throw new Error(`Nieobsługiwany format pliku ${name}. Obsługiwane: ${FORMATS_PL}.`);
}
