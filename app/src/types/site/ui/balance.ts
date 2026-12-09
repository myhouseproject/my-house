// "Plot balance" block of the Properties pane (ux-v2 S4b, Site.dc.html; Land decision 4, 2026-12-09): plot area, building
// footprint, built-up share, green (biologically active) and paved areas from the garden drawn in Land, nearest boundary –
// each share against the limit of the local plan when one is typed.
import type { XY } from '../../../contracts/geo';
import { polygonArea } from '../../../contracts/geo';
import { fmtDist, type EdgeCheck } from '../boundary';

export interface BalanceRow { id: string; label: string; value: string; hint?: string; tone?: 'ok' | 'warn' }

const m2 = (v: number) => `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(Math.round(v))} m²`;
const pct = (v: number) => `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(Math.round(v * 10) / 10)}%`;

/** Rows of the balance. `plotPcs` – the own plot in PCS mm (null without a plot), `footprintPcs` – the building. */
/** `plot_m2`: all own plots together (plotNumbers) – the same base as the Check remarks; the ring is the fallback. */
export interface BalanceGarden { paved_m2: number; green_m2: number; drawn: boolean; plot_m2?: number | null }
export interface BalanceLimits { builtUpMax_pct?: number; greenMin_pct?: number }
export function plotBalance(plotPcs: XY[] | null, footprintPcs: XY[] | null, edges: EdgeCheck[], garden: BalanceGarden = { paved_m2: 0, green_m2: 0, drawn: false }, limits: BalanceLimits = {}): BalanceRow[] {
  const plot = garden.plot_m2 ? garden.plot_m2 : plotPcs && plotPcs.length >= 3 ? Math.abs(polygonArea(plotPcs)) / 1e6 : null;
  const foot = footprintPcs && footprintPcs.length >= 3 ? Math.abs(polygonArea(footprintPcs)) / 1e6 : null;
  const near = edges.length ? edges.reduce((a, b) => (b.distance_mm < a.distance_mm ? b : a)) : null;
  // the state follows ANY side that fails; the value then shows the worst violation, not merely the smallest distance
  const worst = edges.filter(e => e.warn).reduce<EdgeCheck | null>((a, b) => (!a || b.shortfall_mm > a.shortfall_mm ? b : a), null);
  const surfaces = 'Draw lawns, beds, the driveway and the terrace in the Garden tab – the areas are counted here.';
  const share = (m2: number) => (plot ? (m2 / plot) * 100 : null);
  const built = plot && foot !== null ? (foot / plot) * 100 : null, green = garden.drawn ? share(garden.green_m2) : null, paved = garden.drawn ? share(garden.paved_m2) : null;
  const bMax = limits.builtUpMax_pct, gMin = limits.greenMin_pct;
  return [
    { id: 'plot', label: 'Plot area', value: plot !== null ? m2(plot) : '—', ...(plot === null ? { hint: 'Draw the plot or find it on the map.' } : {}) },
    { id: 'footprint', label: 'Building footprint', value: foot !== null ? m2(foot) : '—', ...(foot === null ? { hint: 'Connect a floor plan with outside walls.' } : {}) },
    { id: 'builtup', label: 'Built-up share', value: built !== null ? pct(built) : '—',
      ...(built === null ? { hint: 'Needs the plot and the building.' }
        : bMax === undefined ? { hint: 'Type the limit of the local plan below to check it.' }
        : built > bMax + 0.05 ? { tone: 'warn' as const, hint: `At most ${pct(bMax)} allowed by the local plan.` } : { tone: 'ok' as const, hint: `Within the local plan's ${pct(bMax)}.` }) },
    { id: 'green', label: 'Green area (biologically active)', value: green !== null ? `${m2(garden.green_m2)} · ${pct(green)}` : '—',
      ...(green === null ? { hint: plot ? surfaces : 'Needs the plot.' }
        : gMin === undefined ? { hint: 'Lawns and planting beds. Type the minimum of the local plan below to check it.' }
        : green < gMin - 0.05 ? { tone: 'warn' as const, hint: `At least ${pct(gMin)} (${m2((gMin / 100) * plot!)}) required by the local plan.` } : { tone: 'ok' as const, hint: `At least ${pct(gMin)} required – met.` }) },
    { id: 'paved', label: 'Paved surfaces', value: paved !== null ? `${m2(garden.paved_m2)} · ${pct(paved)}` : '—', hint: paved !== null ? 'Driveway, paths and terrace.' : plot ? surfaces : 'Needs the plot.' },
    worst
      ? { id: 'nearest', label: `Too close: boundary ${worst.edge + 1}`, value: `${fmtDist(worst.wall_mm)} m`, tone: 'warn' as const,
        hint: `At least ${(worst.required_mm / 1000).toFixed(2)} m required${worst.consider ? ' unless an exception applies' : ''} – see Check.` }
      : { id: 'nearest', label: 'Nearest boundary', value: near ? `${fmtDist(near.distance_mm)} m` : '—',
        ...(near ? { tone: 'ok' as const, hint: 'All distances meet the minimum.' } : { hint: 'Place the building on the plot.' }) },
  ];
}
