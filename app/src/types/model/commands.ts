// Building model commands: view settings and what the model owns (levels, slabs, roofs, stairs). Values are stored
// with the status of the claim that set them (default 'project' – the model is design authoring).
import { z } from 'zod';
import type { ApplyContext, Parts } from '../../sdk';
import { defineCommand, fmtMm, readPart, withPart } from '../../sdk';
import { MODEL, ModelColumn, ModelPart, ModelRailing, RoofEdgeS, RoofWindow, SavedViewSchema, type ModelLevel, type ModelRoof, type ModelSlab, type ModelStair, type PV, type RoofEdgeS as RoofEdge, type SavedView } from './model';

const part = (parts: Readonly<Parts>): ModelPart => ModelPart.parse(readPart<ModelPart>(parts, MODEL));
const put = (parts: Readonly<Parts>, p: ModelPart): Parts => withPart(parts, MODEL, p);
const pv = (ctx: ApplyContext, value: number): PV => ({ value: Math.round(value * 10) / 10, status: ctx.claim?.status ?? 'project' });
const upsert = <T extends { id: string }>(xs: T[], x: T): T[] => (xs.some(y => y.id === x.id) ? xs.map(y => (y.id === x.id ? x : y)) : [...xs, x]);

const Id = z.string().min(1).max(64).regex(/^[\p{L}\p{N}_.-]+$/u);
const Mm = z.number().finite().min(-100000).max(100000);
const Pos = z.number().finite().positive().max(100000);
const Pt = z.tuple([Mm, Mm]);
const Loop = z.array(Pt).min(3).max(200);

export const setCut = defineCommand<{ cut_mm: number | null }>({
  type: 'model.setCut',
  schema: z.object({ cut_mm: z.number().positive().max(100000).nullable() }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), cut_mm: p.cut_mm }),
  describe: (p, l) => (p.cut_mm ? (l === 'pl' ? 'Przekrój poziomy ' : 'Horizontal cut ') + fmtMm(p.cut_mm, l) : l === 'pl' ? 'Bez przekroju' : 'No cut'),
  examples: () => [{ cut_mm: 1600 }, { cut_mm: null }],
});

export const setSurfaceDatum = defineCommand<{ datum: ModelPart['surfaceDatum'] }>({
  type: 'model.setSurfaceDatum',
  schema: z.object({ datum: z.enum(['core', 'finished']) }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), surfaceDatum: p.datum }),
  describe: (p, l) => (l === 'pl' ? `Powierzchnie liczone po licu: ${p.datum === 'core' ? 'rdzenia' : 'wykończenia'}` : `Surfaces measured on ${p.datum} faces`),
  examples: () => [{ datum: 'finished' as const }],
});

export const setAutoSlabs = defineCommand<{ on: boolean }>({
  type: 'model.setAutoSlabs',
  schema: z.object({ on: z.boolean() }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), autoSlabs: p.on }),
  describe: (p, l) => (l === 'pl' ? (p.on ? 'Stropy automatycznie na każdej kondygnacji' : 'Bez automatycznych stropów') : p.on ? 'Automatic slab per level' : 'No automatic slabs'),
  examples: () => [{ on: false }, { on: true }],
});

type LevelIn = { id: string; name: string; elevation_mm: number; ceiling_mm?: number; wallTop_mm?: number; slab_mm?: number };
export const putLevel = defineCommand<LevelIn>({
  type: 'model.putLevel',
  schema: z.object({ id: Id, name: z.string().min(1).max(100), elevation_mm: Mm, ceiling_mm: Pos.optional(), wallTop_mm: Pos.optional(), slab_mm: z.number().finite().min(0).max(5000).optional() }),
  update: (ctx, parts, p) => {
    const lvl: ModelLevel = { id: p.id, name: p.name, elevation_mm: pv(ctx, p.elevation_mm), ...(p.ceiling_mm !== undefined ? { ceiling_mm: pv(ctx, p.ceiling_mm) } : {}), ...(p.wallTop_mm !== undefined ? { wallTop_mm: pv(ctx, p.wallTop_mm) } : {}), ...(p.slab_mm !== undefined ? { slab_mm: pv(ctx, p.slab_mm) } : {}) };
    const m = part(parts);
    return put(parts, { ...m, levels: upsert(m.levels, lvl).sort((a, b) => a.elevation_mm.value - b.elevation_mm.value || a.id.localeCompare(b.id)) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Kondygnacja ${p.name}: poziom ${fmtMm(p.elevation_mm, l)}` : `Level ${p.name}: elevation ${fmtMm(p.elevation_mm, l)}`),
  examples: () => [{ id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wallTop_mm: 2700, slab_mm: 250 }, { id: 'L1', name: 'Poddasze', elevation_mm: 2950, ceiling_mm: 2500, wallTop_mm: 1200 }],
});

type SlabIn = { id: string; level: string; thickness_mm: number; follow?: 'outer-core' | 'outer-finish'; loop?: [number, number][]; holes?: [number, number][][]; over?: boolean };
export const putSlab = defineCommand<SlabIn>({
  type: 'model.putSlab',
  schema: z.object({ id: Id, level: Id, thickness_mm: Pos.max(2000), follow: z.enum(['outer-core', 'outer-finish']).optional(), loop: Loop.optional(), holes: z.array(Loop).max(50).optional(), over: z.boolean().optional() })
    .refine(p => !(p.follow && p.loop), { message: 'follow or loop, not both' }),
  update: (ctx, parts, p) => {
    const slab: ModelSlab = { id: p.id, level: p.level, thickness_mm: pv(ctx, p.thickness_mm), boundary: p.loop ? { loop: p.loop } : { follow: p.follow ?? 'outer-core' }, holes: p.holes ?? [], ...(p.over ? { over: true } : {}) };
    const m = part(parts);
    return put(parts, { ...m, slabs: upsert(m.slabs, slab) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Strop ${p.id} (${p.level}), grubość ${fmtMm(p.thickness_mm, l)}` : `Slab ${p.id} (${p.level}), ${fmtMm(p.thickness_mm, l)} thick`),
  examples: () => [{ id: 'SL1', level: 'L1', thickness_mm: 220, follow: 'outer-core' as const, holes: [[[1000, 1000], [1900, 1000], [1900, 4000], [1000, 4000]]] }],
});

type RoofIn = { id: string; level: string; kind: ModelRoof['kind']; pitchDeg: number; overhang_mm: number; ridgeAxis?: 'x' | 'y'; footprint?: [number, number][]; edges?: RoofEdge[]; buildup_mm?: number; parapet_mm?: number };
export const putRoof = defineCommand<RoofIn>({
  type: 'model.putRoof',
  schema: z.object({ id: Id, level: Id, kind: z.enum(['gable', 'hip', 'mono', 'flat']), pitchDeg: z.number().finite().min(0).max(75), overhang_mm: z.number().finite().min(0).max(3000), ridgeAxis: z.enum(['x', 'y']).optional(), footprint: Loop.optional(),
    // R1 E-3: per-edge pitch / overhang / gable (N, E, S, W once each); overrides kind/pitchDeg/overhang_mm
    edges: z.array(RoofEdgeS).length(4).refine(es => new Set(es.map(e => e.side)).size === 4, { message: 'edges: N, E, S, W once each' }).optional(),
    // flat roof build-up and parapet (rebuild bug 7)
    buildup_mm: z.number().finite().min(0).max(1500).optional(), parapet_mm: z.number().finite().min(0).max(3000).optional() }),
  update: (ctx, parts, p) => {
    const edges = p.edges ? (['N', 'E', 'S', 'W'] as const).map(side => { const e = p.edges!.find(x => x.side === side)!; return { side, slope: e.slope, pitchDeg: Math.round(e.pitchDeg * 10) / 10, overhang_mm: Math.round(e.overhang_mm * 10) / 10 }; }) : undefined;
    const roof: ModelRoof = { id: p.id, level: p.level, kind: p.kind, pitchDeg: { value: p.pitchDeg, status: ctx.claim?.status ?? 'project' }, overhang_mm: pv(ctx, p.overhang_mm), ...(p.ridgeAxis ? { ridgeAxis: p.ridgeAxis } : {}), ...(p.footprint ? { footprint: p.footprint } : {}), ...(edges ? { edges } : {}),
      ...(p.buildup_mm !== undefined ? { buildup_mm: Math.round(p.buildup_mm) } : {}), ...(p.parapet_mm !== undefined ? { parapet_mm: Math.round(p.parapet_mm) } : {}) };
    const m = part(parts), windows = m.roofs.find(r => r.id === p.id)?.windows;     // re-shaping a roof keeps its windows
    return put(parts, { ...m, roofs: upsert(m.roofs, windows?.length ? { ...roof, windows } : roof) });
  },
  touches: p => [p.id],
  describe: (p, l) => {
    const kind = { gable: ['dwuspadowy', 'gable'], hip: ['kopertowy', 'hip'], mono: ['jednospadowy', 'mono-pitch'], flat: ['płaski', 'flat'] }[p.kind];
    return l === 'pl' ? `Dach ${kind[0]} ${p.id}: ${p.pitchDeg}°, okap ${fmtMm(p.overhang_mm, l)}` : `${kind[1]} roof ${p.id}: ${p.pitchDeg}°, overhang ${fmtMm(p.overhang_mm, l)}`;
  },
  examples: () => [{ id: 'RF1', level: 'L1', kind: 'gable' as const, pitchDeg: 40, overhang_mm: 500, ridgeAxis: 'x' as const }, { id: 'RF2', level: 'L0', kind: 'hip' as const, pitchDeg: 30, overhang_mm: 600 },
    { id: 'RF1', level: 'L1', kind: 'gable' as const, pitchDeg: 40, overhang_mm: 500, edges: [{ side: 'N' as const, slope: true, pitchDeg: 40, overhang_mm: 500 }, { side: 'E' as const, slope: false, pitchDeg: 0, overhang_mm: 300 }, { side: 'S' as const, slope: true, pitchDeg: 30, overhang_mm: 800 }, { side: 'W' as const, slope: false, pitchDeg: 0, overhang_mm: 300 }] }],
});

// ───────────── roof windows (E12-F02-S02) ─────────────
type RoofWindowIn = { roof: string } & RoofWindow;
const sideName = (s: RoofWindow['side'], l: 'pl' | 'en') => (s === 'top' ? (l === 'pl' ? 'dach płaski' : 'flat roof') : l === 'pl' ? `połać ${({ N: 'N', E: 'E', S: 'S', W: 'W' })[s]}` : `${s} slope`);
export const putRoofWindow = defineCommand<RoofWindowIn>({
  type: 'model.putRoofWindow',
  schema: RoofWindow.extend({ roof: Id }),
  update: (_ctx, parts, p) => {
    const m = part(parts), roof = m.roofs.find(r => r.id === p.roof);
    if (!roof) throw new Error(`model.putRoofWindow: no roof ${p.roof}`);
    if (m.roofs.some(r => r.id !== p.roof && (r.windows ?? []).some(w => w.id === p.id))) throw new Error(`model.putRoofWindow: ${p.id} is on another roof`);
    if ([...m.roofs, ...m.slabs, ...m.stairs, ...m.levels, ...(m.railings ?? []), ...(m.columns ?? [])].some(e => e.id === p.id)) throw new Error(`model.putRoofWindow: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const w: RoofWindow = { id: p.id, side: p.side, along_mm: r(p.along_mm), up_mm: r(p.up_mm), width_mm: r(p.width_mm), height_mm: r(p.height_mm) };
    return put(parts, { ...m, roofs: m.roofs.map(x => (x.id === p.roof ? { ...x, windows: upsert(x.windows ?? [], w) } : x)) });
  },
  touches: p => [p.roof, p.id],
  describe: (p, l) => (l === 'pl' ? `Okno dachowe ${p.id} ${p.width_mm / 10}×${p.height_mm / 10} cm (${sideName(p.side, l)})` : `Roof window ${p.id} ${p.width_mm / 10}×${p.height_mm / 10} cm (${sideName(p.side, l)})`),
  examples: parts => {
    const m = ModelPart.safeParse(parts[MODEL]);
    const roof = m.success ? m.data.roofs.find(r => r.kind !== 'flat') : undefined;
    return roof ? [{ roof: roof.id, id: 'RW1', side: 'S' as const, along_mm: 0, up_mm: 1200, width_mm: 780, height_mm: 1180 }] : [];
  },
});
export const removeRoofWindow = defineCommand<{ roof: string; id: string }>({
  type: 'model.removeRoofWindow',
  schema: z.object({ roof: Id, id: Id }),
  update: (_ctx, parts, p) => {
    const m = part(parts), roof = m.roofs.find(r => r.id === p.roof);
    if (!roof?.windows?.some(w => w.id === p.id)) throw new Error(`model.removeRoofWindow: no window ${p.id} on roof ${p.roof}`);
    const windows = roof.windows.filter(w => w.id !== p.id);
    return put(parts, { ...m, roofs: m.roofs.map(x => { if (x.id !== p.roof) return x; const { windows: _w, ...rest } = x; return windows.length ? { ...rest, windows } : rest; }) });
  },
  touches: p => [p.roof, p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń okno dachowe ${p.id}` : `Remove roof window ${p.id}`),
  examples: parts => { const m = ModelPart.safeParse(parts[MODEL]); return m.success ? m.data.roofs.flatMap(r => (r.windows ?? []).map(w => ({ roof: r.id, id: w.id }))).slice(0, 2) : []; },
});

type StairIn = { id: string; from: string; to: string; kind: ModelStair['kind']; path: [number, number][]; width_mm: number; going_mm: number; risers?: number; railing?: NonNullable<ModelStair['railing']> };
export const putStair = defineCommand<StairIn>({
  type: 'model.putStair',
  schema: z.object({ id: Id, from: Id, to: Id, kind: z.enum(['straight', 'L', 'U']), path: z.array(Pt).min(2).max(4), width_mm: Pos.max(5000), going_mm: z.number().finite().min(150).max(500), risers: z.number().int().positive().max(40).optional(), railing: z.enum(['auto', 'both', 'left', 'right', 'none']).optional() })
    .refine(p => p.path.length === { straight: 2, L: 3, U: 4 }[p.kind], { message: 'path points: straight 2, L 3, U 4' }),
  update: (ctx, parts, p) => {
    const stair: ModelStair = { id: p.id, from: p.from, to: p.to, kind: p.kind, path: p.path, width_mm: pv(ctx, p.width_mm), going_mm: pv(ctx, p.going_mm), ...(p.risers ? { risers: p.risers } : {}), ...(p.railing && p.railing !== 'auto' ? { railing: p.railing } : {}) };
    const m = part(parts);
    return put(parts, { ...m, stairs: upsert(m.stairs, stair) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Schody ${p.id} (${p.from} → ${p.to}), szerokość ${fmtMm(p.width_mm, l)}` : `Stair ${p.id} (${p.from} → ${p.to}), ${fmtMm(p.width_mm, l)} wide`),
  examples: () => [{ id: 'ST1', from: 'L0', to: 'L1', kind: 'straight' as const, path: [[1000, 1500], [1000, 5660]], width_mm: 900, going_mm: 260 }],
});

type RemoveIn = { kind: 'level' | 'slab' | 'roof' | 'stair' | 'railing' | 'column'; id: string };
export const removeElement = defineCommand<RemoveIn>({
  type: 'model.removeElement',
  schema: z.object({ kind: z.enum(['level', 'slab', 'roof', 'stair', 'railing', 'column']), id: Id }),
  update: (_ctx, parts, p) => {
    const m = part(parts), key = ({ level: 'levels', slab: 'slabs', roof: 'roofs', stair: 'stairs', railing: 'railings', column: 'columns' } as const)[p.kind];
    const list = (m[key] ?? []) as { id: string }[];
    if (!list.some(x => x.id === p.id)) throw new Error(`model.removeElement: no ${p.kind} ${p.id}`);
    return put(parts, { ...m, [key]: list.filter(x => x.id !== p.id) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń ${({ level: 'kondygnację', slab: 'strop', roof: 'dach', stair: 'schody', railing: 'balustradę', column: 'słup' })[p.kind]} ${p.id}` : `Remove ${p.kind} ${p.id}`),
  examples: parts => {
    const m = ModelPart.safeParse(parts[MODEL]);
    if (!m.success) return [];
    return [...m.data.roofs.map(r => ({ kind: 'roof' as const, id: r.id })), ...m.data.stairs.map(s => ({ kind: 'stair' as const, id: s.id })), ...m.data.slabs.map(s => ({ kind: 'slab' as const, id: s.id })), ...m.data.levels.map(s => ({ kind: 'level' as const, id: s.id })), ...(m.data.railings ?? []).map(s => ({ kind: 'railing' as const, id: s.id })), ...(m.data.columns ?? []).map(s => ({ kind: 'column' as const, id: s.id }))].slice(0, 6);
  },
});

// ───────────── drawn railings (E11-F02-S01) ─────────────
export const putRailing = defineCommand<ModelRailing>({
  type: 'model.putRailing',
  schema: ModelRailing.extend({ path: z.array(Pt).min(2).max(50) }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    const ids = usedIds(m);
    if (!(m.railings ?? []).some(x => x.id === p.id) && ids.has(p.id)) throw new Error(`model.putRailing: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const rail: ModelRailing = { id: p.id, level: p.level, path: p.path.map(([x, y]) => [r(x), r(y)] as [number, number]), height_mm: r(p.height_mm), infill: p.infill };
    return put(parts, { ...m, railings: upsert(m.railings ?? [], rail) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Balustrada ${p.id}, wysokość ${fmtMm(p.height_mm, l)}` : `Railing ${p.id}, ${fmtMm(p.height_mm, l)} high`),
  examples: () => [{ id: 'RL1', level: 'L1', path: [[1000, 1000], [4000, 1000], [4000, 2500]] as [number, number][], height_mm: 1100, infill: 'bars' as const }],
});

// ───────────── posts and columns (E11-F03-S01) ─────────────
/** Every id the model already uses (roofs, roof windows, slabs, stairs, levels, railings, columns). */
const usedIds = (m: ModelPart) => new Set([...m.roofs.flatMap(r => [r.id, ...(r.windows ?? []).map(w => w.id)]), ...m.slabs.map(x => x.id), ...m.stairs.map(x => x.id), ...m.levels.map(x => x.id), ...(m.railings ?? []).map(x => x.id), ...(m.columns ?? []).map(x => x.id)]);
export const putColumn = defineCommand<ModelColumn>({
  type: 'model.putColumn',
  schema: ModelColumn,
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!(m.columns ?? []).some(c => c.id === p.id) && usedIds(m).has(p.id)) throw new Error(`model.putColumn: ${p.id} is already used by another element`);
    const r = (v: number) => Math.round(v);
    const col: ModelColumn = { id: p.id, level: p.level, at: [r(p.at[0]), r(p.at[1])], shape: p.shape, size_mm: r(p.size_mm), material: p.material, ...(p.height_mm !== undefined ? { height_mm: r(p.height_mm) } : {}) };
    return put(parts, { ...m, columns: upsert(m.columns ?? [], col) });
  },
  touches: p => [p.id],
  describe: (p, l) => {
    const mat = { timber: ['drewniany', 'timber'], steel: ['stalowy', 'steel'], concrete: ['żelbetowy', 'concrete'] }[p.material];
    return l === 'pl' ? `Słup ${mat[0]} ${p.id}, ${p.shape === 'round' ? 'ø' : ''}${p.size_mm} mm` : `${mat[1]} post ${p.id}, ${p.shape === 'round' ? 'ø' : ''}${p.size_mm} mm`;
  },
  examples: () => [{ id: 'C1', level: 'L0', at: [6000, 7000] as [number, number], shape: 'square' as const, size_mm: 150, material: 'timber' as const }, { id: 'C2', level: 'L0', at: [9000, 7000] as [number, number], shape: 'round' as const, size_mm: 300, material: 'concrete' as const, height_mm: 2600 }],
});

// ───────────── saved views / cameras (R1 E-2, E30-F01-S02) ─────────────
export const saveView = defineCommand<{ view: SavedView }>({
  type: 'model.saveView',
  schema: z.object({ view: SavedViewSchema }),
  update: (_ctx, parts, p) => { const m = part(parts); return put(parts, { ...m, views: upsert(m.views ?? [], SavedViewSchema.parse(p.view)) }); },
  touches: p => [p.view.id],
  describe: (p, l) => (l === 'pl' ? `Zapisz widok „${p.view.name}”` : `Save view “${p.view.name}”`),
  examples: () => [{ view: { id: 'V1', name: 'Łazienka od drzwi', camera: { target: [7, 3, 1.3], position: [5.4, 4.6, 1.6], fovDeg: 60, verticalCorrection: true }, section: null, categories: ['structure', 'openings', 'finishes', 'furniture'], level: null, cutaway: false } }],
});
export const deleteView = defineCommand<{ id: string }>({
  type: 'model.deleteView',
  schema: z.object({ id: Id }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!(m.views ?? []).some(v => v.id === p.id)) throw new Error(`model.deleteView: no view ${p.id}`);
    return put(parts, { ...m, views: m.views.filter(v => v.id !== p.id) });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń widok ${p.id}` : `Delete view ${p.id}`),
  examples: parts => { const m = ModelPart.safeParse(parts[MODEL]); return m.success ? m.data.views.slice(0, 2).map(v => ({ id: v.id })) : []; },
});

export const commands = [setCut, setSurfaceDatum, setAutoSlabs, putLevel, putSlab, putRoof, putRoofWindow, removeRoofWindow, putStair, putRailing, putColumn, removeElement, saveView, deleteView];
