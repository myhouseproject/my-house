// Site checks (E24-F01-S03, ux-v2 S4b) – the remarks of the Check pane. Pure and recomputed by the engine after every
// command, so they always follow the current placement (architect finding m-k: the editor used to show a remark
// computed once at placement time – 3.51 m – while the drawing showed 3.11 m after a rotation).
//   site.large.<parcel>      a hand-drawn plot over 5 ha is almost always a scale mistake          → To fix (drawing)
//   site.unplaced            context data loaded but the building is not on the map                → To consider
//   site.outside             the footprint crosses the own plot boundary                           → To fix
//   site.boundary.<p>.<e>    distance to boundary e below WT 2026 § 11 (4 m with windows/doors, 3 m without) or below
//                            a setback line, per wall and side (./boundary.ts) – with a simulated "move away" fix → To fix;
//                            "To consider" when an exception may apply but the data do not confirm it
//   site.limit.builtup       built-up share above the local plan's maximum (Land decision 4)                     → To fix
//   site.limit.green         drawn green share below the local plan's minimum (only once anything is drawn)      → To fix
// Texts are English (`text`: title, line break, explanation) with the WT 2026 citation in `basis`; `message` keeps a
// short plain-text copy for legacy consumers.
import type { CheckDef, Problem } from '../../sdk';
import { problemFix } from '../../sdk';
import type { SitePlacement } from '../../contracts/site';
import type { XY } from '../../contracts/geo';
import { sitePart, toPcs } from './compute';
import { fmtArea, LARGE_PLOT_M2, ringArea } from './area';
import { edgeBasis, edgeWhy, fmtM, placementCheck, type EdgeCheck, type Wall , fmtDist } from './boundary';
import type { SitePart } from './model';
import { plotNumbers } from './garden';
import { polygonArea } from '../../contracts/geo';

/** URNs the site uses for its own elements (the editor selects them; remarks are pinned to them). */
export const buildingUrn = (ws: string, comp: string) => `${ws}/${comp}#building`;
export const parcelUrn = (ws: string, comp: string, id: string) => `${ws}/${comp}#parcel-${id}`;

const text = (title: string, body: string) => ({ en: `${title}\n${body}` });
const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;

/**
 * "Move the building away" for side `e`: the move goes from the side's nearest point towards the building (so a corner
 * past the side's ends is handled), then along the side's inward normal; each candidate is simulated with the same check
 * and offered only if it clears this side without a new warning and without leaving the plot.
 */
/** What a "Move away" fix adds beyond the minimum (absorbs the 1 mm rounding of the move). */
export const MOVE_TOLERANCE_MM = 4;

export function awayFix(p: SitePart, footprint: XY[], walls: Wall[] | null, e: EdgeCheck): { de: number; dn: number; by_mm: number } | null {
  if (!p.geo) return null;
  const g = p.geo, x = p.parcels.find(q => q.id === e.parcel);
  if (!x) return null;
  const ring = x.outline.map(q => toPcs(g, x.crs, q)) as XY[];
  const a = ring[e.edge], b = ring[(e.edge + 1) % ring.length];
  const before = placementCheck(p, footprint, walls);
  const bad = new Set(before.edges.filter(q => q.warn).map(q => q.edge));
  const area = ring.reduce((t, q, i) => { const r = ring[(i + 1) % ring.length]; return t + q[0] * r[1] - r[0] * q[1]; }, 0);
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const normal: XY = area > 0 ? [-dy / L, dx / L] : [dy / L, -dx / L];
  const [pb, pq] = e.near, nd = Math.hypot(pb[0] - pq[0], pb[1] - pq[1]);
  const dirs: XY[] = [...(nd > 1 ? [[(pb[0] - pq[0]) / nd, (pb[1] - pq[1]) / nd] as XY] : []), normal];
  for (const d of dirs) {
    // lands at the minimum + MOVE_TOLERANCE_MM (acceptance-5 minor 3: 4.005 m, read as 4.00 m – not 4.01 m)
    const s = e.shortfall_mm + MOVE_TOLERANCE_MM;
    // PCS move → grid move: the building moves by v in PCS, i.e. the origin moves by R(v) in grid metres
    const th = (g.rotationDeg * Math.PI) / 180, ex: XY = [Math.sin(th), Math.cos(th)], ey: XY = [Math.sin(th + Math.PI / 2), Math.cos(th + Math.PI / 2)];
    const v: XY = [d[0] * s / 1000, d[1] * s / 1000];
    const de = r3(v[0] * ex[0] + v[1] * ey[0]), dn = r3(v[0] * ex[1] + v[1] * ey[1]);
    const moved: SitePart = { ...p, geo: { ...g, origin: { ...g.origin, e: g.origin.e + de, n: g.origin.n + dn } } };
    const after = placementCheck(moved, footprint, walls);
    const ok = !after.outside && !after.edges.find(q => q.edge === e.edge)?.warn && after.edges.every(q => !q.warn || bad.has(q.edge));
    if (ok) return { de, dn, by_mm: s };
  }
  return null;
}

export function siteProblems(p: SitePart, comp: string, footprint: XY[] | undefined, opts: { ws?: string; walls?: Wall[] | null; numbers?: PlotNumbers | null } = {}): Problem[] {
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
  const fp = footprint && footprint.length >= 3 ? footprint : null;
  out.push(...limitProblems(p, fp, comp, ws, opts.numbers));
  const c = placementCheck(p, fp, opts.walls);
  if (!c.parcel || !fp) return out;
  const bu = buildingUrn(ws, comp);
  if (c.outside) {
    out.push({ id: 'site.outside', severity: 'error', component: comp, urn: bu, message: 'The building crosses the plot boundary.',
      text: text('The building crosses the plot boundary', 'Move it inside the plot – drag it with "Move building" or use the arrow keys. A wall standing on the boundary is not outside.') });
    return out;
  }
  for (const e of c.edges) {
    if (!e.warn) continue;
    const title = e.onBoundary ? `Building on boundary ${e.edge + 1} – at least ${fmtM(e.required_mm)} m required` : `Building ${fmtDist(e.wall_mm)} m from boundary ${e.edge + 1} – at least ${fmtM(e.required_mm)} m required`;
    const fix = e.consider ? null : awayFix(p, fp, opts.walls ?? null, e);
    const body = `Here ${edgeWhy(e)}.` + (e.consider ? ` ${e.consider}` : '') + (!e.consider && !fix ? ' The plot is too narrow for both minimum distances – check the plan or ask about an exception in the local plan.' : '');
    out.push({
      id: `site.boundary.${e.parcel}.${e.edge}`, severity: e.consider ? 'info' : 'warning', component: comp, urn: bu,
      message: `${title}.`, text: text(title, body), basis: edgeBasis(e),
      ...(fix ? { fix: problemFix(`Move the building ${(Math.ceil(fix.by_mm / 10) / 100).toFixed(2)} m away`, ws, comp, 'site.nudgeGeo', { de: fix.de, dn: fix.dn }) } : {}),
    });
  }
  return out;
}

const pct1 = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString('en-GB')}%`;
const LOCAL_PLAN = { kind: 'regulation' as const, label: 'Local plan (MPZP) or planning decision (WZ) – the limit typed in the plot balance' };
/** Land decision 4: the plot balance against the limits of the local plan. */
export function limitProblems(p: SitePart, fp: XY[] | null, comp: string, ws: string, numbers?: PlotNumbers | null): Problem[] {
  const l = p.limits, n = l ? numbers ?? plotNumbers(p) : null, out: Problem[] = [];
  if (!l || !n?.plot_m2) return out;
  const urn = (id: string) => `${ws}/${comp}#${id}`;
  if (l.builtUpMax_pct !== undefined && fp) {
    const share = (Math.abs(polygonArea(fp)) / 1e6 / n.plot_m2) * 100;
    if (share > l.builtUpMax_pct + 0.05) out.push({ id: 'site.limit.builtup', severity: 'warning', component: comp, urn: urn('building'),
      message: `Built-up share ${pct1(share)} – the local plan allows ${pct1(l.builtUpMax_pct)}.`,
      text: text(`Built-up share ${pct1(share)} – at most ${pct1(l.builtUpMax_pct)} allowed`, `The building covers ${fmtArea(Math.abs(polygonArea(fp)) / 1e6)} of a ${fmtArea(n.plot_m2)} plot. Make the footprint smaller, or check the limit in the local plan.`), basis: LOCAL_PLAN });
  }
  if (l.greenMin_pct !== undefined && n.drawn) {
    const share = (n.green_m2 / n.plot_m2) * 100;
    if (share < l.greenMin_pct - 0.05) out.push({ id: 'site.limit.green', severity: 'warning', component: comp,
      message: `Green area ${pct1(share)} – the local plan asks for at least ${pct1(l.greenMin_pct)}.`,
      text: text(`Green area ${pct1(share)} – at least ${pct1(l.greenMin_pct)} required`, `Lawns and planting beds drawn on the plot: ${fmtArea(n.green_m2)}; at least ${fmtArea((l.greenMin_pct / 100) * n.plot_m2)} needed. Draw more green in the Garden, or less paving.`), basis: LOCAL_PLAN });
  }
  return out;
}

type PlotNumbers = ReturnType<typeof plotNumbers>;
/** The plot balance output (which counts the connected Garden) read back as numbers; null when it is missing. */
export function numbersOfBalance(t: unknown): PlotNumbers | null {
  const rows = (t as { rows?: { id: string; cells: Record<string, unknown> }[] } | undefined)?.rows;
  if (!Array.isArray(rows)) return null;
  const v = (id: string) => { const x = rows.find(r => r.id === id)?.cells.area_m2; return typeof x === 'number' ? x : null; };
  return { plot_m2: v('plot'), green_m2: v('green') ?? 0, paved_m2: v('paved') ?? 0, drawn: v('green') !== null };
}

export const checks: CheckDef[] = [{
  id: 'site.placement',
  run: (ctx, parts, outs) => {
    const s = outs.site as SitePlacement | undefined;
    // the placement in force is the one the site output published (it follows the plan north – ./north)
    const p = sitePart(parts), g = s?.geo;
    const site = p.geo && g ? { ...p, geo: { ...p.geo, origin: { ...g.origin }, rotationDeg: g.rotationDeg } } : p;
    return siteProblems(site, ctx.componentId, s?.footprint as XY[] | undefined, { ws: ctx.workspace, walls: (s?.facades as Wall[] | undefined) ?? null, numbers: numbersOfBalance(outs.balance) });
  },
}];
