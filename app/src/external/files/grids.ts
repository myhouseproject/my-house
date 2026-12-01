// Esri ASCII grid (.asc) and XYZ point grids (.xyz/.txt) – the formats of GUGiK NMT/NMPT downloads
// (PL-1992 or PL-2000, heights in PL-EVRF2007-NH). The CRS is not stored in these files: a .prj sibling, the
// caller, or the coordinate magnitudes decide (PL-2000 eastings carry the zone in the millions digit).
import type { DemGrid } from '../../contracts/external';
import type { Crs } from '../../contracts/geo';

export function guessGridCrs(x: number, y: number): Crs | 'unknown' {
  if (x >= 5_000_000 && x < 9_000_000 && y > 5_000_000) return `EPSG:${2171 + Math.floor(x / 1e6)}` as Crs;
  if (x > 100_000 && x < 900_000 && y > 100_000 && y < 800_000) return 'EPSG:2180';
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) return 'EPSG:4326';
  return 'unknown';
}

export function parseAsc(text: string, crs?: Crs): DemGrid {
  const lines = text.split(/\r?\n/);
  const head: Record<string, number> = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^\s*([a-zA-Z_]+)\s+(-?[\d.eE+-]+)\s*$/.exec(lines[i]);
    if (!m) break;
    head[m[1].toLowerCase()] = Number(m[2]);
  }
  const cols = head.ncols, rows = head.nrows, cs = head.cellsize ?? head.dx;
  if (!cols || !rows || !cs) throw new Error('Plik ASC: brak nagłówka ncols/nrows/cellsize');
  const dy = head.dy ?? cs;
  const z = new Float32Array(cols * rows);
  let k = 0;
  for (; i < lines.length && k < z.length; i++) for (const t of lines[i].trim().split(/\s+/)) if (t) z[k++] = Number(t);
  if (k < z.length) throw new Error(`Plik ASC: ${k} wartości zamiast ${z.length}`);
  const center = head.xllcenter !== undefined;
  const xll = center ? head.xllcenter : head.xllcorner + cs / 2, yll = center ? head.yllcenter : head.yllcorner + dy / 2;
  const y0 = yll + (rows - 1) * dy;
  return { crs: crs ?? guessGridCrs(xll, yll), x0: xll, y0, dx: cs, dy, cols, rows, z, ...(head.nodata_value !== undefined ? { nodata: head.nodata_value } : {}) };
}

export function parseXyz(text: string, crs?: Crs, maxPoints = 4_000_000): DemGrid {
  const pts: [number, number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/[\s,;]+/);
    if (t.length < 3) continue;
    const x = Number(t[0]), y = Number(t[1]), z = Number(t[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) pts.push([x, y, z]);
    if (pts.length > maxPoints) throw new Error('Plik XYZ jest zbyt duży – wytnij obszar działki');
  }
  if (pts.length < 4) throw new Error('Plik XYZ: za mało punktów');
  const xs = [...new Set(pts.map(p => p[0]))].sort((a, b) => a - b), ys = [...new Set(pts.map(p => p[1]))].sort((a, b) => a - b);
  const step = (v: number[]) => { let s = Infinity; for (let k = 1; k < v.length; k++) s = Math.min(s, v[k] - v[k - 1]); return s; };
  const dx = step(xs), dy = step(ys);
  const cols = Math.round((xs[xs.length - 1] - xs[0]) / dx) + 1, rows = Math.round((ys[ys.length - 1] - ys[0]) / dy) + 1;
  if (cols * rows > 25_000_000) throw new Error('Plik XYZ nie jest regularną siatką');
  const nodata = -9999, z = new Float32Array(cols * rows).fill(nodata);
  const x0 = xs[0], y0 = ys[ys.length - 1];
  for (const [x, y, h] of pts) z[Math.round((y0 - y) / dy) * cols + Math.round((x - x0) / dx)] = h;
  return { crs: crs ?? guessGridCrs(x0, y0), x0, y0, dx, dy, cols, rows, z, nodata };
}

/** Bilinear sample of a DEM at (x, y) in its own CRS; null outside or over nodata. */
export function sampleDem(g: DemGrid, x: number, y: number): number | null {
  const u = (x - g.x0) / g.dx, v = (g.y0 - y) / g.dy;
  if (u < 0 || v < 0 || u > g.cols - 1 || v > g.rows - 1) return null;
  const i = Math.min(g.cols - 2, Math.floor(u)), j = Math.min(g.rows - 2, Math.floor(v)), fu = u - i, fv = v - j;
  const at = (a: number, b: number) => { const z = g.z[b * g.cols + a]; return (g.nodata !== undefined && z === g.nodata) || !Number.isFinite(z) || z < -1000 ? null : z; };
  const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
  if (q.some(z => z === null)) {                     // nearest valid when an edge cell is missing
    const nn = at(Math.round(u), Math.round(v));
    return nn;
  }
  const [a, b, c, d] = q as number[];
  return a * (1 - fu) * (1 - fv) + b * fu * (1 - fv) + c * (1 - fu) * fv + d * fu * fv;
}
