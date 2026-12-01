// Raster pieces for a view box: one WMS GetMap image (native PL grid CRS, exact) or a set of Web Mercator XYZ
// tiles, each placed by its three corners transformed into the view CRS (affine per tile – at plot scale the
// residual of the Mercator→TM warp inside one 256 px tile is far below a pixel).
import type { RasterPiece, RasterRequest } from '../contracts/external';
import { fromLonLat, tileToLonLat, tilesForBox, toLonLat, zoomForResolution, type XY } from '../contracts/geo';
import { wmsGetMapUrl } from './ogc';

export function wmsPiece(base: { url: string; layers: string; version?: '1.1.1' | '1.3.0'; format?: string; transparent?: boolean }, req: RasterRequest, attribution: string, cors: boolean): RasterPiece {
  const [a, b, c, d] = req.bbox;
  const w = Math.max(16, Math.min(4096, Math.round(req.width))), h = Math.max(16, Math.min(4096, Math.round(req.height)));
  return { url: wmsGetMapUrl({ ...base, crs: req.crs, bbox: req.bbox, width: w, height: h }), corners: [[a, d], [c, d], [a, b]], cors, attribution };
}

export function xyzPieces(template: (z: number, x: number, y: number) => string, req: RasterRequest, attribution: string, cors: boolean, maxZoom = 19, maxTiles = 64): RasterPiece[] {
  const [a, b, c, d] = req.bbox;
  const ll = ([[a, b], [c, b], [c, d], [a, d]] as XY[]).map(p => toLonLat(req.crs, p));
  const sw: XY = [Math.min(...ll.map(p => p[0])), Math.min(...ll.map(p => p[1]))], ne: XY = [Math.max(...ll.map(p => p[0])), Math.max(...ll.map(p => p[1]))];
  const mpp = (c - a) / Math.max(1, req.width);
  let z = zoomForResolution(mpp, (sw[1] + ne[1]) / 2, maxZoom);
  let tiles = tilesForBox(sw, ne, z);
  while (tiles.length > maxTiles && z > 0) { z--; tiles = tilesForBox(sw, ne, z); }
  return tiles.map(t => {
    const tl = fromLonLat(req.crs, tileToLonLat(t.x, t.y, t.z)), tr = fromLonLat(req.crs, tileToLonLat(t.x + 1, t.y, t.z)), bl = fromLonLat(req.crs, tileToLonLat(t.x, t.y + 1, t.z));
    return { url: template(t.z, t.x, t.y), corners: [tl, tr, bl] as [XY, XY, XY], cors, attribution };
  });
}
