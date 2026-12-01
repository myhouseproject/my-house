// SVG backend: a Page (paper mm) → deterministic SVG text. Used for the on-screen sheet preview and snapshot tests.
import type { Page, PathPrim, PenStyle, Prim, Seg, TextPrim } from './types';
import { textOrigin } from './text';

const f = (n: number) => { const r = Math.round(n * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const FONT_FAMILY = "'DejaVu Sans Condensed','DejaVu Sans','Arial Narrow',Arial,sans-serif";

export function pathData(d: Seg[]): string {
  let s = '';
  for (const g of d) s += g[0] === 'Z' ? 'Z' : g[0] + g.slice(1).map(v => f(v as number)).join(' ');
  return s;
}
const strokeAttrs = (p?: PenStyle) => (p ? ` stroke="${p.color}" stroke-width="${f(p.width)}"${p.dash ? ` stroke-dasharray="${p.dash.map(f).join(' ')}"` : ''} stroke-linecap="butt" stroke-linejoin="miter"` : ' stroke="none"');

function pathSvg(p: PathPrim, picks: boolean): string {
  return `<path d="${pathData(p.d)}" fill="${p.fill ?? 'none'}"${p.evenOdd ? ' fill-rule="evenodd"' : ''}${strokeAttrs(p.stroke)}${p.opacity !== undefined ? ` opacity="${p.opacity}"` : ''}${picks && p.pick ? ` data-pick="${esc(p.pick)}"` : ''}/>`;
}
function textSvg(t: TextPrim, picks: boolean): string {
  const o = textOrigin(t);
  const rot = t.rot ? ` transform="rotate(${f(-t.rot)} ${f(o.x)} ${f(o.y)})"` : '';
  return `<text x="${f(o.x)}" y="${f(o.y)}" font-size="${f(t.size)}"${t.bold ? ' font-weight="bold"' : ''} fill="${t.color}"${rot}${picks && t.pick ? ` data-pick="${esc(t.pick)}"` : ''}>${esc(t.str)}</text>`;
}

function prims(ps: Prim[], picks: boolean, defs: string[], pre: string): string {
  let s = '';
  for (const p of ps) {
    if (p.t === 'path') s += pathSvg(p, picks);
    else if (p.t === 'text') s += textSvg(p, picks);
    else {
      const id = `${pre}c${defs.length + 1}`;
      defs.push(`<clipPath id="${id}"><rect x="${f(p.rect[0])}" y="${f(p.rect[1])}" width="${f(p.rect[2])}" height="${f(p.rect[3])}"/></clipPath>`);
      s += `<g clip-path="url(#${id})">${prims(p.prims, picks, defs, pre)}</g>`;
    }
  }
  return s;
}

/** Full SVG document of a page; `picks` adds data-pick attributes for click-through in editors. */
export function pageToSvg(page: Page, o: { picks?: boolean; idPrefix?: string } = {}): string {
  const defs: string[] = [];
  const body = prims(page.prims, !!o.picks, defs, o.idPrefix ?? 'p');
  const d = defs.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(page.w)}mm" height="${f(page.h)}mm" viewBox="0 0 ${f(page.w)} ${f(page.h)}" font-family="${FONT_FAMILY}"><defs>${d}</defs><rect width="${f(page.w)}" height="${f(page.h)}" fill="#fff"/>${body}</svg>`;
}
