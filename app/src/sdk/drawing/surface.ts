// One finishable surface as a contractor elevation (E18-F01-S03/S04, E28-F01-S04): drawn in its own frame
// (mm, u right, v up, origin at the start corner), dimensioned in cm from the surface (the wall face the cladding goes on) and the named corner,
// with openings, service points, finish bands and – when a FinishLayout record is given – every tile/board piece,
// the start tile and numbered cut pieces. Pure; used by the room sheet (unfoldings) and the sheet set (tiler pages).
import type { SurfaceFinish } from '../../contracts/r2';
import { DrawingBuilder, bbox, polygonArea } from './build';
import type { Category, DItem, Drawing, P } from './types';
import { fmtLen, type DrawUnit } from './units';
import { finishKind, type FinishBand } from './finishes';

export interface SurfaceInput {
  urn: string;
  /** short label: 'S2', 'F' (floor), 'C' (ceiling). */
  label: string;
  kind: 'wall' | 'floor' | 'ceiling' | 'reveal';
  outline: P[];
  holes: { urn?: string; label?: string; kind?: 'window' | 'door' | 'passage' | 'niche' | 'other'; outline: P[] }[];
  corners?: [string, string];
  status?: string;
  /** service points in the surface frame (u, v). */
  services?: { urn?: string; kind: string; u: number; v: number; label?: string }[];
  /** furniture, built-ins and kitchen units standing or hung against the wall, in the surface frame: u0..u1 along it,
   *  v0..v1 height; built-in sections as u ranges (wall elevations, Interior 2). */
  items?: SurfaceItem[];
  datum?: 'core' | 'finished';
}

export interface SurfaceItem { urn?: string; label?: string; u0: number; u1: number; v0: number; v1: number; hung?: boolean; sections?: { kind: string; u0: number; u1: number }[]; /** true outline (a floor footprint turned at an angle); the box otherwise. */ outline?: P[] }

export interface CutPiece { no: number; id: string; w: number; h: number; kind: string; small: boolean; reuseOf?: string; part?: number; minDim: number; product: string; center: P }

export interface SurfaceDrawOpts {
  unit?: DrawUnit;
  /** 'tiler': all pieces + cut numbers; 'room': bands + openings only; 'overview': outline + openings, no small text. */
  detail?: 'tiler' | 'room' | 'overview';
  finish?: SurfaceFinish;
  locale?: 'pl' | 'en';
  productName?: (id: string) => string;
  /** dimension the openings (default true). */
  dims?: boolean;
  /** a floor drawn as seen from above, like the floor plan (v down on paper); default false keeps v up (unfoldings
   *  place the drawing themselves). */
  asPlan?: boolean;
}

const SERVICE_SYMBOL: Record<string, string> = { socket: 'G', switch: 'W', light: 'L', data: 'D', water_cold: 'ZW', water_hot: 'CW', waste: 'K', gas: 'Gaz', heating: 'CO', other: '•' };
const t = (l: 'pl' | 'en' | undefined, pl: string, en: string) => (l === 'en' ? en : pl);

/** Cut pieces in reading order (rows bottom → top, left → right) numbered 1…n. FinishLayout@1 pieces are tile CELLS
 *  (tile + half a joint on each side, A2-02 – also along the surface edges); the NET size subtracts one joint per
 *  axis. `minDim` is the producer's net minimum along the cut axes. */
export function numberCuts(f: SurfaceFinish | undefined): CutPiece[] {
  if (!f) return [];
  const jointOf = (product: string) => (f.bands.find(b => b.product === product && b.joint) ?? f.bands.find(b => b.joint))?.joint?.width_mm ?? 0;
  const cuts = f.pieces.filter(p => !p.full).map(p => {
    const b = bbox(p.outline as P[]);
    return { p, b, cy: (b[1] + b[3]) / 2, cx: (b[0] + b[2]) / 2 };
  });
  const row = (y: number) => Math.round(y / 10);
  cuts.sort((a, b) => row(a.b[1]) - row(b.b[1]) || a.cx - b.cx || a.p.id.localeCompare(b.p.id));
  return cuts.map((c, i) => {
    const j = jointOf(c.p.product) / 2;
    const w = c.b[2] - c.b[0] - 2 * j, h = c.b[3] - c.b[1] - 2 * j;
    const part = /~(\d+)$/.exec(c.p.id);
    return {
      no: i + 1, id: c.p.id, w: Math.max(0, w), h: Math.max(0, h), kind: c.p.cut?.kind ?? 'straight', small: !!c.p.cut?.small,
      ...(c.p.cut?.reuseOf ? { reuseOf: c.p.cut.reuseOf } : {}), ...(part ? { part: Number(part[1]) } : {}),
      minDim: c.p.cut?.minDim_mm ?? Math.min(w, h), product: c.p.product, center: [c.cx, c.cy] as P,
    };
  });
}

/** The start piece: the full piece whose corner is at the band origin (else the full piece nearest to it). */
export function startPiece(f: SurfaceFinish | undefined): { id: string; outline: P[]; origin: P } | undefined {
  if (!f || !f.pieces.length) return undefined;
  const band = f.bands.find(b => b.kind === 'tiles' || b.kind === 'boards' || b.kind === 'panel');
  const o: P = (band?.origin as P | undefined) ?? [0, 0];
  let best: { id: string; outline: P[]; d: number } | undefined;
  for (const p of f.pieces) {
    if (!p.full) continue;
    const d = Math.min(...p.outline.map(q => Math.hypot(q[0] - o[0], q[1] - o[1])));
    if (!best || d < best.d - 1e-6) best = { id: p.id, outline: p.outline as P[], d };
  }
  return best ? { id: best.id, outline: best.outline, origin: o } : undefined;
}

export function surfaceDrawing(s: SurfaceInput, o: SurfaceDrawOpts = {}): Drawing {
  const unit = o.unit ?? 'cm', detail = o.detail ?? 'room', L = o.locale, f = o.finish;
  const b = new DrawingBuilder(`${s.label}-`);
  const [x0, y0, x1, y1] = bbox(s.outline);
  const W = x1 - x0;
  const small = detail === 'overview';
  const plan = !!o.asPlan && s.kind === 'floor';
  const fl = plan ? -1 : 1;   // v down on paper: dimension offsets flip so they stay outside the outline

  // finish bands: every kind hatched per the finish catalogue (finishes.ts); tile pieces drawn on top
  const piecesShown = !!f && f.pieces.length > 0 && (detail === 'tiler' || detail === 'overview');
  if (f) {
    for (const band of f.bands as FinishBand[]) {
      if (band.kind === 'none') continue;
      const fk = finishKind(band.kind);
      const zone: P[] | undefined = band.outline && band.outline.length >= 3 ? band.outline : undefined;
      const lo = Math.max(y0, band.from_mm), hi = Math.min(y1, band.to_mm);
      if (!zone && hi <= lo) continue;
      const tiled = piecesShown && f.pieces.some(p => p.product === band.product);
      if (!tiled) {
        if (zone) b.polygon('bands', zone, { pen: 'thin', hatch: fk.hatch, cat: 'finishes' });
        else b.rect('bands', x0, lo, x1, hi, { pen: null, hatch: fk.hatch, cat: 'finishes' });
      }
      if (!zone && s.kind === 'wall' && band.to_mm < y1 - 0.5 && band.to_mm > y0 + 0.5) b.line('bands', [x0, band.to_mm], [x1, band.to_mm], 'hidden', { cat: 'finishes' });
      if (!small && !tiled) {
        const name = band.product ? (o.productName?.(band.product) ?? band.product) : '';
        const colour = band.colour ?? band.color;
        const at: P = zone ? (() => { const zb = bbox(zone); return [zb[0] + (zb[2] - zb[0]) * 0.05, (zb[1] + zb[3]) / 2] as P; })() : [x0 + W * 0.02, (lo + hi) / 2];
        b.text('bands', at, `${band.id}: ${fk.label[L ?? 'pl']}${name ? ` – ${name}` : ''}${colour ? ` (${colour})` : ''}${band.joint ? `, ${t(L, 'fuga', 'joint')} ${band.joint.width_mm} mm` : ''}${band.height_mm ? `, h=${fmtLen(band.height_mm, unit)}` : ''}`, { size: 2, anchor: 'start', cat: 'finishes' });
      }
    }
  }
  if (f && piecesShown) {
    const cuts = new Map(numberCuts(f).map(c => [c.id, c]));
    const start = startPiece(f);
    for (const p of f.pieces) {
      const c = cuts.get(p.id);
      b.polygon('tiles', p.outline as P[], { pen: 'tile', ...(c ? { hatch: c.small ? 'small' : 'cutpiece' } : {}), pick: `${s.urn}#${p.id}`, cat: 'tiles' });
    }
    if (detail === 'tiler') for (const c of cuts.values()) {
      const size = Math.max(1.4, Math.min(2.2, Math.min(c.w, c.h) / 25 * 0.5 + 1.2));
      b.text('cutnos', c.center, String(c.no), { size, bold: true, cat: 'tiles', color: c.small ? '#B03A2E' : '#000' });
    }
    if (start && detail === 'tiler') {
      b.polygon('start', start.outline, { pen: 'highlight', fill: '#CDEBD8', cat: 'tiles', pick: `${s.urn}#${start.id}` });
      const sb = bbox(start.outline);
      b.text('start', [(sb[0] + sb[2]) / 2, (sb[1] + sb[3]) / 2], 'START', { size: 2.5, bold: true, color: '#0B7A3E', cat: 'tiles' });
      // start position dimensioned from the named corner (u) and from the bottom (v)
      if (start.origin[0] > 0.5) b.dim('dims-start', [x0, start.origin[1]], [start.origin[0], start.origin[1]], 3, unit);
      if (start.origin[1] > 0.5) b.dim('dims-start', [start.origin[0], y0], [start.origin[0], start.origin[1]], -3, unit);
    }
  }

  // outline and openings
  const holes = s.holes.map(h => h.outline);
  b.polygon('outline', s.outline, { pen: 'outline', holes, pick: s.urn, cat: 'structure' });
  for (const h of s.holes) {
    const hb = bbox(h.outline);
    b.polygon('openings', h.outline, { pen: 'outline', fill: '#FFFFFF', pick: h.urn, cat: 'openings' });
    // opening cross (thin diagonals) – no finish inside
    b.line('openings', [hb[0], hb[1]], [hb[2], hb[3]], 'thin', { cat: 'openings' });
    b.line('openings', [hb[0], hb[3]], [hb[2], hb[1]], 'thin', { cat: 'openings' });
    if (!small) {
      const label = `${h.label ?? ''}${h.label ? ' ' : ''}${fmtLen(hb[2] - hb[0], unit)}×${fmtLen(hb[3] - hb[1], unit)}`;
      b.text('openings', [(hb[0] + hb[2]) / 2, (hb[1] + hb[3]) / 2], label, { size: 2.2, cat: 'openings' });
    }
  }

  // what stands or hangs against the wall: outline, built-in sections with their fronts, name
  for (const it of s.items ?? []) {
    const o2 = { cat: 'furniture' as const, ...(it.urn ? { pick: it.urn } : {}) };
    b.polygon('furniture', it.outline && it.outline.length >= 3 ? it.outline : [[it.u0, it.v0], [it.u1, it.v0], [it.u1, it.v1], [it.u0, it.v1]], { pen: 'outline', ...o2 });
    for (const sec of it.sections ?? []) {
      if (sec.u0 > it.u0 + 0.5) b.line('furniture', [sec.u0, it.v0], [sec.u0, it.v1], 'thin', o2);
      const h = it.v1 - it.v0, w = sec.u1 - sec.u0;
      if (sec.kind === 'drawers') for (let k = 1; k < 3; k++) b.line('furniture', [sec.u0, it.v0 + (h * k) / 3], [sec.u1, it.v0 + (h * k) / 3], 'thin', o2);
      else if (sec.kind === 'shelves') for (let v = it.v0 + 350; v < it.v1 - 100; v += 350) b.line('furniture', [sec.u0, v], [sec.u1, v], 'hidden', o2);
      else if (sec.kind === 'slats') { const n = Math.min(80, Math.floor(w / 60)); for (let k = 1; k < n; k++) b.line('furniture', [sec.u0 + (w * k) / n, it.v0], [sec.u0 + (w * k) / n, it.v1], 'thin', o2); }
      else if (sec.kind === 'doors' && !small) b.polyline('furniture', [[sec.u1, it.v1], [sec.u0, (it.v0 + it.v1) / 2], [sec.u1, it.v0]], 'hidden', o2);   // opening mark (hinge side not known: shown on the left)
    }
    if (!small && it.label) b.text('furniture', [(it.u0 + it.u1) / 2, s.kind === 'floor' ? (it.v0 + it.v1) / 2 : it.v0 + Math.min(150, (it.v1 - it.v0) / 2)], it.label, { size: 1.8, baseline: 'bottom', cat: 'furniture' });
  }

  // service points
  for (const sp of s.services ?? []) {
    b.circle('services', [sp.u, sp.v], 1.6, { paper: true, pen: 'outline', fill: '#fff', cat: 'services', ...(sp.urn ? { pick: sp.urn } : {}) });
    b.text('services', [sp.u, sp.v], SERVICE_SYMBOL[sp.kind] ?? '•', { size: 1.6, bold: true, cat: 'services' });
    if (!small) b.text('services', [sp.u + 0, sp.v], `      ${sp.label ? `${sp.label}, ` : ''}h=${fmtLen(sp.v, unit)}`, { size: 1.8, anchor: 'start', cat: 'services' });
  }

  // named corners and the datum
  if (s.corners) {
    b.text('corners', [x0, y0], s.corners[0], { size: small ? 2.5 : 3, bold: true, anchor: 'end', baseline: 'top' });
    b.text('corners', [x1, y0], s.corners[1], { size: small ? 2.5 : 3, bold: true, anchor: 'start', baseline: 'top' });
  }
  b.text('title', [x0 + W / 2, y1 + Math.max(60, (y1 - y0) * 0.03)], `${s.label}${s.corners ? ` (${s.corners[0]}–${s.corners[1]})` : ''}`, { size: small ? 3 : 3.5, bold: true, baseline: plan ? 'top' : 'bottom' });   // a plan: under the drawing, clear of the dimensions above it

  // dimensions
  if (o.dims !== false && !small) {
    const us = new Set<number>([x0, x1]);
    const vs = new Set<number>([y0, y1]);
    for (const h of s.holes) { const hb = bbox(h.outline); us.add(hb[0]); us.add(hb[2]); vs.add(hb[1]); vs.add(hb[3]); }
    const items = (s.items ?? []).filter(it => it.u1 > x0 + 0.5 && it.u0 < x1 - 0.5);
    const iu = new Set<number>([x0, x1]);
    for (const it of items) { iu.add(Math.max(x0, it.u0)); iu.add(Math.min(x1, it.u1)); }
    if (items.length) b.chain('dims', thin([...iu], x0, x1).map(u => [u, y0] as P), -6 * fl, unit);   // item widths along the wall
    if (items.length && s.kind === 'floor') {   // a floor seen from above: where each fixture stands across the room too
      const iv = new Set<number>([y0, y1]);
      for (const it of items) { iv.add(Math.max(y0, it.v0)); iv.add(Math.min(y1, it.v1)); }
      b.chain('dims', thin([...iv], y0, y1).map(v => [x0, v] as P), 6 * fl, unit);
    }
    const hungAt = new Map<number, number>();                                                              // stagger dims that share a u
    if (s.kind !== 'floor') for (const it of items) if (it.hung && it.v0 > y0 + 0.5) { const k = Math.round(it.u0); const n = hungAt.get(k) ?? 0; hungAt.set(k, n + 1); b.dim('dims', [it.u0, y0], [it.u0, it.v0], 4 + 4 * n, unit); }   // height of a hung item above the floor
    if (s.kind === 'wall') for (const it of items) if (it.v1 < y1 - 0.5) vs.add(it.v1);   // tops in the height chain (a hung bottom has its own dimension)
    const su = [...us].sort((a, c) => a - c), sv = items.length ? thin([...vs], y0, y1, 30) : [...vs].sort((a, c) => a - c);
    b.chain('dims', su.map(u => [u, y0] as P), -12 * fl, unit, -20 * fl);
    b.chain('dims', sv.map(v => [x0, v] as P), 12 * fl, unit, 20 * fl);
    for (const h of s.holes) {
      const hb = bbox(h.outline);
      if (hb[1] > y0 + 0.5) b.dim('dims', [hb[2], y0], [hb[2], hb[1]], -4, unit);   // sill height next to the opening
    }
  } else if (small && o.dims !== false) {
    b.dim('dims', [x0, y0], [x1, y0], -6 * fl, unit);
    b.dim('dims', [x0, y0], [x0, y1], 6 * fl, unit);
  }
  return b.drawing({ yUp: !plan, title: s.label, datum: s.corners?.[0], status: (s.status as Drawing['status']) ?? undefined, bounds: [x0, y0, x1, y1] });
}

/** Chain stations sorted, without the ones closer than `min` mm (10 cm) to a kept one (many fixtures with nearly the same
 *  edge would print 1–2 cm segments nobody can read); the two ends always stay. */
export function thin(vals: number[], lo: number, hi: number, min = 100): number[] {
  const out: number[] = [lo];
  for (const v of [...vals].sort((a, c) => a - c)) if (v - out[out.length - 1] >= min && hi - v >= min) out.push(v);
  out.push(hi);
  return out;
}

/** Net area of an outline with holes (m²). */
export function netArea(outline: P[], holes: P[][]): number {
  return (Math.abs(polygonArea(outline)) - holes.reduce((a, h) => a + Math.abs(polygonArea(h)), 0)) / 1e6;
}

// ---------- affine placement (unfoldings) ----------
/** Map every item of a local drawing through an affine map; keeps paper sizes, fixes dimension offsets and text
 *  rotation for the target orientation. `targetYUp`: orientation of the destination drawing. */
export function placeItems(items: DItem[], map: (p: P) => P, srcYUp: boolean, targetYUp: boolean, idPrefix: string, cat?: Category): DItem[] {
  const o = map([0, 0]), ux = map([1, 0]), vy = map([0, 1]);
  const U: P = [ux[0] - o[0], ux[1] - o[1]], V: P = [vy[0] - o[0], vy[1] - o[1]];
  // linear part on paper: paper = (x, ±y)
  const sy = srcYUp ? -1 : 1, ty = targetYUp ? -1 : 1;
  const M = [[U[0], V[0] * sy], [U[1] * ty, V[1] * sy * ty]];
  const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
  const paperAngle = (Math.atan2(-M[1][0], M[0][0]) * 180) / Math.PI;   // where the source u axis points on paper (CCW)
  const scale = Math.hypot(U[0], U[1]);
  return items.map(it => {
    const n: DItem = { ...it, id: `${idPrefix}${it.id}`, points: it.points.map(map), ...(it.holes ? { holes: it.holes.map(h => h.map(map)) } : {}), ...(cat && !it.cat ? { cat } : {}) };
    if (it.kind === 'dimension' && det < 0) n.offset = -(it.offset ?? 8);
    if (it.kind === 'text') {
      let r = (it.rot ?? 0) + paperAngle;
      while (r > 180) r -= 360;
      while (r <= -180) r += 360;
      if (r > 90.5 || r < -89.5) r = r > 0 ? r - 180 : r + 180;   // keep text readable
      n.rot = Math.round(r * 1000) / 1000;
    }
    if ((it.kind === 'circle' || it.kind === 'arc') && it.r && !it.paperR) n.r = it.r * scale;
    return n;
  });
}
