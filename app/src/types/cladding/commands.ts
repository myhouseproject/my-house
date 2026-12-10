// Cladding commands (every edit goes through the bus → undo/redo, history, AI tools). Design edits target the ACTIVE
// option (finishes.yaml – sdk/options swap layout); options themselves are `cladding.option.*` from sdk/options.
import { z } from 'zod';
import type { ApplyContext, Json, Parts } from '../../sdk';
import { OPTIONS_PART, activeOptionId, defineCommand, readOptions, readPart, withPart, lazyCommandBodies } from '../../sdk';
import type { BandDesign, CladdingPart as CladdingPartT, SurfaceDesign } from './model';
import { activeFinishes, sameSurface } from './engine';
import { BandDesign as BandSchema, BandKind, CLADDING, CladdingPart, CustomPattern, FINISHES, FinishesPart, LocalProduct, ProductKind } from './model';

/** The bodies (update/apply) live in commands.impl.ts, a lazy chunk loaded with the editor or right after a workspace
 *  opens (boot budget); this module keeps the catalogue: type, schema, describe, examples. */
export const bodies = lazyCommandBodies('Finishes commands', () => import('./commands.impl'));

export const cl = (parts: Readonly<Parts>): CladdingPartT => CladdingPart.parse(readPart(parts, CLADDING));
export const putCl = (parts: Readonly<Parts>, p: CladdingPartT): Parts => withPart(parts, CLADDING, CladdingPart.parse(p));
export const q = (x: number) => Math.round(x * 10) / 10;
export const Pt = z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)]);
export const settingsOf = (ctx: ApplyContext | undefined) => ctx?.component.settings as Record<string, Json> | undefined;
export const finishes = (ctx: ApplyContext | undefined, parts: Readonly<Parts>) => activeFinishes(parts, settingsOf(ctx));
/** Write the active option's finishes (and drop the migration copy left on the active option entry, if any). */
export function putFinishes(ctx: ApplyContext | undefined, parts: Readonly<Parts>, list: SurfaceDesign[]): Parts {
  let out = withPart(parts, FINISHES, FinishesPart.parse({ finishes: list }));
  const opts = readOptions(parts), active = activeOptionId(parts, settingsOf(ctx));
  if (opts.list.some(o => o.id === active && o.parts)) out = withPart(out, OPTIONS_PART, { list: opts.list.map(o => { if (o.id !== active) return o; const { parts: _p, ...rest } = o; return rest; }) } as unknown as Json);
  return out;
}
export function editFinish(ctx: ApplyContext | undefined, parts: Readonly<Parts>, surface: string, f: (d: SurfaceDesign | undefined) => SurfaceDesign | undefined): Parts {
  const list = finishes(ctx, parts);
  const cur = list.find(x => x.surface === surface) ?? list.find(x => sameSurface(x.surface, surface));
  const next = f(cur);
  return putFinishes(ctx, parts, next ? (cur ? list.map(x => (x === cur ? next : x)) : [...list, next]) : list.filter(x => x !== cur));
}
export const KIND_BAND: Partial<Record<z.infer<typeof ProductKind>, BandDesign['kind']>> = {
  tile: 'tiles', stone: 'tiles', board: 'boards', laminate: 'boards', vinyl: 'boards', panel: 'panel', acoustic: 'panel', veneer: 'veneer',
  slat: 'slats', wallpaper: 'wallpaper', carpet: 'carpet', resin: 'resin', plasterboard: 'ceiling', ceiling: 'ceiling', paint: 'paint', primer: 'paint', plaster: 'plaster',
};
export const bandKindFor = (k: z.infer<typeof ProductKind>): BandDesign['kind'] => KIND_BAND[k] ?? 'none';
/** Kind-specific defaults when a product of that family is first assigned (module, ceiling system, finish family). */
export const bandDefaults = (k: z.infer<typeof ProductKind>): Partial<BandDesign> => (
  k === 'plasterboard' ? { ceiling: { system: 'plasterboard' } } : k === 'ceiling' ? { ceiling: { system: 'suspended' } } :
  k === 'slat' ? { module: { width_mm: 30, gap_mm: 15, length_mm: 2700 } } : k === 'wallpaper' ? { module: { width_mm: 530, match: 'straight' } } :
  k === 'laminate' || k === 'vinyl' ? { finish: k, pattern: 'brick-1/3', joint: { width_mm: 0, color: '#B8B2A7' } } : k === 'board' ? { pattern: 'brick-1/3', joint: { width_mm: 0, color: '#B8B2A7' } } :
  k === 'resin' ? { finish: 'microcement' } : {});   // paint coats: band value, else the library product's, else 2
export const nextBandId = (d: SurfaceDesign | undefined) => { for (let i = 1; ; i++) if (!d?.bands.some(b => b.id === `B${i}`)) return `B${i}`; };
export const sample = (parts: Readonly<Parts>) => { const f = finishes(undefined, parts); return { fin: f[0], band: f[0]?.bands[0] }; };

// ───────── products and surfaces (catalogue) ─────────
export const addProduct = defineCommand<z.input<typeof LocalProduct>>({
  type: 'cladding.addProduct',
  schema: LocalProduct,
  apply: bodies.apply('cladding.addProduct'),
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
  apply: bodies.apply('cladding.removeProduct'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń produkt ${p.id}` : `Remove product ${p.id}`),
  examples: parts => cl(parts).products.slice(0, 1).map(x => ({ id: x.id })),
});

export const addFreeSurface = defineCommand<{ id?: string; name: string; kind: 'floor' | 'wall' | 'ceiling'; width_mm: number; height_mm: number }>({
  type: 'cladding.addFreeSurface',
  schema: z.object({ id: z.string().min(1).max(40).regex(/^[A-Za-z0-9_.-]+$/).optional(), name: z.string().min(1).max(120), kind: z.enum(['floor', 'wall', 'ceiling']), width_mm: z.number().positive().max(50000), height_mm: z.number().positive().max(50000) }),
  apply: bodies.apply('cladding.addFreeSurface'),
  describe: (p, l) => (l === 'pl' ? `Powierzchnia swobodna ${p.name} ${p.width_mm}×${p.height_mm}` : `Free-form surface ${p.name} ${p.width_mm}×${p.height_mm}`),
  examples: () => [{ name: 'Ściana 2,40 × 2,10', kind: 'wall' as const, width_mm: 2400, height_mm: 2100 }],
});

export const setFreeSurface = defineCommand<{ id: string; outline?: [number, number][]; holes?: [number, number][][]; name?: string }>({
  type: 'cladding.setFreeSurface',
  schema: z.object({ id: z.string().min(1), outline: z.array(Pt).min(3).max(200).optional(), holes: z.array(z.array(Pt).min(3).max(200)).max(50).optional(), name: z.string().min(1).max(120).optional() }),
  apply: bodies.apply('cladding.setFreeSurface'),
  describe: (p, l) => (l === 'pl' ? `Zmiana powierzchni ${p.id}` : `Edit surface ${p.id}`),
  examples: parts => cl(parts).surfaces.slice(0, 1).map(s => ({ id: s.id, holes: [[[300, 0], [1100, 0], [1100, 2000], [300, 2000]] as [number, number][]] })),
});

export const removeFreeSurface = defineCommand<{ id: string }>({
  type: 'cladding.removeFreeSurface',
  schema: z.object({ id: z.string().min(1) }),
  apply: bodies.apply('cladding.removeFreeSurface'),
  describe: (p, l) => (l === 'pl' ? `Usuń powierzchnię ${p.id}` : `Remove surface ${p.id}`),
  examples: parts => cl(parts).surfaces.slice(0, 1).map(s => ({ id: s.id })),
});

export const setRoom = defineCommand<{ room: string | null }>({
  type: 'cladding.setRoom',
  schema: z.object({ room: z.string().min(1).nullable() }),
  apply: bodies.apply('cladding.setRoom'),
  describe: (p, l) => (p.room ? (l === 'pl' ? `Pomieszczenie ${p.room}` : `Room ${p.room}`) : l === 'pl' ? 'Wszystkie pomieszczenia' : 'All rooms'),
  examples: () => [{ room: 'plan#R03' }, { room: null }],
});

export const setRules = defineCommand<{ minCut?: { fraction?: number; mm?: number }; kerf_mm?: number }>({
  type: 'cladding.setRules',
  schema: z.object({ minCut: z.object({ fraction: z.number().min(0).max(1).optional(), mm: z.number().min(0).max(2000).optional() }).optional(), kerf_mm: z.number().min(0).max(20).optional() }),
  apply: bodies.apply('cladding.setRules'),
  describe: (p, l) => (l === 'pl' ? `Minimalna docinka ${p.minCut?.mm ?? '–'} mm / ${p.minCut?.fraction !== undefined ? Math.round(p.minCut.fraction * 100) + '%' : '–'}` : `Minimum cut ${p.minCut?.mm ?? '–'} mm`),
  examples: () => [{ minCut: { fraction: 1 / 3, mm: 200 } }, { minCut: { mm: 150 }, kerf_mm: 2 }],
});

export const addPattern = defineCommand<z.input<typeof CustomPattern>>({
  type: 'cladding.addPattern',
  schema: CustomPattern,
  apply: bodies.apply('cladding.addPattern'),
  describe: (p, l) => (l === 'pl' ? `Wzór ${p.name.pl}` : `Pattern ${p.name.en}`),
  examples: () => [{ id: 'brick-1/4', name: { pl: 'Przesunięcie o ¼', en: 'Brick ¼' }, kind: 'brick' as const, offset: 0.25, wastePct: 12 }],
});

// ───────── finishes (active option) ─────────
export const assignProduct = defineCommand<{ surface: string; product: string; productKind?: z.infer<typeof ProductKind>; height_mm?: number; from_mm?: number; band?: string }>({
  type: 'cladding.assignProduct',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1), productKind: ProductKind.optional(), height_mm: z.number().positive().max(100000).optional(), from_mm: z.number().min(-100000).max(100000).optional(), band: z.string().optional() }),
  apply: bodies.apply('cladding.assignProduct'),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `${p.product} → ${p.surface}` : `${p.product} → ${p.surface}`),
  examples: parts => { const m = cl(parts), s = m.surfaces[0], pr = m.products[0]; return s && pr ? [{ surface: `free:${s.id}`, product: pr.id, productKind: pr.kind, height_mm: 2100 }] : []; },
});

export const setBand = defineCommand<{ surface: string; band: z.input<typeof BandSchema>}>({
  type: 'cladding.setBand',
  schema: z.object({ surface: z.string().min(1), band: BandSchema }),
  apply: bodies.apply('cladding.setBand'),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Pas ${p.band.id} na ${p.surface}` : `Band ${p.band.id} on ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: { ...s.band, joint: { width_mm: 3, color: '#8A8580' }, pattern: 'brick-1/2' } }, { surface: s.fin.surface, band: { ...s.band, rotationDeg: 45 } }] : []; },
});

export const splitBand = defineCommand<{ surface: string; at_mm: number; kind?: z.infer<typeof BandKind>; product?: string}>({
  type: 'cladding.splitBand',
  schema: z.object({ surface: z.string().min(1), at_mm: z.number().min(-100000).max(100000), kind: BandKind.optional(), product: z.string().optional() }),
  apply: bodies.apply('cladding.splitBand'),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Podział pasa na wys. ${p.at_mm} mm (${p.surface})` : `Split band at ${p.at_mm} mm (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, at_mm: Math.round((s.band.from_mm + Math.min(s.band.to_mm, s.band.from_mm + 5000)) / 2), kind: 'paint' as const }] : []; },
});

export const removeBand = defineCommand<{ surface: string; band: string}>({
  type: 'cladding.removeBand',
  schema: z.object({ surface: z.string().min(1), band: z.string().min(1) }),
  apply: bodies.apply('cladding.removeBand'),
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
  apply: bodies.apply('cladding.setOrigin'),
  touches: p => [p.surface],
  describe: (p, l) => { const o = p.origin ?? [p.x ?? 0, p.y ?? 0]; return l === 'pl' ? `Punkt startu ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm` : `Start point ${p.surface} ${p.band ?? ''}: ${q(o[0])}, ${q(o[1])} mm`; },
  examples: parts => { const s = sample(parts); return s.fin && s.band ? [{ surface: s.fin.surface, band: s.band.id, origin: [137.5, 23] as [number, number] }, { surface: s.fin.surface, x: 300 }] : []; },
});

export const setSkirting = defineCommand<{ surface: string; product: string | null; height_mm?: number}>({
  type: 'cladding.setSkirting',
  schema: z.object({ surface: z.string().min(1), product: z.string().min(1).nullable(), height_mm: z.number().positive().max(300).optional() }),
  apply: bodies.apply('cladding.setSkirting'),
  touches: p => [p.surface],
  describe: (p, l) => (p.product ? (l === 'pl' ? `Listwa ${p.product} (${p.surface})` : `Skirting ${p.product} (${p.surface})`) : l === 'pl' ? `Bez listwy (${p.surface})` : `No skirting (${p.surface})`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface, product: 'skirting-white', height_mm: 80 }, { surface: s.fin.surface, product: null }] : []; },
});

export const clearFinish = defineCommand<{ surface: string}>({
  type: 'cladding.clearFinish',
  schema: z.object({ surface: z.string().min(1) }),
  apply: bodies.apply('cladding.clearFinish'),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Usuń wykończenie ${p.surface}` : `Clear finish ${p.surface}`),
  examples: parts => { const s = sample(parts); return s.fin ? [{ surface: s.fin.surface }] : []; },
});

export const copyFinish = defineCommand<{ from: string; to: string[]}>({
  type: 'cladding.copyFinish',
  schema: z.object({ from: z.string().min(1), to: z.array(z.string().min(1)).min(1).max(200) }),
  apply: bodies.apply('cladding.copyFinish'),
  touches: p => p.to,
  describe: (p, l) => (l === 'pl' ? `Kopiuj wykończenie ${p.from} → ${p.to.join(', ')}` : `Copy finish ${p.from} → ${p.to.join(', ')}`),
  examples: parts => { const s = sample(parts); const m = cl(parts); return s.fin && m.surfaces.length ? [{ from: s.fin.surface, to: m.surfaces.map(x => `free:${x.id}`) }] : []; },
});

/** One click: the same product on many surfaces (all walls, the floor and ceiling, the whole room). */
export const applyToSurfaces = defineCommand<{ surfaces: string[]; product: string; productKind?: z.infer<typeof ProductKind> }>({
  type: 'cladding.applyToSurfaces',
  schema: z.object({ surfaces: z.array(z.string().min(1)).min(1).max(200), product: z.string().min(1), productKind: ProductKind.optional() }),
  apply: bodies.apply('cladding.applyToSurfaces'),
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
  apply: bodies.apply('cladding.setTrims'),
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
  apply: bodies.apply('cladding.setTileSize'),
  touches: p => [p.surface],
  describe: (p, l) => (l === 'pl' ? `Rozmiar ${Math.round(p.length_mm)} × ${Math.round(p.width_mm)} mm (${p.surface})` : `Size ${Math.round(p.length_mm)} × ${Math.round(p.width_mm)} mm (${p.surface})`),
  examples: parts => { const s = sample(parts); const m = cl(parts); const surface = s.fin?.surface ?? (m.surfaces[0] ? `free:${m.surfaces[0].id}` : undefined); return surface ? [{ surface, length_mm: 600, width_mm: 300, replace: true }] : []; },
});

/** A room typed by hand (no room connected): a floor and four walls as free-form surfaces, in one step. One per part. */
export const addFreeRoom = defineCommand<{ name?: string; width_mm: number; length_mm: number; height_mm: number }>({
  type: 'cladding.addFreeRoom',
  schema: z.object({ name: z.string().min(1).max(80).optional(), width_mm: z.number().min(300).max(50000), length_mm: z.number().min(300).max(50000), height_mm: z.number().min(300).max(20000) }),
  apply: bodies.apply('cladding.addFreeRoom'),
  describe: (p, l) => (l === 'pl' ? `Pomieszczenie ${p.width_mm} × ${p.length_mm} mm` : `Room ${p.width_mm} × ${p.length_mm} mm, ${p.height_mm} mm high`),
  examples: () => [{ width_mm: 2400, length_mm: 1800, height_mm: 2500 }],
});

// ───────── review policy: accept the current surface geometry (E19-F03-S03) ─────────
export const acceptSurfaces = defineCommand<{ surfaces: { urn: string; hash: string; outline: [number, number][]; holes: [number, number][][] }[] }>({
  type: 'cladding.acceptSurfaces',
  schema: z.object({ surfaces: z.array(z.object({ urn: z.string().min(1), hash: z.string().min(1).max(80), outline: z.array(Pt).min(3).max(500), holes: z.array(z.array(Pt).min(3).max(500)).max(100) })).max(500) }),
  apply: bodies.apply('cladding.acceptSurfaces'),
  touches: p => p.surfaces.map(s => s.urn),
  describe: (p, l) => (l === 'pl' ? `Zaakceptuj geometrię ${p.surfaces.length} powierzchni` : `Accept geometry of ${p.surfaces.length} surfaces`),
  examples: () => [{ surfaces: [{ urn: 'plan#R03.S1', hash: 'abc', outline: [[0, 0], [2650, 0], [2650, 2550], [0, 2550]], holes: [] }] }],
});

export const commands = [
  addProduct, removeProduct, addFreeSurface, setFreeSurface, removeFreeSurface, setRoom, setRules, addPattern,
  assignProduct, setBand, splitBand, removeBand, setOrigin, setSkirting, clearFinish, copyFinish,
  applyToSurfaces, setTrims, acceptSurfaces, setTileSize, addFreeRoom,
];
