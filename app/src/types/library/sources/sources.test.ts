// Catalogue sources: generic shapes, licences, product-page parsing, open libraries (mocked network), uploads.
import { describe, expect, it, vi } from 'vitest';
import { LibraryPart, Product } from '../model';
import { productPayload } from '../compute';
import { ProductV1_3 } from '../../../contracts/catalog';
import { drawnProduct, GENERIC_SHAPES, genericProduct, missingGeneric } from './generic';
import { licenceOf, LICENCES, shareable } from './licence';
import { bimPortalOf, checkLink, pageProduct, parseProductPage, textSizes } from './pageparse';
import { fetchPage, PageBlockedError } from './fetchers';
import { openProduct, paintingSize, polyHavenFiles, searchPaintings, searchPolyHaven } from './openlib';
import { ifcFacts, sheetFacts, uploadKind, uploadProduct } from './upload';

const valid = (p: Product) => { const r = Product.safeParse(p); if (!r.success) throw new Error(JSON.stringify(r.error.issues)); return r.data; };
const json = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));

describe('1 generic library and 6 draw your own', () => {
  it('every generic shape is a valid product with a shape, a size, our own licence; ids are unique', () => {
    const ps = GENERIC_SHAPES.map(genericProduct).map(valid);
    expect(new Set(ps.map(p => p.id)).size).toBe(ps.length);
    for (const p of ps) { expect(p.shape?.kind).toBeTruthy(); expect(p.size_mm?.w).toBeGreaterThan(0); expect(p.source?.channel).toBe('generic'); expect(licenceOf(p).share).toBe(true); }
    expect(LibraryPart.safeParse({ products: ps }).success).toBe(true);
  });
  it('adds only the missing generic shapes', () => {
    const one = genericProduct(GENERIC_SHAPES[0]);
    expect(missingGeneric([one]).length).toBe(GENERIC_SHAPES.length - 1);
  });
  it('the payload carries shape and source to consumers (ProductRef 1.3)', () => {
    const p = valid(genericProduct(GENERIC_SHAPES.find(g => g.id === 'generic-sofa-3')!));
    const out = productPayload(p, 'w', 'lib');
    expect(ProductV1_3.safeParse(out).success).toBe(true);
    expect(out.shape).toEqual({ kind: 'sofa', options: { seats: 3 } });
    expect(out.source?.channel).toBe('generic');
  });
  it('draw your own: own sizes, clamped options only where the shape has them, own licence', () => {
    const base = GENERIC_SHAPES.find(g => g.id === 'generic-wardrobe-100')!;
    const p = valid(drawnProduct({ from: base, name: 'Hall wardrobe', size: { w: 1234.4, d: 600, h: 2400 }, options: { doors: 12, drawers: 2, seats: 3 }, colour: '#aabbcc', material: 'Oak' }, ['hall-wardrobe']));
    expect(p.id).toBe('hall-wardrobe-2');
    expect(p.size_mm).toEqual({ w: 1234, d: 600, h: 2400 });
    expect(p.shape).toEqual({ kind: 'cabinet', options: { doors: 8, drawers: 2 } });
    expect(p.finish).toBe('Oak');
    expect(p.source).toMatchObject({ channel: 'drawn', licence: { id: 'user' } });
  });
});

describe('licences', () => {
  it('defaults per channel; files of a non-shareable product stay out of an export, facts and link stay', () => {
    const p = valid({ id: 'x', name: 'X', category: 'furniture', prices: [], assets: [{ kind: 'model', blob: 'blobs/a.ifc' }], tags: [], status: 'project', url: 'https://shop.example/x',
      geometry: { blob: 'blobs/a.glb', format: 'glb', bbox_m: { min: [0, 0, 0], max: [1, 1, 1] } }, source: { kind: 'external', channel: 'bim' } } as never);
    expect(licenceOf(p).id).toBe('bim-portal');
    const r = shareable(p);
    expect(r.withheld).toBe(2);
    expect(r.product.assets).toEqual([]);
    expect(r.product.geometry).toBeUndefined();
    expect(r.product.url).toBe('https://shop.example/x');
    const own = valid({ ...p, source: { kind: 'local', channel: 'upload', licence: { ...LICENCES.user } } } as never);
    expect(shareable(own).withheld).toBe(0);
    expect(licenceOf(valid({ id: 'y', name: 'Y', category: 'tile', prices: [], assets: [], tags: [], status: 'project' } as never)).id).toBe('user');
  });
});

const SHOP = `<!doctype html><html><head><title>Sofa Lumi 3 | Shop</title>
<meta property="og:title" content="Sofa Lumi 3-osobowa">
<meta property="og:image" content="/img/lumi.jpg"><meta property="og:site_name" content="Meble Example">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Sofa Lumi 3-osobowa &amp; pufa","brand":{"@type":"Brand","name":"Lumi"},"sku":"LU-3","image":["https://cdn.example/lumi.jpg"],
"offers":{"@type":"Offer","price":"2499.00","priceCurrency":"PLN"},"width":{"@type":"QuantitativeValue","value":220,"unitCode":"CMT"}}]}</script></head>
<body><h1>Sofa</h1><dl><dt>Głębokość</dt><dd>95 cm</dd><dt>Wysokość (cm)</dt><dd>82</dd></dl></body></html>`;

describe('3 product link', () => {
  it('reads JSON-LD Product, sizes from schema.org and the page text, guesses the kind', () => {
    const pg = parseProductPage(SHOP, 'https://www.meble.example/p/lumi');
    expect(pg).toMatchObject({ name: 'Sofa Lumi 3-osobowa & pufa', brand: 'Lumi', sku: 'LU-3', image: 'https://cdn.example/lumi.jpg', price: { amount: 2499, currency: 'PLN' }, siteName: 'Meble Example', category: 'seating', host: 'meble.example' });
    expect(pg.size_mm).toEqual({ w: 2200, d: 950, h: 820 });
    expect(pg.shape?.kind).toBe('sofa');
    const p = valid(pageProduct(pg, [], '2026-12-10'));
    expect(p.size_mm).toEqual({ w: 2200, d: 950, h: 820 });
    expect(p.prices[0]).toMatchObject({ amount: 2499, unit: 'pcs', date: '2026-12-10', source: 'https://www.meble.example/p/lumi' });
    expect(p.source).toMatchObject({ channel: 'link', image: 'https://cdn.example/lumi.jpg', licence: { id: 'shop-page', store: false } });
    expect(p.assets).toEqual([]);   // the shop photo is never copied
  });
  it('falls back to Open Graph meta and a "Wymiary" triple; keeps no foreign-currency price', () => {
    const html = `<meta property="og:title" content="Komoda Nord"><meta property="product:price:amount" content="199"><meta property="product:price:currency" content="EUR"><p>Wymiary: 80 x 45 x 85 cm</p>`;
    const pg = parseProductPage(html, 'https://nord.example/k');
    expect(pg.name).toBe('Komoda Nord');
    expect(pg.size_mm).toEqual({ w: 800, d: 450, h: 850 });
    expect(pg.category).toBe('storage');
    expect(valid(pageProduct(pg, [], '2026-12-10')).prices).toEqual([]);
  });
  it('tile sizes from the name; labelled sizes in mm', () => {
    expect(parseProductPage('<title>Gres Stone 60x120 mat</title>', 'https://t.example/x').tile_mm).toEqual({ w: 600, h: 1200 });
    expect(textSizes('Width: 600 mm\nDepth: 560 mm\nHeight: 720 mm')).toEqual({ w: 600, d: 560, h: 720 });
  });
  it('review fixes: bad entities do not crash, Polish "w" is not a width, long codes and links are cut or refused', () => {
    expect(() => parseProductPage('<title>Szafa &#99999999; &#x110000;</title>', 'https://s.example/a')).not.toThrow();
    expect(textSizes('Dostawa w 3 dni\nSzerokość: 80 cm\nGłębokość: 60 cm')).toEqual({ w: 800, d: 600 });
    expect(textSizes('Wysyłka w 24 godziny')).toEqual({});
    expect(textSizes('W 80 cm × D 60 cm × H 200 cm')).toEqual({ w: 800, d: 600, h: 2000 });
    const pg = parseProductPage(`<script type="application/ld+json">{"@type":"Product","name":"Stół","sku":"${'X'.repeat(150)}"}</script>`, 'https://s.example/a');
    expect(valid(pageProduct(pg, [], '2026-12-10')).sku).toHaveLength(100);
    expect(parseProductPage('<script type="application/ld+json">{"@type":"Product","name":"Stół","sku":12345}</script>', 'https://s.example/a').sku).toBe('12345');
    expect(checkLink('https://s.example/p?id=7&utm_source=x&gclid=y')).toEqual({ ok: true, url: 'https://s.example/p?id=7' });
    expect(checkLink('https://s.example/p?q=' + 'a'.repeat(600)).ok).toBe(false);
  });
  it('accepts only public web addresses', () => {
    expect(checkLink('https://shop.example/a#x')).toEqual({ ok: true, url: 'https://shop.example/a' });
    for (const bad of ['ftp://x.example', 'http://localhost:3000', 'http://192.168.1.4/', 'https://u:p@x.example', 'nonsense']) expect(checkLink(bad).ok).toBe(false);
    // LIB-SRC-003: the same rule as the link reader – local names, single-label hosts, IPv6 literals, shared,
    // decimal-written and multicast addresses, non-standard ports
    for (const bad of ['http://router/', 'http://nas.lan/', 'http://printer.home.arpa/', 'http://app.localhost/', 'http://[::1]/', 'http://[fd00::1]/',
      'http://100.64.0.1/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://224.0.0.1/', 'http://172.20.0.1/', 'https://shop.example:8443/a'])
      expect(checkLink(bad), bad).toMatchObject({ ok: false });
    expect(checkLink('http://172.32.0.1/').ok).toBe(true);
    expect(checkLink('https://shop.example:443/a').ok).toBe(true);
    expect(checkLink('http://10.0.0.1/')).toMatchObject({ reason: expect.stringMatching(/public web addresses/) });
  });
  it('fetchPage goes through the link reader when set, and reports a CORS block as PageBlockedError', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('<title>A</title>'));
    await fetchPage('https://shop.example/a', { proxy: 'https://reader.example/', fetchImpl: f });
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://reader.example/page?url=https%3A%2F%2Fshop.example%2Fa');
    await expect(fetchPage('https://shop.example/a', { proxy: '', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })).rejects.toBeInstanceOf(PageBlockedError);
  });
});

describe('4 BIM portal', () => {
  it('recognises portals; their products keep files in the project but do not share them', () => {
    expect(bimPortalOf('https://www.bimobject.com/pl/product/x')?.name).toBe('BIMobject');
    expect(bimPortalOf('https://shop.example')).toBeUndefined();
    const p = valid(pageProduct(parseProductPage('<title>Fotel Oslo</title>', 'https://www.bimobject.com/x'), [], '2026-12-10'));
    expect(p.source).toMatchObject({ channel: 'bim', provider: 'BIMobject', licence: { id: 'bim-portal', store: true, share: false } });
    expect(p.supplier).toBeUndefined();
  });
});

describe('2 open libraries (mocked)', () => {
  it('Poly Haven: search filters by words, texture keeps its real size, CC0 with credit', async () => {
    const f = json({ oak_veneer: { name: 'Oak Veneer', type: 1, categories: ['wood'], tags: ['oak', 'floor'], dimensions: [2000, 1000], authors: { 'Rob T': 'All' } }, red_brick: { name: 'Red Brick', type: 1, tags: ['brick'] } });
    const hits = await searchPolyHaven('oak', 'texture', f);
    expect(hits.map(h => h.id)).toEqual(['oak_veneer']);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://api.polyhaven.com/assets?type=textures');
    const p = valid(openProduct(hits[0], [], { image: 'blobs/oak.jpg' }));
    expect(p.texture).toEqual({ blob: 'blobs/oak.jpg', size_mm: [2000, 1000] });
    expect(p.source).toMatchObject({ channel: 'open', provider: 'Poly Haven', licence: { id: 'CC0-1.0', share: true } });
    expect(p.source?.licence?.attribution).toContain('Rob T');
  });
  it('Poly Haven files: 1k colour map for textures, 1k glTF for models', async () => {
    const tex = await polyHavenFiles('oak', 'texture', json({ Diffuse: { '1k': { jpg: { url: 'https://dl.example/oak_diff_1k.jpg' } } }, nor_gl: {}, gltf: {} }));
    expect(tex.url).toBe('https://dl.example/oak_diff_1k.jpg');
    const mod = await polyHavenFiles('chair', 'model', json({ gltf: { '1k': { gltf: { url: 'https://dl.example/chair_1k.gltf', include: { 'textures/a.jpg': { url: 'https://dl.example/textures/a.jpg' } } } } } }));
    expect(mod).toEqual({ url: 'https://dl.example/chair_1k.gltf', include: { 'textures/a.jpg': 'https://dl.example/textures/a.jpg' } });
  });
  it('Art Institute of Chicago: public-domain paintings with real size; product is a picture shape', async () => {
    const f = json({ config: { iiif_url: 'https://iiif.example' }, data: [{ id: 7, title: 'Water Lilies', artist_title: 'Claude Monet', image_id: 'abc', dimensions: '89.9 × 94.1 cm (35 3/8 × 37 in.)' }, { id: 8, title: 'No image', image_id: null }] });
    const hits = await searchPaintings('monet', f);
    expect(String((f.mock.calls[0] as unknown as [string])[0])).toContain('is_public_domain]=true');
    expect(hits).toHaveLength(1);
    expect(hits[0].size_mm).toEqual([941, 899]);
    const p = valid(openProduct(hits[0], [], { image: 'blobs/wl.jpg' }));
    expect(p).toMatchObject({ category: 'decor', shape: { kind: 'art' }, size_mm: { w: 941, d: 30, h: 899 } });
    expect(paintingSize('no size')).toBeUndefined();
  });
});

describe('5 upload', () => {
  it('file kinds', () => {
    expect(['a.pdf', 'b.GLB', 'c.obj', 'd.ifc', 'e.jpeg', 'f.dwg'].map(uploadKind)).toEqual(['sheet', 'gltf', 'obj', 'ifc', 'photo', 'unknown']);
  });
  it('product sheet: name, maker, code and sizes from the text', () => {
    const f = sheetFacts('KARTA PRODUKTU\nNazwa produktu: Szafka wisząca Linea 60\nProducent: Example Meble\nKod: LIN-060-W\nSzerokość: 60 cm\nGłębokość: 35 cm\nWysokość: 72 cm', 'karta.pdf');
    expect(f).toMatchObject({ name: 'Szafka wisząca Linea 60', manufacturer: 'Example Meble', sku: 'LIN-060-W', size_mm: { w: 600, d: 350, h: 720 }, category: 'storage' });
    const p = valid(uploadProduct({ name: 'karta', taken: [], kind: 'sheet', facts: f }));
    expect(p.source).toMatchObject({ channel: 'upload', licence: { id: 'unknown', store: true, share: false } });
    expect(p.shape?.kind).toBe('cabinet');
  });
  it('IFC: element name, unit, quantities and manufacturer property', () => {
    const step = `ISO-10303-21;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#10=IFCFURNITURE('2O2Fr$t4X7Zf8NOew3FLOH',$,'Armchair Oslo',$,$,$,$,$,$);
#20=IFCQUANTITYLENGTH('Width',$,$,820.,$);
#21=IFCQUANTITYLENGTH('Depth',$,$,790.,$);
#22=IFCQUANTITYLENGTH('Height',$,$,760.,$);
#30=IFCPROPERTYSINGLEVALUE('Manufacturer',$,IFCLABEL('Nordic ''Chairs'''),$);
#31=IFCPROPERTYSINGLEVALUE('ArticleNumber',$,IFCIDENTIFIER('OS-1'),$);
ENDSEC;`;
    expect(ifcFacts(step)).toMatchObject({ name: 'Armchair Oslo', ifcClass: 'IFCFURNITURE', lengthUnit: 1, size_mm: { w: 820, d: 790, h: 760 }, manufacturer: "Nordic 'Chairs'", sku: 'OS-1' });
    expect(ifcFacts(step.replace('.MILLI.', '$').replace(/820\.|790\.|760\./g, '0.8')).size_mm).toEqual({ w: 800, d: 800, h: 800 });
  });
  it('IFC in feet/inches: sizes are left for the user', () => {
    expect(ifcFacts(`#1=IFCCONVERSIONBASEDUNIT(#2,.LENGTHUNIT.,'FOOT',#3);\n#10=IFCFURNITURE('x',$,'Desk',$,$,$,$,$,$);\n#20=IFCQUANTITYLENGTH('Width',$,$,5.,$);`).size_mm).toBeUndefined();
  });
  it('tile photo: a tile with its real size', () => {
    const p = valid(uploadProduct({ name: 'Terrazzo', taken: [], kind: 'photo', tile_mm: { w: 600, h: 600 } }));
    expect(p).toMatchObject({ category: 'tile', actual_mm: { w: 600, h: 600 }, nominal: '60×60' });
    expect(p.shape).toBeUndefined();
  });
});
