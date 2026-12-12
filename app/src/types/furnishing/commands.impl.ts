// Furniture commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { Builtin, CatalogItem, Item, Shape, nextId } from './model';
import { bodies, need, patch, q, read, toItem, write } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'furnishing.place': body<P<'place'>>({ update: (_ctx, parts, p) => {
    const part = read(parts);
    const id = p.id ?? nextId(part.items);
    if (part.items.some(i => i.id === id)) throw new Error(`Item ${id} exists`);
    return write(parts, { ...part, items: [...part.items, toItem(p, id)] });
  } }),
  'furnishing.move': body<P<'move'>>({ update: (_c, parts, p) => patch(parts, p.id, it => {
    // moved off its wall: no longer "fitted to the wall" (feature 8)
    const { host: _h, at: _a, fit, ...rest } = it;
    return { ...rest, ...(fit && p.host && it.host && p.host.wall === it.host.wall && (p.room ?? it.room) === it.room ? { fit } : {}), ...(p.room ? { room: p.room } : {}), ...(p.host ? { host: p.host } : { at: [q(p.at![0]), q(p.at![1])] as [number, number] }), ...(p.rot !== undefined ? { rot: q(p.rot) } : {}) };
  }) }),
  'furnishing.setOffset': body<P<'setOffset'>>({ update: (_c, parts, p) => patch(parts, p.id, it => {
    if (!it.host) throw new Error(`${p.id} is not placed on a wall`);
    return { ...it, host: { ...it.host, ...(p.u !== undefined ? { u: q(p.u) } : {}), ...(p.from ? { from: p.from } : {}), ...(p.gap !== undefined ? { gap: q(p.gap) } : {}) } };
  }) }),
  'furnishing.rotate': body<P<'rotate'>>({ update: (_c, parts, p) => patch(parts, p.id, it => ({ ...it, rot: q(((p.rot % 360) + 360) % 360) })) }),
  'furnishing.mirror': body<P<'mirror'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { mirror: m, ...rest } = it; return m ? rest : { ...rest, mirror: true }; }) }),
  'furnishing.setHeight': body<P<'setHeight'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { z: _z, ...rest } = it; return p.z === null ? rest : { ...rest, z: q(p.z) }; }) }),
  'furnishing.setSize': body<P<'setSize'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { size: _s, fit: _f, ...rest } = it; return p.size === null ? rest : { ...rest, size: { w: q(p.size.w), d: q(p.size.d), h: q(p.size.h) } }; }) }),
  'furnishing.setClearance': body<P<'setClearance'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { clearance: _x, ...rest } = it; return p.clearance === null ? rest : { ...rest, clearance: p.clearance }; }) }),
  'furnishing.setServices': body<P<'setServices'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { services: _x, ...rest } = it; return p.services === null ? rest : { ...rest, services: p.services }; }) }),
  'furnishing.setLabel': body<P<'setLabel'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { label: _x, ...rest } = it; return p.label ? { ...rest, label: p.label } : rest; }) }),
  'furnishing.setProduct': body<P<'setProduct'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { builtin: _b, ...rest } = it; return p.product === it.product ? it : { ...rest, product: p.product }; }) }),
  'furnishing.setStatus': body<P<'setStatus'>>({ update: (_c, parts, p) => patch(parts, p.id, it => ({ ...it, status: p.status })) }),
  'furnishing.remove': body<P<'remove'>>({ update: (_c, parts, p) => { const part = read(parts); need(part, p.id); return write(parts, { ...part, items: part.items.filter(i => i.id !== p.id) }); } }),
  'furnishing.duplicate': body<P<'duplicate'>>({ update: (_c, parts, p) => {
    const part = read(parts); const it = need(part, p.id); const id = nextId(part.items);
    const copy: Item = it.host
      ? { ...it, id, host: { ...it.host, u: q(Math.max(0, it.host.from === 'end' ? it.host.u - p.shift : it.host.u + p.shift)) } }
      : { ...it, id, at: [q((it.at?.[0] ?? 0) + p.shift), q((it.at?.[1] ?? 0) + p.shift)] };
    return write(parts, { ...part, items: [...part.items, copy] });
  } }),
  'furnishing.defineProduct': body<P<'defineProduct'>>({ update: (_c, parts, p) => { const part = read(parts); return write(parts, { ...part, products: [...part.products.filter(x => x.key !== p.key), CatalogItem.parse(p)] }); } }),
  'furnishing.importItems': body<P<'importItems'>>({ update: (_c, parts, p) => {
    const part = read(parts); const items = p.items.map(i => Item.parse(i)), products = (p.products ?? []).map(x => CatalogItem.parse(x));
    const ids = new Set(items.map(i => i.id)), keys = new Set(products.map(x => x.key));
    return write(parts, { ...part, items: [...part.items.filter(i => !ids.has(i.id)), ...items], products: [...part.products.filter(x => !keys.has(x.key)), ...products] });
  } }),
  'furnishing.setSettings': body<P<'setSettings'>>({ update: (_c, parts, p) => {
    const part = read(parts); const { style, ...rest } = p; const { style: _s, ...keep } = part.settings;
    return write(parts, { ...part, settings: { ...(style === undefined ? part.settings : keep), ...rest, ...(style ? { style } : {}) } });
  } }),
  'furnishing.fit': body<P<'fit'>>({ update: (_c, parts, p) => patch(parts, p.id, it => {
    if (!it.host) throw new Error(`${p.id} is not placed on a wall`);
    const { fit: _f, ...rest } = it;
    return { ...rest, host: { ...it.host, u: q(p.u) }, size: { w: q(p.w), d: it.size?.d ?? q(p.d), h: it.size?.h ?? q(p.h) }, ...(p.keep === false ? {} : { fit: 'wall' as const }) };
  }) }),
  'furnishing.setBuiltin': body<P<'setBuiltin'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { builtin: _b, ...rest } = it; return p.builtin === null ? rest : { ...rest, builtin: Builtin.parse(p.builtin) }; }) }),
  'furnishing.setFill': body<P<'setFill'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { fill: _f, ...rest } = it; return p.product ? { ...rest, fill: p.product } : rest; }) }),
  'furnishing.setShape': body<P<'setShape'>>({ update: (_c, parts, p) => patch(parts, p.id, it => { const { shape: _s, ...rest } = it; return p.shape && Object.keys(p.shape).length ? { ...rest, shape: Shape.parse(p.shape) } : rest; }) }),
};

bodies.install(impl);
