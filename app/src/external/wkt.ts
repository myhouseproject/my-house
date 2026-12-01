// WKT/EWKT polygon reader (ULDK answers 'SRID=2180;POLYGON((x y,…))', axis order x = easting).
import type { XY } from '../contracts/geo';

export interface WktPolygon { outline: XY[]; holes: XY[][] }

const ring = (s: string): XY[] => {
  const pts = s.split(',').map(t => t.trim().split(/\s+/).map(Number)).filter(p => p.length >= 2 && p.every(Number.isFinite)).map(p => [p[0], p[1]] as XY);
  return pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.slice(0, -1) : pts;
};

/** All polygons of a POLYGON / MULTIPOLYGON (EWKT 'SRID=n;' prefix accepted). */
export function parseWktPolygons(wkt: string): { srid?: number; polygons: WktPolygon[] } {
  const m = /^\s*(?:SRID=(\d+);)?\s*(MULTIPOLYGON|POLYGON)\s*(?:Z|M|ZM)?\s*\(([\s\S]*)\)\s*$/i.exec(wkt.trim());
  if (!m) throw new Error('Nieprawidłowa geometria WKT');
  const body = m[3];
  const polys: WktPolygon[] = [];
  const parsePoly = (s: string) => {
    const rings = [...s.matchAll(/\(([^()]*)\)/g)].map(x => ring(x[1])).filter(r => r.length >= 3);
    if (rings.length) polys.push({ outline: rings[0], holes: rings.slice(1) });
  };
  if (m[2].toUpperCase() === 'POLYGON') parsePoly(body);
  else {
    // split top-level "((…),(…)),((…))"
    let depth = 0, start = -1;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '(') { if (depth === 0) start = i; depth++; }
      else if (body[i] === ')') { depth--; if (depth === 0 && start >= 0) { parsePoly(body.slice(start + 1, i)); start = -1; } }
    }
  }
  return { ...(m[1] ? { srid: Number(m[1]) } : {}), polygons: polys };
}
