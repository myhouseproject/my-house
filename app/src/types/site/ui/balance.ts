// "Plot balance" block of the Properties pane (ux-v2 S4b, Site.dc.html; E13-F01-S02 partly): only what can be computed
// from today's data – plot area, building footprint, built-up share, nearest boundary. Biologically active and paved
// shares need surfaces (driveway, terrace, lawn) that no part draws yet: shown as "—" with the reason.
import type { XY } from '../../../contracts/geo';
import { polygonArea } from '../../../contracts/geo';
import type { EdgeCheck } from '../boundary';

export interface BalanceRow { id: string; label: string; value: string; hint?: string; tone?: 'ok' | 'warn' }

const m2 = (v: number) => `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(Math.round(v))} m²`;
const pct = (v: number) => `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(Math.round(v * 10) / 10)}%`;

/** Rows of the balance. `plotPcs` – the own plot in PCS mm (null without a plot), `footprintPcs` – the building. */
export function plotBalance(plotPcs: XY[] | null, footprintPcs: XY[] | null, edges: EdgeCheck[]): BalanceRow[] {
  const plot = plotPcs && plotPcs.length >= 3 ? Math.abs(polygonArea(plotPcs)) / 1e6 : null;
  const foot = footprintPcs && footprintPcs.length >= 3 ? Math.abs(polygonArea(footprintPcs)) / 1e6 : null;
  const near = edges.length ? edges.reduce((a, b) => (b.distance_mm < a.distance_mm ? b : a)) : null;
  // the state follows ANY side that fails; the value then shows the worst violation, not merely the smallest distance
  const worst = edges.filter(e => e.warn).reduce<EdgeCheck | null>((a, b) => (!a || b.shortfall_mm > a.shortfall_mm ? b : a), null);
  const surfaces = 'Not counted yet: driveways, terraces and green areas are not drawn in this project.';
  return [
    { id: 'plot', label: 'Plot area', value: plot !== null ? m2(plot) : '—', ...(plot === null ? { hint: 'Draw the plot or find it on the map.' } : {}) },
    { id: 'footprint', label: 'Building footprint', value: foot !== null ? m2(foot) : '—', ...(foot === null ? { hint: 'Connect a floor plan with outside walls.' } : {}) },
    { id: 'builtup', label: 'Built-up share', value: plot && foot !== null ? pct((foot / plot) * 100) : '—',
      ...(plot && foot !== null ? { hint: 'Compare with the limit of the local plan.' } : { hint: 'Needs the plot and the building.' }) },
    { id: 'green', label: 'Biologically active area', value: '—', hint: surfaces },
    { id: 'paved', label: 'Paved surfaces', value: '—', hint: surfaces },
    worst
      ? { id: 'nearest', label: `Too close: boundary ${worst.edge + 1}`, value: `${(worst.wall_mm / 1000).toFixed(2)} m`, tone: 'warn' as const,
        hint: `At least ${(worst.required_mm / 1000).toFixed(2)} m required${worst.consider ? ' unless an exception applies' : ''} – see Check.` }
      : { id: 'nearest', label: 'Nearest boundary', value: near ? `${(near.distance_mm / 1000).toFixed(2)} m` : '—',
        ...(near ? { tone: 'ok' as const, hint: 'All distances meet the minimum.' } : { hint: 'Place the building on the plot.' }) },
  ];
}
