// Source 3 – "paste a product link" (and source 4 – a producer BIM portal page): read the facts of ONE product from
// its page. Pure text parsing (no DOM), so the same code runs in the browser, in tests and in the link proxy:
//   1. schema.org Product in JSON-LD (name, brand, sku, image, offers.price, width/depth/height),
//   2. Open Graph / product meta tags (og:title, og:image, product:price:amount),
//   3. the page text: "Szerokość: 80 cm", "Wymiary: 80 x 60 x 200 cm", "W 80 × D 60 × H 200 cm", tile sizes "60x120".
// Nothing is crawled: one page, fetched because the user pasted it.
import type { Product } from '../model';
import { slug, uniqueId } from '../model';
import { LICENCES } from './licence';

export interface ParsedPage {
  url: string; host: string;
  name?: string; brand?: string; sku?: string; description?: string; siteName?: string;
  price?: { amount: number; currency: string };
  image?: string;
  size_mm?: { w?: number; d?: number; h?: number };
  tile_mm?: { w: number; h: number };
  category?: Product['category'];
  shape?: NonNullable<Product['shape']>;
  portal?: BimPortal;
}

export interface BimPortal { id: string; name: string; terms: string }
/** Producer BIM portals: a product page there is imported per product; the model file itself is downloaded by the user
 *  (sign-in on the portal) and attached. Their terms allow use in your own projects, not redistribution. */
export const BIM_PORTALS: (BimPortal & { hosts: RegExp })[] = [
  { id: 'bimobject', name: 'BIMobject', hosts: /(^|\.)bimobject\.com$/i, terms: 'https://www.bimobject.com/en/terms-of-use' },
  { id: 'bimstore', name: 'bimstore', hosts: /(^|\.)bimstore\.co(\.uk)?$/i, terms: 'https://www.bimstore.co/terms' },
  { id: 'nbs', name: 'NBS Source', hosts: /(^|\.)source\.thenbs\.com$/i, terms: 'https://source.thenbs.com/terms' },
  { id: 'polantis', name: 'Polantis', hosts: /(^|\.)polantis\.com$/i, terms: 'https://www.polantis.com/en/terms' },
  { id: 'mepcontent', name: 'MEPcontent', hosts: /(^|\.)mepcontent\.com$/i, terms: 'https://www.mepcontent.com/en/terms-of-use/' },
  { id: '3dwarehouse', name: '3D Warehouse', hosts: /(^|\.)3dwarehouse\.sketchup\.com$/i, terms: 'https://3dwarehouse.sketchup.com/tos' },
];
export function bimPortalOf(url: string): BimPortal | undefined {
  let host = '';
  try { host = new URL(url).hostname; } catch { return undefined; }
  const p = BIM_PORTALS.find(x => x.hosts.test(host));
  return p ? { id: p.id, name: p.name, terms: p.terms } : undefined;
}

/** Not a public web address (LIB-SRC-003): localhost and local names, single-label names, IPv6 literals and private,
 *  shared, link-local, documentation, benchmark and multicast IPv4 ranges. Same rule as the link reader
 *  (worker/link-proxy `blockedHost`), so the app turns such a link down before anything is fetched. */
export function localHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(h) || (!h.includes('.') && !h.includes(':'))) return true;
  if (h.includes(':')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b, c] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
      || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
  }
  return false;
}

/** A pasted link that the app may fetch: http(s) only, no credentials, public addresses on standard ports only. */
export function checkLink(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, reason: 'That is not a web address. Copy the address of the product page from the browser.' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web pages (http or https) can be read.' };
  if (u.username || u.password) return { ok: false, reason: 'The address must not contain a user name or password.' };
  if (localHost(u.hostname)) return { ok: false, reason: 'Only public web addresses can be read, not local network ones.' };
  if (u.port && !['80', '443'].includes(u.port)) return { ok: false, reason: 'Only public web pages on the standard ports can be read.' };
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|gclid$|fbclid$|msclkid$|_ga$|yclid$|mc_)/i.test(k)) u.searchParams.delete(k);
  const url = u.toString();
  if (url.length > 500) return { ok: false, reason: 'That address is too long. Copy the plain product page address (without search or tracking parts).' };
  return { ok: true, url };
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", oacute: 'ó', Oacute: 'Ó', times: '×' };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
});
const clean = (s0: unknown): string | undefined => {
  const s = typeof s0 === 'number' && Number.isFinite(s0) ? String(s0) : s0;
  if (typeof s !== 'string') return undefined;
  const t = decode(s).replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 200) : undefined;
};

function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const val = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag);
    if (key && val && !out.has(key)) out.set(key, val[1] ?? val[2] ?? '');
  }
  return out;
}

function* walk(x: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(x)) { for (const y of x) yield* walk(y); return; }
  if (!x || typeof x !== 'object') return;
  const o = x as Record<string, unknown>;
  yield o;
  if (o['@graph']) yield* walk(o['@graph']);
  if (o.mainEntity) yield* walk(o.mainEntity);
}
const isType = (o: Record<string, unknown>, t: string) => { const v = o['@type']; return v === t || (Array.isArray(v) && v.includes(t)); };

function jsonLdProduct(html: string): Record<string, unknown> | undefined {
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    for (const o of walk(data)) if (isType(o, 'Product') || isType(o, 'ProductModel') || isType(o, 'IndividualProduct')) return o;
  }
  return undefined;
}

const UNIT_MM: Record<string, number> = { mm: 1, mmt: 1, cm: 10, cmt: 10, m: 1000, mtr: 1000, in: 25.4, inh: 25.4, '"': 25.4 };
const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));
/** A length from schema.org (QuantitativeValue or text) in mm; bare numbers are taken as cm (shops' habit). */
function lengthMm(v: unknown, fallbackUnit = 'cm'): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'number') return v > 0 ? Math.round(v * UNIT_MM[fallbackUnit]) : undefined;
  if (typeof v === 'string') {
    const m = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|")?/i.exec(v);
    if (!m) return undefined;
    const n = num(m[1]);
    return n > 0 ? Math.round(n * (UNIT_MM[(m[2] ?? fallbackUnit).toLowerCase()] ?? 10)) : undefined;
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const unit = String(o.unitCode ?? o.unitText ?? fallbackUnit).toLowerCase();
    return lengthMm(typeof o.value === 'string' ? num(o.value) : o.value, UNIT_MM[unit] ? unit : fallbackUnit);
  }
  return undefined;
}

function firstImage(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return firstImage(v[0]);
  if (v && typeof v === 'object') return firstImage((v as Record<string, unknown>).url ?? (v as Record<string, unknown>).contentUrl);
  return undefined;
}
function offerPrice(v: unknown): { amount: number; currency: string } | undefined {
  for (const o of walk(v)) {
    const raw = o.price ?? o.lowPrice ?? (o.priceSpecification as Record<string, unknown> | undefined)?.price;
    const amount = typeof raw === 'number' ? raw : typeof raw === 'string' ? num(raw) : NaN;
    if (Number.isFinite(amount) && amount > 0) return { amount, currency: String(o.priceCurrency ?? (o.priceSpecification as Record<string, unknown> | undefined)?.priceCurrency ?? 'PLN').toUpperCase() };
  }
  return undefined;
}

/** Visible text of the page (scripts, styles and tags removed). */
export function pageText(html: string): string {
  return decode(html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|li|tr|div|h\d|dt|dd|td|th)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/\n\s*/g, '\n').trim();
}

const N = String.raw`(\d+(?:[.,]\d+)?)`;
const U = String.raw`\s*(mm|cm|m)\b`;
const LABEL: Record<'w' | 'd' | 'h', string> = {
  w: String.raw`szeroko[sś][cć]|szer\.|width|breite`,
  d: String.raw`g[lł][eę]boko[sś][cć]|g[lł]\.|depth|tiefe`,
  h: String.raw`wysoko[sś][cć]|wys\.|height|h[oö]he`,
};
/** Single capital letters ("W 80 cm") count only in upper case and with a unit – "w" is a Polish word. */
const LETTER: Record<'w' | 'd' | 'h', string> = { w: 'W', d: 'D|G', h: 'H' };
/** Sizes from the page text (mm). Labelled values win; otherwise "Wymiary / Dimensions: a × b × c unit" = w × d × h. */
export function textSizes(text: string): { w?: number; d?: number; h?: number } {
  const out: { w?: number; d?: number; h?: number } = {};
  for (const k of ['w', 'd', 'h'] as const) {
    const m = new RegExp(String.raw`(?:${LABEL[k]})(?:\s*\([^)]{0,12}\))?\s*[:=\-–]?\s*${N}(?:${U})?`, 'i').exec(text);
    const l = m ? null : new RegExp(String.raw`(?<![\p{L}\d])(?:${LETTER[k]})\s*[:=]?\s*${N}\s*(mm|cm)\b`, 'u').exec(text);
    const hit = m ?? l;
    if (hit) { const unit = (hit[2] ?? (/\((mm|cm|m)\)/i.exec(hit[0])?.[1] ?? 'cm')).toLowerCase(); const v = num(hit[1]) * UNIT_MM[unit]; if (v > 0 && v < 20000) out[k] = Math.round(v); }
  }
  if (out.w && (out.d || out.h)) return out;
  const t = new RegExp(String.raw`(?:wymiary|dimensions|size|rozmiar|ma[ßs]e)[^\d\n]{0,40}${N}\s*[x×*]\s*${N}(?:\s*[x×*]\s*${N})?${U}`, 'i').exec(text);
  if (t) {
    const f = UNIT_MM[t[4].toLowerCase()];
    const v = [t[1], t[2], t[3]].map(s => (s ? Math.round(num(s) * f) : undefined));
    return v[2] ? { w: v[0], d: v[1], h: v[2] } : { w: v[0], h: v[1] };
  }
  return out;
}

const GUESS: [RegExp, Product['category'], NonNullable<Product['shape']>?][] = [
  [/\b(sofa|kanap|naro[żz]nik|couch)/i, 'seating', { kind: 'sofa', options: { seats: 3 } }],
  [/\b(fotel|armchair)/i, 'seating', { kind: 'sofa', options: { seats: 1 } }],
  [/\b(krzes[łl]|chair|hoker|stool)/i, 'seating', { kind: 'box', options: {} }],
  [/\b([łl][óo][żz]k|bed\b|rama łóżka)/i, 'bed', { kind: 'bed', options: {} }],
  [/\b(st[óo][łl]|stolik|biurko|table|desk)/i, 'table', { kind: 'table', options: {} }],
  [/\b(szaf[ak]|komod|rega[łl]|witryn|wardrobe|cabinet|sideboard|dresser|bookcase|chest of drawers)/i, 'storage', { kind: 'cabinet', options: {} }],
  [/\b(obraz|plakat|grafika|painting|poster|print|canvas)/i, 'decor', { kind: 'art', options: {} }],
  [/\b(lustr|mirror)/i, 'decor', { kind: 'mirror', options: {} }],
  [/\b(dywan|rug|carpet)/i, 'decor', { kind: 'box', options: {} }],
  [/\b(lod[óo]wk|pralk|zmywark|piekarnik|p[łl]yta indukc|fridge|washing machine|dishwasher|oven)/i, 'appliance', { kind: 'appliance', options: {} }],
  [/\b(telewizor|\btv\b)/i, 'appliance', { kind: 'tv', options: {} }],
  [/\b(miska wc|toaleta|\bwc\b|toilet)/i, 'sanitary', { kind: 'wc', options: {} }],
  [/\b(umywalk|basin|washbasin)/i, 'sanitary', { kind: 'basin', options: {} }],
  [/\b(wann|bathtub|\bbath\b)/i, 'sanitary', { kind: 'bath', options: {} }],
  [/\b(kabina|brodzik|shower)/i, 'sanitary', { kind: 'shower', options: {} }],
  [/\b(lamp|kinkiet|plafon|pendant|oświetl|light)/i, 'lighting'],
  [/\b(p[łl]ytk|gres|terakot|glazur|tile)/i, 'tile'],
  [/\b(farb|paint)/i, 'paint'],
  [/\b(tapet|wallpaper)/i, 'wallpaper'],
  [/\b(panel|deska|parkiet|winyl|laminate|floor)/i, 'board'],
  [/\b(drzwi|door)/i, 'door'],
  [/\b(bateri|armatur|faucet|tap\b|mixer)/i, 'fixture'],
];
export function guessKind(name: string): { category?: Product['category']; shape?: NonNullable<Product['shape']> } {
  for (const [re, category, shape] of GUESS) if (re.test(name)) return { category, ...(shape ? { shape: { kind: shape.kind, options: { ...shape.options } } } : {}) };
  return {};
}

const abs = (u: string | undefined, base: string) => { if (!u) return undefined; try { return new URL(decode(u), base).toString(); } catch { return undefined; } };

/** Everything we can read about one product from its page. */
export function parseProductPage(html: string, url: string): ParsedPage {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const out: ParsedPage = { url, host };
  const ld = jsonLdProduct(html), meta = metaTags(html);
  const brand = ld?.brand ?? ld?.manufacturer;
  out.name = clean(ld?.name) ?? clean(meta.get('og:title')) ?? clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.split(/\s[|–-]\s/)[0]);
  out.brand = clean(typeof brand === 'string' ? brand : (brand as Record<string, unknown> | undefined)?.name) ?? clean(meta.get('product:brand'));
  out.sku = clean(ld?.sku ?? ld?.mpn ?? ld?.gtin13 ?? ld?.gtin) ?? clean(meta.get('product:retailer_item_id'));
  out.description = clean(ld?.description) ?? clean(meta.get('og:description')) ?? clean(meta.get('description'));
  out.siteName = clean(meta.get('og:site_name'));
  out.image = abs(firstImage(ld?.image) ?? meta.get('og:image') ?? meta.get('twitter:image'), url);
  out.price = offerPrice(ld?.offers);
  if (!out.price) {
    const a = num(meta.get('product:price:amount') ?? meta.get('og:price:amount') ?? '');
    if (a > 0) out.price = { amount: a, currency: (meta.get('product:price:currency') ?? meta.get('og:price:currency') ?? 'PLN').toUpperCase() };
  }
  const ldSize = { w: lengthMm(ld?.width), d: lengthMm(ld?.depth), h: lengthMm(ld?.height) };
  const txt = textSizes(pageText(html));
  const size = { w: ldSize.w ?? txt.w, d: ldSize.d ?? txt.d, h: ldSize.h ?? txt.h };
  if (size.w || size.d || size.h) out.size_mm = Object.fromEntries(Object.entries(size).filter(([, v]) => v)) as ParsedPage['size_mm'];
  const g = guessKind(`${out.name ?? ''} ${typeof ld?.category === 'string' ? ld.category : ''}`);
  if (g.category) out.category = g.category;
  if (g.shape) out.shape = g.shape;
  if (out.category === 'tile' || out.category === 'board') {
    const t = /(\d{2,4})\s*[x×]\s*(\d{2,4})(?:\s*(mm|cm))?/i.exec(out.name ?? '');
    if (t) { const f = (t[3] ?? 'cm').toLowerCase() === 'mm' ? 1 : 10; out.tile_mm = { w: Number(t[1]) * f, h: Number(t[2]) * f }; }
  }
  const portal = bimPortalOf(url);
  if (portal) out.portal = portal;
  return out;
}

/** The parsed page as a Library product: channel link (a shop or producer page) or bim (a BIM portal). The page
 *  picture is shown from the page (`source.image`) and never copied; a price is kept only in złoty (dated, with the
 *  page as its source). */
export function pageProduct(pg: ParsedPage, taken: Iterable<string>, today: string, edits: Partial<Pick<ParsedPage, 'name' | 'category'>> & { size_mm?: { w: number; d: number; h: number } } = {}): Product {
  const name = ((edits.name ?? pg.name ?? pg.host) || 'Product from a link').trim().slice(0, 200) || 'Product from a link';
  const category = edits.category ?? pg.category ?? 'furniture';
  const size = edits.size_mm ?? (pg.size_mm?.w && pg.size_mm.d && pg.size_mm.h ? pg.size_mm as { w: number; d: number; h: number } : undefined);
  const lic = pg.portal ? { ...LICENCES.bim, name: `${pg.portal.name} – use in your own project, do not redistribute`, url: pg.portal.terms } : { ...LICENCES.shop };
  const p = {
    id: uniqueId(slug(name), taken), name, category, prices: [], assets: [], tags: [], status: 'project', url: pg.url.slice(0, 500),
    ...(pg.brand ? { manufacturer: pg.brand } : {}), ...(pg.sku ? { sku: pg.sku.slice(0, 100) } : {}),
    ...(!pg.portal ? { supplier: pg.siteName ?? pg.host } : {}),
    ...(size ? { size_mm: size } : {}),
    ...(pg.tile_mm && (category === 'tile' || category === 'board') ? { actual_mm: pg.tile_mm, nominal: `${pg.tile_mm.w / 10}×${pg.tile_mm.h / 10}` } : {}),
    ...(pg.shape && !['tile', 'board', 'paint', 'wallpaper'].includes(category) ? { shape: pg.shape } : {}),
    ...(pg.description ? { note: pg.description.slice(0, 2000) } : {}),
    source: {
      kind: 'external', provider: (pg.portal?.name ?? pg.siteName ?? pg.host).slice(0, 200), url: pg.url.slice(0, 500), fetchedAt: today, ...(pg.sku ? { ref: pg.sku.slice(0, 200) } : {}),
      channel: pg.portal ? 'bim' : 'link', licence: lic, ...(pg.image ? { image: pg.image.slice(0, 1000) } : {}),
    },
  } as Product;
  if (pg.price && pg.price.currency === 'PLN')
    p.prices = [{ amount: Math.round(pg.price.amount * 100) / 100, currency: 'PLN', unit: category === 'tile' || category === 'board' ? 'm2' : 'pcs', date: today, source: pg.url.slice(0, 500), supplier: pg.siteName ?? pg.host, vat: true }];
  return p;
}
