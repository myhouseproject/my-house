// Site plan (rebuild bug 3): the plot drawn for a sheet – own plot boundaries (bold) with their numbers and areas,
// neighbouring plots, neighbour buildings and roads, the house footprint hatched, its distances to the boundaries of
// the plot it stands on, and a north arrow. Plan coordinates (mm, y down) turned so that north points up – the way a
// site plan is drawn (round 8: the house turned on its plot put north to the left of the sheet); 1:500 by default.
import type { Drawing, P } from '../../sdk/drawing';
import { DrawingBuilder } from '../../sdk/drawing';
import { polygonArea, trueNorthOnPlanDeg, type XY } from '../../contracts/geo';
import { fmtDist, placementCheck } from './boundary';
import { buildingOf, frameOf, geomPcs, ownParcelsPcs } from './compute';
import { gardenKindOf, plotLabel, type LevelInput, type SitePart } from './model';

/** Garden surfaces on the site plan (Land decision 2), light tints that print. */
const SURFACE_FILL: Record<string, string> = { driveway: '#E2E0DB', paved: '#E2E0DB', path: '#E8E5DF', terrace: '#EAD9BC', lawn: '#E1EED3', planting: '#D3E6C0' };

const centre = (pts: XY[]): XY => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

/** A context feature already in project coordinates – from the Surroundings and Garden items (SiteFeatures). */
export interface PcsFeature { urn: string; kind: string; geometry: { type: 'polygon' | 'line' | 'point'; coords: unknown }; attrs?: Record<string, string>; source?: { policy?: string; connector?: string } }

export function siteDrawing(p: SitePart, levels: LevelInput[], ws: string, comp: string, scale = 500, context: PcsFeature[] = []): Drawing {
  const b = new DrawingBuilder('pz'), S = scale, pm = (mm: number) => mm * S;
  b.layer('plots', 'Plots').layer('context', 'Surroundings').layer('building', 'Building').layer('dims', 'Dimensions').layer('symbols', 'Symbols');
  const urn = (id: string) => `${ws}/${comp}#${id}`, plotUrn = (id: string) => urn(`parcel-${id}`);
  // a site not placed on the map has nothing to show beyond the floor plan itself
  if (!p.geo) return b.drawing({ title: 'Site plan', scale: S });
  // north up: plan points turn counter-clockwise by the plan bearing of true north
  const north = trueNorthOnPlanDeg(frameOf(p.geo)), a = (-north * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const R = (q: readonly number[]): P => [q[0] * ca - q[1] * sa, q[0] * sa + q[1] * ca], Rs = (qs: readonly (readonly number[])[]) => qs.map(R);
  const parcels = ownParcelsPcs(p).map(x => ({ ...x, outline: Rs(x.outline) })), house0 = buildingOf(levels), house = house0 && { outline: Rs(house0.outline) };
  const pts: XY[] = [];
  // neighbour features first (under the plots and the house)
  // the Plot's own features (a project not split into Land items yet), then the connected Surroundings and Garden
  const feats: { pick: string; kind: string; g: { type: string; coords: unknown }; surface: string | null }[] = [
    ...p.features.map(f => ({ pick: urn(f.id), kind: f.kind, g: geomPcs(p.geo!, f), surface: gardenKindOf(f) })),
    ...context.filter(f => f && f.geometry && typeof f.urn === 'string').map(f => ({ pick: f.urn, kind: f.kind, g: f.geometry, surface: gardenKindOf(f) })),
  ];
  for (const { pick, kind, g: g0, surface } of feats) {
    const g = { type: g0.type, coords: g0.type === 'point' ? R(g0.coords as P) : Rs(g0.coords as P[]) };
    const cs = g.coords as P[];
    if (kind === 'building' && g.type === 'polygon') { b.polygon('context', cs, { pen: 'thin', fill: '#D9D6D0', pick, cat: 'structure' }); pts.push(...cs); }
    else if (g.type === 'polygon' && surface && SURFACE_FILL[surface]) b.polygon('context', cs, { pen: 'thin', fill: SURFACE_FILL[surface], pick });   // garden (Land 2)
    else if ((kind === 'road' || kind === 'fence') && g.type === 'line') b.polyline('context', cs, kind === 'fence' ? 'thin' : 'beyond', { pick });
    else if (kind === 'road' && g.type === 'polygon') b.polygon('context', cs, { pen: 'beyond', pick });
    else if (kind === 'tree' && g.type === 'point') b.circle('context', g.coords as P, 2000, { pen: 'thin', pick });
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
    for (const e of placementCheck(p, house0!.outline).edges) {
      if (e.distance_mm < 100 || e.distance_mm > 60000) continue;
      b.dim('dims', R(e.near[0]), R(e.near[1]), 0, 'm', { text: fmtDist(e.distance_mm) });
    }
  }
  // north arrow beside the drawing, pointing up (the drawing is turned north-up)
  if (pts.length) {
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const nc: P = [Math.max(...xs) + pm(15), Math.min(...ys) + pm(10)];
    b.northArrow('symbols', nc, 0, pm);
  }
  return b.drawing({ title: 'Site plan', scale: S });
}
