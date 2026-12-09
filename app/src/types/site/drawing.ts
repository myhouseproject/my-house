// Site plan (rebuild bug 3): the plot drawn for a sheet – own plot boundaries (bold) with their numbers and areas,
// neighbouring plots, neighbour buildings and roads, the house footprint hatched, its distances to the boundaries of
// the plot it stands on, and a north arrow. Plan coordinates (mm, y down), like the floor plan; 1:500 by default.
import type { Drawing, P } from '../../sdk/drawing';
import { DrawingBuilder } from '../../sdk/drawing';
import { polygonArea, trueNorthOnPlanDeg, type XY } from '../../contracts/geo';
import { fmtDist, placementCheck } from './boundary';
import { buildingOf, frameOf, geomPcs, ownParcelsPcs } from './compute';
import { gardenKindOf, plotLabel, type LevelInput, type SitePart } from './model';

/** Garden surfaces on the site plan (Land decision 2), light tints that print. */
const SURFACE_FILL: Record<string, string> = { driveway: '#E2E0DB', paved: '#E2E0DB', path: '#E8E5DF', terrace: '#EAD9BC', lawn: '#E1EED3', planting: '#D3E6C0' };

const centre = (pts: XY[]): XY => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

export function siteDrawing(p: SitePart, levels: LevelInput[], ws: string, comp: string, scale = 500): Drawing {
  const b = new DrawingBuilder('pz'), S = scale, pm = (mm: number) => mm * S;
  b.layer('plots', 'Plots').layer('context', 'Surroundings').layer('building', 'Building').layer('dims', 'Dimensions').layer('symbols', 'Symbols');
  const urn = (id: string) => `${ws}/${comp}#${id}`, plotUrn = (id: string) => urn(`parcel-${id}`);
  // a site not placed on the map has nothing to show beyond the floor plan itself
  if (!p.geo) return b.drawing({ title: 'Site plan', scale: S });
  const parcels = ownParcelsPcs(p), house = buildingOf(levels);
  const pts: XY[] = [];
  // neighbour features first (under the plots and the house)
  for (const f of p.features) {
    const g = geomPcs(p.geo, f);
    if (f.kind === 'building' && g.type === 'polygon') { b.polygon('context', g.coords as P[], { pen: 'thin', fill: '#D9D6D0', pick: urn(f.id), cat: 'structure' }); pts.push(...g.coords); }
    else if (g.type === 'polygon' && gardenKindOf(f) && SURFACE_FILL[gardenKindOf(f)!]) b.polygon('context', g.coords as P[], { pen: 'thin', fill: SURFACE_FILL[gardenKindOf(f)!], pick: urn(f.id) });   // garden (Land 2)
    else if ((f.kind === 'road' || f.kind === 'fence') && g.type === 'line') b.polyline('context', g.coords as P[], f.kind === 'fence' ? 'thin' : 'beyond', { pick: urn(f.id) });
    else if (f.kind === 'road' && g.type === 'polygon') b.polygon('context', g.coords as P[], { pen: 'beyond', pick: urn(f.id) });
    else if (f.kind === 'tree' && g.type === 'point') b.circle('context', g.coords as P, 2000, { pen: 'thin', pick: urn(f.id) });
  }
  for (const { x, outline } of parcels) {
    if (outline.length < 3) continue;
    const own = x.role === 'own';
    b.polygon('plots', outline as P[], { pen: own ? 'cut' : 'thin', pick: plotUrn(x.id), cat: 'structure' });
    const c = centre(outline), a = Math.abs(polygonArea(outline)) / 1e6;
    b.text('plots', [c[0], c[1] - pm(2)], plotLabel(x), { size: own ? 3 : 2.2, bold: own, pick: plotUrn(x.id) });
    if (own) b.text('plots', [c[0], c[1] + pm(2.5)], `${a.toLocaleString('en-GB', { maximumFractionDigits: 0 })} m²`, { size: 2, pick: plotUrn(x.id) });
    pts.push(...outline);
  }
  if (house) {
    b.polygon('building', house.outline as P[], { pen: 'cut', hatch: 'masonry', pick: `${ws}/${comp}#building`, cat: 'structure' });
    pts.push(...house.outline);
    // distance to each side of the plot it stands on: the same plot, closest points and figures as the placement check
    for (const e of placementCheck(p, house.outline).edges) {
      if (e.distance_mm < 100 || e.distance_mm > 60000) continue;
      b.dim('dims', e.near[0] as P, e.near[1] as P, 0, 'm', { text: fmtDist(e.distance_mm) });
    }
  }
  // north arrow beside the drawing (plan bearing of true north: clockwise from plan up)
  if (pts.length) {
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const nc: P = [Math.max(...xs) + pm(15), Math.min(...ys) + pm(10)];
    b.northArrow('symbols', nc, trueNorthOnPlanDeg(frameOf(p.geo)), pm);
  }
  return b.drawing({ title: 'Site plan', scale: S });
}
