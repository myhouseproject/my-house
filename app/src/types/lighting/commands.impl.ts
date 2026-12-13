// Lighting commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { body } from '../../sdk';
import { CIRCUIT_DEFAULT, type LightingPart, type Point, PREFIX, circuitKindFor, nextId } from './model';
import { bodies, need, q, read, write, type AddPoint } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

/** Assign a circuit of the right kind, creating the default one (L1 / G1) when none exists. */
function withCircuit(p: LightingPart, pt: Point): { part: LightingPart; point: Point } {
  if (pt.circuit) return { part: p, point: pt };
  const kind = circuitKindFor(pt.kind); if (!kind) return { part: p, point: pt };
  const c = p.circuits.find(x => x.kind === kind);
  if (c) return { part: p, point: { ...pt, circuit: c.id } };
  const d = CIRCUIT_DEFAULT[kind];
  let id = d.id; if (p.circuits.some(x => x.id === id)) id = nextId(p.circuits.map(x => x.id), id[0]);
  return { part: { ...p, circuits: [...p.circuits, { id, name: d.name, kind: d.kind, breaker_A: d.breaker_A }] }, point: { ...pt, circuit: id } };
}

function addPointTo(p: LightingPart, x: AddPoint): LightingPart {
  const id = x.id ?? nextId(p.points.map(i => i.id), PREFIX[x.kind]);
  if (p.points.some(i => i.id === id)) throw new Error(`Point ${id} exists`);
  if (x.resolves && p.points.some(i => i.resolves === x.resolves)) throw new Error(`Request ${x.resolves} is already resolved`);
  const pt: Point = {
    id, kind: x.kind, room: x.room, ...(x.host ? { host: { ...x.host, u: q(x.host.u) } } : { at: [q(x.at![0]), q(x.at![1])] as [number, number] }),
    ...(x.height !== undefined ? { height: q(x.height) } : {}), ...(x.label ? { label: x.label } : {}), ...(x.product ? { product: x.product } : {}),
    ...(x.watts !== undefined ? { watts: x.watts } : {}), ...(x.count ? { count: x.count } : {}), ...(x.circuit ? { circuit: x.circuit } : {}),
    ...(x.resolves ? { resolves: x.resolves } : {}),
    ...(x.fixture ? { fixture: x.fixture } : {}), ...(x.drop !== undefined ? { drop: q(x.drop) } : {}), ...(x.length !== undefined ? { length: q(x.length) } : {}),
    ...(x.dir !== undefined ? { dir: q(x.dir) } : {}), ...(x.spots !== undefined ? { spots: x.spots } : {}), ...(x.wPerM !== undefined ? { wPerM: x.wPerM } : {}),
    status: x.status ?? 'project',
  };
  const r = withCircuit(p, pt);
  return { ...r.part, points: [...r.part.points, r.point] };
}

const impl = {
  'lighting.addPoint': body<P<'addPoint'>>({ update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)) }),
  'lighting.resolveRequest': body<P<'resolveRequest'>>({ update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)) }),
  'lighting.addSchemePoint': body<P<'addSchemePoint'>>({ update: (_c, parts, p) => {
    const part = read(parts);
    const id = p.id ?? nextId(part.points.map(i => i.id), PREFIX[p.kind]);
    if (part.points.some(i => i.id === id)) throw new Error(`Point ${id} exists`);
    if (p.circuit && !part.circuits.some(c => c.id === p.circuit)) throw new Error(`Unknown circuit ${p.circuit}`);
    const pt: Point = { id, kind: p.kind, ...(p.circuit ? { circuit: p.circuit } : {}), status: 'project' };
    const r = p.circuit ? { part, point: pt } : withCircuit(part, pt);
    return write(parts, { ...r.part, points: [...r.part.points, r.point] });
  } }),
  'lighting.setBoard': body<P<'setBoard'>>({ update: (_c, parts, p) => {
    const part = read(parts), b = { name: p.name ?? part.board?.name ?? 'Main board', ...(part.board?.main_A ? { main_A: part.board.main_A } : {}) };
    if (p.main_A === null) delete (b as { main_A?: number }).main_A; else if (p.main_A !== undefined) (b as { main_A?: number }).main_A = p.main_A;
    return write(parts, { ...part, board: b });
  } }),
  'lighting.movePoint': body<P<'movePoint'>>({ update: (_c, parts, p) => {
    const part = read(parts); const x0 = need(part, p.id);
    if (!x0.room && !p.room) throw new Error(`${p.id} is not in a room yet – say which room to place it in`);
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
    return write(parts, { ...part, circuits: part.circuits.filter(c => c.id !== p.id), points: part.points.map(x => { if (x.circuit !== p.id) return x; const { circuit: _c, ...rest } = x; return rest; }) });
  } }),
  'lighting.assignCircuit': body<P<'assignCircuit'>>({ update: (_c, parts, p) => {
    const part = read(parts);
    if (p.circuit && !part.circuits.some(c => c.id === p.circuit)) throw new Error(`Unknown circuit ${p.circuit}`);
    for (const id of p.points) need(part, id);
    return write(parts, { ...part, points: part.points.map(x => { if (!p.points.includes(x.id)) return x; const { circuit: _c, ...rest } = x; return p.circuit ? { ...rest, circuit: p.circuit } : rest; }) });
  } }),
};

bodies.install(impl);
