// Elevation / plan view of one surface as a display list (sdk/ui): world x = u, world y = −v (screen y points down).
// Pure – unit-testable and shared by the editor canvas and snapshot tests.
import type { DisplayList, DItem, Layer } from '../../sdk/ui/display';
import type { P, Piece, Ring, SurfaceLayout } from '../../kernel/tiles';
import { apply, bboxOf, invert, visibleTile } from '../../kernel/tiles';
import type { BandDesign, SurfaceDesign } from './model';
import type { ProductRec, SurfaceRec } from './engine';

export const W = (p: P): P => [p[0], -p[1]];
export const fromW = (p: P): P => [p[0], -p[1]];
const ring = (r: Ring) => r.map(W);

export const TINT = { cut: '#F5D9A6', small: '#F3B4AA', smallHatch: '#B42318', full: '#F3F0EA', hole: '#FFFFFF', outline: '#1F2937', ghost: '#7C3AED', origin: '#1E4E8C' };

export interface SceneOptions {
  labels: boolean;
  products: readonly ProductRec[];
  selectedBand?: string;
  hover?: string;
  /** Ghost outlines (optimise preview / review: layout with the accepted geometry). */
  ghost?: { pieces: Piece[]; outline?: Ring; label: string };
}

/** Snap lines (u and v values) for the start point: outline corners, opening edges and centres, the surface centre,
 *  service points projected onto the surface. */
export function snapLines(rec: SurfaceRec, points: readonly { u: number; v: number; label: string }[] = []): { u: { at: number; label: string }[]; v: { at: number; label: string }[] } {
  const u: { at: number; label: string }[] = [], v: { at: number; label: string }[] = [];
  const b = bboxOf(rec.outline);
  u.push({ at: b[0], label: 'narożnik' }, { at: b[2], label: 'narożnik' }, { at: (b[0] + b[2]) / 2, label: 'środek ściany' });
  v.push({ at: b[1], label: 'posadzka' }, { at: b[3], label: 'góra' }, { at: (b[1] + b[3]) / 2, label: 'środek wysokości' });
  rec.holes.forEach((h, i) => {
    const hb = bboxOf(h), name = rec.openings[i]?.urn.split('#').pop() ?? `otwór ${i + 1}`;
    u.push({ at: hb[0], label: `${name} – krawędź` }, { at: hb[2], label: `${name} – krawędź` }, { at: (hb[0] + hb[2]) / 2, label: `${name} – oś` });
    v.push({ at: hb[1], label: `${name} – dół` }, { at: hb[3], label: `${name} – góra` });
  });
  for (const p of points) { u.push({ at: p.u, label: `${p.label} – oś` }); v.push({ at: p.v, label: p.label }); }
  return { u, v };
}

/** Service points (plan position + height) projected into a surface frame (needs frame3d). */
export function projectPoints(rec: SurfaceRec, pts: readonly { urn: string; kind: string; position: [number, number]; height_mm: number; surface?: string }[]): { u: number; v: number; label: string }[] {
  const f = rec.frame3d;
  if (!f) return [];
  const out: { u: number; v: number; label: string }[] = [];
  for (const p of pts) {
    if (p.surface && p.surface !== rec.urn && p.surface.split('#').pop() !== rec.urn.split('#').pop()) continue;
    const d = [p.position[0] - f.origin[0], p.position[1] - f.origin[1], p.height_mm - f.origin[2]];
    const n = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2], f.u[0] * f.v[1] - f.u[1] * f.v[0]];
    const dist = Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
    if (!p.surface && dist > 300) continue;                       // not on this wall
    const uu = d[0] * f.u[0] + d[1] * f.u[1] + d[2] * f.u[2], vv = d[0] * f.v[0] + d[1] * f.v[1] + d[2] * f.v[2];
    out.push({ u: Math.round(uu * 10) / 10, v: Math.round(vv * 10) / 10, label: `${p.kind} ${p.urn.split('#').pop()}` });
  }
  return out;
}

function visible(p: Piece, band: BandDesign | undefined, prod: ProductRec | undefined): Ring[] {
  const j = band?.joint.width_mm ?? 0;
  if (!prod?.length_mm || !prod.width_mm || j <= 0) return [p.shape.outer];
  const full: [number, number] = [prod.length_mm + j, prod.width_mm + j];
  if (p.full) {
    const back = invert(p.toTile), hj = j / 2;
    return [[[hj, hj], [full[0] - hj, hj], [full[0] - hj, full[1] - hj], [hj, full[1] - hj]].map(q => apply(back, q as P))];
  }
  return visibleTile(p, j, full).map(s => s.outer);
}

export function buildScene(rec: SurfaceRec, design: SurfaceDesign | undefined, layout: SurfaceLayout | undefined, o: SceneOptions): DisplayList {
  const base: DItem[] = [], joints: DItem[] = [], tiles: DItem[] = [], cuts: DItem[] = [], labels: DItem[] = [], holes: DItem[] = [], dims: DItem[] = [], bands: DItem[] = [];
  for (const s of layout?.region ?? []) base.push({ k: 'path', pts: ring(s.outer), holes: s.holes.map(ring), closed: true, style: { fill: '#FFFFFF' } });
  const b = bboxOf(rec.outline);
  if (layout && design) layout.bands.forEach((bl, i) => {
    const bd = design.bands[i], prod = o.products.find(p => p.id === bd?.product);
    const paintLike = !bl.pieces.length;
    for (const s of bl.region) (paintLike ? tiles : joints).push({ k: 'path', id: `band:${bd?.id}`, pts: ring(s.outer), holes: s.holes.map(ring), closed: true,
      style: { fill: paintLike ? (prod?.color ?? '#F4F1EA') : (bd?.joint.color ?? '#B8B2A7'), ...(paintLike && bd?.kind === 'plaster' ? { hatch: { kind: 'dots', color: '#9CA3AF', spacing: 9 } } : {}) } });
    const tileFill = prod?.color ?? TINT.full;
    for (const p of bl.pieces) {
      const vis = visible(p, bd, prod), fill = p.full ? tileFill : p.small ? TINT.small : TINT.cut;
      for (const r of vis) (p.full ? tiles : cuts).push({ k: 'path', id: `piece:${bd?.id}:${p.id}`, pts: ring(r), closed: true,
        style: { fill, stroke: o.hover === p.id ? TINT.origin : undefined, width: o.hover === p.id ? 2 : undefined, ...(p.small ? { hatch: { kind: 'diagonal', color: TINT.smallHatch, spacing: 6 } } : {}) } });
      if (!p.full && o.labels && p.label) {
        const pb = bboxOf(p.shape.outer);
        labels.push({ k: 'text', at: W([(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2]), text: p.small ? `⚠${p.label}` : p.label, size: 10, sizeMm: Math.min(60, Math.min(pb[2] - pb[0], pb[3] - pb[1]) * 0.35), color: p.small ? '#7A1C10' : '#5B4512', weight: 600, anchor: 'middle', baseline: 'middle' });
      }
    }
    if (bd && design.bands.length > 1 && bd.to_mm < b[3] && bd.to_mm > b[1]) {
      bands.push({ k: 'path', pts: [W([b[0] - 150, bd.to_mm]), W([b[2] + 150, bd.to_mm])], style: { stroke: '#374151', width: 1.5, dash: [8, 4] } });
      bands.push({ k: 'text', at: W([b[2] + 170, bd.to_mm]), text: `${Math.round(bd.to_mm)}`, size: 11, color: '#374151', anchor: 'start', baseline: 'middle' });
    }
  });
  rec.holes.forEach((h, i) => {
    holes.push({ k: 'path', id: `hole:${i}`, pts: ring(h), closed: true, style: { fill: TINT.hole, stroke: TINT.outline, width: 1.2 } });
    const hb = bboxOf(h), name = rec.openings[i]?.urn.split('#').pop() ?? `O${i + 1}`;
    labels.push({ k: 'text', at: W([(hb[0] + hb[2]) / 2, (hb[1] + hb[3]) / 2]), text: name, size: 12, sizeMm: 90, color: '#374151', weight: 700, anchor: 'middle', baseline: 'middle' });
  });
  const outline: DItem = { k: 'path', pts: ring(rec.outline), closed: true, style: { stroke: TINT.outline, width: 1.6 } };
  dims.push({ k: 'dim', a: W([b[0], b[1]]), b: W([b[2], b[1]]), offset: -260, text: `${Math.round((b[2] - b[0]) * 10) / 10}` });
  dims.push({ k: 'dim', a: W([b[0], b[3]]), b: W([b[0], b[1]]), offset: -260, text: `${Math.round((b[3] - b[1]) * 10) / 10}` });
  const ghost: DItem[] = [];
  if (o.ghost) {
    for (const p of o.ghost.pieces) if (!p.full) ghost.push({ k: 'path', pts: ring(p.shape.outer), closed: true, style: { stroke: TINT.ghost, width: 1.2, dash: [4, 3], fill: p.small ? 'rgba(124,58,237,0.18)' : undefined } });
    if (o.ghost.outline) ghost.push({ k: 'path', pts: ring(o.ghost.outline), closed: true, style: { stroke: TINT.ghost, width: 2, dash: [10, 5] } });
  }
  const layers: Layer[] = [
    { id: 'base', items: base }, { id: 'joints', items: joints }, { id: 'tiles', items: tiles, pickable: true }, { id: 'cuts', items: cuts, pickable: true },
    { id: 'holes', items: holes }, { id: 'outline', items: [outline] }, { id: 'bands', items: bands }, { id: 'labels', items: labels }, { id: 'dims', items: dims }, { id: 'ghost', items: ghost },
  ];
  return { layers };
}

/** Overlay: start point handle with crosshair, offset dimensions from the start corner, snap guides. */
export function buildOverlay(rec: SurfaceRec, band: BandDesign | undefined, o: { guides: { a: P; b: P; label?: string }[]; dragging: boolean; locale: 'pl' | 'en' }): DisplayList {
  const items: DItem[] = [];
  if (band && ['tiles', 'boards', 'panel'].includes(band.kind)) {
    const b = bboxOf(rec.outline), [u, v] = band.origin;
    items.push({ k: 'path', pts: [W([b[0] - 120, v]), W([b[2] + 120, v])], style: { stroke: TINT.origin, width: 1, dash: [6, 4], opacity: 0.8 } });
    items.push({ k: 'path', pts: [W([u, b[1] - 120]), W([u, b[3] + 120])], style: { stroke: TINT.origin, width: 1, dash: [6, 4], opacity: 0.8 } });
    items.push({ k: 'glyph', id: 'origin', at: W([u, v]), shape: 'circle', size: o.dragging ? 10 : 8, color: TINT.origin, fill: true, label: o.locale === 'pl' ? 'start' : 'start' });
    if (Math.abs(u - b[0]) > 0.05) items.push({ k: 'dim', a: W([b[0], v]), b: W([u, v]), offset: 120, text: `${Math.round((u - b[0]) * 10) / 10}`, emphasis: true });
    if (Math.abs(v - b[1]) > 0.05) items.push({ k: 'dim', a: W([u, b[1]]), b: W([u, v]), offset: 120, text: `${Math.round((v - b[1]) * 10) / 10}`, emphasis: true });
  }
  for (const g of o.guides) {
    items.push({ k: 'path', pts: [W(g.a), W(g.b)], style: { stroke: '#0E7490', width: 1.2, dash: [3, 3] } });
    if (g.label) items.push({ k: 'text', at: W(g.b), text: g.label, size: 11, color: '#0E7490', weight: 600, anchor: 'start', baseline: 'bottom', halo: '#FFFFFF' });
  }
  return { layers: [{ id: 'overlay', items }] };
}
