// Mapping of the legacy catalogue extracts (tile market survey, ordered bathroom fittings, texture atlases) to a
// library part (E31-F01-S02). Pure – scripts/import-legacy-library.ts reads the private tree and writes the result
// OUTSIDE the repository; tests use synthetic objects of the same shape.
import { DEFAULT_PATTERNS, LibraryPart, slug, uniqueId, type Price, type Product } from './model';

export interface LegacyTileCatalog {
  provenance?: { type?: string; date?: string; description?: string; source_id?: string };
  manufacturers: Record<string, {
    name?: string; website?: string;
    collections?: Record<string, {
      name?: string; style?: string; body_type?: string; rectified?: boolean; slip_resistance?: string; surfaces?: string[];
      formats?: { nominal_cm?: string; actual_mm?: [number, number]; thickness_mm?: number; category?: string; weight_kg_sqm?: number; pack_pcs?: number; pack_m2?: number }[];
    }>;
  }>;
}
export interface LegacyFixtures {
  provenance?: { type?: string; date?: string; source_id?: string };
  fixtures: Record<string, {
    id?: string; manufacturer?: string; series?: string; name?: string; product_code?: string; quantity?: number; room?: string; color?: string; finish_code?: string;
    dimensions_mm?: { length?: number; width?: number; height?: number }; total_height_mm?: number; spout_reach_mm?: number; mounting?: string;
  }>;
}
export interface LegacyAtlas { variant?: string; tile_format?: string; label?: string; product?: string; product_url?: string; tile_size_mm?: [number, number]; file: string }
export interface PriceRow { id: string; amount: number; unit: Price['unit']; date: string; source: string; supplier?: string; status?: Price['status'] }

export interface ImportOptions {
  /** Keep only these nominal formats ('120x60', …); default: all. Orientation-insensitive. */
  formats?: string[];
  /** Blob store prefix the copied textures will have in the workspace (the script copies files next to the output). */
  texturePrefix?: string;
  prices?: PriceRow[];
}

const fmtKey = (s: string) => s.toLowerCase().replace(/\s/g, '').split(/[x×]/).map(Number).sort((a, b) => a - b).join('x');
const nominalLabel = (s: string) => s.replace(/x/i, '×');

export interface ImportReport { library: LibraryPart; warnings: string[] }

export function legacyToLibrary(src: { tiles?: LegacyTileCatalog; fixtures?: LegacyFixtures; atlases?: LegacyAtlas[] }, opts: ImportOptions = {}): ImportReport {
  const products: Product[] = [], warnings: string[] = [];
  const ids = () => products.map(p => p.id);
  const want = opts.formats?.length ? new Set(opts.formats.map(fmtKey)) : null;
  const tileDate = src.tiles?.provenance?.date;
  for (const [mk, m] of Object.entries(src.tiles?.manufacturers ?? {})) {
    for (const [ck, c] of Object.entries(m.collections ?? {})) {
      for (const f of c.formats ?? []) {
        const nominal = f.nominal_cm;
        if (!nominal) continue;
        if (want && !want.has(fmtKey(nominal))) continue;
        const id = uniqueId(slug(`${mk}-${ck}-${nominal}`), ids());
        const atlas = src.atlases?.find(a => a.variant === `${mk}_${ck}` && a.tile_format && fmtKey(a.tile_format) === fmtKey(nominal));
        const [w, h] = f.actual_mm ?? [];
        const p: Product = {
          id, name: `${m.name ?? mk} ${c.name ?? ck} ${nominalLabel(nominal)}`, category: 'tile',
          manufacturer: m.name ?? mk, collection: c.name ?? ck, nominal: nominalLabel(nominal),
          ...(w && h ? { actual_mm: { w: Math.max(w, h), h: Math.min(w, h) } } : {}),
          ...(f.thickness_mm ? { thickness_mm: f.thickness_mm } : {}),
          ...(f.pack_pcs ? { pack: { pcs: f.pack_pcs, ...(f.pack_m2 ? { m2: f.pack_m2 } : {}) } } : {}),
          ...(c.surfaces?.length ? { finish: c.surfaces.join(' / ').slice(0, 100) } : {}),
          ...(c.style ? { colour: c.style.slice(0, 100) } : {}),
          prices: [], assets: [],
          tags: ['calacatta', ...(c.rectified ? ['rektyfikowana'] : []), ...(f.category ? [f.category.slice(0, 40)] : [])],
          status: 'project',
          note: [c.body_type, c.slip_resistance && `antypoślizg ${c.slip_resistance}`, f.weight_kg_sqm && `${f.weight_kg_sqm} kg/m²`, tileDate && `zestawienie rynkowe ${tileDate}`].filter(Boolean).join('; ').slice(0, 2000) || undefined,
          ...(atlas?.product_url || m.website ? { url: (atlas?.product_url ?? m.website)!.slice(0, 500) } : {}),
        };
        if (!p.note) delete p.note;
        if (atlas) {
          const blob = `${opts.texturePrefix ?? 'import/textures'}/${atlas.file}`;
          p.assets.push({ kind: 'texture', blob, name: atlas.label ?? atlas.file });
          p.texture = { blob, size_mm: (atlas.tile_size_mm ?? [p.actual_mm?.w ?? 600, p.actual_mm?.h ?? 600]) as [number, number] };
        }
        products.push(p);
      }
    }
  }
  const fx = src.fixtures;
  for (const [key, f] of Object.entries(fx?.fixtures ?? {})) {
    const id = uniqueId(slug(f.id ?? f.product_code ?? key), ids());
    const d = f.dimensions_mm;
    const size = d?.length && d.width && d.height ? { w: d.length, d: d.width, h: d.height } : undefined;
    products.push({
      id, name: [f.name ?? key, f.manufacturer && `– ${f.manufacturer}`, f.series && f.series.length < 30 ? `(${f.series})` : undefined].filter(Boolean).join(' ').slice(0, 200), category: 'fixture',
      ...(f.manufacturer ? { manufacturer: f.manufacturer.slice(0, 200) } : {}), ...(f.series ? { collection: f.series.slice(0, 200) } : {}),
      ...(f.product_code ? { sku: f.product_code } : {}), ...(f.color ? { colour: f.color.slice(0, 100) } : {}), ...(f.finish_code ? { finish: f.finish_code } : {}),
      ...(size ? { size_mm: size } : {}),
      prices: [], assets: [], tags: ['armatura', ...(f.room ? [f.room] : [])],
      status: fx?.provenance?.type === 'ordered' ? 'ordered' : 'project',
      note: [f.quantity && `ilość ${f.quantity}`, f.mounting && `montaż ${f.mounting}`, fx?.provenance?.source_id && `źródło ${fx.provenance.source_id}`, fx?.provenance?.date].filter(Boolean).join('; ') || undefined,
    });
    if (!products[products.length - 1].note) delete products[products.length - 1].note;
  }
  // price observations (owner-supplied CSV: there are no prices in the legacy extracts)
  for (const row of opts.prices ?? []) {
    const p = products.find(x => x.id === row.id || x.sku === row.id);
    if (!p) { warnings.push(`cena dla nieznanego produktu ${row.id}`); continue; }
    p.prices.push({ amount: row.amount, currency: 'PLN', unit: row.unit, date: row.date, source: row.source, ...(row.supplier ? { supplier: row.supplier } : {}), ...(row.status ? { status: row.status } : {}) });
  }
  for (const p of products) if (!p.prices.length) warnings.push(`${p.id}: brak obserwacji ceny (dodaj wiersz w --prices albo w edytorze biblioteki)`);
  const library = LibraryPart.parse({
    revision: 1, products,
    templates: products.some(p => p.category === 'fixture') ? [{ id: 'armatura-zamowiona', name: 'Armatura zamówiona', kind: 'finish', products: products.filter(p => p.category === 'fixture').map(p => p.id) }] : [],
    patterns: DEFAULT_PATTERNS,
  });
  return { library, warnings };
}

/** 'id;amount;unit;date;source[;supplier[;status]]' rows (header and # comments skipped, ',' decimal accepted). */
export function parsePriceCsv(text: string): PriceRow[] {
  const out: PriceRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith('#') || /^id[;,]/i.test(l)) continue;
    const c = l.split(';').map(s => s.trim());
    const amount = Number((c[1] ?? '').replace(',', '.'));
    if (c.length < 5 || !Number.isFinite(amount) || !/^(pcs|m2|pack|m)$/.test(c[2]) || !/^\d{4}-\d{2}-\d{2}$/.test(c[3])) throw new Error(`Zły wiersz cennika: ${l}`);
    out.push({ id: c[0], amount, unit: c[2] as PriceRow['unit'], date: c[3], source: c[4], ...(c[5] ? { supplier: c[5] } : {}), ...(c[6] ? { status: c[6] as PriceRow['status'] } : {}) });
  }
  return out;
}
