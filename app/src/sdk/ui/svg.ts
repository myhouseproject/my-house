// SVG backend of the display list: deterministic text for export, sheet preview and snapshot tests.
// Coordinates in mm (viewBox = world box); px-sized strokes/text are converted with `mmPerPx`.
import type { DItem, DisplayList } from './display';
import { dimGeometry, imageCorners, listBounds } from './display';
import type { Box, Pt } from './geom2d';

const n = (v: number) => (Math.round(v * 10) / 10).toString();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const d = (pts: Pt[], closed?: boolean) => 'M' + pts.map(p => n(p[0]) + ' ' + n(p[1])).join('L') + (closed ? 'Z' : '');

export function renderSvg(list: DisplayList, opts: { box?: Box; mmPerPx?: number; width?: number } = {}): string {
  const box = opts.box ?? listBounds(list) ?? [0, 0, 1000, 1000];
  const mmPerPx = opts.mmPerPx ?? (box[2] - box[0]) / (opts.width ?? 1000);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(box[0])} ${n(box[1])} ${n(box[2] - box[0])} ${n(box[3] - box[1])}">`);
  for (const l of list.layers) {
    if (l.visible === false) continue;
    out.push(`<g data-layer="${esc(l.id)}"${l.opacity !== undefined && l.opacity !== 1 ? ` opacity="${l.opacity}"` : ''}>`);
    for (const it of l.items) out.push(item(it, mmPerPx));
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}

function item(it: DItem, k: number): string {
  const id = it.id ? ` data-id="${esc(it.id)}"` : '';
  switch (it.k) {
    case 'path': {
      const s = it.style;
      const attrs = [`fill="${s.fill && it.closed ? s.fill : 'none'}"`, s.stroke ? `stroke="${s.stroke}" stroke-width="${n((s.width ?? 1) * k)}"` : '',
        s.dash?.length ? `stroke-dasharray="${s.dash.map(x => n(x * k)).join(' ')}"` : '', s.opacity !== undefined ? `opacity="${s.opacity}"` : '',
        s.hatch ? `data-hatch="${s.hatch.kind}"` : '', it.holes?.length ? 'fill-rule="evenodd"' : ''].filter(Boolean).join(' ');
      return `<path${id} d="${d(it.pts, it.closed)}${(it.holes ?? []).map(h => d(h, true)).join('')}" ${attrs}/>`;
    }
    case 'text': {
      const size = Math.max(it.size * k, it.sizeMm ?? 0);
      const anchor = it.anchor ?? 'middle';
      const rot = it.rotation ? ` transform="rotate(${n((it.rotation * 180) / Math.PI)} ${n(it.at[0])} ${n(it.at[1])})"` : '';
      return `<text${id} x="${n(it.at[0])}" y="${n(it.at[1])}" font-size="${n(size)}" text-anchor="${anchor}" dominant-baseline="${it.baseline === 'top' ? 'hanging' : it.baseline === 'bottom' ? 'auto' : 'middle'}" fill="${it.color ?? '#111827'}"${it.weight ? ` font-weight="${it.weight}"` : ''}${rot}>${esc(it.text)}</text>`;
    }
    case 'dim': {
      const g = dimGeometry(it);
      return `<g${id} class="dim" stroke="${it.color ?? '#374151'}" stroke-width="${n(k)}"><path d="${d([it.a, g.a2])}${d([it.b, g.b2])}${d([g.a2, g.b2])}" fill="none"/>` +
        `<text x="${n(g.textAt[0])}" y="${n(g.textAt[1] - 2 * k)}" font-size="${n(11 * k)}" text-anchor="middle" stroke="none" fill="${it.color ?? '#374151'}" transform="rotate(${n((g.angle * 180) / Math.PI)} ${n(g.textAt[0])} ${n(g.textAt[1])})">${esc(it.text)}</text></g>`;
    }
    case 'glyph': return `<circle${id} cx="${n(it.at[0])}" cy="${n(it.at[1])}" r="${n(it.size * k)}" fill="none" stroke="${it.color}" data-shape="${it.shape}"/>`;
    case 'image': {
      const [a, b, c, dd, e, f] = it.transform;
      void imageCorners;
      const m = `matrix(${[a, b, c, dd, e, f].map(x => +x.toPrecision(8)).join(' ')})`, op = it.opacity !== undefined ? ` opacity="${it.opacity}"` : '';
      if (it.crop) {                                         // S6c: the crop is a nested viewport in image units
        const [cx, cy, cw, ch] = it.crop;
        return `<svg${id} x="${cx}" y="${cy}" width="${cw}" height="${ch}" viewBox="${cx} ${cy} ${cw} ${ch}" overflow="hidden" transform="${m}"${op}><image href="${esc(it.src)}" width="${it.width}" height="${it.height}"/></svg>`;
      }
      return `<image${id} href="${esc(it.src)}" width="${it.width}" height="${it.height}" transform="${m}"${op}/>`;
    }
  }
}
