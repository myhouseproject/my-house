// Kitchen – pure commands for runs and modular units.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { KitchenPart, type Run, Settings, UNIT_TYPES } from './model';

// Boot budget: the bodies (update) are a lazy chunk, commands.impl.ts; the editor imports it statically.
export const bodies = lazyCommandBodies('Kitchen commands', () => import('./commands.impl'));

export const read = (parts: Readonly<Parts>) => readPart<KitchenPart>(parts, 'kitchen.yaml');
export const write = (parts: Readonly<Parts>, p: KitchenPart): Parts => withPart(parts, 'kitchen.yaml', KitchenPart.parse(p));
export const runOf = (p: KitchenPart, id: string) => { const r = p.runs.find(x => x.id === id); if (!r) throw new Error(`Unknown run ${id}`); return r; };
export const setRun = (p: KitchenPart, r: Run): KitchenPart => ({ ...p, runs: p.runs.map(x => (x.id === r.id ? r : x)) });
export const q = (v: number) => Math.round(v * 10) / 10;
const firstRun = (parts: Readonly<Parts>) => read(parts).runs[0];
export const findUnit = (p: KitchenPart, run: string, unit: string) => { const r = runOf(p, run); const row = r.base.some(u => u.id === unit) ? 'base' as const : r.upper.some(u => u.id === unit) ? 'upper' as const : undefined; if (!row) throw new Error(`Unknown unit ${unit}`); return { r, row }; };

export const addRun = defineCommand({
  type: 'kitchen.addRun', schema: z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), room: z.string().min(1), wall: z.string().min(1), onWall: z.string().min(1).optional(), start: z.number().finite().nonnegative().optional(), label: z.string().max(60).optional() }),
  describe: (p, l) => (l === 'pl' ? `Ciąg szafek na ścianie ${p.room}.${p.wall}` : `Cabinet run on wall ${p.room}.${p.wall}`),
  apply: bodies.apply('kitchen.addRun'),
  examples: () => [{ room: 'R02', wall: 'S2', start: 0 }],
  fuzz: (_p, rng) => [{ room: rng.pick(['R01', 'R02']), wall: rng.pick(['S1', 'S2', 'S3', 'S4']), start: rng.int(0, 1500) }],
});

export const setRunProps = defineCommand({
  type: 'kitchen.setRun', schema: z.object({ id: z.string(), start: z.number().finite().nonnegative().optional(), wall: z.string().min(1).optional(), onWall: z.string().min(1).optional(), room: z.string().min(1).optional(), label: z.string().max(60).nullable().optional() }),
  describe: (p, l) => (l === 'pl' ? `Ciąg ${p.id}` : `Run ${p.id}`),
  apply: bodies.apply('kitchen.setRun'),
  examples: parts => (firstRun(parts) ? [{ id: firstRun(parts)!.id, start: 300 }] : []),
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).map(r => ({ id: r.id, start: rng.int(0, 2000) })),
});

export const removeRun = defineCommand({
  type: 'kitchen.removeRun', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń ciąg ${p.id}` : `Remove run ${p.id}`),
  apply: bodies.apply('kitchen.removeRun'),
  examples: parts => (firstRun(parts) ? [{ id: firstRun(parts)!.id }] : []),
});

export const insertUnit = defineCommand({
  type: 'kitchen.insertUnit',
  schema: z.object({ run: z.string(), type: z.enum(UNIT_TYPES), width: z.number().finite().positive(), index: z.number().int().nonnegative().optional(), height: z.number().finite().positive().optional(), id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), row: z.enum(['base', 'upper']).optional(), label: z.string().max(60).optional() }),
  describe: (p, l) => (l === 'pl' ? `Wstaw moduł ${p.type} ${p.width}` : `Insert ${p.type} ${p.width}`),
  apply: bodies.apply('kitchen.insertUnit'),
  examples: parts => (firstRun(parts) ? [{ run: firstRun(parts)!.id, type: 'sink' as const, width: 800 }, { run: firstRun(parts)!.id, type: 'wall' as const, width: 600 }] : []),
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).map(r => ({ run: r.id, type: rng.pick(UNIT_TYPES), width: rng.pick([300, 400, 600, 800]), index: rng.int(0, 4) })),
});

export const setUnit = defineCommand({
  type: 'kitchen.setUnit', schema: z.object({ run: z.string(), unit: z.string(), width: z.number().finite().positive().optional(), height: z.number().finite().positive().nullable().optional(), depth: z.number().finite().positive().nullable().optional(), label: z.string().max(60).nullable().optional() }),
  describe: (p, l) => (l === 'pl' ? `Moduł ${p.unit}` : `Unit ${p.unit}`),
  apply: bodies.apply('kitchen.setUnit'),
  examples: parts => { const r = firstRun(parts); const u = r?.base[0] ?? r?.upper[0]; return r && u ? [{ run: r.id, unit: u.id, width: 400 }, { run: r.id, unit: u.id, height: 2900 }] : []; },
  fuzz: (parts, rng) => read(parts).runs.slice(0, 1).flatMap(r => r.base.slice(0, 2).map(u => ({ run: r.id, unit: u.id, width: rng.pick([300, 450, 600, 900]), height: rng.bool(0.3) ? rng.int(600, 3000) : undefined }))),
});

export const moveUnit = defineCommand({
  type: 'kitchen.moveUnit', schema: z.object({ run: z.string(), unit: z.string(), index: z.number().int().nonnegative() }),
  describe: (p, l) => (l === 'pl' ? `Przestaw ${p.unit}` : `Reorder ${p.unit}`),
  apply: bodies.apply('kitchen.moveUnit'),
  examples: parts => { const r = firstRun(parts); return r && r.base.length > 1 ? [{ run: r.id, unit: r.base[0].id, index: 1 }] : []; },
});

export const removeUnit = defineCommand({
  type: 'kitchen.removeUnit', schema: z.object({ run: z.string(), unit: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń moduł ${p.unit}` : `Remove unit ${p.unit}`),
  apply: bodies.apply('kitchen.removeUnit'),
  examples: parts => { const r = firstRun(parts); const u = r?.base[0]; return r && u ? [{ run: r.id, unit: u.id }] : []; },
});

export const setSettings = defineCommand({
  type: 'kitchen.setSettings', schema: Settings.partial(),
  describe: { pl: 'Wymiary systemu szafek', en: 'Cabinet system dimensions' },
  apply: bodies.apply('kitchen.setSettings'),
  examples: () => [{ upperBottom: 1500 }, { tallHeight: 2300 }],
});

export const commands = [addRun, setRunProps, removeRun, insertUnit, setUnit, moveUnit, removeUnit, setSettings];
