// Kitchen commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { BASE_TYPES, type Run, UPPER_TYPES, type Unit, allIds, nextId } from './model';
import { bodies, findUnit, q, read, runOf, setRun, write } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'kitchen.addRun': body<P<'addRun'>>({ update: (_c, parts, p) => {
    const part = read(parts); const id = p.id ?? nextId(allIds(part), 'C');
    if (allIds(part).includes(id)) throw new Error(`Id ${id} exists`);
    return write(parts, { ...part, runs: [...part.runs, { id, room: p.room, wall: p.wall, ...(p.onWall ? { onWall: p.onWall } : {}), start: q(p.start ?? 0), base: [], upper: [], ...(p.label ? { label: p.label } : {}) }] });
  } }),
  'kitchen.setRun': body<P<'setRunProps'>>({ update: (_c, parts, p) => {
    const part = read(parts); const r = runOf(part, p.id);
    const n: Run = { ...r, ...(p.start !== undefined ? { start: q(p.start) } : {}), ...(p.wall ? { wall: p.wall } : {}), ...(p.room ? { room: p.room } : {}) };
    // a new wall label without its wall id drops the old wall id (it named the old wall)
    if (p.onWall) n.onWall = p.onWall; else if (p.wall || p.room) delete n.onWall;
    if (p.label === null) delete n.label; else if (p.label) n.label = p.label;
    return write(parts, setRun(part, n));
  } }),
  'kitchen.removeRun': body<P<'removeRun'>>({ update: (_c, parts, p) => { const part = read(parts); runOf(part, p.id); return write(parts, { ...part, runs: part.runs.filter(r => r.id !== p.id) }); } }),
  'kitchen.insertUnit': body<P<'insertUnit'>>({ update: (_c, parts, p) => {
    const part = read(parts); const r = runOf(part, p.run);
    const row = p.row ?? (UPPER_TYPES.includes(p.type) && p.type !== 'filler' ? 'upper' : 'base');
    if (row === 'base' && !BASE_TYPES.includes(p.type)) throw new Error(`${p.type} does not go in the base row`);
    if (row === 'upper' && !UPPER_TYPES.includes(p.type)) throw new Error(`${p.type} does not go in the upper row`);
    const id = p.id ?? nextId(allIds(part), row === 'base' ? 'D' : 'G');
    if (allIds(part).includes(id)) throw new Error(`Id ${id} exists`);
    const u: Unit = { id, type: p.type, width: q(p.width), ...(p.height ? { height: q(p.height) } : {}), ...(p.label ? { label: p.label } : {}) };
    const list = [...r[row]]; list.splice(Math.min(p.index ?? list.length, list.length), 0, u);
    return write(parts, setRun(part, { ...r, [row]: list }));
  } }),
  'kitchen.setUnit': body<P<'setUnit'>>({ update: (_c, parts, p) => {
    const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit);
    const list = r[row].map(u => {
      if (u.id !== p.unit) return u;
      const n: Unit = { ...u, ...(p.width ? { width: q(p.width) } : {}) };
      for (const k of ['height', 'depth', 'label'] as const) { const v = p[k]; if (v === null) delete n[k]; else if (v !== undefined) (n as Record<string, unknown>)[k] = typeof v === 'number' ? q(v) : v; }
      return n;
    });
    return write(parts, setRun(part, { ...r, [row]: list }));
  } }),
  'kitchen.moveUnit': body<P<'moveUnit'>>({ update: (_c, parts, p) => {
    const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit);
    const list = [...r[row]]; const i = list.findIndex(u => u.id === p.unit); const [u] = list.splice(i, 1); list.splice(Math.min(p.index, list.length), 0, u);
    return write(parts, setRun(part, { ...r, [row]: list }));
  } }),
  'kitchen.removeUnit': body<P<'removeUnit'>>({ update: (_c, parts, p) => { const part = read(parts); const { r, row } = findUnit(part, p.run, p.unit); return write(parts, setRun(part, { ...r, [row]: r[row].filter(u => u.id !== p.unit) })); } }),
  'kitchen.setSettings': body<P<'setSettings'>>({ update: (_c, parts, p) => { const part = read(parts); return write(parts, { ...part, settings: { ...part.settings, ...p } }); } }),
};

bodies.install(impl);
