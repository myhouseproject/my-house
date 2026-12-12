// Model commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a workspace opens.
// Building model commands: view settings and what the model owns (levels, slabs, roofs, stairs). Values are stored
// with the status of the claim that set them (default 'project' – the model is design authoring).
import { ModelColumn, ModelRailing, RoofWindow, SavedViewSchema, type ModelLevel, type ModelRoof, type ModelSlab, type ModelStair } from './model';
import { body } from '../../sdk';
import { bodies, part, put, pv, upsert, usedIds } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'model.setCut': body<P<'setCut'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), cut_mm: p.cut_mm }) }),
  'model.setSurfaceDatum': body<P<'setSurfaceDatum'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), surfaceDatum: p.datum }) }),
  'model.setAutoSlabs': body<P<'setAutoSlabs'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), autoSlabs: p.on }) }),
  'model.putLevel': body<P<'putLevel'>>({ update: (ctx, parts, p) => {
    const lvl: ModelLevel = { id: p.id, name: p.name, elevation_mm: pv(ctx, p.elevation_mm), ...(p.ceiling_mm !== undefined ? { ceiling_mm: pv(ctx, p.ceiling_mm) } : {}), ...(p.wallTop_mm !== undefined ? { wallTop_mm: pv(ctx, p.wallTop_mm) } : {}), ...(p.slab_mm !== undefined ? { slab_mm: pv(ctx, p.slab_mm) } : {}) };
    const m = part(parts);
    return put(parts, { ...m, levels: upsert(m.levels, lvl).sort((a, b) => a.elevation_mm.value - b.elevation_mm.value || a.id.localeCompare(b.id)) });
  } }),
  'model.putSlab': body<P<'putSlab'>>({ update: (ctx, parts, p) => {
    const slab: ModelSlab = { id: p.id, level: p.level, thickness_mm: pv(ctx, p.thickness_mm), boundary: p.room ? { room: p.room } : p.loop ? { loop: p.loop } : { follow: p.follow ?? 'outer-core' }, holes: p.holes ?? [], ...(p.over ? { over: true } : {}) };
    const m = part(parts);
    return put(parts, { ...m, slabs: upsert(m.slabs, slab) });
  } }),
  'model.putRoof': body<P<'putRoof'>>({ update: (ctx, parts, p) => {
    const edges = p.edges ? (['N', 'E', 'S', 'W'] as const).map(side => { const e = p.edges!.find(x => x.side === side)!; return { side, slope: e.slope, pitchDeg: Math.round(e.pitchDeg * 10) / 10, overhang_mm: Math.round(e.overhang_mm * 10) / 10 }; }) : undefined;
    const roof: ModelRoof = { id: p.id, level: p.level, kind: p.kind, pitchDeg: { value: p.pitchDeg, status: ctx.claim?.status ?? 'project' }, overhang_mm: pv(ctx, p.overhang_mm), ...(p.ridgeAxis ? { ridgeAxis: p.ridgeAxis } : {}), ...(p.footprint ? { footprint: p.footprint } : {}), ...(edges ? { edges } : {}),
      ...(p.buildup_mm !== undefined ? { buildup_mm: Math.round(p.buildup_mm) } : {}), ...(p.parapet_mm !== undefined ? { parapet_mm: Math.round(p.parapet_mm) } : {}) };
    const m = part(parts), windows = m.roofs.find(r => r.id === p.id)?.windows;     // re-shaping a roof keeps its windows
    return put(parts, { ...m, roofs: upsert(m.roofs, windows?.length ? { ...roof, windows } : roof) });
  } }),
  'model.putRoofWindow': body<P<'putRoofWindow'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), roof = m.roofs.find(r => r.id === p.roof);
    if (!roof) throw new Error(`model.putRoofWindow: no roof ${p.roof}`);
    if (m.roofs.some(r => r.id !== p.roof && (r.windows ?? []).some(w => w.id === p.id))) throw new Error(`model.putRoofWindow: ${p.id} is on another roof`);
    if ([...m.roofs, ...m.slabs, ...m.stairs, ...m.levels, ...(m.railings ?? []), ...(m.columns ?? [])].some(e => e.id === p.id)) throw new Error(`model.putRoofWindow: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const w: RoofWindow = { id: p.id, side: p.side, along_mm: r(p.along_mm), up_mm: r(p.up_mm), width_mm: r(p.width_mm), height_mm: r(p.height_mm) };
    return put(parts, { ...m, roofs: m.roofs.map(x => (x.id === p.roof ? { ...x, windows: upsert(x.windows ?? [], w) } : x)) });
  } }),
  'model.removeRoofWindow': body<P<'removeRoofWindow'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), roof = m.roofs.find(r => r.id === p.roof);
    if (!roof?.windows?.some(w => w.id === p.id)) throw new Error(`model.removeRoofWindow: no window ${p.id} on roof ${p.roof}`);
    const windows = roof.windows.filter(w => w.id !== p.id);
    return put(parts, { ...m, roofs: m.roofs.map(x => { if (x.id !== p.roof) return x; const { windows: _w, ...rest } = x; return windows.length ? { ...rest, windows } : rest; }) });
  } }),
  'model.putStair': body<P<'putStair'>>({ update: (ctx, parts, p) => {
    const stair: ModelStair = { id: p.id, from: p.from, to: p.to, kind: p.kind, path: p.path, width_mm: pv(ctx, p.width_mm), going_mm: pv(ctx, p.going_mm), ...(p.risers ? { risers: p.risers } : {}), ...(p.railing && p.railing !== 'auto' ? { railing: p.railing } : {}) };
    const m = part(parts);
    return put(parts, { ...m, stairs: upsert(m.stairs, stair) });
  } }),
  'model.removeElement': body<P<'removeElement'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), key = ({ level: 'levels', slab: 'slabs', roof: 'roofs', stair: 'stairs', railing: 'railings', column: 'columns' } as const)[p.kind];
    const list = (m[key] ?? []) as { id: string }[];
    if (!list.some(x => x.id === p.id)) throw new Error(`model.removeElement: no ${p.kind} ${p.id}`);
    return put(parts, { ...m, [key]: list.filter(x => x.id !== p.id) });
  } }),
  'model.putRailing': body<P<'putRailing'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    const ids = usedIds(m);
    if (!(m.railings ?? []).some(x => x.id === p.id) && ids.has(p.id)) throw new Error(`model.putRailing: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const rail: ModelRailing = { id: p.id, level: p.level, path: p.path.map(([x, y]) => [r(x), r(y)] as [number, number]), height_mm: r(p.height_mm), infill: p.infill };
    return put(parts, { ...m, railings: upsert(m.railings ?? [], rail) });
  } }),
  'model.putColumn': body<P<'putColumn'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!(m.columns ?? []).some(c => c.id === p.id) && usedIds(m).has(p.id)) throw new Error(`model.putColumn: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const col: ModelColumn = { id: p.id, level: p.level, at: [r(p.at[0]), r(p.at[1])], shape: p.shape, size_mm: r(p.size_mm), material: p.material, ...(p.height_mm !== undefined ? { height_mm: r(p.height_mm) } : {}) };
    return put(parts, { ...m, columns: upsert(m.columns ?? [], col) });
  } }),
  'model.saveView': body<P<'saveView'>>({ update: (_ctx, parts, p) => { const m = part(parts); return put(parts, { ...m, views: upsert(m.views ?? [], SavedViewSchema.parse(p.view)) }); } }),
  'model.deleteView': body<P<'deleteView'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!(m.views ?? []).some(v => v.id === p.id)) throw new Error(`model.deleteView: no view ${p.id}`);
    return put(parts, { ...m, views: m.views.filter(v => v.id !== p.id) });
  } }),
};

bodies.install(impl);
