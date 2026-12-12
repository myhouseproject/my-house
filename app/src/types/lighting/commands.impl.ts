// Lighting commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { type Point, nextId } from './model';
import { bodies, addPointTo, need, q, read, withCircuit, write } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'lighting.addPoint': body<P<'addPoint'>>({ update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)) }),
  'lighting.resolveRequest': body<P<'resolveRequest'>>({ update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)) }),
  'lighting.movePoint': body<P<'movePoint'>>({ update: (_c, parts, p) => {
    const part = read(parts); need(part, p.id);
    return write(parts, { ...part, points: part.points.map(x => { if (x.id !== p.id) return x; const { host: _h, at: _a, ...rest } = x; return { ...rest, ...(p.room ? { room: p.room } : {}), ...(p.host ? { host: { ...p.host, u: q(p.host.u) } } : { at: [q(p.at![0]), q(p.at![1])] as [number, number] }) }; }) });
  } }),
  'lighting.setPoint': body<P<'setPoint'>>({ update: (_c, parts, p) => {
    const part = read(parts); const x = need(part, p.id);
    const next: Record<string, unknown> = { ...x };
    for (const k of ['height', 'label', 'product', 'watts', 'count', 'ip', 'letter', 'drop', 'length', 'dir', 'spots', 'wPerM'] as const) {
      const v = p[k]; if (v === undefined) continue;
      if (['drop', 'length', 'dir', 'spots', 'wPerM'].includes(k) && (x.kind !== 'light' || !x.fixture)) continue;   // fixture fields only on fixtures
      if (v === null || v === '') delete next[k]; else next[k] = typeof v === 'number' && ['height', 'drop', 'length', 'dir'].includes(k) ? q(v) : v;
    }
    if (p.status) next.status = p.status;
    if ((p.u !== undefined || p.from) && x.host) next.host = { ...x.host, ...(p.u !== undefined ? { u: q(p.u) } : {}), ...(p.from ? { from: p.from } : {}) };
    return write(parts, { ...part, points: part.points.map(y => (y.id === p.id ? next as Point : y)) });
  } }),
  'lighting.removePoint': body<P<'removePoint'>>({ update: (_c, parts, p) => {
    const part = read(parts); need(part, p.id);
    return write(parts, { ...part, points: part.points.filter(x => x.id !== p.id).map(x => (x.controls?.includes(p.id) ? { ...x, controls: x.controls.filter(c => c !== p.id) } : x)) });
  } }),
  'lighting.connectSwitch': body<P<'connectSwitch'>>({ update: (_c, parts, p) => {
    let part = read(parts); const sw = need(part, p.switch), li = need(part, p.light);
    if (sw.kind !== 'switch') throw new Error(`${p.switch} is not a switch`);
    if (li.kind !== 'light' && li.kind !== 'wall_light' && li.kind !== 'socket') throw new Error(`${p.light} cannot be switched`);
    const has = sw.controls?.includes(p.light) ?? false, on = p.on ?? !has;
    let s2: Point = { ...sw, controls: on ? [...new Set([...(sw.controls ?? []), p.light])] : (sw.controls ?? []).filter(x => x !== p.light) };
    if (!s2.controls!.length) { const { controls: _c, ...rest } = s2; s2 = rest; }
    const r = withCircuit(part, s2); part = r.part; s2 = r.point;
    if (s2.letter === undefined && on) {
      const used = new Set(part.points.filter(x => x.kind === 'switch' && x.room === sw.room && x.id !== sw.id).map(x => x.letter));
      s2 = { ...s2, letter: 'abcdefgh'.split('').find(c => !used.has(c)) ?? 'a' };
    }
    const light = on && li.kind !== 'socket' && !li.circuit ? { ...li, circuit: s2.circuit } : li;
    return write(parts, { ...part, points: part.points.map(x => (x.id === sw.id ? s2 : x.id === li.id ? light : x)) });
  } }),
  'lighting.addCircuit': body<P<'addCircuit'>>({ update: (_c, parts, p) => {
    const part = read(parts);
    const id = p.id ?? nextId(part.circuits.map(c => c.id), p.kind === 'lighting' ? 'L' : p.kind === 'sockets' ? 'G' : 'O');
    if (part.circuits.some(c => c.id === id)) throw new Error(`Circuit ${id} exists`);
    return write(parts, { ...part, circuits: [...part.circuits, { ...p, id }] });
  } }),
  'lighting.setCircuit': body<P<'setCircuit'>>({ update: (_c, parts, p) => {
    const part = read(parts); if (!part.circuits.some(c => c.id === p.id)) throw new Error(`Unknown circuit ${p.id}`);
    return write(parts, { ...part, circuits: part.circuits.map(c => { if (c.id !== p.id) return c; const n = { ...c, ...(p.name !== undefined ? { name: p.name } : {}) }; if (p.breaker_A === null) delete n.breaker_A; else if (p.breaker_A !== undefined) n.breaker_A = p.breaker_A; return n; }) });
  } }),
  'lighting.removeCircuit': body<P<'removeCircuit'>>({ update: (_c, parts, p) => {
    const part = read(parts); if (!part.circuits.some(c => c.id === p.id)) throw new Error(`Unknown circuit ${p.id}`);
    return write(parts, { circuits: part.circuits.filter(c => c.id !== p.id), points: part.points.map(x => { if (x.circuit !== p.id) return x; const { circuit: _c, ...rest } = x; return rest; }) });
  } }),
  'lighting.assignCircuit': body<P<'assignCircuit'>>({ update: (_c, parts, p) => {
    const part = read(parts);
    if (p.circuit && !part.circuits.some(c => c.id === p.circuit)) throw new Error(`Unknown circuit ${p.circuit}`);
    for (const id of p.points) need(part, id);
    return write(parts, { ...part, points: part.points.map(x => { if (!p.points.includes(x.id)) return x; const { circuit: _c, ...rest } = x; return p.circuit ? { ...rest, circuit: p.circuit } : rest; }) });
  } }),
};

bodies.install(impl);
