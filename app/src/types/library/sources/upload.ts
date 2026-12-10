// Source 5 – upload: a product sheet PDF (read the name, maker and sizes from its text), a 3D file (glTF / GLB, OBJ,
// IFC) or a tile photo with its real size. Pure parsers here; the editor does the file reading and staging.
import type { Product } from '../model';
import { slug, uniqueId } from '../model';
import { LICENCES } from './licence';
import { guessKind, textSizes } from './pageparse';

export type UploadKind = 'sheet' | 'gltf' | 'obj' | 'ifc' | 'photo' | 'unknown';
export function uploadKind(name: string): UploadKind {
  const n = name.toLowerCase();
  if (n.endsWith('.pdf')) return 'sheet';
  if (n.endsWith('.glb') || n.endsWith('.gltf')) return 'gltf';
  if (n.endsWith('.obj')) return 'obj';
  if (n.endsWith('.ifc')) return 'ifc';
  if (/\.(jpe?g|png|webp)$/.test(n)) return 'photo';
  return 'unknown';
}

export interface SheetFacts { name?: string; manufacturer?: string; sku?: string; size_mm?: { w?: number; d?: number; h?: number }; category?: Product['category']; shape?: Product['shape'] }
/** Facts from a product sheet's text: the first strong line as the name, "Producent / Manufacturer", "Kod / Art. nr",
 *  and the sizes the same way as on a product page. */
export function sheetFacts(text: string, fileName = ''): SheetFacts {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const field = (re: RegExp) => { for (const l of lines) { const m = re.exec(l); if (m?.[1]?.trim()) return m[1].trim().slice(0, 200); } return undefined; };
  const name = field(/^(?:nazwa(?: produktu)?|product(?: name)?|model)\s*[:\-–]\s*(.+)$/i)
    ?? lines.find(l => l.length >= 4 && l.length <= 80 && /[a-ząćęłńóśźż]/i.test(l) && !/^(strona|page|www\.|http|tel|e-?mail|\d)/i.test(l))
    ?? fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const f: SheetFacts = { name };
  const maker = field(/^(?:producent|manufacturer|hersteller|marka|brand)\s*[:\-–]\s*(.+)$/i);
  if (maker) f.manufacturer = maker;
  const sku = field(/^(?:kod(?: produktu)?|indeks|art(?:\.|ikel)?\s*(?:nr|no)\.?|sku|ref(?:erence)?|item no\.?)\s*[:\-–]?\s*([A-Z0-9][\w./-]{2,40})/i);
  if (sku) f.sku = sku;
  const s = textSizes(text);
  if (s.w || s.d || s.h) f.size_mm = s;
  const g = guessKind(`${name} ${text.slice(0, 400)}`);
  if (g.category) f.category = g.category;
  if (g.shape) f.shape = g.shape;
  return f;
}

export interface IfcFacts { name?: string; manufacturer?: string; sku?: string; ifcClass?: string; size_mm?: { w?: number; d?: number; h?: number }; lengthUnit: number }
const IFC_CLASSES = /^IFC(COVERING|PLATE|FURNITURE|FURNISHINGELEMENT|SANITARYTERMINAL|ELECTRICAPPLIANCE|LIGHTFIXTURE|DOOR|WINDOW|BUILDINGELEMENTPROXY|SYSTEMFURNITUREELEMENT|FLOWTERMINAL)$/;
const unq = (s: string | undefined) => (s && s !== '$' ? s.replace(/^'|'$/g, '').replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_m, h: string) => String.fromCharCode(...(h.match(/.{4}/g) ?? []).map(x => parseInt(x, 16)))).replace(/''/g, "'") : undefined);
/** Name, maker, code and overall sizes from an IFC (STEP) file of one product – as BIM portals hand them out. Reads
 *  the first furnishing / sanitary / appliance element, the length unit, quantities (Width, Depth, Height, Length)
 *  and common properties (Manufacturer, ModelReference, ArticleNumber); no geometry is built. */
export function ifcFacts(step: string): IfcFacts {
  const ents = new Map<string, { cls: string; args: string[] }>();
  const splitArgs = (s: string) => { const out: string[] = []; let depth = 0, q = false, cur = ''; for (const ch of s) { if (ch === "'" ) q = !q; if (!q && ch === '(') depth++; if (!q && ch === ')') depth--; if (!q && depth === 0 && ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  for (const m of step.matchAll(/^#(\d+)\s*=\s*(IFC[A-Z0-9]+)\s*\(([\s\S]*?)\);\s*$/gm)) ents.set(m[1], { cls: m[2], args: splitArgs(m[3]) });
  let lengthUnit = 1000;
  const imperial = [...ents.values()].some(e => e.cls === 'IFCCONVERSIONBASEDUNIT' && e.args[1] === '.LENGTHUNIT.');
  for (const e of ents.values()) if (e.cls === 'IFCSIUNIT' && e.args[1] === '.LENGTHUNIT.') lengthUnit = e.args[2] === '.MILLI.' ? 1 : e.args[2] === '.CENTI.' ? 10 : 1000;
  const f: IfcFacts = { lengthUnit };
  const el = [...ents.values()].find(e => IFC_CLASSES.test(e.cls));
  if (el) { f.ifcClass = el.cls; f.name = unq(el.args[2]) ?? unq(el.args[3]); }
  const num = (s: string | undefined) => { const m = /(-?\d+(?:\.\d+)?(?:E[+-]?\d+)?)/i.exec(s ?? ''); return m ? Number(m[1]) : undefined; };
  const sizes: { w?: number; d?: number; h?: number } = {};
  const put = (k: string, v: number | undefined) => {
    if (v === undefined || !(v > 0)) return;
    const mm = Math.round(v * lengthUnit), key = /^(overall)?width$/i.test(k) ? 'w' : /^(overall)?depth$/i.test(k) ? 'd' : /^(overall)?height$/i.test(k) ? 'h' : /^length$/i.test(k) ? (sizes.w ? (sizes.d ? undefined : 'd') : 'w') : undefined;
    if (key && !sizes[key as 'w']) sizes[key as 'w'] = mm;
  };
  for (const e of ents.values()) {
    if (e.cls === 'IFCQUANTITYLENGTH') put(unq(e.args[0]) ?? '', num(e.args[3]));
    if (e.cls === 'IFCPROPERTYSINGLEVALUE') {
      const n = unq(e.args[0]) ?? '', v = e.args[2] ?? '';
      const label = unq(/'(?:[^']|'')*'/.exec(v)?.[0]);
      if (/^(manufacturer|producent)$/i.test(n)) f.manufacturer ??= label;
      else if (/^(modelreference|articlenumber|productcode|modellabel)$/i.test(n)) f.sku ??= label;
      else if (/^(overall)?(width|depth|height)$/i.test(n) && /IFCLENGTHMEASURE|IFCPOSITIVELENGTHMEASURE/i.test(v)) put(n, num(v));
    }
    if ((e.cls === 'IFCDOOR' || e.cls === 'IFCWINDOW') && e === el) { put('height', num(e.args[8])); put('width', num(e.args[9])); }
  }
  if ((sizes.w || sizes.d || sizes.h) && !imperial) f.size_mm = sizes;   // feet / inches: sizes are left for the user
  return f;
}

/** A product from an uploaded file (sheet, IFC, 3D model or tile photo). The file itself is attached by the caller. */
export function uploadProduct(o: {
  name: string; taken: Iterable<string>; kind: UploadKind; facts?: SheetFacts | IfcFacts; category?: Product['category'];
  size_mm?: { w: number; d: number; h: number }; tile_mm?: { w: number; h: number }; from?: 'bim'; portal?: string;
}): Product {
  const f = o.facts ?? {};
  const name = (f.name || o.name).slice(0, 200);
  const g = guessKind(name);
  const category = o.category ?? ('category' in f ? f.category : undefined) ?? g.category ?? (o.kind === 'photo' ? 'tile' : 'furniture');
  const s = o.size_mm ?? (f.size_mm?.w && f.size_mm.d && f.size_mm.h ? f.size_mm as { w: number; d: number; h: number } : undefined);
  const shape = ('shape' in f ? f.shape : undefined) ?? g.shape;
  return {
    id: uniqueId(slug(name), o.taken), name, category, prices: [], assets: [], tags: [], status: 'project',
    ...(f.manufacturer ? { manufacturer: f.manufacturer.slice(0, 200) } : {}), ...(f.sku ? { sku: f.sku.slice(0, 100) } : {}),
    ...(s ? { size_mm: s } : {}),
    ...(o.tile_mm ? { actual_mm: o.tile_mm, nominal: `${Math.round(o.tile_mm.w / 10)}×${Math.round(o.tile_mm.h / 10)}` } : {}),
    ...(shape && !['tile', 'board', 'paint', 'wallpaper', 'stone', 'material'].includes(category) ? { shape } : {}),
    source: o.from === 'bim'
      ? { kind: 'external', provider: o.portal ?? 'BIM portal', channel: 'bim', licence: { ...LICENCES.bim }, fetchedAt: new Date().toISOString().slice(0, 10) }
      : { kind: 'local', channel: 'upload', licence: { ...LICENCES.file } },
  } as Product;
}

/** Tile size from a file name, as tile makers and shops name their downloads: "Calacatta_120x120.jpg",
 *  "60 x 120 cm.ifc", "59,8x119,8", "1197x597_mm.zip". Without a unit: decimals or both ≤ 200 → cm, else mm. */
export function tileSizeFromName(name: string): { w: number; h: number } | undefined {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '');
  const m = /(?<![\d.,])(\d{1,4}(?:[.,]\d{1,2})?)\s*[x×X*]\s*(\d{1,4}(?:[.,]\d{1,2})?)(?![\d])(?:\s*[x×X*]\s*\d{1,2}(?:[.,]\d{1,2})?)?\s*(mm|cm)?/i.exec(base);
  if (!m) return undefined;
  const a = Number(m[1].replace(',', '.')), b = Number(m[2].replace(',', '.'));
  const unit = m[3]?.toLowerCase() ?? (/[.,]/.test(m[1] + m[2]) || (a <= 200 && b <= 200) ? 'cm' : 'mm');
  const f = unit === 'cm' ? 10 : 1, w = Math.round(a * f), h = Math.round(b * f);
  return w >= 20 && h >= 20 && w <= 4000 && h <= 4000 ? { w, h } : undefined;
}

/** Tile face size from sheet / IFC sizes: the two largest of width, depth, height (the smallest is the thickness). */
export function tileFromSizes(s: { w?: number; d?: number; h?: number } | undefined): { w: number; h: number } | undefined {
  const v = [s?.w, s?.d, s?.h].filter((x): x is number => !!x && x > 0).sort((a, b) => b - a);
  return v.length >= 2 && v[1] >= 20 ? { w: v[1], h: v[0] } : undefined;
}

/** One tile model from the files that share a name stem (a photo and its IFC / PDF sheet), size from the name first. */
export interface TileDraft { key: string; name: string; files: { name: string; kind: UploadKind }[]; tile?: { w: number; h: number }; manufacturer?: string; sku?: string }
export const fileStem = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
export function tileDrafts(files: readonly { name: string; facts?: SheetFacts | IfcFacts }[]): TileDraft[] {
  const by = new Map<string, TileDraft>();
  for (const f of files) {
    const kind = uploadKind(f.name);
    if (kind === 'unknown' || kind === 'gltf' || kind === 'obj') continue;
    const key = fileStem(f.name);
    const d = by.get(key) ?? { key, name: f.name.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim(), files: [] };
    d.files.push({ name: f.name, kind });
    d.tile ??= tileSizeFromName(f.name) ?? tileFromSizes(f.facts?.size_mm);
    if (f.facts?.manufacturer) d.manufacturer ??= f.facts.manufacturer;
    if (f.facts?.sku) d.sku ??= f.facts.sku;
    by.set(key, d);
  }
  return [...by.values()];
}
