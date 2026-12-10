// The plot under the walls (Land decision 1, 2026-12-09): the floor plan draws the plot it stands on – own and
// neighbouring plots, building lines, neighbouring buildings, roads, drives, terraces, lawns, trees, fences – as a
// locked, non-pickable layer under the rooms, so a couple draws the house right on their land. Read tolerantly from
// the inputs 'site' (SitePlacement@^1) and 'siteFeatures' (SiteFeatures@^1); everything is already in project
// coordinates (the plan's own mm), so nothing is transformed here. No output of the plan depends on these ports.
import type { ResolvedInputs } from '../../../sdk';
import type { DItem, Pt } from '../../../sdk/ui';

export const PLOT_PORTS = ['site', 'siteFeatures'] as const;
/** Ports drawn by the editor only, never fed to the plan's solver: the plot and the building model (stairs). */
const VIEW_PORTS: readonly string[] = [...PLOT_PORTS, 'building'];
type Ring = Pt[];
const ring = (v: unknown): v is Ring => Array.isArray(v) && v.length >= 2 && v.every(p => Array.isArray(p) && p.length >= 2 && p.every(n => typeof n === 'number' && Number.isFinite(n)));
const first = (inputs: ResolvedInputs, port: string) => inputs[port]?.[0]?.payload as Record<string, unknown> | undefined;

/** Fill and outline by what a surface is (feature kind + attrs.surface). */
const SURFACE: Record<string, { fill: string; stroke: string }> = {
  terrace: { fill: '#E8D3B0', stroke: '#B08A57' },
  paved: { fill: '#DEDCD6', stroke: '#A6A29A' },
  driveway: { fill: '#DEDCD6', stroke: '#A6A29A' },
  path: { fill: '#E6E2DA', stroke: '#B3ADA2' },
  lawn: { fill: '#DCEBC8', stroke: '#9DBB7A' },
  planting: { fill: '#C9E0B0', stroke: '#7FA35A' },
  water: { fill: '#D4E6F2', stroke: '#7FA9C6' },
  building: { fill: '#E9E5DD', stroke: '#8F887C' },
  road: { fill: '#E4E2DE', stroke: '#B8B4AC' },
};
const surfaceOf = (f: { kind?: string; attrs?: Record<string, string> }) =>
  SURFACE[f.attrs?.surface ?? ''] ?? (f.kind === 'building' ? SURFACE.building : f.kind === 'road' ? SURFACE.road : f.kind === 'water' ? SURFACE.water : null);

export interface PlotView { items: DItem[]; box: [number, number, number, number] | null; edges: [Pt, Pt][]; hasPlot: boolean }

/** Display items (bottom to top: surfaces, neighbour plots, own plot, building lines, trees) and the snap edges. */
export function plotView(inputs: ResolvedInputs): PlotView {
  const site = first(inputs, 'site');
  // the Surroundings and the Garden each publish their features (Land split, 2026-12-10)
  const feats = { features: (inputs.siteFeatures ?? []).flatMap(x => { const f = (x.payload as { features?: unknown[] } | null)?.features; return Array.isArray(f) ? f : []; }) };
  const surfaces: DItem[] = [], lines: DItem[] = [], top: DItem[] = [], edges: [Pt, Pt][] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (r: Ring) => { for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } };
  const addEdges = (r: Ring, closed: boolean) => { for (let i = 0; i < r.length - (closed ? 0 : 1); i++) edges.push([r[i], r[(i + 1) % r.length]]); };

  for (const f of (Array.isArray(feats?.features) ? feats!.features : []) as { kind?: string; attrs?: Record<string, string>; geometry?: { type?: string; coords?: unknown } }[]) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'polygon' && ring(g.coords) && !(g as { holes?: unknown[] }).holes?.length) {   // holes: not drawn yet (no even-odd paths)
      const s = surfaceOf(f);
      if (!s) continue;
      surfaces.push({ k: 'path', pts: g.coords, closed: true, style: { fill: s.fill, stroke: s.stroke, width: 1 } });
    } else if (g.type === 'line' && ring(g.coords)) {
      const fence = f.kind === 'fence' || f.attrs?.surface === 'fence';
      lines.push({ k: 'path', pts: g.coords, style: fence ? { stroke: '#6B5B45', width: 1.5, dash: [6, 3] } : { stroke: '#B8B4AC', width: 1 } });
      if (fence) addEdges(g.coords, false);
    } else if (g.type === 'point' && Array.isArray(g.coords) && f.kind === 'tree') {
      top.push({ k: 'glyph', at: g.coords as Pt, shape: 'dot', size: 7, color: 'rgba(77,124,58,0.55)' });
    }
  }

  let hasPlot = false;
  const parcels = (Array.isArray(site?.parcels) ? site!.parcels : []) as { outline?: unknown; role?: string }[];
  for (const p of [...parcels].sort((a, b) => (a.role === 'own' ? 1 : 0) - (b.role === 'own' ? 1 : 0))) {
    if (!ring(p.outline) || p.outline.length < 3) continue;
    const own = p.role !== 'neighbour';
    lines.push({ k: 'path', pts: p.outline, closed: true, style: own ? { stroke: '#C2410C', width: 2 } : { stroke: '#9CA3AF', width: 1, dash: [6, 4] } });
    if (own) { hasPlot = true; grow(p.outline); addEdges(p.outline, true); }
  }
  for (const s of (Array.isArray(site?.setbacks) ? site!.setbacks : []) as { line?: unknown[] }[])
    for (const l of Array.isArray(s.line) ? s.line : []) if (ring(l)) { lines.push({ k: 'path', pts: l, closed: true, style: { stroke: '#D97706', width: 1, dash: [10, 4, 2, 4] } }); addEdges(l, true); }

  const items = [...surfaces, ...lines, ...top];
  return { items, box: hasPlot ? [x0, y0, x1, y1] : null, edges, hasPlot };
}

/** Inputs the plan's own solve reads (the plot ports are left out so a change on the plot never re-solves the plan). */
export function planInputs(inputs: ResolvedInputs): ResolvedInputs {
  const out: ResolvedInputs = {};
  for (const [k, v] of Object.entries(inputs)) if (!VIEW_PORTS.includes(k)) out[k] = v;
  return out;
}

/** The Land part of the project that can feed this plan, and the connectors to add for the ports still empty. */
export function plotConnectors(project: { components: Record<string, { component: { id: string; type: { id: string }; lifecycle: { deleted?: unknown } } }> } | undefined,
  connectors: { id: string; target: { port: string }; source?: { component?: string } }[]): { source: string; add: { id: string; target: { port: string }; source: { component: string; port: string }; policy: 'live' }[] } | null {
  // the Plot this plan already reads; otherwise the first one in the project. Since the Land split (2026-12-10) the
  // surroundings and the garden are their own items: every live one feeds 'siteFeatures'.
  const live = Object.values(project?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
  const wired = (connectors as { target: { port: string }; source?: { component?: string } }[]).find(k => k.target.port === 'site' && k.source?.component)?.source?.component;
  const land = wired ?? live.find(c => c.component.type.id === 'myhouse.site')?.component.id;
  if (!land) return null;
  const taken = new Set(connectors.map(k => k.id));
  const want: [string, string, string][] = [['site', land, 'site'],
    ...live.filter(c => c.component.type.id === 'myhouse.surroundings' || c.component.type.id === 'myhouse.garden').map(c => ['siteFeatures', c.component.id, 'features'] as [string, string, string])];
  const add = want
    .filter(([port, src]) => !connectors.some(k => k.target.port === port && (port === 'site' || k.source?.component === src)))
    .map(([port, src, from]) => {
      let id = `c-${port}`, n = 2;
      while (taken.has(id)) id = `c-${port}-${n++}`;
      taken.add(id);
      return { id, target: { port }, source: { component: src, port: from }, policy: 'live' as const };
    });
  return { source: land, add };
}

/** The connector that brings the building model's stairs to this plan: from the model part that reads this plan's
 *  storey (so the plan and the model agree on the level ids), when the 'building' port is still empty. */
export function stairConnector(project: { components: Record<string, { component: { id: string; type: { id: string }; lifecycle: { deleted?: unknown }; connectors?: { source?: { component?: string } }[] } }> } | undefined,
  plan: string, connectors: { id: string; target: { port: string } }[]): { id: string; target: { port: string }; source: { component: string; port: string }; policy: 'live' } | null {
  if (connectors.some(k => k.target.port === 'building')) return null;
  const model = Object.values(project?.components ?? {}).find(c => c.component.type.id === 'myhouse.model' && !c.component.lifecycle.deleted && (c.component.connectors ?? []).some(k => k.source?.component === plan));
  if (!model) return null;
  const taken = new Set(connectors.map(k => k.id));
  let id = 'c-building', n = 2;
  while (taken.has(id)) id = `c-building-${n++}`;
  return { id, target: { port: 'building' }, source: { component: model.component.id, port: 'building' }, policy: 'live' };
}
