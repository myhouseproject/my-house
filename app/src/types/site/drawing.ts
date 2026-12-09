// Site plan (rebuild bug 3): the plot drawn for a sheet – own plot boundaries (bold) with their numbers and areas,
// neighbouring plots, neighbour buildings and roads, the house footprint hatched, its distances to the boundaries of
// the plot it stands on, and a north arrow. Plan coordinates (mm, y down), like the floor plan; 1:500 by default.
import type { Drawing, P } from '../../sdk/drawing';
import { DrawingBuilder } from '../../sdk/drawing';
import { distToSegment, pointInPolygon, polygonArea, trueNorthOnPlanDeg, type XY } from '../../contracts/geo';
import { buildingOf, frameOf, geomPcs, ownParcelsPcs } from './compute';
import { plotLabel, type LevelInput, type SitePart } from './model';

const r1 = (v: number) => Math.round(v * 10) / 10;
const centre = (pts: XY[]): XY => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];
/** Foot of the perpendicular from p onto segment a–b (clamped). */
function foot(p: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return [a[0] + t * dx, a[1] + t * dy];
}

export function siteDrawing(p: SitePart, levels: LevelInput[], ws: string, comp: string, scale = 500): Drawing {
  const b = new DrawingBuilder('pz'), S = scale, pm = (mm: number) => mm * S;
  b.layer('plots', 'Plots').layer('context', 'Surroundings').layer('building', 'Building').layer('dims', 'Dimensions').layer('symbols', 'Symbols');
  const urn = (id: string) => `${ws}/${comp}#${id}`;
  const parcels = ownParcelsPcs(p), house = buildingOf(levels);
  const pts: XY[] = [];
  // neighbour features first (under the plots and the house)
  if (p.geo) for (const f of p.features) {
    const g = geomPcs(p.geo, f);
    if (f.kind === 'building' && g.type === 'polygon') { b.polygon('context', g.coords as P[], { pen: 'thin', fill: '#D9D6D0', pick: urn(f.id), cat: 'structure' }); pts.push(...g.coords); }
    else if ((f.kind === 'road' || f.kind === 'fence') && g.type === 'line') b.polyline('context', g.coords as P[], f.kind === 'fence' ? 'thin' : 'beyond', { pick: urn(f.id) });
    else if (f.kind === 'road' && g.type === 'polygon') b.polygon('context', g.coords as P[], { pen: 'beyond', pick: urn(f.id) });
    else if (f.kind === 'tree' && g.type === 'point') b.circle('context', g.coords as P, 2000, { pen: 'thin', pick: urn(f.id) });
  }
  for (const { x, outline } of parcels) {
    if (outline.length < 3) continue;
    const own = x.role === 'own';
    b.polygon('plots', outline as P[], { pen: own ? 'cut' : 'thin', pick: urn(x.id), cat: 'structure' });
    const c = centre(outline), a = Math.abs(polygonArea(outline)) / 1e6;
    b.text('plots', [c[0], c[1] - pm(2)], plotLabel(x), { size: own ? 3 : 2.2, bold: own, pick: urn(x.id) });
    if (own) b.text('plots', [c[0], c[1] + pm(2.5)], `${a.toLocaleString('en-GB', { maximumFractionDigits: 0 })} m²`, { size: 2, pick: urn(x.id) });
    pts.push(...outline);
  }
  if (house) {
    b.polygon('building', house.outline as P[], { pen: 'cut', hatch: 'masonry', cat: 'structure' });
    pts.push(...house.outline);
    // distance to each boundary of the plot it stands on: from the nearest corner, square to the boundary
    const home = parcels.find(q => q.x.role === 'own' && q.outline.length >= 3 && house.outline.some(pt => pointInPolygon(pt, q.outline)));
    if (home) home.outline.forEach((a, i) => {
      const c = home.outline[(i + 1) % home.outline.length];
      let best: XY | null = null, d = Infinity;
      for (const q of house.outline) { const v = distToSegment(q, a, c); if (v < d) { d = v; best = q; } }
      if (!best || d < 100 || d > 60000) return;
      const f = foot(best, a, c);
      b.dim('dims', best as P, f as P, 0, 'm', { text: (d / 1000).toFixed(2) });
    });
  }
  // north arrow beside the drawing (plan bearing of true north: clockwise from plan up)
  if (pts.length) {
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const nc: P = [Math.max(...xs) + pm(15), Math.min(...ys) + pm(10)];
    const deg = p.geo ? trueNorthOnPlanDeg(frameOf(p.geo)) : 0, t = (deg * Math.PI) / 180;
    const up: P = [Math.sin(t), -Math.cos(t)], rt: P = [Math.cos(t), Math.sin(t)];
    const at = (u: number, r: number): P => [r1(nc[0] + up[0] * pm(u) + rt[0] * pm(r)), r1(nc[1] + up[1] * pm(u) + rt[1] * pm(r))];
    b.circle('symbols', nc, 6, { paper: true, pen: 'thin' });
    b.polygon('symbols', [at(6, 0), at(-4, 2.2), nc, at(-4, -2.2)], { pen: 'thin', fill: '#000', cat: 'annotation' });
    b.text('symbols', at(9, 0), 'N', { size: 3, bold: true });
  }
  return b.drawing({ title: 'Site plan', scale: S });
}
