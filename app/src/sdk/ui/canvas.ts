// Canvas2D backend of the display list. Draws in screen space (line widths and text in px stay constant
// while zooming), culls items outside the visible box and hatches polygons by clipped parallel lines.
import type { DItem, DimItem, DisplayList, GlyphItem, PathItem, Style, TextItem } from './display';
import { dimGeometry, imageCorners, itemBox } from './display';
import type { Box, Pt } from './geom2d';
import { boxOverlap } from './geom2d';
import type { View } from './view';
import { toScreen, visibleBox } from './view';

/** The subset of CanvasRenderingContext2D the renderer uses (a recording mock implements it in tests). */
export type Ctx2D = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'stroke' | 'clip' | 'fillText' | 'strokeText' |
  'setLineDash' | 'setTransform' | 'translate' | 'rotate' | 'arc' | 'rect' | 'clearRect' | 'drawImage' | 'measureText' | 'fillRect'> & {
  fillStyle: unknown; strokeStyle: unknown; lineWidth: number; globalAlpha: number; font: string;
  textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline; lineJoin: CanvasLineJoin; lineCap: CanvasLineCap;
};

export interface RenderOptions {
  width: number; height: number;          // css px
  dpr?: number;
  background?: string;
  /** Image loader (cache) – returns a drawable or null while loading. */
  image?(src: string): CanvasImageSource | null;
  font?: string;
}

export function renderCanvas(ctx: Ctx2D, list: DisplayList, view: View, o: RenderOptions): number {
  const dpr = o.dpr ?? 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, o.width, o.height);
  if (o.background) { ctx.fillStyle = o.background; ctx.fillRect(0, 0, o.width, o.height); }
  const vis = visibleBox(view, o.width, o.height), mmPerPx = 1 / view.k;
  const cull: Box = [vis[0] - 50 * mmPerPx, vis[1] - 50 * mmPerPx, vis[2] + 50 * mmPerPx, vis[3] + 50 * mmPerPx];
  let drawn = 0;
  for (const layer of list.layers) {
    if (layer.visible === false) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    const items = layer.items.some(i => i.z) ? [...layer.items].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)) : layer.items;
    for (const it of items) {
      if (!boxOverlap(itemBox(it, mmPerPx), cull)) continue;
      drawItem(ctx, it, view, o, layer.opacity ?? 1);
      drawn++;
    }
    ctx.restore();
  }
  return drawn;
}

const S = (v: View, p: Pt) => toScreen(v, p);

function tracePath(ctx: Ctx2D, v: View, pts: Pt[], closed?: boolean) {
  pts.forEach((p, i) => { const [x, y] = S(v, p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (closed) ctx.closePath();
}

function applyStroke(ctx: Ctx2D, st: Style) {
  ctx.strokeStyle = st.stroke ?? '#000';
  ctx.lineWidth = st.width ?? 1;
  ctx.setLineDash(st.dash ?? []);
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
}

function drawItem(ctx: Ctx2D, it: DItem, v: View, o: RenderOptions, layerAlpha: number) {
  switch (it.k) {
    case 'path': return drawPath(ctx, it, v, layerAlpha);
    case 'text': return drawText(ctx, it, v, o);
    case 'dim': return drawDim(ctx, it, v, o);
    case 'glyph': return drawGlyph(ctx, it, v, o);
    case 'image': {
      const img = o.image?.(it.src);
      if (!img) { const c = imageCorners(it); ctx.save(); ctx.beginPath(); tracePath(ctx, v, c, true); ctx.strokeStyle = '#c7cbd1'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.stroke(); ctx.restore(); return; }
      const [a, b, c, d, e, f] = it.transform, dpr = o.dpr ?? 1;
      ctx.save();
      ctx.globalAlpha = layerAlpha * (it.opacity ?? 1);
      ctx.setTransform(dpr * a * v.k, dpr * b * v.k, dpr * c * v.k, dpr * d * v.k, dpr * (e - v.x) * v.k, dpr * (f - v.y) * v.k);
      if (it.crop) {                                       // S6c: source rectangle of the image (underlay crop)
        const [cx, cy, cw, ch] = it.crop, kx = imgW(img) / it.width, ky = imgH(img) / it.height;
        ctx.drawImage(img, cx * kx, cy * ky, cw * kx, ch * ky, cx, cy, cw, ch);
      } else ctx.drawImage(img, 0, 0, it.width, it.height);
      ctx.restore();
      return;
    }
  }
}

const imgW = (i: CanvasImageSource) => (i as HTMLImageElement).naturalWidth || (i as { width: number }).width;
const imgH = (i: CanvasImageSource) => (i as HTMLImageElement).naturalHeight || (i as { height: number }).height;

function drawPath(ctx: Ctx2D, it: PathItem, v: View, layerAlpha: number) {
  const st = it.style;
  ctx.save();
  if (st.opacity !== undefined) ctx.globalAlpha = layerAlpha * st.opacity;
  if (st.fill && it.closed) {
    ctx.beginPath(); tracePath(ctx, v, it.pts, true); for (const h of it.holes ?? []) tracePath(ctx, v, h, true);
    ctx.fillStyle = st.fill; ctx.fill('evenodd' as never);
  }
  if (st.hatch && it.closed) hatch(ctx, it, v);
  if (st.stroke) { ctx.beginPath(); tracePath(ctx, v, it.pts, it.closed); for (const h of it.holes ?? []) tracePath(ctx, v, h, true); applyStroke(ctx, st); ctx.stroke(); }
  ctx.restore();
}

function hatch(ctx: Ctx2D, it: PathItem, v: View) {
  const h = it.style.hatch!, sp = h.spacing ?? 7;
  const pts = it.pts.map(p => S(v, p));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if ((x1 - x0) * (y1 - y0) < 4) return;
  ctx.save();
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.clip();
  ctx.beginPath();
  // lines anchored to the world origin so the hatch does not swim while panning
  const ox = ((-v.x - v.y) * v.k) % sp, hgt = y1 - y0;
  const dirs = h.kind === 'cross' ? [1, -1] : h.kind === 'diagonal' ? [1] : [];
  for (const dir of dirs) {
    const start = Math.floor((x0 - hgt - ox) / sp) * sp + ox;
    for (let c = start; c <= x1; c += sp) {
      if (dir > 0) { ctx.moveTo(c, y0); ctx.lineTo(c + hgt, y1); } else { ctx.moveTo(c, y1); ctx.lineTo(c + hgt, y0); }
    }
  }
  if (h.kind === 'insulation') {
    // zig-zag across the short dimension
    const horiz = x1 - x0 >= y1 - y0, step = Math.max(sp, 4);
    if (horiz) { ctx.moveTo(x0, y0); for (let x = x0, up = true; x <= x1; x += step, up = !up) ctx.lineTo(x, up ? y1 : y0); }
    else { ctx.moveTo(x0, y0); for (let y = y0, l = true; y <= y1; y += step, l = !l) ctx.lineTo(l ? x1 : x0, y); }
  }
  ctx.strokeStyle = h.color; ctx.lineWidth = 0.75; ctx.setLineDash([]); ctx.stroke();
  if (h.kind === 'dots' || h.kind === 'concrete') {
    ctx.fillStyle = h.color;
    for (let x = x0 - (x0 % sp); x < x1; x += sp) for (let y = y0 - (y0 % sp); y < y1; y += sp) { const j = ((x * 13 + y * 7) % sp) / 3; ctx.fillRect(x + j, y + j / 2, 1.2, 1.2); }
  }
  ctx.restore();
}

function textPx(it: TextItem, v: View): number { return Math.max(it.size, (it.sizeMm ?? 0) * v.k > it.size * 2.2 ? it.size * 2.2 : (it.sizeMm ?? 0) * v.k); }

function drawText(ctx: Ctx2D, it: TextItem, v: View, o: RenderOptions) {
  const [x, y] = S(v, it.at), px = textPx(it, v);
  ctx.save();
  ctx.translate(x, y);
  if (it.rotation) ctx.rotate(it.rotation);
  ctx.font = `${it.weight ?? 400} ${px.toFixed(1)}px ${o.font ?? 'Inter, system-ui, sans-serif'}`;
  ctx.textAlign = (it.anchor ?? 'middle') === 'middle' ? 'center' : it.anchor === 'end' ? 'right' : 'left';
  ctx.textBaseline = it.baseline === 'top' ? 'top' : it.baseline === 'bottom' ? 'bottom' : 'middle';
  if (it.halo) { ctx.strokeStyle = it.halo; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.strokeText(it.text, 0, 0); }
  ctx.fillStyle = it.color ?? '#111827';
  ctx.fillText(it.text, 0, 0);
  ctx.restore();
}

function drawDim(ctx: Ctx2D, d: DimItem, v: View, o: RenderOptions) {
  const g = dimGeometry(d), col = d.color ?? '#374151';
  { const a2s = S(v, g.a2), b2s = S(v, g.b2); if (Math.hypot(b2s[0] - a2s[0], b2s[1] - a2s[1]) < 10 && !d.chips) return; }
  const a = S(v, d.a), b = S(v, d.b), a2 = S(v, g.a2), b2 = S(v, g.b2), n = g.n;
  const over = 4, gap = 2;
  const ext = (p: Pt, q: Pt): [Pt, Pt] => {
    const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
    return [[p[0] + (dx / L) * gap, p[1] + (dy / L) * gap], [q[0] + (dx / L) * over, q[1] + (dy / L) * over]];
  };
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = d.emphasis ? 1.5 : 1; ctx.setLineDash([]);
  ctx.beginPath();
  if (Math.abs(d.offset) * v.k > 3) for (const [p, q] of [ext(a, a2), ext(b, b2)]) { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]);
  // architectural ticks (45°)
  const L = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) || 1, ux = (b2[0] - a2[0]) / L, uy = (b2[1] - a2[1]) / L, t = 4;
  for (const p of [a2, b2]) { ctx.moveTo(p[0] - (ux - uy) * t, p[1] - (uy + ux) * t); ctx.lineTo(p[0] + (ux - uy) * t, p[1] + (uy + ux) * t); }
  ctx.stroke();
  const [tx, ty] = S(v, g.textAt);
  // declutter: no text when the dimension is shorter on screen than its text (low zoom)
  if (L < d.text.length * 6.2 + 8 && !d.chips) { ctx.restore(); return; }
  ctx.translate(tx, ty); ctx.rotate(g.angle);
  ctx.font = `${d.emphasis ? 600 : 500} 11px ${o.font ?? 'Inter, system-ui, sans-serif'}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(d.text, 0, -2);
  ctx.fillStyle = col; ctx.fillText(d.text, 0, -2);
  ctx.restore();
  if (d.chips) {
    void n;
    for (const [p, which] of [[a2, 'a'], [b2, 'b']] as [Pt, 'a' | 'b'][]) {
      const moving = d.chips.moving === which;
      ctx.save();
      ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
      ctx.fillStyle = moving ? '#1E4E8C' : '#fff'; ctx.fill(); ctx.strokeStyle = '#1E4E8C'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = moving ? '#fff' : '#1E4E8C'; ctx.font = `700 10px ${o.font ?? 'Inter, sans-serif'}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(moving ? '▶' : '■', p[0], p[1] + 0.5);
      ctx.restore();
    }
  }
}

function drawGlyph(ctx: Ctx2D, g: GlyphItem, v: View, o: RenderOptions) {
  const [x, y] = S(v, g.at), r = g.size;
  ctx.save();
  ctx.strokeStyle = g.color; ctx.fillStyle = g.color; ctx.lineWidth = 1.75; ctx.setLineDash([]);
  ctx.beginPath();
  switch (g.shape) {
    case 'square': ctx.rect(x - r, y - r, 2 * r, 2 * r); break;
    case 'triangle': ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); break;
    case 'cross': ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); break;
    case 'perp': ctx.moveTo(x - r, y + r); ctx.lineTo(x + r, y + r); ctx.moveTo(x, y + r); ctx.lineTo(x, y - r); break;
    case 'parallel': ctx.moveTo(x - r * 0.4 - r * 0.4, y + r); ctx.lineTo(x - r * 0.4 + r * 0.4, y - r); ctx.moveTo(x + r * 0.4 - r * 0.4, y + r); ctx.lineTo(x + r * 0.4 + r * 0.4, y - r); break;
    case 'circle': ctx.arc(x, y, r, 0, Math.PI * 2); break;
    case 'diamond': ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); break;
    case 'plus': ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); break;
    case 'dot': ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); break;
  }
  if (g.fill && g.shape !== 'dot') { ctx.globalAlpha *= 0.25; ctx.fill(); ctx.globalAlpha /= 0.25; }
  ctx.stroke();
  if (g.label) {
    ctx.font = `600 11px ${o.font ?? 'Inter, system-ui, sans-serif'}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(g.label, x + r + 4, y + r + 2);
    ctx.fillText(g.label, x + r + 4, y + r + 2);
  }
  ctx.restore();
}
