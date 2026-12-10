// Kitchen – pure commands for runs and modular units.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { BASE_TYPES, KitchenPart, type Run, Settings, UNIT_TYPES, type Unit, UPPER_TYPES, allIds, nextId } from './model';

const read = (parts: Readonly<Parts>) => readPart<KitchenPart>(parts, 'kitchen.yaml');
const write = (parts: Readonly<Parts>, p: KitchenPart): Parts => withPart(parts, 'kitchen.yaml', KitchenPart.parse(p));
const runOf = (p: KitchenPart, id: string) => { const r = p.runs.find(x => x.id === id); if (!r) throw new Error(`Unknown run ${id}`); return r; };
const setRun = (p: KitchenPart, r: Run): KitchenPart => ({ ...p, runs: p.runs.map(x => (x.id === r.id ? r : x)) });
const q = (v: number) => Math.round(v * 10) / 10;
const firstRun = (parts: Readonly<Parts>) => read(parts).runs[0];
const findUnit = (p: KitchenPart, run: string, unit: string) => { const r = runOf(p, run); const row = r.base.some(u => u.id === unit) ? 'base' as const : r.upper.some(u => u.id === unit) ? 'upper' as const : undefined; if (!row) throw new Error(`Unknown unit ${unit}`); return { r, row }; };

export const addRun = defineCommand({
  type: 'kitchen.addRun', schema: z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), room: z.string().min(1), wall: z.string().min(1), onWall: z.string().min(1).optional(), start: z.number().finite().nonnegative().optional(), label: z.string().max(60).optional() }),
  describe: (p, l) => (l === 'pl' ? `Ciąg szafek na ścianie ${p.room}.${p.wall}` : `Cabinet run on wall ${p.room}.${p.wall}`),
  update(_c, parts, p) {
    const part = read(parts); const id = p.id ?? nextId(allIds(part), 'C');
    if (allIds(part).includes(id)) throw new Error(`Id ${id} exists`);
    return write(parts, { ...part, runs: [...part.runs, { id, room: p.room, wall: p.wall, ...(p.onWall ? { onWall: p.onWall } : {}), start: q(p.start ?? 0), base: [], upper: [], ...(p.label ? { label: p.label } : {}) }] });
  },
  examples: () => [{ room: 'R02', wall: 'S2', start: 0 }],
  fuzz: (_p, rng) => [{ room: rng.pick(['R01', 'R02']), wall: rng.pick(['S1', 'S2', 'S3', 'S4']), start: rng.int(0, 1500) }],
});

export const setRunProps = defineCommand({
  type: 'kitchen.setRun', schema: z.object({ id: z.string(), start: z.number().finite().nonnegative().optional(), wall: z.string().min(1).optional(), onWall: z.string().min(1).optional(), room: z.string().min(1).optional(), label: z.string().max(60).nullable().optional() }),
  describe: (p, l) => (l === 'pl' ? `Ciąg ${p.id}` : `Run ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); const r = runOf(part, p.id);
    const n: Run = { ...r, ...(p.start !== undefined ? { start: q(p.start) } : {}), ...(p.wall ? { wall: p.wall } : {}), ...(p.room ? { room: p.room } : {}) };
    // a new wall label without its wall id drops the old wall id (it named the old wall)
    if (p.onWall) n.onWall = p.onWall; else if (p.wall || p.room) delete n.onWall;
    if (p.label === null) delete n.label; else if (p.label) n.label = p.label;
    return write(parts, setRun(part, n));
  },
  examples: parts => (firstRun(parts) ? [{ id: firstRun(parts)!.id, start: 300 }] : []),
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).map(r => ({ id: r.id, start: rng.int(0, 2000) })),
});

export const removeRun = defineCommand({
  type: 'kitchen.removeRun', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń ciąg ${p.id}` : `Remove run ${p.id}`),
  update(_c, parts, p) { const part = read(parts); runOf(part, p.id); return write(parts, { ...part, runs: part.runs.filter(r => r.id !== p.id) }); },
  examples: parts => (firstRun(parts) ? [{ id: firstRun(parts)!.id }] : []),
});

export const insertUnit = defineCommand({
  type: 'kitchen.insertUnit',
  schema: z.object({ run: z.string(), type: z.enum(UNIT_TYPES), width: z.number().finite().positive(), index: z.number().int().nonnegative().optional(), height: z.number().finite().positive().optional(), id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), row: z.enum(['base', 'upper']).optional(), label: z.string().max(60).optional() }),
  describe: (p, l) => (l === 'pl' ? `Wstaw moduł ${p.type} ${p.width}` : `Insert ${p.type} ${p.width}`),
  update(_c, parts, p) {
    const part = read(parts); const r = runOf(part, p.run);
    const row = p.row ?? (UPPER_TYPES.includes(p.type) && p.type !== 'filler' ? 'upper' : 'base');
    if (row === 'base' && !BASE_TYPES.includes(p.type)) throw new Error(`${p.type} does not go in the base row`);
    if (row === 'upper' && !UPPER_TYPES.includes(p.type)) throw new Error(`${p.type} does not go in the upper row`);
    const id = p.id ?? nextId(allIds(part), row === 'base' ? 'D' : 'G');
    if (allIds(part).includes(id)) throw new Error(`Id ${id} exists`);
    const u: Unit = { id, type: p.type, width: q(p.width), ...(p.height ? { height: q(p.height) } : {}), ...(p.label ? { label: p.label } : {}) };
    const list = [...r[row]]; list.splice(Math.min(p.index ?? list.length, list.length), 0, u);
    return write(parts, setRun(part, { ...r, [row]: list }));
  },
  examples: parts => (firstRun(parts) ? [{ run: firstRun(parts)!.id, type: 'sink' as const, width: 800 }, { run: firstRun(parts)!.id, type: 'wall' as const, width: 600 }] : []),
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).map(r => ({ run: r.id, type: rng.pick(UNIT_TYPES), width: rng.pick([300, 400, 600, 800]), index: rng.int(0, 4) })),
});

export const setUnit = defineCommand({
  type: 'kitchen.setUnit', schema: z.object({ run: z.string(), unit: z.string(), width: z.number().finite().positive().optional(), height: z.number().finite().positive().nullable().optional(), depth: z.number().finite().positive().nullable().optional(), label: z.string().max(60).nullable().optional() }),
  describe: (p, l) => (l === 'pl' ? `Moduł ${p.unit}` : `Unit ${p.unit}`),
  update(_c, parts, p) {
    const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit);
    const list = r[row].map(u => {
      if (u.id !== p.unit) return u;
      const n: Unit = { ...u, ...(p.width ? { width: q(p.width) } : {}) };
      for (const k of ['height', 'depth', 'label'] as const) { const v = p[k]; if (v === null) delete n[k]; else if (v !== undefined) (n as Record<string, unknown>)[k] = typeof v === 'number' ? q(v) : v; }
      return n;
    });
    return write(parts, setRun(part, { ...r, [row]: list }));
  },
  examples: parts => { const r = firstRun(parts); const u = r?.base[0] ?? r?.upper[0]; return r && u ? [{ run: r.id, unit: u.id, width: 400 }, { run: r.id, unit: u.id, height: 2900 }] : []; },
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).flatMap(r => r.base.slice(0, 2).map(u => ({ run: r.id, unit: u.id, width: rng.pick([300, 450, 600, 900]), height: rng.bool(0.3) ? rng.int(600, 3000) : undefined }))),
});

export const moveUnit = defineCommand({
  type: 'kitchen.moveUnit', schema: z.object({ run: z.string(), unit: z.string(), index: z.number().int().nonnegative() }),
  describe: (p, l) => (l === 'pl' ? `Przestaw ${p.unit}` : `Reorder ${p.unit}`),
  update(_c, parts, p) {
    const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit);
    const list = [...r[row]]; const i = list.findIndex(u => u.id === p.unit); const [u] = list.splice(i, 1); list.splice(Math.min(p.index, list.length), 0, u);
    return write(parts, setRun(part, { ...r, [row]: list }));
  },
  examples: parts => { const r = firstRun(parts); return r && r.base.length > 1 ? [{ run: r.id, unit: r.base[0].id, index: 1 }] : []; },
});

export const removeUnit = defineCommand({
  type: 'kitchen.removeUnit', schema: z.object({ run: z.string(), unit: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń moduł ${p.unit}` : `Remove unit ${p.unit}`),
  update(_c, parts, p) { const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit); return write(parts, setRun(part, { ...r, [row]: r[row].filter(u => u.id !== p.unit) })); },
  examples: parts => { const r = firstRun(parts); const u = r?.base[0]; return r && u ? [{ run: r.id, unit: u.id }] : []; },
});

export const setSettings = defineCommand({
  type: 'kitchen.setSettings', schema: Settings.partial(),
  describe: { pl: 'Wymiary systemu szafek', en: 'Cabinet system dimensions' },
  update(_c, parts, p) { const part = read(parts); return write(parts, { ...part, settings: { ...part.settings, ...p } }); },
  examples: () => [{ upperBottom: 1500 }, { tallHeight: 2300 }],
});

export const commands = [addRun, setRunProps, removeRun, insertUnit, setUnit, moveUnit, removeUnit, setSettings];
