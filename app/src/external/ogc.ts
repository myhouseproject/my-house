// OGC request builders and response readers (WMS 1.1.1/1.3.0, WMTS KVP, WFS 2.0, WCS 1.0) – pure, tested.
// Axis order: WMS 1.3.0 and WFS 2.0/GML 3.2 follow the EPSG definition, which for EPSG:2180 and EPSG:2176–2179 is
// northing, easting (and lat, lon for EPSG:4326). WMS 1.1.1 is always x,y = easting, northing.
import type { Crs, XY } from '../contracts/geo';
import { withQuery } from './http';

export const northingFirst = (crs: Crs) => crs !== 'EPSG:3857';   // all Polish grids and 4326 (lat,lon)

export interface WmsMapParams {
  url: string; layers: string; crs: Crs; bbox: [number, number, number, number]; width: number; height: number;
  version?: '1.1.1' | '1.3.0'; format?: string; styles?: string; transparent?: boolean;
}
export function wmsGetMapUrl(p: WmsMapParams): string {
  const v = p.version ?? '1.1.1';
  const [a, b, c, d] = p.bbox;
  const bbox = v === '1.3.0' && northingFirst(p.crs) ? [b, a, d, c] : [a, b, c, d];
  // STYLES is required even when empty (round 9: Geoportal's orthophoto now answers an error without it, and withQuery
  // drops empty values) – so it is always written, default style = ''
  return `${withQuery(p.url, {
    SERVICE: 'WMS', VERSION: v, REQUEST: 'GetMap', LAYERS: p.layers,
    [v === '1.3.0' ? 'CRS' : 'SRS']: p.crs, BBOX: bbox.map(n => n.toFixed(3)).join(','),
    WIDTH: Math.round(p.width), HEIGHT: Math.round(p.height), FORMAT: p.format ?? 'image/png', TRANSPARENT: p.transparent === false ? 'FALSE' : 'TRUE',
  })}&STYLES=${encodeURIComponent(p.styles ?? '')}`;
}

/** GetFeatureInfo for the pixel at the centre of a small box around `at` (101×101 px, 1 px ≈ `pixel_m`). */
export function wmsGetFeatureInfoUrl(p: { url: string; layers: string; crs: Crs; at: XY; version?: '1.1.1' | '1.3.0'; infoFormat?: string; pixel_m?: number; featureCount?: number }): string {
  const v = p.version ?? '1.1.1', half = 50 * (p.pixel_m ?? 0.5);
  const box: [number, number, number, number] = [p.at[0] - half, p.at[1] - half, p.at[0] + half, p.at[1] + half];
  const base = new URL(wmsGetMapUrl({ url: p.url, layers: p.layers, crs: p.crs, bbox: box, width: 101, height: 101, version: v }));
  base.searchParams.set('REQUEST', 'GetFeatureInfo');
  base.searchParams.set('QUERY_LAYERS', p.layers);
  base.searchParams.set('INFO_FORMAT', p.infoFormat ?? 'text/html');
  base.searchParams.set('FEATURE_COUNT', String(p.featureCount ?? 10));
  base.searchParams.set(v === '1.3.0' ? 'I' : 'X', '50');
  base.searchParams.set(v === '1.3.0' ? 'J' : 'Y', '50');
  return base.toString();
}

export function capabilitiesUrl(url: string, service: 'WMS' | 'WMTS' | 'WFS' | 'WCS'): string {
  return withQuery(url, { SERVICE: service, REQUEST: 'GetCapabilities' });
}

/** Layer names + titles from a WMS GetCapabilities document (regex reader: no DOMParser needed). */
export function parseWmsLayers(xml: string): { name: string; title: string; queryable: boolean }[] {
  const out: { name: string; title: string; queryable: boolean }[] = [];
  const re = /<(?:\w+:)?Layer\b([^>]*)>([\s\S]*?)(?=<(?:\w+:)?Layer\b|<\/(?:\w+:)?Layer>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const name = /<(?:\w+:)?Name>([^<]+)<\/(?:\w+:)?Name>/.exec(m[2])?.[1]?.trim();
    if (!name) continue;
    const title = /<(?:\w+:)?Title>([^<]*)<\/(?:\w+:)?Title>/.exec(m[2])?.[1]?.trim() ?? name;
    out.push({ name: decodeXml(name), title: decodeXml(title), queryable: /queryable="(1|true)"/.test(m[1]) });
  }
  return out.filter((l, i) => out.findIndex(x => x.name === l.name) === i);
}

export function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
}
const stripTags = (s: string) => decodeXml(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();

/** Reads a GetFeatureInfo answer (text/html tables, text/plain "key = value", GML/XML attributes) into records. */
export function parseFeatureInfo(body: string, title = 'Informacja'): { title: string; text: string; attrs: Record<string, string> }[] {
  const t = body.trim();
  if (!t) return [];
  // HTML tables: two-column rows th/td → attrs; each table one record
  if (/<table/i.test(t)) {
    const recs: { title: string; text: string; attrs: Record<string, string> }[] = [];
    for (const tb of t.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
      const attrs: Record<string, string> = {};
      for (const row of tb.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
        const cells = (row.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? []).map(stripTags);
        if (cells.length >= 2 && cells[0]) attrs[cells[0].replace(/:$/, '')] = cells.slice(1).join(' ');
      }
      const caption = /<caption[^>]*>([\s\S]*?)<\/caption>/i.exec(tb)?.[1];
      if (Object.keys(attrs).length) recs.push({ title: caption ? stripTags(caption) : title, text: Object.entries(attrs).map(([k, v]) => `${k}: ${v}`).join('\n'), attrs });
    }
    if (recs.length) return recs;
    return [{ title, text: stripTags(t), attrs: {} }];
  }
  // GML / XML: leaf elements
  if (t.startsWith('<')) {
    const attrs: Record<string, string> = {};
    for (const m of t.matchAll(/<(?:\w+:)?(\w+)>([^<>]{1,500})<\/(?:\w+:)?\1>/g)) if (!/^(coordinates|posList|pos|lowerCorner|upperCorner)$/.test(m[1])) attrs[m[1]] = decodeXml(m[2].trim());
    return Object.keys(attrs).length ? [{ title, text: Object.entries(attrs).map(([k, v]) => `${k}: ${v}`).join('\n'), attrs }] : [];
  }
  // text/plain: "Layer 'x'\n  Feature 1:\n  key = 'value'"
  const attrs: Record<string, string> = {};
  for (const line of t.split(/\r?\n/)) { const m = /^\s*([^=:]{1,80}?)\s*[=:]\s*'?(.*?)'?\s*$/.exec(line); if (m && m[2]) attrs[m[1]] = m[2]; }
  if (/no features|brak/i.test(t) && !Object.keys(attrs).length) return [];
  return [{ title, text: t, attrs }];
}

/** WFS 2.0 GetFeature with a BBOX filter (GML 3.2 envelope in EPSG axis order: northing easting). */
export function wfsGetFeatureUrl(p: { url: string; typeNames: string; crs: Crs; bbox: [number, number, number, number]; count?: number }): string {
  const [minx, miny, maxx, maxy] = p.bbox;
  const nf = northingFirst(p.crs);
  const lo = nf ? `${miny.toFixed(3)} ${minx.toFixed(3)}` : `${minx.toFixed(3)} ${miny.toFixed(3)}`;
  const hi = nf ? `${maxy.toFixed(3)} ${maxx.toFixed(3)}` : `${maxx.toFixed(3)} ${maxy.toFixed(3)}`;
  const filter = `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:BBOX><gml:Envelope srsName="${p.crs}"><gml:lowerCorner>${lo}</gml:lowerCorner><gml:upperCorner>${hi}</gml:upperCorner></gml:Envelope></fes:BBOX></fes:Filter>`;
  return withQuery(p.url, { SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: p.typeNames, SRSNAME: p.crs, FILTER: filter, COUNT: p.count ?? 300 });
}

/** WCS 1.0.0 GetCoverage (GeoTIFF) for a box at a resolution. */
export function wcsGetCoverageUrl(p: { url: string; coverage: string; crs: Crs; bbox: [number, number, number, number]; res_m: number; format?: string }): string {
  const [a, b, c, d] = p.bbox;
  return withQuery(p.url, {
    SERVICE: 'WCS', VERSION: '1.0.0', REQUEST: 'GetCoverage', COVERAGE: p.coverage, CRS: p.crs, RESPONSE_CRS: p.crs,
    BBOX: [a, b, c, d].map(n => n.toFixed(3)).join(','), WIDTH: Math.max(2, Math.round((c - a) / p.res_m)), HEIGHT: Math.max(2, Math.round((d - b) / p.res_m)), FORMAT: p.format ?? 'GeoTIFF',
  });
}
