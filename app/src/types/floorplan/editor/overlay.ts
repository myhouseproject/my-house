// Interaction overlay: hover (1 px accent), selection (2 px accent + 30 % tint), live dimensions of the selection
// (wall → facing neighbours, opening → nearest corners, room → edges; walls/openings are clickable driving dims),
// the snap glyph + label + inference guides, and the tool preview.
import type { PlanSolution } from '../../../kernel/api';
import type { DItem, DisplayList, Pt, Snap } from '../../../sdk/ui';
import { ACCENT, add, dist, mul, polygonArea } from '../../../sdk/ui';
import { fmtNum } from '../../../sdk';
import { faceOffset, frame, neighbours, openingOf, roomOf, wallOf } from './plan';
import { opDims, type DimTarget } from './tools/select';

export interface OverlayInput {
  sol: PlanSolution;
  urn(id: string): string;
  selection: string[];
  hover: string | null;
  /** Elements highlighted from outside (IO panel wire hover, frame.highlight). */
  highlight?: string[];
  snap: Snap | null;
  tool: DItem[];
  dim: DimTarget | null;
  locale: 'pl' | 'en';
  mmPerPx: number;
  /** Room separators (stored, not in the solution) – hover and selection outline them. */
  separators?: readonly { id: string; a: Pt; b: Pt }[];
}

const SEL_FILL = 'rgba(30,78,140,0.30)';

export function shapeOf(sol: PlanSolution, id: string, separators: readonly { id: string; a: Pt; b: Pt }[] = []): Pt[] | null {
  const s = separators.find(x => x.id === id);
  return wallOf(sol, id)?.outline ?? openingOf(sol, id)?.gap ?? roomOf(sol, id)?.polygon ?? sol.frozen.find(f => f.id === id)?.footprint ?? (s ? [s.a, s.b] : null);
}

export function buildOverlay(o: OverlayInput): DisplayList {
  const sel: DItem[] = [], dims: DItem[] = [], snaps: DItem[] = [];
  const { sol, locale } = o;
  if (o.hover && !o.selection.includes(o.hover)) { const s = shapeOf(sol, o.hover, o.separators); if (s) sel.push({ k: 'path', pts: s, closed: true, style: { stroke: ACCENT, width: 1 } }); }
  for (const id of o.highlight ?? []) {
    const s = shapeOf(sol, id, o.separators);
    if (s) sel.push({ k: 'path', pts: s, closed: true, style: { fill: 'rgba(217,119,6,0.22)', stroke: '#D97706', width: 2.5, dash: [6, 3] } });
  }
  for (const id of o.selection) {
    const s = shapeOf(sol, id, o.separators);
    if (s) sel.push({ k: 'path', pts: s, closed: true, style: { fill: SEL_FILL, stroke: ACCENT, width: 2 } });
  }
  if (o.selection.length === 1) dims.push(...selectionDims(o));
  if (o.snap) {
    for (const g of o.snap.guides) snaps.push({ k: 'path', pts: [g.a, g.b], style: { stroke: g.color, width: 1, dash: g.dash } });
    snaps.push({ k: 'glyph', at: o.snap.pt, shape: o.snap.glyph, size: 5, color: o.snap.color, label: o.snap.label[locale], fill: true });
  }
  return { layers: [{ id: 'selection', items: sel, pickable: false }, { id: 'dims', items: dims }, { id: 'tool', items: o.tool, pickable: false }, { id: 'snaps', items: snaps, pickable: false }] };
}

/** Live dimensions of the single selected element. Wall/opening dims carry pick ids for direct editing. */
export function selectionDims(o: Pick<OverlayInput, 'sol' | 'selection' | 'urn' | 'locale' | 'dim'>): DItem[] {
  const out: DItem[] = [], { sol, locale } = o, id = o.selection[0];
  const w = wallOf(sol, id);
  if (w) {
    const f = frame(w);
    for (const nb of neighbours(sol, w)) {
      const dimId = `dim:${w.id}:${nb.side}`, editing = o.dim?.id === dimId;
      out.push({ k: 'dim', id: o.urn(dimId), a: nb.at, b: nb.to, offset: 0, text: fmtNum(nb.distance, locale), color: editing ? ACCENT : '#B45309', emphasis: true, ...(editing ? { chips: { moving: o.dim!.moving === 'a' ? 'a' : 'b' } } : {}) });
    }
    const side: -1 | 1 = 1, off = faceOffset(w, side) + 260;
    out.push({ k: 'dim', a: w.a, b: w.b, offset: -off, text: `${fmtNum(f.L, locale)} · ${fmtNum(w.thickness.v, locale)}`, color: '#374151' });
  }
  const op = openingOf(sol, id);
  if (op) {
    for (const d of opDims(sol, op.id)) {
      const host = d.host, hf = frame(host), face = (t: number) => add(add(host.a, mul(hf.dir, t)), mul(hf.n, faceOffset(host, 1)));
      const dimId = `odim:${op.id}:${d.end}`, editing = o.dim?.id === dimId;
      out.push({ k: 'dim', id: o.urn(dimId), a: face(d.from), b: face(d.to), offset: -300, text: fmtNum(d.value, locale) + (d.corner ? ` (${d.corner.split('.')[1]})` : ''), color: editing ? ACCENT : '#B45309', emphasis: true });
    }
  }
  const r = roomOf(sol, id);
  if (r) r.polygon.forEach((a, i, p) => {
    const b = p[(i + 1) % p.length], inward = polygonArea(p) > 0 ? -180 : 180;
    if (dist(a, b) > 250) out.push({ k: 'dim', a, b, offset: inward, text: fmtNum(dist(a, b), locale), color: '#374151' });
  });
  return out;
}
