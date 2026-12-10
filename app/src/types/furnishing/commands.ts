// Furniture & fixtures – pure commands. Geometry-aware decisions (snap to wall, edge-to-edge) are made in the
// editor, which sees the inputs; commands store the result in the surface frame (host wall + offset).
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { Builtin, CatalogItem, Clearance, FurnishingPart, Host, Item, LOOKS, PART, ServiceNeed, Shape, Size, Status, nextId } from './model';

const read = (parts: Readonly<Parts>) => readPart<FurnishingPart>(parts, PART);
const write = (parts: Readonly<Parts>, p: FurnishingPart): Parts => withPart(parts, PART, FurnishingPart.parse(p));
const need = (p: FurnishingPart, id: string) => { const it = p.items.find(i => i.id === id); if (!it) throw new Error(`Unknown item ${id}`); return it; };
const patch = (parts: Readonly<Parts>, id: string, f: (it: Item) => Item): Parts => {
  const p = read(parts); need(p, id);
  return write(parts, { ...p, items: p.items.map(i => (i.id === id ? f(i) : i)) });
};
const first = (parts: Readonly<Parts>) => read(parts).items[0]?.id;
const ids = (parts: Readonly<Parts>) => read(parts).items.map(i => i.id);
const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const q = (v: number) => Math.round(v * 10) / 10;

export const PlacePayload = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(),
  product: z.string().min(1), room: z.string().min(1), label: z.string().optional(),
  host: Host.optional(), at: Pt.optional(), rot: z.number().finite().optional(), z: z.number().finite().nonnegative().optional(),
  size: Size.optional(), status: Status.optional(), fit: z.literal('wall').optional(), builtin: Builtin.optional(),
  fill: z.string().min(1).optional(), shape: Shape.optional(), clearance: Clearance.optional(), services: z.array(ServiceNeed).optional(),
}).refine(p => !!p.host || !!p.at, 'host or at is required');
export type PlacePayload = z.infer<typeof PlacePayload>;

const toItem = (p: PlacePayload, id: string): Item => Item.parse({
  id, product: p.product, room: p.room, ...(p.label ? { label: p.label } : {}), ...(p.host ? { host: p.host } : {}), ...(p.at && !p.host ? { at: [q(p.at[0]), q(p.at[1])] } : {}),
  rot: p.rot ?? 0, ...(p.z !== undefined ? { z: q(p.z) } : {}), ...(p.size ? { size: p.size } : {}), status: p.status ?? 'project', ...(p.fit && p.host ? { fit: p.fit } : {}), ...(p.builtin ? { builtin: p.builtin } : {}),
  ...(p.fill ? { fill: p.fill } : {}), ...(p.shape ? { shape: p.shape } : {}), ...(p.clearance ? { clearance: p.clearance } : {}), ...(p.services ? { services: p.services } : {}),
});

export const place = defineCommand({
  type: 'furnishing.place', schema: PlacePayload,
  describe: (p, l) => (l === 'pl' ? `Wstaw ${p.label ?? p.product} w ${p.room}` : `Place ${p.label ?? p.product} in ${p.room}`),
  update(_ctx, parts, p) {
    const part = read(parts);
    const id = p.id ?? nextId(part.items);
    if (part.items.some(i => i.id === id)) throw new Error(`Item ${id} exists`);
    return write(parts, { ...part, items: [...part.items, toItem(p, id)] });
  },
  examples: () => [
    { product: 'generic:wc', room: 'R01', host: { wall: 'S1', u: 450, from: 'start' as const, gap: 0 } },
    { product: 'generic:table', room: 'R01', at: [2500, 3000] as [number, number], rot: 90 },
  ],
  fuzz: (_parts, rng) => [{ product: rng.pick(['generic:wc', 'generic:basin', 'generic:bath', 'generic:tall-unit', 'generic:picture']), room: rng.pick(['R01', 'R02']), ...(rng.bool() ? { host: { wall: rng.pick(['S1', 'S2', 'S3', 'S4']), u: rng.int(0, 4000), from: rng.pick(['start', 'end'] as const), gap: rng.int(0, 50) } } : { at: [rng.int(200, 8000), rng.int(200, 5800)] as [number, number] }), rot: rng.pick([0, 90, 180, 270]) }],
});

export const move = defineCommand({
  type: 'furnishing.move',
  schema: z.object({ id: z.string(), room: z.string().min(1).optional(), host: Host.optional(), at: Pt.optional(), rot: z.number().finite().optional() }).refine(p => !!p.host || !!p.at, 'host or at is required'),
  describe: (p, l) => (l === 'pl' ? `Przesuń ${p.id}` : `Move ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => {
    // moved off its wall: no longer "fitted to the wall" (feature 8)
    const { host: _h, at: _a, fit, ...rest } = it;
    return { ...rest, ...(fit && p.host && it.host && p.host.wall === it.host.wall && (p.room ?? it.room) === it.room ? { fit } : {}), ...(p.room ? { room: p.room } : {}), ...(p.host ? { host: p.host } : { at: [q(p.at![0]), q(p.at![1])] as [number, number] }), ...(p.rot !== undefined ? { rot: q(p.rot) } : {}) };
  }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, host: { wall: 'S2', u: 900, from: 'start' as const, gap: 0 } }, { id: first(parts)!, at: [1200, 1500] as [number, number] }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 3).map(id => (rng.bool() ? { id, host: { wall: rng.pick(['S1', 'S2', 'S3']), u: rng.int(0, 3000), from: 'start' as const, gap: 0 } } : { id, at: [rng.int(0, 6000), rng.int(0, 6000)] as [number, number], rot: rng.int(0, 359) })),
});

export const setOffset = defineCommand({
  type: 'furnishing.setOffset',
  schema: z.object({ id: z.string(), u: z.number().finite().nonnegative().optional(), from: z.enum(['start', 'end']).optional(), gap: z.number().finite().nonnegative().optional() }),
  describe: (p, l) => (l === 'pl' ? `Odległość ${p.id}${p.u !== undefined ? ` ${p.u} mm od narożnika` : ''}` : `Offset ${p.id}${p.u !== undefined ? ` ${p.u} mm from the corner` : ''}`),
  update: (_c, parts, p) => patch(parts, p.id, it => {
    if (!it.host) throw new Error(`${p.id} is not placed on a wall`);
    return { ...it, host: { ...it.host, ...(p.u !== undefined ? { u: q(p.u) } : {}), ...(p.from ? { from: p.from } : {}), ...(p.gap !== undefined ? { gap: q(p.gap) } : {}) } };
  }),
  touches: p => [p.id],
  examples: parts => { const it = read(parts).items.find(i => i.host); return it ? [{ id: it.id, u: 450 }, { id: it.id, from: 'end' as const }] : []; },
  fuzz: (parts, rng) => read(parts).items.filter(i => i.host).slice(0, 2).map(i => ({ id: i.id, u: rng.int(0, 3000), gap: rng.int(0, 40) })),
});

export const rotate = defineCommand({
  type: 'furnishing.rotate', schema: z.object({ id: z.string(), rot: z.number().finite() }),
  describe: (p, l) => (l === 'pl' ? `Obrót ${p.id} ${p.rot}°` : `Rotate ${p.id} ${p.rot}°`),
  update: (_c, parts, p) => patch(parts, p.id, it => ({ ...it, rot: q(((p.rot % 360) + 360) % 360) })),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, rot: 180 }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, rot: rng.pick([0, 90, 180, 270, 45]) })),
});

export const mirror = defineCommand({
  type: 'furnishing.mirror', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Odbij ${p.id}` : `Mirror ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { mirror: m, ...rest } = it; return m ? rest : { ...rest, mirror: true }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)! }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 1).map(id => (rng.bool() ? { id } : { id })),
});

export const setHeight = defineCommand({
  type: 'furnishing.setHeight', schema: z.object({ id: z.string(), z: z.number().finite().nonnegative().nullable() }),
  describe: (p, l) => (l === 'pl' ? `Wysokość montażu ${p.id}: ${p.z ?? 'domyślna'}` : `Mounting height ${p.id}: ${p.z ?? 'default'}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { z: _z, ...rest } = it; return p.z === null ? rest : { ...rest, z: q(p.z) }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, z: 850 }, { id: first(parts)!, z: null }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, z: rng.bool(0.2) ? null : rng.int(0, 2000) })),
});

export const setSize = defineCommand({
  type: 'furnishing.setSize', schema: z.object({ id: z.string(), size: Size.nullable() }),
  describe: (p, l) => (l === 'pl' ? `Wymiary ${p.id}` : `Size ${p.id}`),
  // a width typed by hand ends "kept fitted to the wall" (feature 8)
  update: (_c, parts, p) => patch(parts, p.id, it => { const { size: _s, fit: _f, ...rest } = it; return p.size === null ? rest : { ...rest, size: { w: q(p.size.w), d: q(p.size.d), h: q(p.size.h) } }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, size: { w: 1000, d: 600, h: 2900 } }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, size: rng.bool(0.2) ? null : { w: rng.int(200, 2000), d: rng.int(20, 900), h: rng.int(100, 3000) } })),
});

export const setClearance = defineCommand({
  type: 'furnishing.setClearance', schema: z.object({ id: z.string(), clearance: Clearance.nullable() }),
  describe: (p, l) => (l === 'pl' ? `Strefa dojścia ${p.id}` : `Clearance ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { clearance: _x, ...rest } = it; return p.clearance === null ? rest : { ...rest, clearance: p.clearance }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, clearance: { front: 600, side: 0 } }] : []),
});

export const setServices = defineCommand({
  type: 'furnishing.setServices', schema: z.object({ id: z.string(), services: z.array(ServiceNeed).nullable() }),
  describe: (p, l) => (l === 'pl' ? `Przyłącza ${p.id}` : `Services ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { services: _x, ...rest } = it; return p.services === null ? rest : { ...rest, services: p.services }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, services: [{ kind: 'socket' as const, h: 1100, dx: 0 }] }] : []),
});

export const setLabel = defineCommand({
  type: 'furnishing.setLabel', schema: z.object({ id: z.string(), label: z.string().max(80).nullable() }),
  describe: (p, l) => (l === 'pl' ? `Opis ${p.id}` : `Label ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { label: _x, ...rest } = it; return p.label ? { ...rest, label: p.label } : rest; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, label: 'Szafka' }] : []),
});

export const setProduct = defineCommand({
  type: 'furnishing.setProduct', schema: z.object({ id: z.string(), product: z.string().min(1) }),
  describe: (p, l) => (l === 'pl' ? `Zamień produkt ${p.id}` : `Swap product ${p.id}`),
  // a built-in layout of its own belongs to the old product: the new one starts from its catalogue default
  update: (_c, parts, p) => patch(parts, p.id, it => { const { builtin: _b, ...rest } = it; return p.product === it.product ? it : { ...rest, product: p.product }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, product: 'generic:vanity' }] : []),
});

export const setStatus = defineCommand({
  type: 'furnishing.setStatus', schema: z.object({ id: z.string(), status: Status }),
  describe: (p, l) => (l === 'pl' ? `Status ${p.id}: ${p.status}` : `Status ${p.id}: ${p.status}`),
  update: (_c, parts, p) => patch(parts, p.id, it => ({ ...it, status: p.status })),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, status: 'ordered' as const }] : []),
});

export const remove = defineCommand({
  type: 'furnishing.remove', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń ${p.id}` : `Remove ${p.id}`),
  update(_c, parts, p) { const part = read(parts); need(part, p.id); return write(parts, { ...part, items: part.items.filter(i => i.id !== p.id) }); },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)! }] : []),
});

export const duplicate = defineCommand({
  type: 'furnishing.duplicate', schema: z.object({ id: z.string(), shift: z.number().finite() }),
  describe: (p, l) => (l === 'pl' ? `Powiel ${p.id}` : `Duplicate ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); const it = need(part, p.id); const id = nextId(part.items);
    const copy: Item = it.host
      ? { ...it, id, host: { ...it.host, u: q(Math.max(0, it.host.from === 'end' ? it.host.u - p.shift : it.host.u + p.shift)) } }
      : { ...it, id, at: [q((it.at?.[0] ?? 0) + p.shift), q((it.at?.[1] ?? 0) + p.shift)] };
    return write(parts, { ...part, items: [...part.items, copy] });
  },
  examples: parts => (first(parts) ? [{ id: first(parts)!, shift: 600 }] : []),
});

export const defineProduct = defineCommand({
  type: 'furnishing.defineProduct', schema: CatalogItem,
  describe: (p, l) => (l === 'pl' ? `Produkt projektu ${p.name.pl}` : `Project product ${p.name.en}`),
  update(_c, parts, p) { const part = read(parts); return write(parts, { ...part, products: [...part.products.filter(x => x.key !== p.key), CatalogItem.parse(p)] }); },
  examples: () => [{ key: 'project:szafa-2900', name: { pl: 'Zabudowa 2900', en: 'Built-in 2900' }, category: 'storage' as const, size: { w: 1200, d: 600, h: 2900 }, mount: 'floor' as const, z: 0, clearance: { front: 800, side: 0 }, services: [], symbol: 'cabinet' as const }],
});

/** Bulk insert (bathroom template, legacy import): products and items in one undo step. Existing ids are replaced. */
export const importItems = defineCommand({
  type: 'furnishing.importItems', schema: z.object({ items: z.array(Item).max(500), products: z.array(CatalogItem).optional() }),
  describe: (p, l) => (l === 'pl' ? `Import ${p.items.length} elementów` : `Import ${p.items.length} items`),
  update(_c, parts, p) {
    const part = read(parts); const items = p.items.map(i => Item.parse(i)), products = (p.products ?? []).map(x => CatalogItem.parse(x));
    const ids = new Set(items.map(i => i.id)), keys = new Set(products.map(x => x.key));
    return write(parts, { ...part, items: [...part.items.filter(i => !ids.has(i.id)), ...items], products: [...part.products.filter(x => !keys.has(x.key)), ...products] });
  },
  examples: () => [{ items: [{ id: 'B1', product: 'generic:bath', room: 'R01', host: { wall: 'S3', u: 850, from: 'start' as const, gap: 0 }, rot: 0, status: 'project' as const }], products: [] }],
});

export const setSettings = defineCommand({
  type: 'furnishing.setSettings', schema: z.object({ doorZone_mm: z.number().finite().nonnegative().optional(), swingChecks: z.boolean().optional(), autoFit: z.boolean().optional(), style: z.string().max(40).nullable().optional(), look: z.enum(LOOKS).optional() }),
  describe: { pl: 'Ustawienia kontroli', en: 'Check settings' },
  update(_c, parts, p) {
    const part = read(parts); const { style, ...rest } = p; const { style: _s, ...keep } = part.settings;
    return write(parts, { ...part, settings: { ...(style === undefined ? part.settings : keep), ...rest, ...(style ? { style } : {}) } });
  },
  examples: () => [{ doorZone_mm: 300 }, { swingChecks: false }, { style: 'japandi' }, { style: null }, { look: 'block' as const }],
});

/** "Fit to wall": the editor measures the free run of the wall (furnishing/compute freeSpan) and stores the result –
 *  axis from the start corner and the new width – as one undo step. */
export const fit = defineCommand({
  type: 'furnishing.fit',
  // keep (default true): the item stays "fitted to the wall" – a remark offers to fit it again when the run changes
  schema: z.object({ id: z.string(), u: z.number().finite().nonnegative(), w: z.number().finite().positive(), d: z.number().finite().positive(), h: z.number().finite().positive(), keep: z.boolean().optional() }),
  describe: (p, l) => (l === 'pl' ? `Dopasuj ${p.id} do ściany (${Math.round(p.w)} mm)` : `Fit ${p.id} to the wall (${Math.round(p.w)} mm)`),
  // u: the axis from the corner the item is measured from; d, h: used only when the item has no size of its own
  update: (_c, parts, p) => patch(parts, p.id, it => {
    if (!it.host) throw new Error(`${p.id} is not placed on a wall`);
    const { fit: _f, ...rest } = it;
    return { ...rest, host: { ...it.host, u: q(p.u) }, size: { w: q(p.w), d: it.size?.d ?? q(p.d), h: it.size?.h ?? q(p.h) }, ...(p.keep === false ? {} : { fit: 'wall' as const }) };
  }),
  touches: p => [p.id],
  examples: parts => { const it = read(parts).items.find(i => i.host); return it ? [{ id: it.id, u: 1200, w: 2400, d: 600, h: 2600 }] : []; },
  fuzz: (parts, rng) => read(parts).items.filter(i => i.host).slice(0, 1).map(i => ({ id: i.id, u: rng.int(300, 3000), w: rng.int(300, 4000), d: rng.int(20, 700), h: rng.int(300, 2900) })),
});

/** Built-in joinery: sections, materials, plinth, to ceiling (null = back to the catalogue's default layout). */
export const setBuiltin = defineCommand({
  type: 'furnishing.setBuiltin', schema: z.object({ id: z.string(), builtin: Builtin.nullable() }),
  describe: (p, l) => (l === 'pl' ? `Zabudowa ${p.id}${p.builtin ? `: ${p.builtin.sections.length} segm.` : ''}` : `Built-in ${p.id}${p.builtin ? `: ${p.builtin.sections.length} sections` : ''}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { builtin: _b, ...rest } = it; return p.builtin === null ? rest : { ...rest, builtin: Builtin.parse(p.builtin) }; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, builtin: { sections: [{ kind: 'doors' as const }, { kind: 'shelves' as const, w: 600 }, { kind: 'doors' as const }], fronts: 'Czarny mat', plinth: 80 } }, { id: first(parts)!, builtin: null }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, builtin: rng.bool(0.2) ? null : { sections: Array.from({ length: rng.int(1, 6) }, () => ({ kind: rng.pick(['doors', 'drawers', 'shelves', 'niche', 'slats'] as const), ...(rng.bool(0.3) ? { w: rng.int(200, 1200) } : {}) })), ...(rng.bool() ? { toCeiling: true } : {}), ...(rng.bool() ? { plinth: rng.int(0, 150) } : {}) } })),
});

/** Space block → real product: assign a real product into the reserved space (null = empty the space again). The
 *  block's type, size and place stay; a product larger than the space is a remark ("Grow the space to fit"). */
export const setFill = defineCommand({
  type: 'furnishing.setFill', schema: z.object({ id: z.string(), product: z.string().min(1).nullable() }),
  describe: (p, l) => (p.product ? (l === 'pl' ? `Produkt w ${p.id}: ${p.product}` : `Product in ${p.id}: ${p.product}`) : (l === 'pl' ? `Opróżnij ${p.id}` : `Empty ${p.id}`)),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { fill: _f, ...rest } = it; return p.product ? { ...rest, fill: p.product } : rest; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, product: 'sample:sofa-lund-3' }, { id: first(parts)!, product: null }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, product: rng.bool(0.3) ? null : rng.pick(['sample:sofa-lund-3', 'sample:table-ek-160', 'sample:base-ola-60']) })),
});

/** Generic shape options: doors / drawers across a cabinet front, seats of a sofa (null = defaults from the width). */
export const setShape = defineCommand({
  type: 'furnishing.setShape', schema: z.object({ id: z.string(), shape: Shape.nullable() }),
  describe: (p, l) => (l === 'pl' ? `Kształt ${p.id}` : `Shape ${p.id}`),
  update: (_c, parts, p) => patch(parts, p.id, it => { const { shape: _s, ...rest } = it; return p.shape && Object.keys(p.shape).length ? { ...rest, shape: Shape.parse(p.shape) } : rest; }),
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, shape: { doors: 2 } }, { id: first(parts)!, shape: { drawers: 3 } }, { id: first(parts)!, shape: null }] : []),
  fuzz: (parts, rng) => ids(parts).slice(0, 2).map(id => ({ id, shape: rng.bool(0.2) ? null : { ...(rng.bool() ? { doors: rng.int(0, 4) } : { drawers: rng.int(0, 6) }), ...(rng.bool() ? { seats: rng.int(1, 5) } : {}) } })),
});

export const commands = [place, move, setOffset, rotate, mirror, setHeight, setSize, setClearance, setServices, setLabel, setProduct, setStatus, remove, duplicate, defineProduct, importItems, setSettings, fit, setBuiltin, setFill, setShape];
