// Site checks (E24-F01-S03, ux-v2 S4b) – the remarks of the Check pane. Pure and recomputed by the engine after every
// command, so they always follow the current placement (architect finding m-k: the editor used to show a remark
// computed once at placement time – 3.51 m – while the drawing showed 3.11 m after a rotation).
//   site.large.<parcel>      a hand-drawn plot over 5 ha is almost always a scale mistake          → To fix (drawing)
//   site.unplaced            context data loaded but the building is not on the map                → To consider
//   site.outside             the footprint crosses the own plot boundary                           → To fix
//   site.boundary.<p>.<e>    distance to boundary e below WT 2026 § 11 (4 m with windows/doors, 3 m without) or below
//                            a setback line drawn for the plot – with a one-click "move away" fix   → To fix
// Texts are English (`text`: title, line break, explanation) with the WT 2026 citation in `basis`; `message` keeps a
// short plain-text copy for legacy consumers.
import type { CheckDef, Problem } from '../../sdk';
import { problemFix } from '../../sdk';
import type { SitePlacement } from '../../contracts/site';
import { transform, type XY } from '../../contracts/geo';
import { sitePart } from './compute';
import { fmtArea, LARGE_PLOT_M2, ringArea } from './manual';
import { edgeBasis, edgeWhy, fmtM, placementCheck, type OpeningLite } from './placement';
import type { SitePart } from './model';

/** URNs the site uses for its own elements (the editor selects them; remarks are pinned to them). */
export const buildingUrn = (ws: string, comp: string) => `${ws}/${comp}#building`;
export const parcelUrn = (ws: string, comp: string, id: string) => `${ws}/${comp}#parcel-${id}`;

const text = (title: string, body: string) => ({ en: `${title}\n${body}` });

/** Grid move (metres E/N) that takes the footprint `need_mm` further from edge `edge` of the own parcel (inward). */
function awayFrom(p: SitePart, parcel: string, edge: number, need_mm: number): { de: number; dn: number } | null {
  const x = p.parcels.find(q => q.id === parcel);
  if (!x || !p.geo) return null;
  const ring = x.outline.map(q => (x.crs === p.geo!.crs ? q : transform(x.crs, p.geo!.crs, q))) as XY[];
  const a = ring[edge], b = ring[(edge + 1) % ring.length];
  if (!a || !b) return null;
  const area = ring.reduce((s, q, i) => { const r = ring[(i + 1) % ring.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0);
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const nx = (area > 0 ? -dy : dy) / L, ny = (area > 0 ? dx : -dx) / L;   // inward normal
  const m = need_mm / 1000 + 0.01;
  return { de: Math.round(nx * m * 1000) / 1000 + 0, dn: Math.round(ny * m * 1000) / 1000 + 0 };
}

export function siteProblems(p: SitePart, comp: string, footprint: XY[] | undefined, opts: { ws?: string; openings?: OpeningLite[] | null } = {}): Problem[] {
  const ws = opts.ws ?? 'local';
  const out: Problem[] = [];
  for (const x of p.parcels.filter(q => q.role === 'own')) {
    const a = ringArea(x.outline as XY[]);
    if (a > LARGE_PLOT_M2) {
      const name = x.number ?? x.id;
      out.push({ id: `site.large.${x.id}`, severity: 'warning', component: comp, urn: parcelUrn(ws, comp, x.id),
        message: `Plot ${name} is ${fmtArea(a)} – over 5 ha for a house plot.`,
        text: text(`Plot ${name} is ${fmtArea(a)} – over 5 ha for a house plot`, 'Check the scale of the outline: draw it in metres (type the sides or use "Plot by size", e.g. 25 × 40 m).') });
    }
  }
  if (!p.geo && (p.parcels.length || p.features.length)) out.push({ id: 'site.unplaced', severity: 'info', component: comp,
    message: 'The building is not on the map yet.', text: text('The building is not on the map yet', 'Place it on the plot to check the distances to the boundaries.'),
    basis: { kind: 'practice', label: 'Good practice, not a regulation' } });
  const c = placementCheck(p, footprint && footprint.length >= 3 ? footprint : null, opts.openings);
  if (!c.parcel) return out;
  const bu = buildingUrn(ws, comp);
  if (c.outside) {
    out.push({ id: 'site.outside', severity: 'error', component: comp, urn: bu, message: 'The building crosses the plot boundary.',
      text: text('The building crosses the plot boundary', 'Move it inside the plot – drag it with "Move building" or use the arrow keys.') });
    return out;
  }
  for (const e of c.edges) {
    if (!e.warn) continue;
    const short = e.required_mm - e.distance_mm;
    const move = awayFrom(p, e.parcel, e.edge, short);
    const title = `Building ${fmtM(e.distance_mm)} m from boundary ${e.edge + 1} – at least ${fmtM(e.required_mm)} m required`;
    out.push({
      id: `site.boundary.${e.parcel}.${e.edge}`, severity: 'warning', component: comp, urn: bu,
      message: `${title}.`,
      text: text(title, `Here ${edgeWhy(e)}. Exceptions (WT 2026 §11 ust. 3): the local plan allows building closer, or the wall stands on the boundary.`),
      basis: edgeBasis(e),
      ...(move ? { fix: problemFix(`Move the building ${fmtM(short + 10)} m away`, ws, comp, 'site.nudgeGeo', move) } : {}),
    });
  }
  return out;
}

type SiteOut = SitePlacement & { footprintOpenings?: OpeningLite[] };
export const checks: CheckDef[] = [{
  id: 'site.placement',
  run: (ctx, parts, outs) => {
    const s = outs.site as SiteOut | undefined;
    return siteProblems(sitePart(parts), ctx.componentId, s?.footprint as XY[] | undefined, { ws: ctx.workspace, openings: s?.footprintOpenings ?? null });
  },
}];
