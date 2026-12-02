// Cladding commands (every edit goes through the bus → undo/redo, history, AI tools). Design edits target the ACTIVE
// option (finishes.yaml – sdk/options swap layout); options themselves are `cladding.option.*` from sdk/options.
import { z } from 'zod';
import type { ApplyContext, Json, Parts } from '../../sdk';
import { OPTIONS_PART, activeOptionId, defineCommand, readOptions, readPart, withPart } from '../../sdk';
import type { BandDesign, CladdingPart as CladdingPartT, SurfaceDesign } from './model';
import { activeFinishes, sameSurface } from './engine';
import { BandDesign as BandSchema, BandKind, CLADDING, CladdingPart, CustomPattern, FINISHES, FinishesPart, FreeSurface, GENERIC_PREFIX, LocalProduct, ProductKind, isGenericSized } from './model';

const cl = (parts: Readonly<Parts>): CladdingPartT => CladdingPart.parse(readPart(parts, CLADDING));
const putCl = (parts: Readonly<Parts>, p: CladdingPartT): Parts => withPart(parts, CLADDING, CladdingPart.parse(p));
const q = (x: number) => Math.round(x * 10) / 10;
const Pt = z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)]);
const settingsOf = (ctx: ApplyContext | undefined) => ctx?.component.settings as Record<string, Json> | undefined;
const finishes = (ctx: ApplyContext | undefined, parts: Readonly<Parts>) => activeFinishes(parts, settingsOf(ctx));
/** Write the active option's finishes (and drop the migration copy left on the active option entry, if any). */
function putFinishes(ctx: ApplyContext | undefined, parts: Readonly<Parts>, list: SurfaceDesign[]): Parts {
  let out = withPart(parts, FINISHES, FinishesPart.parse({ finishes: list }));
  const opts = readOptions(parts), active = activeOptionId(parts, settingsOf(ctx));
  if (opts.list.some(o => o.id === active && o.parts)) out = withPart(out, OPTIONS_PART, { list: opts.list.map(o => { if (o.id !== active) return o; const { parts: _p, ...rest } = o; return rest; }) } as unknown as Json);
  return out;
}
function editFinish(ctx: ApplyContext | undefined, parts: Readonly<Parts>, surface: string, f: (d: SurfaceDesign | undefined) => SurfaceDesign | undefined): Parts {
  const list = finishes(ctx, parts);
  const cur = list.find(x => x.surface === surface) ?? list.find(x => sameSurface(x.surface, surface));
  const next = f(cur);
  return putFinishes(ctx, parts, next ? (cur ? list.map(x => (x === cur ? next : x)) : [...list, next]) : list.filter(x => x !== cur));
}
const KIND_BAND: Partial<Record<z.infer<typeof ProductKind>, BandDesign['kind']>> = {
  tile: 'tiles', stone: 'tiles', board: 'boards', laminate: 'boards', vinyl: 'boards', panel: 'panel', acoustic: 'panel', veneer: 'veneer',
  slat: 'slats', wallpaper: 'wallpaper', carpet: 'carpet', resin: 'resin', plasterboard: 'ceiling', ceiling: 'ceiling', paint: 'paint', primer: 'paint', plaster: 'plaster',
};
export const bandKindFor = (k: z.infer<typeof ProductKind>): BandDesign['kind'] => KIND_BAND[k] ?? 'none';
/** Kind-specific defaults when a product of that family is first assigned (module, ceiling system, finish family). */
const bandDefaults = (k: z.infer<typeof ProductKind>): Partial<BandDesign> => (
  k === 'plasterboard' ? { ceiling: { system: 'plasterboard' } } : k === 'ceiling' ? { ceiling: { system: 'suspended' } } :
  k === 'slat' ? { module: { width_mm: 30, gap_mm: 15, length_mm: 2700 } } : k === 'wallpaper' ? { module: { width_mm: 530, match: 'straight' } } :
  k === 'laminate' || k === 'vinyl' ? { finish: k, pattern: 'brick-1/3', joint: { width_mm: 0, color: '#B8B2A7' } } : k === 'board' ? { pattern: 'brick-1/3', joint: { width_mm: 0, color: '#B8B2A7' } } :
  k === 'resin' ? { finish: 'microcement' } : {});   // paint coats: band value, else the library product's, else 2
const nextBandId = (d: SurfaceDesign | undefined) => { for (let i = 1; ; i++) if (!d?.bands.some(b => b.id === `B${i}`)) return `B${i}`; };
const sample = (parts: Readonly<Parts>) => { const f = finishes(undefined, parts); return { fin: f[0], band: f[0]?.bands[0] }; };

// ───────── products and surfaces (catalogue) ─────────
export const addProduct = defineCommand<z.input<typeof LocalProduct>>({
  type: 'cladding.addProduct',
  schema: LocalProduct,
  update: (_c, parts, p) => {
    const m = cl(parts), prod = LocalProduct.parse(p);
    if (['tile', 'board', 'panel'].includes(prod.kind) && !(prod.length_mm && prod.width_mm)) throw new Error('A tile, board or panel needs a length and a width');
    return putCl(parts, { ...m, products: m.products.some(x => x.id === prod.id) ? m.products.map(x => (x.id === prod.id ? prod : x)) : [...m.products, prod] });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Produkt ${p.name}` : `Product ${p.name}`),
  examples: () => [
    { id: 'tile-60x120', name: 'Płytka 60×120 jasna', kind: 'tile' as const, length_mm: 1197, width_mm: 597, thickness_mm: 9, pack: { pcs: 2 }, color: '#ECE7DC' },
    { id: 'paint-white', name: 'Farba lateksowa biała', kind: 'paint' as const, coverage: 10, pack: { l: 5 } },
    { id: 'oak-board', name: 'Deska dębowa 1200×190', kind: 'board' as const, length_mm: 1200, width_mm: 190, pack: { m2: 2.28 }, color: '#C8A27A' },
  ],
});

export const removeProduct = defineCommand<{ id: string }>({
  type: 'cladding.removeProduct',
  schema: z.object({ id: z.string().min(1) }),
  update: (_c, parts, p) => { const m = cl(parts); if (!m.products.some(x => x.id === p.id)) throw new Error(`There is no product ${p.id}`); return putCl(parts, { ...m, products: m.products.filter(x => x.id !== p.id) }); },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń produkt ${p.id}` : `Remove product ${p.id}`),
  examples: parts => cl(parts).products.slice(0, 1).map(x => ({ id: x.id })),
});

export const addFreeSurface = defineCommand<{ id?: string; name: string; kind: 'floor' | 'wall' | 'ceiling'; width_mm: number; height_mm: number }>({
  type: 'cladding.addFreeSurface',
  schema: z.object({ id: z.string().min(1).max(40).regex(/^[A-Za-z0-9_.-]+$/).optional(), name: z.string().min(1).max(120), kind: z.enum(['floor', 'wall', 'ceiling']), width_mm: z.number().positive().max(50000), height_mm: z.number().positive().max(50000) }),
  update: (_c, parts, p) => {
    const m = cl(parts);
    let id = p.id ?? 'F1';
    if (!p.id) for (let i = 1; m.surfaces.some(s => s.id === id); i++) id = `F${i + 1}`;
    if (m.surfaces.some(s => s.id === id)) throw new Error(`Surface ${id} already exists`);
    const w = q(p.width_mm), h = q(p.height_mm);
    return putCl(parts, { ...m, surfaces: [...m.surfaces, FreeSurface.parse({ id, name: p.name, kind: p.kind, outline: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] })] });
  },
  describe: (p, l) => (l === 'pl' ? `Powierzchnia swobodna ${p.name} ${p.width_mm}×${p.height_mm}` : `Free-form surface ${p.name} ${p.width_mm}×${p.height_mm}`),
  examples: () => [{ name: 'Ściana 2,40 × 2,10', kind: 'wall' as const, width_mm: 2400, height_mm: 2100 }],
});

export const setFreeSurface = defineCommand<{ id: string; outline?: [number, number][]; holes?: [number, number][][]; name?: string }>({
  type: 'cladding.setFreeSurface',
  schema: z.object({ id: z.string().min(1), outline: z.array(Pt).min(3).max(200).optional(), holes: z.array(z.array(Pt).min(3).max(200)).max(50).optional(), name: z.string().min(1).max(120).optional() }),
  update: (_c, parts, p) => {
    const m = cl(parts), s = m.surfaces.find(x => x.id === p.id);
    if (!s) throw new Error(`There is no surface ${p.id}`);
    const rq = (r: [number, number][]) => r.map(([u, v]) => [q(u), q(v)] as [number, number]);
    return putCl(parts, { ...m, surfaces: m.surfaces.map(x => (x.id === p.id ? { ...x, ...(p.name ? { name: p.name } : {}), ...(p.outline ? { outline: rq(p.outline) } : {}), ...(p.holes ? { holes: p.holes.map(rq) } : {}) } : x)) });
  },
  describe: (p, l) => (l === 'pl' ? `Zmiana powierzchni ${p.id}` : `Edit surface ${p.id}`),
  examples: parts => cl(parts).surfaces.slice(0, 1).map(s => ({ id: s.id, holes: [[[300, 0], [1100, 0], [1100, 2000], [300, 2000]] as [number, number][]] })),
});

export const removeFreeSurface = defineCommand<{ id: string }>({
  type: 'cladding.removeFreeSurface',
  schema: z.object({ id: z.string().min(1) }),
  update: (ctx, parts, p) => {
    const m = cl(parts); if (!m.surfaces.some(x => x.id === p.id)) throw new Error(`There is no surface ${p.id}`);
    const urn = `free:${p.id}`;
    // the surface's finishes go in every option: the active finishes.yaml and the inactive copies
    let out = putFinishes(ctx, putCl(parts, { ...m, surfaces: m.surfaces.filter(x => x.id !== p.id) }), finishes(ctx, parts).filter(f => f.surface !== urn));
    const opts = readOptions(out);
    out = withPart(out, OPTIONS_PART, { list: opts.list.map(o => {
      const f = o.parts?.[FINISHES] ? FinishesPart.safeParse(o.parts[FINISHES]) : undefined;
      return f?.success ? { ...o, parts: { ...o.parts, [FINISHES]: { finishes: f.data.finishes.filter(x => x.surface !== urn) } } } : o;
    }) } as unknown as Json);
    return out;
  },
  describe: (p, l) => (l === 'pl' ? `Usuń powierzchnię ${p.id}` : `Remove surface ${p.id}`),
  examples: parts => cl(parts).surfaces.slice(0, 1).map(s => ({ id: s.id })),
});

export const setRoom = defineCommand<{ room: string | null }>({
  type: 'cladding.setRoom',
  schema: z.object({ room: z.string().min(1).nullable() }),
  update: (_c, parts, p) => { const m = cl(parts); const { room: _r, ...rest } = m; return putCl(parts, p.room ? { ...rest, room: p.room } : rest); },
  describe: (p, l) => (p.room ? (l === 'pl' ? `Pomieszczenie ${p.room}` : `Room ${p.room}`) : l === 'pl' ? 'Wszystkie pomieszczenia' : 'All rooms'),
  examples: () => [{ room: 'plan#R03' }, { room: null }],
});

export const setRules = defineCommand<{ minCut?: { fraction?: number; mm?: number }; kerf_mm?: number }>({
  type: 'cladding.setRules',
  schema: z.object({ minCut: z.object({ fraction: z.number().min(0).max(1).optional(), mm: z.number().min(0).max(2000).optional() }).optional(), kerf_mm: z.number().min(0).max(20).optional() }),
  update: (_c, parts, p) => { const m = cl(parts); return putCl(parts, { ...m, ...(p.minCut ? { minCut: p.minCut } : {}), ...(p.kerf_mm !== undefined ? { kerf_mm: p.kerf_mm } : {}) }); },
  describe: (p, l) => (l === 'pl' ? `Minimalna docinka ${p.minCut?.mm ?? '–'} mm / ${p.minCut?.fraction !== undefined ? Math.round(p.minCut.fraction * 100) + '%' : '–'}` : `Minimum cut ${p.minCut?.mm ?? '–'} mm`),
  examples: () => [{ minCut: { fraction: 1 / 3, mm: 200 } }, { minCut: { mm: 150 }, kerf_mm: 2 }],
});

export const addPattern = defineCommand<z.input<typeof CustomPattern>>({
  type: 'cladding.addPattern',
  schema: CustomPattern,
  update: (_c, parts, p) => { const m = cl(parts), pat = CustomPattern.parse(p); return putCl(parts, { ...m, patterns: [...m.patterns.filter(x => x.id !== pat.id), pat] }); },
  describe: (p, l) => (l === 'pl' ? `Wzór ${p.name.pl}` : `Pattern ${p.name.en}`),
  examples: () => [{ id: 'brick-1/4', name: { pl: 'Przesunięcie o ¼', en: 'Brick ¼' }, kind: 'brick' as const, offset: 0.25, wastePct: 12 }],
});

// ───────── finishes (active option) ─────────
export const assignProduct = defineCommand<{ surface: string; product: string; productKind?: z.infer<typeof ProductKind>; height_mm?: number; from_mm?: number; band?: string }>({
  type: 'cladding.assignProduct',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1), productKind: ProductKind.optional(), height_mm: z.number().positive().max(100000).optional(), from_mm: z.number().min(-100000).max(100000).optional(), band: z.string().optional() }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    // without kind / height (bathroom façade: { surface, product }) the band is a tile band over the whole surface
    const pk = p.productKind ?? 'tile', kind = bandKindFor(pk);
    const base = d ?? { surface: p.surface, bands: [] };
    if (pk === 'skirting') return { ...base, skirting: { product: p.product, height_mm: 60 } };
    if (pk === 'cornice' || pk === 'profile') {
      const tk = pk === 'cornice' ? 'cornice' as const : 'edge' as const;
      return { ...base, trims: [...(base.trims ?? []).filter(t => t.kind !== tk), { kind: tk, product: p.product }] };
    }
    if (pk === 'layer') {
      if (!base.bands.length) throw new Error('Give the surface a finish first, then add the build-up layers');
      const b0 = base.bands[0];
      return { ...base, bands: [{ ...b0, layers: [...(b0.layers ?? []), { material: p.product.split('#').pop() ?? p.product, thickness_mm: 0, product: p.product }] }, ...base.bands.slice(1)] };
    }
    if (base.bands.length) {
      const target = base.bands.find(b => b.id === p.band) ?? base.bands[0];
      return { ...base, bands: base.bands.map(b => (b.id === target.id ? BandSchema.parse({ ...b, ...(b.kind === kind ? {} : bandDefaults(pk)), kind, product: p.product }) : b)) };
    }
    return { ...base, bands: [BandSchema.parse({ id: 'B1', kind, product: p.product, from_mm: q(p.from_mm ?? (p.height_mm === undefined ? -100000 : 0)), to_mm: q(p.height_mm ?? 100000), origin: [0, 0], ...bandDefaults(pk) })] };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `${p.product} → ${p.surface}` : `${p.product} → ${p.surface}`),
  examples: parts => { const m = cl(parts), s = m.surfaces[0], pr = m.products[0]; return s && pr ? [{ surface: `free:${s.id}`, product: pr.id, productKind: pr.kind, height_mm: 2100 }] : []; },
});

export const setBand = defineCommand<{ surface: string; band: z.input<typeof BandSchema>}>({
  type: 'cladding.setBand',
  schema: z.object({ surface: z.string().min(1), band: BandSchema }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const b = BandSchema.parse({ ...p.band, origin: [q(p.band.origin?.[0] ?? 0), q(p.band.origin?.[1] ?? 0)] });
    if (b.to_mm <= b.from_mm) throw new Error('A band must be taller than 0 mm');
    const bands = d?.bands.some(x => x.id === b.id) ? d.bands.map(x => (x.id === b.id ? b : x)) : [...(d?.bands ?? []), b];
    return { ...(d ?? { surface: p.surface }), bands: bands.sort((x, y) => x.from_mm - y.from_mm) } as SurfaceDesign;
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Pas ${p.band.id} na ${p.surface}` : `Band ${p.band.id} on ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: { ...s.band, joint: { width_mm: 3, color: '#8A8580' }, pattern: 'brick-1/2' } }, { surface: s.fin.surface, band: { ...s.band, rotationDeg: 45 } }] : []; },
});

export const splitBand = defineCommand<{ surface: string; at_mm: number; kind?: z.infer<typeof BandKind>; product?: string}>({
  type: 'cladding.splitBand',
  schema: z.object({ surface: z.string().min(1), at_mm: z.number().min(-100000).max(100000), kind: BandKind.optional(), product: z.string().optional() }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const at = q(p.at_mm);
    const host = d?.bands.find(b => b.from_mm < at && b.to_mm > at);
    if (!d || !host) throw new Error('The split height is outside the bands');
    const id = nextBandId(d);
    const upper = BandSchema.parse({ ...host, id, from_mm: at, ...(p.kind ? { kind: p.kind } : {}), ...(p.product !== undefined ? { product: p.product } : {}) });
    if (!upper.product) delete (upper as Partial<BandDesign>).product;
    return { ...d, bands: [...d.bands.map(b => (b.id === host.id ? { ...b, to_mm: at } : b)), upper].sort((x, y) => x.from_mm - y.from_mm) };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Podział pasa na wys. ${p.at_mm} mm (${p.surface})` : `Split band at ${p.at_mm} mm (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, at_mm: Math.round((s.band.from_mm + Math.min(s.band.to_mm, s.band.from_mm + 5000)) / 2), kind: 'paint' as const }] : []; },
});

export const removeBand = defineCommand<{ surface: string; band: string}>({
  type: 'cladding.removeBand',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1) }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const i = d?.bands.findIndex(b => b.id === p.band) ?? -1;
    if (!d || i < 0) throw new Error(`There is no band ${p.band}`);
    if (d.bands.length === 1) return d.skirting ? { ...d, bands: [] } : undefined;
    const gone = d.bands[i], bands = d.bands.filter(b => b.id !== p.band);
    // the neighbour below (or above) takes over the freed height
    const n = i > 0 ? i - 1 : 0;
    bands[n] = i > 0 ? { ...bands[n], to_mm: gone.to_mm } : { ...bands[n], from_mm: gone.from_mm };
    return { ...d, bands };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Usuń pas ${p.band} (${p.surface})` : `Remove band ${p.band} (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: s.band.id }] : []; },
});

/** Start point of a band. `origin: [u, v]`, or `x`/`y` (alias used by the bathroom façade); without `band` the first
 *  tile/board band of the surface. */
export const setOrigin = defineCommand<{ surface: string; band?: string; origin?: [number, number]; x?: number; y?: number; anchor?: string; source?: 'auto' | 'hand' }>({
  type: 'cladding.setOrigin',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1).optional(), origin: Pt.optional(), x: z.number().min(-100000).max(100000).optional(), y: z.number().min(-100000).max(100000).optional(), anchor: z.string().max(12).optional(), source: z.enum(['auto', 'hand']).optional() })
    .refine(p => p.origin || p.x !== undefined || p.y !== undefined, 'origin or x/y required'),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const target = p.band ? d?.bands.find(b => b.id === p.band) : d?.bands.find(b => ['tiles', 'boards', 'panel'].includes(b.kind)) ?? d?.bands[0];
    if (!d || !target) throw new Error(`There is no band ${p.band ?? ''}`);
    const o: [number, number] = p.origin ?? [p.x ?? target.origin[0], p.y ?? target.origin[1]];
    return { ...d, bands: d.bands.map(b => (b.id === target.id ? { ...b, origin: [q(o[0]), q(o[1])] as [number, number], originSet: p.source ?? 'hand', ...(p.anchor ? { anchor: p.anchor } : {}) } : b)) };
  }),
  touches: p => [p.surface],
  describe: (p, l) => { const o = p.origin ?? [p.x ?? 0, p.y ?? 0]; return l === 'pl' ? `Punkt startu ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm` : `Start point ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm`; },
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: s.band.id, origin: [137.5, 23] as [number, number] }, { surface: s.fin.surface, x: 300 }] : []; },
});

export const setSkirting = defineCommand<{ surface: string; product: string | null; height_mm?: number}>({
  type: 'cladding.setSkirting',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1).nullable(), height_mm: z.number().positive().max(300).optional() }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const base = d ?? { surface: p.surface, bands: [] };
    if (p.product === null) { const { skirting: _s, ...rest } = base; return rest.bands.length ? rest : undefined; }
    return { ...base, skirting: { product: p.product, height_mm: p.height_mm ?? 60 } };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (p.product ? (l === 'pl' ? `Listwa ${p.product} (${p.surface})` : `Skirting ${p.product} (${p.surface})`) : l === 'pl' ? `Bez listwy (${p.surface})` : `No skirting (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface, product: 'skirting-white', height_mm: 80 }, { surface: s.fin.surface, product: null }] : []; },
});

export const clearFinish = defineCommand<{ surface: string}>({
  type: 'cladding.clearFinish',
  schema: z.object({ surface: z.string().min(1) }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => { if (!d) throw new Error('The surface has no finish'); return undefined; }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Usuń wykończenie ${p.surface}` : `Clear finish ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface }] : []; },
});

export const copyFinish = defineCommand<{ from: string; to: string[]}>({
  type: 'cladding.copyFinish',
  schema: z.object({ from: z.string().min(1), to: z.array(z.string().min(1)).min(1).max(200) }),
  update: (ctx, parts, p) => {
    const src = finishes(ctx, parts).find(f => f.surface === p.from) ?? finishes(ctx, parts).find(f => sameSurface(f.surface, p.from));
    if (!src) throw new Error(`${p.from} has no finish`);
    return p.to.filter(t => t !== p.from).reduce((acc, t) => editFinish(ctx, acc, t, () => ({ ...src, surface: t })), parts as Parts);
  },
  touches: p => p.to,
  describe: (p, l) => (l === 'pl' ? `Kopiuj wykończenie ${p.from} → ${p.to.join(', ')}` : `Copy finish ${p.from} → ${p.to.join(', ')}`),
  examples: parts => { const s = sample(parts); const m = cl(parts); return s.fin && m.surfaces.length ? [{ from: s.fin.surface, to: m.surfaces.map(x => `free:${x.id}`) }] : []; },
});

/** One click: the same product on many surfaces (all walls, the floor and ceiling, the whole room). */
export const applyToSurfaces = defineCommand<{ surfaces: string[]; product: string; productKind?: z.infer<typeof ProductKind> }>({
  type: 'cladding.applyToSurfaces',
  schema: z.object({ surfaces: z.array(z.string().min(1)).min(1).max(200), product: z.string().min(1), productKind: ProductKind.optional() }),
  update: (ctx, parts, p) => p.surfaces.reduce((acc, surface) => assignProduct.apply(ctx, acc, { surface, product: p.product, ...(p.productKind ? { productKind: p.productKind } : {}) }).parts, parts as Parts),
  touches: p => p.surfaces,
  describe: (p, l) => (l === 'pl' ? `${p.product} na ${p.surfaces.length} powierzchniach` : `${p.product} on ${p.surfaces.length} surfaces`),
  examples: parts => { const m = cl(parts), pr = m.products[0]; return pr && m.surfaces.length ? [{ surfaces: m.surfaces.map(s => `free:${s.id}`), product: pr.id, productKind: pr.kind }] : []; },
});

/** Trims and floor details of a surface: skirting (height, profile), other trims, expansion gap. */
export const setTrims = defineCommand<{ surface: string; trims?: { kind: 'cornice' | 'edge' | 'corner_bead' | 'transition'; product: string; height_mm?: number; profile?: string }[]; skirtingProfile?: string; skirtingHeight_mm?: number; expansionGap_mm?: number | null }>({
  type: 'cladding.setTrims',
  schema: z.object({
    surface: z.string().min(1),
    trims: z.array(z.object({ kind: z.enum(['cornice', 'edge', 'corner_bead', 'transition']), product: z.string().min(1), height_mm: z.number().positive().max(500).optional(), profile: z.string().max(40).optional() })).max(8).optional(),
    skirtingProfile: z.string().max(40).optional(), skirtingHeight_mm: z.number().positive().max(300).optional(), expansionGap_mm: z.number().min(0).max(50).nullable().optional(),
  }),
  update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const base: SurfaceDesign = d ?? { surface: p.surface, bands: [] };
    const next: SurfaceDesign = { ...base };
    if (p.trims) { if (p.trims.length) next.trims = p.trims; else delete next.trims; }
    if (next.skirting && (p.skirtingProfile !== undefined || p.skirtingHeight_mm !== undefined)) next.skirting = { ...next.skirting, ...(p.skirtingProfile !== undefined ? { profile: p.skirtingProfile } : {}), ...(p.skirtingHeight_mm !== undefined ? { height_mm: p.skirtingHeight_mm } : {}) };
    if (p.expansionGap_mm === null) delete next.expansionGap_mm; else if (p.expansionGap_mm !== undefined) next.expansionGap_mm = p.expansionGap_mm;
    return next.bands.length || next.skirting || next.trims?.length ? next : undefined;
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Listwy i detale ${p.surface}` : `Trims and details ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface, trims: [{ kind: 'corner_bead' as const, product: 'bead-alu' }], expansionGap_mm: 10 }, { surface: s.fin.surface, trims: [] }] : []; },
});

/** One step from "nothing" to a tile layout, and the size fields of Properties. The band keeps its piece kind (tiles,
 *  boards, panels, veneer); the size lives in a plain local product of that kind (`tile-<L>x<W>`, `board-…`, created
 *  once). A band whose product is a library product or a named local product is never changed silently: the call
 *  fails unless `replace: true` says the person chose "Replace with a plain L × W piece". */
export const setTileSize = defineCommand<{ surface: string; band?: string; length_mm: number; width_mm: number; replace?: boolean }>({
  type: 'cladding.setTileSize',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1).optional(), length_mm: z.number().min(20).max(4000), width_mm: z.number().min(20).max(4000), replace: z.boolean().optional() }),
  update: (ctx, parts, p) => {
    const L = Math.round(p.length_mm), Wd = Math.round(p.width_mm), m = cl(parts);
    const list = finishes(ctx, parts);
    const d = list.find(x => x.surface === p.surface) ?? list.find(x => sameSurface(x.surface, p.surface));
    const PIECE = ['tiles', 'boards', 'panel', 'veneer'];
    // the band to size: the named one, else the first piece band, else the first band (never a second, overlapping band)
    const target = d?.bands.find(b => b.id === p.band) ?? (p.band ? undefined : d?.bands.find(b => PIECE.includes(b.kind)) ?? d?.bands[0]);
    if (p.band && !target) throw new Error(`There is no band ${p.band}`);
    const kind = target && PIECE.includes(target.kind) ? target.kind : 'tiles';
    if (target?.product && !isGenericSized(target.product) && !p.replace) {
      const named = m.products.find(x => x.id === target.product)?.name ?? target.product;
      throw new Error(`${named} has its own size – choose "Replace with a plain ${L} × ${Wd} mm piece" to change it`);
    }
    const pk = GENERIC_PREFIX[kind], id = `${pk}-${L}x${Wd}`;
    const word = { tile: 'Tile', board: 'Board', panel: 'Panel', veneer: 'Veneer' }[pk];
    const withProduct = m.products.some(x => x.id === id) ? parts : putCl(parts, { ...m, products: [...m.products, LocalProduct.parse({ id, name: `${word} ${L} × ${Wd} mm`, kind: pk, length_mm: L, width_mm: Wd, color: pk === 'board' ? '#C8A27A' : '#ECE7DC' })] });
    return editFinish(ctx, withProduct, p.surface, cur => {
      if (cur && target) return { ...cur, bands: cur.bands.map(b => (b.id === target.id ? BandSchema.parse({ ...b, kind, product: id }) : b)) };
      const band = BandSchema.parse({ id: nextBandId(cur), kind: 'tiles', product: id, from_mm: -100000, to_mm: 100000, origin: [0, 0] });
      return { ...(cur ?? { surface: p.surface }), bands: [...(cur?.bands ?? []), band].sort((x, y) => x.from_mm - y.from_mm) } as SurfaceDesign;
    });
  },
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Rozmiar ${Math.round(p.length_mm)} × ${Math.round(p.width_mm)} mm (${p.surface})` : `Size ${Math.round(p.length_mm)} × ${Math.round(p.width_mm)} mm (${p.surface})`),
  examples: parts => { const s = sample(parts); const m = cl(parts); const surface = s.fin?.surface ?? (m.surfaces[0] ? `free:${m.surfaces[0].id}` : undefined); return surface ? [{ surface, length_mm: 600, width_mm: 300, replace: true }] : []; },
});

/** A room typed by hand (no room connected): a floor and four walls as free-form surfaces, in one step. One per part. */
export const addFreeRoom = defineCommand<{ name?: string; width_mm: number; length_mm: number; height_mm: number }>({
  type: 'cladding.addFreeRoom',
  schema: z.object({ name: z.string().min(1).max(80).optional(), width_mm: z.number().min(300).max(50000), length_mm: z.number().min(300).max(50000), height_mm: z.number().min(300).max(20000) }),
  update: (_c, parts, p) => {
    const m = cl(parts), w = q(p.width_mm), l = q(p.length_mm), h = q(p.height_mm), name = p.name ?? 'Room';
    // a Finishes part is one room: a second hand-typed room belongs in its own part (and keeps this one readable)
    if (m.surfaces.some(s => s.kind === 'floor')) throw new Error('This part already has a floor – a second room needs its own Finishes part');
    const taken = new Set(m.surfaces.map(s => s.id)), ids: string[] = [];
    for (let i = 1; ids.length < 5; i++) if (!taken.has(`F${i}`)) ids.push(`F${i}`);
    const rect = (a: number, b: number): [number, number][] => [[0, 0], [a, 0], [a, b], [0, b]];
    const made = [
      { id: ids[0], name: `${name} – floor`, kind: 'floor' as const, outline: rect(w, l), holes: [] },
      ...[w, l, w, l].map((len, i) => ({ id: ids[i + 1], name: `${name} – wall ${i + 1}`, kind: 'wall' as const, outline: rect(len, h), holes: [] })),
    ];
    return putCl(parts, { ...m, surfaces: [...m.surfaces, ...made.map(x => FreeSurface.parse(x))] });
  },
  describe: (p, l) => (l === 'pl' ? `Pomieszczenie ${p.width_mm} × ${p.length_mm} mm` : `Room ${p.width_mm} × ${p.length_mm} mm, ${p.height_mm} mm high`),
  examples: () => [{ width_mm: 2400, length_mm: 1800, height_mm: 2500 }],
});

// ───────── review policy: accept the current surface geometry (E19-F03-S03) ─────────
export const acceptSurfaces = defineCommand<{ surfaces: { urn: string; hash: string; outline: [number, number][]; holes: [number, number][][] }[] }>({
  type: 'cladding.acceptSurfaces',
  schema: z.object({ surfaces: z.array(z.object({ urn: z.string().min(1), hash: z.string().min(1).max(80), outline: z.array(Pt).min(3).max(500), holes: z.array(z.array(Pt).min(3).max(500)).max(100) })).max(500) }),
  update: (_c, parts, p) => {
    const m = cl(parts), keep = m.accepted.filter(a => !p.surfaces.some(s => s.urn === a.urn));
    return putCl(parts, { ...m, accepted: [...keep, ...p.surfaces].sort((a, b) => (a.urn < b.urn ? -1 : a.urn > b.urn ? 1 : 0)) });
  },
  touches: p => p.surfaces.map(s => s.urn),
  describe: (p, l) => (l === 'pl' ? `Zaakceptuj geometrię ${p.surfaces.length} powierzchni` : `Accept geometry of ${p.surfaces.length} surfaces`),
  examples: () => [{ surfaces: [{ urn: 'plan#R03.S1', hash: 'abc', outline: [[0, 0], [2650, 0], [2650, 2550], [0, 2550]], holes: [] }] }],
});

export const commands = [
  addProduct, removeProduct, addFreeSurface, setFreeSurface, removeFreeSurface, setRoom, setRules, addPattern,
  assignProduct, setBand, splitBand, removeBand, setOrigin, setSkirting, clearFinish, copyFinish,
  applyToSurfaces, setTrims, acceptSurfaces, setTileSize, addFreeRoom,
];
