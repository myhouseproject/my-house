// Cladding commands (every edit goes through the bus → undo/redo, history, AI tools). Design edits target the
// active option unless `option` is given. Options A/B/C are kept local and small (duplicate / activate / rename /
// remove) so the platform's generic option helper (agent F, E08-F03-S01) can replace them at integration.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import type { BandDesign, CladdingPart as CladdingPartT, OptionDef, OptionsPart as OptionsPartT, SurfaceDesign } from './model';
import { sameSurface } from './engine';
import { BandDesign as BandSchema, BandKind, CLADDING, CladdingPart, CustomPattern, FreeSurface, LocalProduct, OPTIONS, OptionsPart, ProductKind, nextOptionId } from './model';

const cl = (parts: Readonly<Parts>): CladdingPartT => CladdingPart.parse(readPart(parts, CLADDING));
const op = (parts: Readonly<Parts>): OptionsPartT => OptionsPart.parse(readPart(parts, OPTIONS));
const putCl = (parts: Readonly<Parts>, p: CladdingPartT): Parts => withPart(parts, CLADDING, CladdingPart.parse(p));
const putOp = (parts: Readonly<Parts>, p: OptionsPartT): Parts => withPart(parts, OPTIONS, OptionsPart.parse(p));
const q = (x: number) => Math.round(x * 10) / 10;
const Pt = z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)]);
const OptionRef = z.string().min(1).max(8).optional();

function optionOf(o: OptionsPartT, id?: string): OptionDef {
  const opt = o.options.find(x => x.id === (id ?? o.active));
  if (!opt) throw new Error(`Nie ma opcji ${id}`);
  return opt;
}
function editFinish(parts: Readonly<Parts>, option: string | undefined, surface: string, f: (d: SurfaceDesign | undefined) => SurfaceDesign | undefined): Parts {
  const o = op(parts), opt = optionOf(o, option);
  const cur = opt.finishes.find(x => x.surface === surface) ?? opt.finishes.find(x => sameSurface(x.surface, surface));
  const next = f(cur);
  const finishes = next ? (cur ? opt.finishes.map(x => (x === cur ? next : x)) : [...opt.finishes, next]) : opt.finishes.filter(x => x !== cur);
  return putOp(parts, { ...o, options: o.options.map(x => (x.id === opt.id ? { ...x, finishes } : x)) });
}
const bandKindFor = (k: z.infer<typeof ProductKind>): BandDesign['kind'] => (k === 'tile' ? 'tiles' : k === 'board' ? 'boards' : k === 'panel' ? 'panel' : k === 'paint' ? 'paint' : k === 'plaster' ? 'plaster' : 'none');
const nextBandId = (d: SurfaceDesign | undefined) => { for (let i = 1; ; i++) if (!d?.bands.some(b => b.id === `B${i}`)) return `B${i}`; };
const sample = (parts: Readonly<Parts>) => { const o = op(parts); const opt = optionOf(o); return { o, opt, fin: opt.finishes[0], band: opt.finishes[0]?.bands[0] }; };

// ───────── products and surfaces (catalogue) ─────────
export const addProduct = defineCommand<z.input<typeof LocalProduct>>({
  type: 'cladding.addProduct',
  schema: LocalProduct,
  update: (_c, parts, p) => {
    const m = cl(parts), prod = LocalProduct.parse(p);
    if (['tile', 'board', 'panel'].includes(prod.kind) && !(prod.length_mm && prod.width_mm)) throw new Error('Płytka, deska lub panel wymaga długości i szerokości');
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
  update: (_c, parts, p) => { const m = cl(parts); if (!m.products.some(x => x.id === p.id)) throw new Error(`Nie ma produktu ${p.id}`); return putCl(parts, { ...m, products: m.products.filter(x => x.id !== p.id) }); },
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
    if (m.surfaces.some(s => s.id === id)) throw new Error(`Powierzchnia ${id} już istnieje`);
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
    if (!s) throw new Error(`Nie ma powierzchni ${p.id}`);
    const rq = (r: [number, number][]) => r.map(([u, v]) => [q(u), q(v)] as [number, number]);
    return putCl(parts, { ...m, surfaces: m.surfaces.map(x => (x.id === p.id ? { ...x, ...(p.name ? { name: p.name } : {}), ...(p.outline ? { outline: rq(p.outline) } : {}), ...(p.holes ? { holes: p.holes.map(rq) } : {}) } : x)) });
  },
  describe: (p, l) => (l === 'pl' ? `Zmiana powierzchni ${p.id}` : `Edit surface ${p.id}`),
  examples: parts => cl(parts).surfaces.slice(0, 1).map(s => ({ id: s.id, holes: [[[300, 0], [1100, 0], [1100, 2000], [300, 2000]] as [number, number][]] })),
});

export const removeFreeSurface = defineCommand<{ id: string }>({
  type: 'cladding.removeFreeSurface',
  schema: z.object({ id: z.string().min(1) }),
  update: (_c, parts, p) => {
    const m = cl(parts); if (!m.surfaces.some(x => x.id === p.id)) throw new Error(`Nie ma powierzchni ${p.id}`);
    const o = op(parts), urn = `free:${p.id}`;
    return putOp(putCl(parts, { ...m, surfaces: m.surfaces.filter(x => x.id !== p.id) }), { ...o, options: o.options.map(x => ({ ...x, finishes: x.finishes.filter(f => f.surface !== urn) })) });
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
export const assignProduct = defineCommand<{ surface: string; product: string; productKind?: z.infer<typeof ProductKind>; height_mm?: number; from_mm?: number; option?: string; band?: string }>({
  type: 'cladding.assignProduct',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1), productKind: ProductKind.optional(), height_mm: z.number().positive().max(100000).optional(), from_mm: z.number().min(-100000).max(100000).optional(), option: OptionRef, band: z.string().optional() }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    // without kind / height (bathroom façade: { surface, product }) the band is a tile band over the whole surface
    const kind = bandKindFor(p.productKind ?? 'tile');
    if (p.productKind === 'skirting') return { ...(d ?? { surface: p.surface, bands: [] }), skirting: { product: p.product, height_mm: 60 } };
    if (d && d.bands.length) {
      const target = d.bands.find(b => b.id === p.band) ?? d.bands[0];
      return { ...d, bands: d.bands.map(b => (b.id === target.id ? BandSchema.parse({ ...b, kind, product: p.product }) : b)) };
    }
    return { surface: p.surface, bands: [BandSchema.parse({ id: 'B1', kind, product: p.product, from_mm: q(p.from_mm ?? (p.height_mm === undefined ? -100000 : 0)), to_mm: q(p.height_mm ?? 100000), origin: [0, 0] })] };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `${p.product} → ${p.surface}` : `${p.product} → ${p.surface}`),
  examples: parts => { const m = cl(parts), s = m.surfaces[0], pr = m.products[0]; return s && pr ? [{ surface: `free:${s.id}`, product: pr.id, productKind: pr.kind, height_mm: 2100 }] : []; },
});

export const setBand = defineCommand<{ surface: string; band: z.input<typeof BandSchema>; option?: string }>({
  type: 'cladding.setBand',
  schema: z.object({ surface: z.string().min(1), band: BandSchema, option: OptionRef }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    const b = BandSchema.parse({ ...p.band, origin: [q(p.band.origin?.[0] ?? 0), q(p.band.origin?.[1] ?? 0)] });
    if (b.to_mm <= b.from_mm) throw new Error('Pas musi mieć wysokość > 0');
    const bands = d?.bands.some(x => x.id === b.id) ? d.bands.map(x => (x.id === b.id ? b : x)) : [...(d?.bands ?? []), b];
    return { ...(d ?? { surface: p.surface }), bands: bands.sort((x, y) => x.from_mm - y.from_mm) } as SurfaceDesign;
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Pas ${p.band.id} na ${p.surface}` : `Band ${p.band.id} on ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: { ...s.band, joint: { width_mm: 3, color: '#8A8580' }, pattern: 'brick-1/2' } }, { surface: s.fin.surface, band: { ...s.band, rotationDeg: 45 } }] : []; },
});

export const splitBand = defineCommand<{ surface: string; at_mm: number; kind?: z.infer<typeof BandKind>; product?: string; option?: string }>({
  type: 'cladding.splitBand',
  schema: z.object({ surface: z.string().min(1), at_mm: z.number().min(-100000).max(100000), kind: BandKind.optional(), product: z.string().optional(), option: OptionRef }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    const at = q(p.at_mm);
    const host = d?.bands.find(b => b.from_mm < at && b.to_mm > at);
    if (!d || !host) throw new Error('Wysokość podziału poza pasami');
    const id = nextBandId(d);
    const upper = BandSchema.parse({ ...host, id, from_mm: at, ...(p.kind ? { kind: p.kind } : {}), ...(p.product !== undefined ? { product: p.product } : {}) });
    if (!upper.product) delete (upper as Partial<BandDesign>).product;
    return { ...d, bands: [...d.bands.map(b => (b.id === host.id ? { ...b, to_mm: at } : b)), upper].sort((x, y) => x.from_mm - y.from_mm) };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Podział pasa na wys. ${p.at_mm} mm (${p.surface})` : `Split band at ${p.at_mm} mm (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, at_mm: Math.round((s.band.from_mm + Math.min(s.band.to_mm, s.band.from_mm + 5000)) / 2), kind: 'paint' as const }] : []; },
});

export const removeBand = defineCommand<{ surface: string; band: string; option?: string }>({
  type: 'cladding.removeBand',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1), option: OptionRef }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    const i = d?.bands.findIndex(b => b.id === p.band) ?? -1;
    if (!d || i < 0) throw new Error(`Nie ma pasa ${p.band}`);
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
export const setOrigin = defineCommand<{ surface: string; band?: string; origin?: [number, number]; x?: number; y?: number; option?: string; anchor?: string }>({
  type: 'cladding.setOrigin',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1).optional(), origin: Pt.optional(), x: z.number().min(-100000).max(100000).optional(), y: z.number().min(-100000).max(100000).optional(), option: OptionRef, anchor: z.string().max(12).optional() })
    .refine(p => p.origin || p.x !== undefined || p.y !== undefined, 'origin or x/y required'),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    const target = p.band ? d?.bands.find(b => b.id === p.band) : d?.bands.find(b => ['tiles', 'boards', 'panel'].includes(b.kind)) ?? d?.bands[0];
    if (!d || !target) throw new Error(`Nie ma pasa ${p.band ?? ''}`);
    const o: [number, number] = p.origin ?? [p.x ?? target.origin[0], p.y ?? target.origin[1]];
    return { ...d, bands: d.bands.map(b => (b.id === target.id ? { ...b, origin: [q(o[0]), q(o[1])] as [number, number], ...(p.anchor ? { anchor: p.anchor } : {}) } : b)) };
  }),
  touches: p => [p.surface],
  describe: (p, l) => { const o = p.origin ?? [p.x ?? 0, p.y ?? 0]; return l === 'pl' ? `Punkt startu ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm` : `Start point ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm`; },
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: s.band.id, origin: [137.5, 23] as [number, number] }, { surface: s.fin.surface, x: 300 }] : []; },
});

export const setSkirting = defineCommand<{ surface: string; product: string | null; height_mm?: number; option?: string }>({
  type: 'cladding.setSkirting',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1).nullable(), height_mm: z.number().positive().max(300).optional(), option: OptionRef }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => {
    const base = d ?? { surface: p.surface, bands: [] };
    if (p.product === null) { const { skirting: _s, ...rest } = base; return rest.bands.length ? rest : undefined; }
    return { ...base, skirting: { product: p.product, height_mm: p.height_mm ?? 60 } };
  }),
  touches: p => [p.surface],
  describe: (p, l) => (p.product ? (l === 'pl' ? `Listwa ${p.product} (${p.surface})` : `Skirting ${p.product} (${p.surface})`) : l === 'pl' ? `Bez listwy (${p.surface})` : `No skirting (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface, product: 'skirting-white', height_mm: 80 }, { surface: s.fin.surface, product: null }] : []; },
});

export const clearFinish = defineCommand<{ surface: string; option?: string }>({
  type: 'cladding.clearFinish',
  schema: z.object({ surface: z.string().min(1), option: OptionRef }),
  update: (_c, parts, p) => editFinish(parts, p.option, p.surface, d => { if (!d) throw new Error('Powierzchnia nie ma wykończenia'); return undefined; }),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Usuń wykończenie ${p.surface}` : `Clear finish ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface }] : []; },
});

export const copyFinish = defineCommand<{ from: string; to: string[]; option?: string }>({
  type: 'cladding.copyFinish',
  schema: z.object({ from: z.string().min(1), to: z.array(z.string().min(1)).min(1).max(200), option: OptionRef }),
  update: (_c, parts, p) => {
    const src = optionOf(op(parts), p.option).finishes.find(f => f.surface === p.from);
    if (!src) throw new Error(`${p.from} nie ma wykończenia`);
    return p.to.filter(t => t !== p.from).reduce((acc, t) => editFinish(acc, p.option, t, () => ({ ...src, surface: t })), parts as Parts);
  },
  touches: p => p.to,
  describe: (p, l) => (l === 'pl' ? `Kopiuj wykończenie ${p.from} → ${p.to.join(', ')}` : `Copy finish ${p.from} → ${p.to.join(', ')}`),
  examples: parts => { const s = sample(parts); const m = cl(parts); return s.fin && m.surfaces.length ? [{ from: s.fin.surface, to: m.surfaces.map(x => `free:${x.id}`) }] : []; },
});

// ───────── options A/B/C ─────────
export const duplicateOption = defineCommand<{ from?: string; id?: string; name?: string }>({
  type: 'cladding.duplicateOption',
  schema: z.object({ from: OptionRef, id: z.string().min(1).max(8).regex(/^[A-Za-z0-9]+$/).optional(), name: z.string().min(1).max(80).optional() }),
  update: (_c, parts, p) => {
    const o = op(parts), src = optionOf(o, p.from);
    if (o.options.length >= 8) throw new Error('Najwyżej 8 opcji');
    const id = p.id ?? nextOptionId(o.options.map(x => x.id));
    if (o.options.some(x => x.id === id)) throw new Error(`Opcja ${id} już istnieje`);
    const copy: OptionDef = { ...JSON.parse(JSON.stringify(src)) as OptionDef, id, name: p.name ?? id };
    delete copy.note;
    return putOp(parts, { active: id, options: [...o.options, copy] });
  },
  describe: (p, l) => (l === 'pl' ? `Duplikuj opcję ${p.from ?? ''} jako ${p.id ?? 'nową'}` : `Duplicate option ${p.from ?? ''} as ${p.id ?? 'new'}`),
  examples: () => [{}, { name: 'Jodełka' }],
});

export const setActiveOption = defineCommand<{ id: string }>({
  type: 'cladding.setActiveOption',
  schema: z.object({ id: z.string().min(1).max(8) }),
  update: (_c, parts, p) => { const o = op(parts); optionOf(o, p.id); return putOp(parts, { ...o, active: p.id }); },
  describe: (p, l) => (l === 'pl' ? `Aktywna opcja ${p.id}` : `Active option ${p.id}`),
  examples: parts => op(parts).options.map(x => ({ id: x.id })),
});

export const renameOption = defineCommand<{ id: string; name: string; note?: string }>({
  type: 'cladding.renameOption',
  schema: z.object({ id: z.string().min(1).max(8), name: z.string().min(1).max(80), note: z.string().max(2000).optional() }),
  update: (_c, parts, p) => { const o = op(parts); optionOf(o, p.id); return putOp(parts, { ...o, options: o.options.map(x => (x.id === p.id ? { ...x, name: p.name, ...(p.note !== undefined ? { note: p.note } : {}) } : x)) }); },
  describe: (p, l) => (l === 'pl' ? `Opcja ${p.id}: ${p.name}` : `Option ${p.id}: ${p.name}`),
  examples: parts => op(parts).options.slice(0, 1).map(x => ({ id: x.id, name: `${x.id} – jasna` })),
});

export const removeOption = defineCommand<{ id: string }>({
  type: 'cladding.removeOption',
  schema: z.object({ id: z.string().min(1).max(8) }),
  update: (_c, parts, p) => {
    const o = op(parts); optionOf(o, p.id);
    if (o.options.length === 1) throw new Error('Nie można usunąć ostatniej opcji');
    const options = o.options.filter(x => x.id !== p.id);
    return putOp(parts, { active: o.active === p.id ? options[0].id : o.active, options });
  },
  describe: (p, l) => (l === 'pl' ? `Usuń opcję ${p.id}` : `Remove option ${p.id}`),
  examples: parts => op(parts).options.slice(1, 2).map(x => ({ id: x.id })),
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
  duplicateOption, setActiveOption, renameOption, removeOption, acceptSurfaces,
];
