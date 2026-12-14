// Elevation / plan view of one surface as a display list (sdk/ui): world x = u, world y = −v (screen y points down).
// Pure – unit-testable and shared by the editor canvas and snapshot tests.
import type { DisplayList, DItem, Layer } from '../../sdk/ui/display';
import type { P, Piece, Ring, SurfaceLayout } from '../../kernel/tiles';
import { apply, bboxOf, invert, visibleTile } from '../../kernel/tiles';
import type { BandDesign, SurfaceDesign } from './model';
import type { ProductRec, SurfaceFixture, SurfacePoint, SurfaceRec } from './engine';
import type { JointNear } from './joints';
import { findProduct, pointsOn, projectPoints } from './engine';
import type { ResolvedInputs } from '../../sdk';
import type { PlacementSet } from '../../contracts/interiors';
export { projectPoints } from './engine';

export const W = (p: P): P => [p[0], -p[1]];
export const fromW = (p: P): P => [p[0], -p[1]];
/** Floors and ceilings are drawn as seen from above, like the floor plan (their v runs with the plan's y, which points
 *  down on screen); walls as elevations from the room (v up). Without this the floor came out mirrored, the entrance
 *  at the top (owner's bathroom, 2026-12-10). */
export const asPlan = (rec: { kind: string }) => rec.kind === 'floor' || rec.kind === 'ceiling';
export const wFor = (rec: { kind: string }): ((p: P) => P) => (asPlan(rec) ? (p: P): P => [p[0], p[1]] : W);
export const fromWFor = (rec: { kind: string }): ((p: P) => P) => (asPlan(rec) ? (p: P): P => [p[0], p[1]] : fromW);
/** Screen box (world units) of a surface outline with margins. */
export function boxFor(rec: SurfaceRec, m: [number, number, number, number] = [450, 300, 450, 450]): [number, number, number, number] {
  const b = bboxOf(rec.outline);
  return asPlan(rec) ? [b[0] - m[0], b[1] - m[1], b[2] + m[2], b[3] + m[3]] : [b[0] - m[0], -b[3] - m[1], b[2] + m[2], -b[1] + m[3]];
}

export const TINT = { cut: '#F5D9A6', small: '#F3B4AA', smallHatch: '#B42318', full: '#F3F0EA', hole: '#FFFFFF', outline: '#1F2937', ghost: '#7C3AED', origin: '#1E4E8C', fixture: '#1E40AF', near: '#C2410C' };

export interface SceneOptions {
  labels: boolean;
  products: readonly ProductRec[];
  selectedBand?: string;
  hover?: string;
  /** Ghost outlines (optimise preview / review: layout with the accepted geometry). */
  ghost?: { pieces: Piece[]; outline?: Ring; label: string };
  /** Service points on this surface (sockets, outlets) – drawn with their label; pieces they fall in are marked. */
  points?: readonly SurfacePoint[];
  /** Fixtures and furniture seen on this surface (outline + name), and joints that run close to their edges. */
  fixtures?: readonly SurfaceFixture[];
  near?: readonly JointNear[];
}

/** Snap lines (u and v values) for the start point: outline corners, opening edges and centres, the surface centre,
 *  service points projected onto the surface. */
export function snapLines(rec: SurfaceRec, points: readonly { u: number; v: number; label: string }[] = []): { u: { at: number; label: string }[]; v: { at: number; label: string }[] } {
  const u: { at: number; label: string }[] = [], v: { at: number; label: string }[] = [];
  const b = bboxOf(rec.outline);
  u.push({ at: b[0], label: 'corner' }, { at: b[2], label: 'corner' }, { at: (b[0] + b[2]) / 2, label: 'wall centre' });
  v.push({ at: b[1], label: 'floor' }, { at: b[3], label: 'top' }, { at: (b[1] + b[3]) / 2, label: 'mid-height' });
  rec.holes.forEach((h, i) => {
    const hb = bboxOf(h), name = rec.openings[i]?.urn.split('#').pop() ?? `opening ${i + 1}`;
    u.push({ at: hb[0], label: `${name} – edge` }, { at: hb[2], label: `${name} – edge` }, { at: (hb[0] + hb[2]) / 2, label: `${name} – axis` });
    v.push({ at: hb[1], label: `${name} – bottom` }, { at: hb[3], label: `${name} – top` });
  });
  for (const p of points) { u.push({ at: p.u, label: `${p.label} – axis` }); v.push({ at: p.v, label: p.label }); }
  return { u, v };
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
  const W = wFor(rec), ring = (r: Ring) => r.map(W);
  const base: DItem[] = [], joints: DItem[] = [], tiles: DItem[] = [], cuts: DItem[] = [], labels: DItem[] = [], holes: DItem[] = [], dims: DItem[] = [], bands: DItem[] = [];
  for (const s of layout?.region ?? []) base.push({ k: 'path', pts: ring(s.outer), holes: s.holes.map(ring), closed: true, style: { fill: '#FFFFFF' } });
  const b = bboxOf(rec.outline);
  if (layout && design) layout.bands.forEach((bl, i) => {
    const bd = design.bands[i], prod = findProduct(o.products, bd?.product);
    const paintLike = !bl.pieces.length;
    const fillOf = bd?.colour?.hex ?? prod?.color ?? '#F4F1EA';
    for (const s of bl.region) (paintLike ? tiles : joints).push({ k: 'path', id: `band:${bd?.id}`, pts: ring(s.outer), holes: s.holes.map(ring), closed: true,
      style: { fill: paintLike ? fillOf : (bd?.joint.color ?? '#B8B2A7'), ...(paintLike && (bd?.kind === 'plaster' || bd?.kind === 'resin') ? { hatch: { kind: 'dots', color: '#9CA3AF', spacing: 9 } } : {}),
        ...(paintLike && bd?.kind === 'carpet' ? { hatch: { kind: 'cross', color: '#B8B2A7', spacing: 6 } } : {}) } });
    if (paintLike && bd && bl.region.length) {
      // pattern lines of analytic finishes: wallpaper drops, slats, ceiling board joints, carpet strips
      const rb = bl.region.map(r => bboxOf(r.outer)).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
      const step = bd.kind === 'wallpaper' ? (prod?.roll?.width_mm ?? bd.module?.width_mm ?? 530) : bd.kind === 'slats' ? (bd.module?.width_mm ?? 30) + (bd.module?.gap_mm ?? 15)
        : bd.kind === 'ceiling' && (bd.ceiling?.system ?? 'plasterboard') !== 'stretch' ? (bd.ceiling?.system === 'suspended' || bd.ceiling?.system === 'acoustic' ? 600 : 1200) : bd.kind === 'carpet' ? (prod?.roll?.width_mm ?? 4000) : 0;
      const alongV = bd.kind === 'slats' ? bd.direction !== 'u' : true;
      if (step > 0) for (let x = (alongV ? rb[0] : rb[1]) + step; x < (alongV ? rb[2] : rb[3]) - 1 && bands.length < 4000; x += step) {
        if (bd.kind === 'slats') {
          const g = bd.module?.gap_mm ?? 15;
          bands.push({ k: 'path', pts: alongV ? [W([x - g, rb[1]]), W([x, rb[1]]), W([x, rb[3]]), W([x - g, rb[3]])] : [W([rb[0], x - g]), W([rb[2], x - g]), W([rb[2], x]), W([rb[0], x])], closed: true, style: { fill: '#4B5563', opacity: 0.55 } });
        } else bands.push({ k: 'path', pts: alongV ? [W([x, rb[1]]), W([x, rb[3]])] : [W([rb[0], x]), W([rb[2], x])], style: { stroke: '#6B7280', width: 1, dash: bd.kind === 'wallpaper' ? [6, 4] : [] } });
      }
      if (bd.kind === 'ceiling' && (bd.ceiling?.system === 'suspended' || bd.ceiling?.system === 'acoustic')) for (let y = rb[1] + 600; y < rb[3] - 1; y += 600) bands.push({ k: 'path', pts: [W([rb[0], y]), W([rb[2], y])], style: { stroke: '#6B7280', width: 1 } });
    }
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
  const flip = asPlan(rec) ? -1 : 1;   // dims sit outside the outline whichever way the surface is drawn
  dims.push({ k: 'dim', a: W([b[0], b[1]]), b: W([b[2], b[1]]), offset: -260 * flip, text: `${Math.round((b[2] - b[0]) * 10) / 10}` });
  dims.push({ k: 'dim', a: W([b[0], b[3]]), b: W([b[0], b[1]]), offset: -260 * flip, text: `${Math.round((b[3] - b[1]) * 10) / 10}` });
  const ghost: DItem[] = [];
  if (o.ghost) {
    for (const p of o.ghost.pieces) if (!p.full) ghost.push({ k: 'path', pts: ring(p.shape.outer), closed: true, style: { stroke: TINT.ghost, width: 1.2, dash: [4, 3], fill: p.small ? 'rgba(124,58,237,0.18)' : undefined } });
    if (o.ghost.outline) ghost.push({ k: 'path', pts: ring(o.ghost.outline), closed: true, style: { stroke: TINT.ghost, width: 2, dash: [10, 5] } });
  }
  const pts: DItem[] = [];
  for (const q of o.points ?? []) {
    const shape = /socket|switch|data|tv|light/.test(q.kind) ? 'square' as const : 'circle' as const;
    pts.push({ k: 'glyph', id: `point:${q.urn}`, at: W([q.u, q.v]), shape, size: 7, color: '#0F766E', fill: false, label: q.label });
    pts.push({ k: 'text', at: W([q.u + 45, q.v + 45]), text: `${q.label} (${Math.round(q.u)}; h ${Math.round(q.v)})`, size: 10, color: '#0F766E', anchor: 'start', baseline: 'bottom', halo: '#FFFFFF' });
  }
  const fx: DItem[] = [];
  for (const f of o.fixtures ?? []) {
    fx.push({ k: 'path', id: `fixture:${f.urn}`, pts: ring(f.outline), closed: true, style: { fill: 'rgba(30,64,175,0.10)', stroke: TINT.fixture, width: 1.6, ...(f.hung ? { dash: [7, 4] } : {}) } });
    const w = f.u1 - f.u0, h = f.v1 - f.v0;
    fx.push({ k: 'text', at: W([(f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2]), text: f.label, size: 11, sizeMm: Math.max(35, Math.min(80, Math.min(w, h) * 0.3)), color: TINT.fixture, weight: 700, anchor: 'middle', baseline: 'middle', halo: '#FFFFFF' });
  }
  for (const j of o.near ?? []) {
    const f = (o.fixtures ?? []).find(x => x.urn === j.urn);
    if (!f) continue;
    const vert = j.edge === 'left' || j.edge === 'right';
    const a: P = vert ? [j.at, f.v0] : [f.u0, j.at], c: P = vert ? [j.at, f.v1] : [f.u1, j.at];
    fx.push({ k: 'path', pts: [W(a), W(c)], style: { stroke: TINT.near, width: 2.4 } });
    fx.push({ k: 'text', at: W(vert ? [j.at, f.v1 + 40] : [f.u1 + 40, j.at]), text: `${j.gap_mm} mm`, size: 10, color: TINT.near, weight: 700, anchor: vert ? 'middle' : 'start', baseline: vert ? 'bottom' : 'middle', halo: '#FFFFFF' });
  }
  const layers: Layer[] = [
    { id: 'base', items: base }, { id: 'joints', items: joints }, { id: 'tiles', items: tiles, pickable: true }, { id: 'cuts', items: cuts, pickable: true },
    { id: 'holes', items: holes }, { id: 'fixtures', items: fx }, { id: 'outline', items: [outline] }, { id: 'bands', items: bands }, { id: 'labels', items: labels }, { id: 'dims', items: dims }, { id: 'points', items: pts }, { id: 'ghost', items: ghost },
  ];
  return { layers };
}

/** Overlay: start point handle with crosshair, offset dimensions from the start corner, snap guides. */
export function buildOverlay(rec: SurfaceRec, band: BandDesign | undefined, o: { guides: { a: P; b: P; label?: string }[]; dragging: boolean; locale: 'pl' | 'en' }): DisplayList {
  const W = wFor(rec);
  const items: DItem[] = [];
  if (band && ['tiles', 'boards', 'panel'].includes(band.kind)) {
    const b = bboxOf(rec.outline), [u, v] = band.origin;
    items.push({ k: 'path', pts: [W([b[0] - 120, v]), W([b[2] + 120, v])], style: { stroke: TINT.origin, width: 1, dash: [6, 4], opacity: 0.8 } });
    items.push({ k: 'path', pts: [W([u, b[1] - 120]), W([u, b[3] + 120])], style: { stroke: TINT.origin, width: 1, dash: [6, 4], opacity: 0.8 } });
    items.push({ k: 'glyph', id: 'origin', at: W([u, v]), shape: 'circle', size: o.dragging ? 10 : 8, color: TINT.origin, fill: true, label: o.locale === 'pl' ? 'start' : 'start' });
    if (Math.abs(u - b[0]) > 0.05) items.push({ k: 'dim', a: W([b[0], v]), b: W([u, v]), offset: asPlan(rec) ? -120 : 120, text: `${Math.round((u - b[0]) * 10) / 10}`, emphasis: true });
    if (Math.abs(v - b[1]) > 0.05) items.push({ k: 'dim', a: W([u, b[1]]), b: W([u, v]), offset: 120, text: `${Math.round((v - b[1]) * 10) / 10}`, emphasis: true });
  }
  for (const g of o.guides) {
    items.push({ k: 'path', pts: [W(g.a), W(g.b)], style: { stroke: '#0E7490', width: 1.2, dash: [3, 3] } });
    if (g.label) items.push({ k: 'text', at: W(g.b), text: g.label, size: 11, color: '#0E7490', weight: 600, anchor: 'start', baseline: 'bottom', halo: '#FFFFFF' });
  }
  return { layers: [{ id: 'overlay', items }] };
}

/** Snap lines of a surface with its service points and fixture axes – the same lines for the start-point drag, the
 *  single "Optimise start point" and "Optimise all surfaces". */
export function surfaceSnaps(rec: SurfaceRec, inputs: ResolvedInputs | undefined): { u: { at: number; label: string }[]; v: { at: number; label: string }[] } {
  const fixtures = projectPoints(rec, (inputs?.placements ?? []).flatMap(x => (x.payload as PlacementSet | undefined)?.placements ?? [])
    .map(p => ({ urn: p.urn, kind: p.product.split('#').pop() ?? 'fixture', position: [p.transform.x_mm, p.transform.y_mm] as [number, number], height_mm: p.transform.z_mm ?? 0 })));
  return snapLines(rec, [...pointsOn(rec, inputs).map(q => ({ u: q.u, v: q.v, label: q.label })), ...fixtures]);
}
