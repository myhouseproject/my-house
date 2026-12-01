// Minimal vector PDF 1.7 writer (no dependency): pages of paper-mm primitives → true-scale PDF with the embedded
// DejaVu Sans Condensed subset (Type0 / CIDFontType2, Identity-H, CID = glyph id, ToUnicode for copy/search).
// 1 paper mm = 72 / 25.4 pt exactly, so a 1000 mm wall at 1:50 is 20 mm = 56.693 pt on the page (tests measure it).
// Deterministic: same pages + same `info` → byte-identical file.
import { FONT_BOLD } from './fonts/font-bold';
import { FONT_REGULAR } from './fonts/font-regular';
import { fontTable } from './metrics';
import { textOrigin } from './text';
import type { Page, PenStyle, Prim, Seg } from './types';

export const PT_PER_MM = 72 / 25.4;
const n = (v: number) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]), b = B64.indexOf(clean[i + 1]), c = B64.indexOf(clean[i + 2] ?? 'A'), d = B64.indexOf(clean[i + 3] ?? 'A');
    const v = (a << 18) | (b << 12) | ((c & 63) << 6) | (d & 63);
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length && i + 2 < clean.length) out[o++] = (v >> 8) & 255;
    if (o < out.length && i + 3 < clean.length) out[o++] = v & 255;
  }
  return out.subarray(0, o);
}

function rgb(color: string): [number, number, number] {
  let c = color.trim();
  if (c === 'black') c = '#000'; else if (c === 'white') c = '#fff';
  const m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map(x => x + x).join('') : m[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  }
  const r = c.match(/^rgba?\(([^)]+)\)$/);
  if (r) { const v = r[1].split(',').map(x => parseFloat(x)); return [v[0] / 255, v[1] / 255, v[2] / 255]; }
  return [0, 0, 0];
}

class Content {
  s: string[] = [];
  usedGlyphs = { regular: new Map<number, number>(), bold: new Map<number, number>() };   // gid → cp
  constructor(private h: number) {}
  X(x: number) { return n(x * PT_PER_MM); }
  Y(y: number) { return n((this.h - y) * PT_PER_MM); }
  path(d: Seg[]) {
    for (const g of d) {
      if (g[0] === 'M') this.s.push(`${this.X(g[1])} ${this.Y(g[2])} m`);
      else if (g[0] === 'L') this.s.push(`${this.X(g[1])} ${this.Y(g[2])} l`);
      else if (g[0] === 'C') this.s.push(`${this.X(g[1])} ${this.Y(g[2])} ${this.X(g[3])} ${this.Y(g[4])} ${this.X(g[5])} ${this.Y(g[6])} c`);
      else this.s.push('h');
    }
  }
  stroke(p: PenStyle) {
    const [r, g, b] = rgb(p.color);
    this.s.push(`${n(r)} ${n(g)} ${n(b)} RG ${n(Math.max(0.05, p.width) * PT_PER_MM)} w [${(p.dash ?? []).map(d => n(d * PT_PER_MM)).join(' ')}] 0 d`);
  }
  fill(color: string) { const [r, g, b] = rgb(color); this.s.push(`${n(r)} ${n(g)} ${n(b)} rg`); }
  prims(ps: Prim[]) {
    for (const p of ps) {
      if (p.t === 'clip') {
        this.s.push('q', `${this.X(p.rect[0])} ${this.Y(p.rect[1] + p.rect[3])} ${n(p.rect[2] * PT_PER_MM)} ${n(p.rect[3] * PT_PER_MM)} re W n`);
        this.prims(p.prims);
        this.s.push('Q');
      } else if (p.t === 'path') {
        if (!p.fill && !p.stroke) continue;
        if (p.fill) this.fill(p.fill);
        if (p.stroke) this.stroke(p.stroke);
        this.path(p.d);
        this.s.push(p.fill && p.stroke ? (p.evenOdd ? 'B*' : 'B') : p.fill ? (p.evenOdd ? 'f*' : 'f') : 'S');
      } else {
        const t = fontTable(p.bold);
        const used = p.bold ? this.usedGlyphs.bold : this.usedGlyphs.regular;
        let hex = '';
        for (const ch of p.str) {
          const cp = ch.codePointAt(0)!;
          const gid = t.gid.get(cp) ?? t.gid.get(63)!;
          used.set(gid, t.gid.has(cp) ? cp : 63);
          hex += gid.toString(16).padStart(4, '0');
        }
        if (!hex) continue;
        const o = textOrigin(p);
        const r = (p.rot * Math.PI) / 180, c = Math.cos(r) * p.size * PT_PER_MM, s = Math.sin(r) * p.size * PT_PER_MM;
        this.fill(p.color);
        this.s.push(`BT /${p.bold ? 'F2' : 'F1'} 1 Tf ${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${this.X(o.x)} ${this.Y(o.y)} Tm <${hex}> Tj ET`);
      }
    }
  }
}

export interface PdfInfo { title?: string; author?: string; subject?: string; creationDate?: string; keywords?: string }

const enc = new TextEncoder();
/** PDF text string (UTF-16BE with BOM when non-ASCII). */
function pdfString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, m => `\\${m}`)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}
const pdfDate = (iso?: string) => {
  if (!iso) return undefined;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  return m ? `D:${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}Z` : undefined;
};

let fontBytes: { regular: Uint8Array; bold: Uint8Array } | undefined;

/** Write a PDF document; returns the bytes. */
export function writePdf(pages: Page[], info: PdfInfo = {}): Uint8Array {
  fontBytes ??= { regular: base64ToBytes(FONT_REGULAR), bold: base64ToBytes(FONT_BOLD) };
  const objs: (string | Uint8Array)[][] = [];   // object bodies (parts), index = obj number − 1
  const alloc = () => { objs.push([]); return objs.length; };
  const set = (id: number, ...parts: (string | Uint8Array)[]) => { objs[id - 1] = parts; };
  const stream = (dict: string, data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    return [`<< ${dict} /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream'];
  };

  const catalog = alloc(), pagesId = alloc(), infoId = alloc();
  const fontIds = { regular: alloc(), bold: alloc() };
  const used = { regular: new Map<number, number>(), bold: new Map<number, number>() };
  const pageIds: number[] = [];
  for (const pg of pages) {
    const c = new Content(pg.h);
    c.s.push('1 J 0 j');
    c.prims(pg.prims);
    for (const k of ['regular', 'bold'] as const) for (const [g, cp] of c.usedGlyphs[k]) used[k].set(g, cp);
    const contentId = alloc(), pageId = alloc();
    set(contentId, ...stream('', c.s.join('\n')));
    set(pageId, `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(pg.w * PT_PER_MM)} ${n(pg.h * PT_PER_MM)}] /Resources << /Font << /F1 ${fontIds.regular} 0 R /F2 ${fontIds.bold} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  set(pagesId, `<< /Type /Pages /Kids [${pageIds.map(i => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (pl-PL) >>`);
  const date = pdfDate(info.creationDate);
  set(infoId, `<< /Producer (myhouse sdk/drawing) /Creator (myhouse) ${info.title ? `/Title ${pdfString(info.title)} ` : ''}${info.author ? `/Author ${pdfString(info.author)} ` : ''}${info.subject ? `/Subject ${pdfString(info.subject)} ` : ''}${info.keywords ? `/Keywords ${pdfString(info.keywords)} ` : ''}${date ? `/CreationDate (${date}) /ModDate (${date})` : ''} >>`);

  for (const k of ['regular', 'bold'] as const) {
    const t = fontTable(k === 'bold');
    const name = t.m.psName.replace(/[^A-Za-z0-9-]/g, '');
    const tag = k === 'bold' ? 'MHDRWB' : 'MHDRWA';   // subset tag (6 uppercase letters)
    const fileId = alloc(), descId = alloc(), cidId = alloc(), toUniId = alloc();
    set(fileId, ...stream(`/Length1 ${fontBytes[k].length}`, fontBytes[k]));
    const [x0, y0, x1, y1] = t.m.bbox;
    set(descId, `<< /Type /FontDescriptor /FontName /${tag}+${name} /Flags 32 /FontBBox [${x0} ${y0} ${x1} ${y1}] /ItalicAngle 0 /Ascent ${t.m.ascent} /Descent ${t.m.descent} /CapHeight ${t.m.capHeight} /StemV ${t.m.stemV} /FontFile2 ${fileId} 0 R >>`);
    const gids = [...used[k].keys()].sort((a, b) => a - b);
    const advByGid = new Map<number, number>();
    for (const [cp, g] of t.gid) advByGid.set(g, t.adv.get(cp)!);
    const W = gids.map(g => `${g} [${advByGid.get(g) ?? 600}]`).join(' ');
    set(cidId, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${tag}+${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descId} 0 R /DW 600 /W [${W}] /CIDToGIDMap /Identity >>`);
    const hex4 = (v: number) => v.toString(16).padStart(4, '0').toUpperCase();
    const uni = (cp: number) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp));
    const chunks: string[] = [];
    for (let i = 0; i < gids.length; i += 100) {
      const part = gids.slice(i, i + 100);
      chunks.push(`${part.length} beginbfchar\n${part.map(g => `<${hex4(g)}> <${uni(used[k].get(g)!)}>`).join('\n')}\nendbfchar`);
    }
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    set(toUniId, ...stream('', cmap));
    set(fontIds[k], `<< /Type /Font /Subtype /Type0 /BaseFont /${tag}+${name} /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${toUniId} 0 R >>`);
  }

  // serialise
  const chunks: Uint8Array[] = [];
  let pos = 0;
  const push = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); pos += b.length; };
  push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [];
  objs.forEach((parts, i) => { offsets.push(pos); push(`${i + 1} 0 obj\n`); parts.forEach(push); push('\nendobj\n'); });
  const xref = pos;
  push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
