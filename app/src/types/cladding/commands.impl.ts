// Finishes commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a workspace opens.
// Cladding commands (every edit goes through the bus → undo/redo, history, AI tools). Design edits target the ACTIVE
// option (finishes.yaml – sdk/options swap layout); options themselves are `cladding.option.*` from sdk/options.
import type { Json, Parts } from '../../sdk';
import { OPTIONS_PART, readOptions, withPart } from '../../sdk';
import type { BandDesign, SurfaceDesign } from './model';
import { sameSurface } from './engine';
import { BandDesign as BandSchema, CustomPattern, FINISHES, FinishesPart, FreeSurface, GENERIC_PREFIX, LocalProduct, isGenericSized } from './model';
import { body } from '../../sdk';
import { bodies, cl, putCl, q, finishes, putFinishes, editFinish, bandDefaults, nextBandId, bandKindFor, assignProduct } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'cladding.addProduct': body<P<'addProduct'>>({ update: (_c, parts, p) => {
    const m = cl(parts), prod = LocalProduct.parse(p);
    if (['tile', 'board', 'panel'].includes(prod.kind) && !(prod.length_mm && prod.width_mm)) throw new Error('A tile, board or panel needs a length and a width');
    return putCl(parts, { ...m, products: m.products.some(x => x.id === prod.id) ? m.products.map(x => (x.id === prod.id ? prod : x)) : [...m.products, prod] });
  } }),
  'cladding.removeProduct': body<P<'removeProduct'>>({ update: (_c, parts, p) => { const m = cl(parts); if (!m.products.some(x => x.id === p.id)) throw new Error(`There is no product ${p.id}`); return putCl(parts, { ...m, products: m.products.filter(x => x.id !== p.id) }); } }),
  'cladding.addFreeSurface': body<P<'addFreeSurface'>>({ update: (_c, parts, p) => {
    const m = cl(parts);
    let id = p.id ?? 'F1';
    if (!p.id) for (let i = 1; m.surfaces.some(s => s.id === id); i++) id = `F${i + 1}`;
    if (m.surfaces.some(s => s.id === id)) throw new Error(`Surface ${id} already exists`);
    const w = q(p.width_mm), h = q(p.height_mm);
    return putCl(parts, { ...m, surfaces: [...m.surfaces, FreeSurface.parse({ id, name: p.name, kind: p.kind, outline: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] })] });
  } }),
  'cladding.setFreeSurface': body<P<'setFreeSurface'>>({ update: (_c, parts, p) => {
    const m = cl(parts), s = m.surfaces.find(x => x.id === p.id);
    if (!s) throw new Error(`There is no surface ${p.id}`);
    const rq = (r: [number, number][]) => r.map(([u, v]) => [q(u), q(v)] as [number, number]);
    return putCl(parts, { ...m, surfaces: m.surfaces.map(x => (x.id === p.id ? { ...x, ...(p.name ? { name: p.name } : {}), ...(p.outline ? { outline: rq(p.outline) } : {}), ...(p.holes ? { holes: p.holes.map(rq) } : {}) } : x)) });
  } }),
  'cladding.removeFreeSurface': body<P<'removeFreeSurface'>>({ update: (ctx, parts, p) => {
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
  } }),
  'cladding.setRoom': body<P<'setRoom'>>({ update: (_c, parts, p) => { const m = cl(parts); const { room: _r, ...rest } = m; return putCl(parts, p.room ? { ...rest, room: p.room } : rest); } }),
  'cladding.setRules': body<P<'setRules'>>({ update: (_c, parts, p) => { const m = cl(parts); return putCl(parts, { ...m, ...(p.minCut ? { minCut: p.minCut } : {}), ...(p.kerf_mm !== undefined ? { kerf_mm: p.kerf_mm } : {}) }); } }),
  'cladding.addPattern': body<P<'addPattern'>>({ update: (_c, parts, p) => { const m = cl(parts), pat = CustomPattern.parse(p); return putCl(parts, { ...m, patterns: [...m.patterns.filter(x => x.id !== pat.id), pat] }); } }),
  'cladding.assignProduct': body<P<'assignProduct'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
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
  }) }),
  'cladding.setBand': body<P<'setBand'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const b = BandSchema.parse({ ...p.band, origin: [q(p.band.origin?.[0] ?? 0), q(p.band.origin?.[1] ?? 0)] });
    if (b.to_mm <= b.from_mm) throw new Error('A band must be taller than 0 mm');
    const bands = d?.bands.some(x => x.id === b.id) ? d.bands.map(x => (x.id === b.id ? b : x)) : [...(d?.bands ?? []), b];
    return { ...(d ?? { surface: p.surface }), bands: bands.sort((x, y) => x.from_mm - y.from_mm) } as SurfaceDesign;
  }) }),
  'cladding.splitBand': body<P<'splitBand'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const at = q(p.at_mm);
    const host = d?.bands.find(b => b.from_mm < at && b.to_mm > at);
    if (!d || !host) throw new Error('The split height is outside the bands');
    const id = nextBandId(d);
    const upper = BandSchema.parse({ ...host, id, from_mm: at, ...(p.kind ? { kind: p.kind } : {}), ...(p.product !== undefined ? { product: p.product } : {}) });
    if (!upper.product) delete (upper as Partial<BandDesign>).product;
    return { ...d, bands: [...d.bands.map(b => (b.id === host.id ? { ...b, to_mm: at } : b)), upper].sort((x, y) => x.from_mm - y.from_mm) };
  }) }),
  'cladding.removeBand': body<P<'removeBand'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const i = d?.bands.findIndex(b => b.id === p.band) ?? -1;
    if (!d || i < 0) throw new Error(`There is no band ${p.band}`);
    if (d.bands.length === 1) return d.skirting ? { ...d, bands: [] } : undefined;
    const gone = d.bands[i], bands = d.bands.filter(b => b.id !== p.band);
    // the neighbour below (or above) takes over the freed height
    const n = i > 0 ? i - 1 : 0;
    bands[n] = i > 0 ? { ...bands[n], to_mm: gone.to_mm } : { ...bands[n], from_mm: gone.from_mm };
    return { ...d, bands };
  }) }),
  'cladding.setOrigin': body<P<'setOrigin'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const target = p.band ? d?.bands.find(b => b.id === p.band) : d?.bands.find(b => ['tiles', 'boards', 'panel'].includes(b.kind)) ?? d?.bands[0];
    if (!d || !target) throw new Error(`There is no band ${p.band ?? ''}`);
    const o: [number, number] = p.origin ?? [p.x ?? target.origin[0], p.y ?? target.origin[1]];
    return { ...d, bands: d.bands.map(b => (b.id === target.id ? { ...b, origin: [q(o[0]), q(o[1])] as [number, number], originSet: p.source ?? 'hand', ...(p.anchor ? { anchor: p.anchor } : {}) } : b)) };
  }) }),
  'cladding.setSkirting': body<P<'setSkirting'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const base = d ?? { surface: p.surface, bands: [] };
    if (p.product === null) { const { skirting: _s, ...rest } = base; return rest.bands.length ? rest : undefined; }
    return { ...base, skirting: { product: p.product, height_mm: p.height_mm ?? 60 } };
  }) }),
  'cladding.clearFinish': body<P<'clearFinish'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => { if (!d) throw new Error('The surface has no finish'); return undefined; }) }),
  'cladding.copyFinish': body<P<'copyFinish'>>({ update: (ctx, parts, p) => {
    const src = finishes(ctx, parts).find(f => f.surface === p.from) ?? finishes(ctx, parts).find(f => sameSurface(f.surface, p.from));
    if (!src) throw new Error(`${p.from} has no finish`);
    return p.to.filter(t => t !== p.from).reduce((acc, t) => editFinish(ctx, acc, t, () => ({ ...src, surface: t })), parts as Parts);
  } }),
  'cladding.applyToSurfaces': body<P<'applyToSurfaces'>>({ update: (ctx, parts, p) => p.surfaces.reduce((acc, surface) => assignProduct.apply(ctx, acc, { surface, product: p.product, ...(p.productKind ? { productKind: p.productKind } : {}) }).parts, parts as Parts) }),
  'cladding.setTrims': body<P<'setTrims'>>({ update: (ctx, parts, p) => editFinish(ctx, parts, p.surface, d => {
    const base: SurfaceDesign = d ?? { surface: p.surface, bands: [] };
    const next: SurfaceDesign = { ...base };
    if (p.trims) { if (p.trims.length) next.trims = p.trims; else delete next.trims; }
    if (next.skirting && (p.skirtingProfile !== undefined || p.skirtingHeight_mm !== undefined)) next.skirting = { ...next.skirting, ...(p.skirtingProfile !== undefined ? { profile: p.skirtingProfile } : {}), ...(p.skirtingHeight_mm !== undefined ? { height_mm: p.skirtingHeight_mm } : {}) };
    if (p.expansionGap_mm === null) delete next.expansionGap_mm; else if (p.expansionGap_mm !== undefined) next.expansionGap_mm = p.expansionGap_mm;
    return next.bands.length || next.skirting || next.trims?.length ? next : undefined;
  }) }),
  'cladding.setTileSize': body<P<'setTileSize'>>({ update: (ctx, parts, p) => {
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
  } }),
  'cladding.addFreeRoom': body<P<'addFreeRoom'>>({ update: (_c, parts, p) => {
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
  } }),
  'cladding.acceptSurfaces': body<P<'acceptSurfaces'>>({ update: (_c, parts, p) => {
    const m = cl(parts), keep = m.accepted.filter(a => !p.surfaces.some(s => s.urn === a.urn));
    return putCl(parts, { ...m, accepted: [...keep, ...p.surfaces].sort((a, b) => (a.urn < b.urn ? -1 : a.urn > b.urn ? 1 : 0)) });
  } }),
};

bodies.install(impl);
