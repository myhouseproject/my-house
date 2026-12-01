// Fine-grained cell engine (E06-F02-S09): Salsa/Adapton-style memoised functions with automatically recorded reads,
// for use INSIDE heavy components (e.g. the floor plan: moving wall P12 recomputes only the rows of R05/R06/R07).
// Pure TypeScript, no dependencies – exposed to plugins through sdk/cells.ts.
//
//   const db = createCellDb();
//   db.set('wall:P12', { line: 3000 });                       // input cells
//   const roomArea = db.fn('roomArea', (cx, room: string) =>  // derived cells, memoised per argument
//     polygonArea(cx.read<Wall[]>(`walls-of:${room}`)...));
//   db.get(roomArea, 'R05');                                   // computes, records reads
//   db.set('wall:P12', { line: 3100 });                        // new revision
//   db.get(roomArea, 'R05');                                   // re-verifies deps; recomputes only if a read changed
//
// Algorithm (Salsa "red-green"): every input has `changedAt`; every memo has `verifiedAt`, `changedAt` and its
// dependency list in read order. Getting a memo at revision R: if verifiedAt = R → hit. Otherwise each dependency
// is brought up to date (recursively) and if none changed after verifiedAt the memo is re-verified without running
// (green); else it is recomputed (red). Early cutoff: a recomputed value equal to the previous one keeps its old
// `changedAt`, so dependants downstream stay green. Element-level lineage = the recorded dependency graph.

export type CellKey = string;

export interface CellContext {
  /** Read an input cell (recorded as a dependency). Throws for unknown inputs unless a fallback is given. */
  read<T>(key: CellKey, fallback?: T): T;
  /** Read another derived cell (recorded as a dependency). */
  get<A, T>(fn: CellFn<A, T>, arg: A): T;
}

export interface CellFn<A, T> {
  readonly name: string;
  readonly compute: (cx: CellContext, arg: A) => T;
  readonly key: (arg: A) => string;
  readonly equals: (a: T, b: T) => boolean;
}

export interface CellStats { revision: number; inputs: number; memos: number; computed: number; verified: number; hits: number }

export interface CellDb {
  readonly revision: number;
  set(key: CellKey, value: unknown): void;
  /** Several input writes as one revision. */
  batch(writes: Record<CellKey, unknown>): void;
  remove(key: CellKey): void;
  has(key: CellKey): boolean;
  peek<T>(key: CellKey): T | undefined;
  fn<A, T>(name: string, compute: (cx: CellContext, arg: A) => T, opts?: { key?: (arg: A) => string; equals?: (a: T, b: T) => boolean }): CellFn<A, T>;
  get<A, T>(fn: CellFn<A, T>, arg: A): T;
  /** Input cells a derived cell (transitively) read at its last computation – element-level lineage. */
  lineage<A, T>(fn: CellFn<A, T>, arg: A): CellKey[];
  /** Derived cells that (transitively) read an input – "what does this wall affect". */
  dependants(input: CellKey): string[];
  stats(): CellStats;
  /** Reset the computed/verified/hit counters (benchmarks). */
  resetStats(): void;
}

type Node =
  | { kind: 'input'; id: string; value: unknown; changedAt: number }
  | { kind: 'memo'; id: string; value: unknown; changedAt: number; verifiedAt: number; deps: string[]; fn: CellFn<unknown, unknown>; arg: unknown; error?: unknown; computing?: boolean };

/** Structural equality for plain data (default early-cutoff test). */
export function plainEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) { const bb = b as unknown[]; return a.length === bb.length && a.every((x, i) => plainEqual(x, bb[i])); }
  const ka = Object.keys(a), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every(k => plainEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export class CellCycleError extends Error {
  constructor(path: string[]) { super(`cell cycle: ${path.join(' → ')}`); this.name = 'CellCycleError'; }
}

export function createCellDb(): CellDb {
  let revision = 1;
  const nodes = new Map<string, Node>();
  const fns = new Map<string, CellFn<unknown, unknown>>();
  let computed = 0, verified = 0, hits = 0;
  const stack: string[] = [];
  const memoId = (fn: CellFn<unknown, unknown>, arg: unknown) => `${fn.name}(${fn.key(arg)})`;

  function writeInput(key: CellKey, value: unknown) {
    const n = nodes.get(key);
    if (n && n.kind === 'memo') throw new Error(`${key} is a derived cell`);
    if (n && plainEqual(n.value, value)) return false;
    nodes.set(key, { kind: 'input', id: key, value, changedAt: revision + 1 });
    return true;
  }

  /** Bring a node up to date; returns its changedAt. */
  function refresh(id: string): number {
    const n = nodes.get(id);
    if (!n) return revision;                         // removed input: treat as changed now
    if (n.kind === 'input') return n.changedAt;
    if (n.verifiedAt === revision) { hits++; return n.changedAt; }
    if (n.computing) throw new CellCycleError([...stack, id]);
    // green check: all deps unchanged since our verification?
    let dirty = false;
    for (const d of n.deps) { if (refresh(d) > n.verifiedAt) { dirty = true; break; } }
    if (!dirty) { n.verifiedAt = revision; verified++; return n.changedAt; }
    recompute(n);
    return n.changedAt;
  }

  function recompute(n: Extract<Node, { kind: 'memo' }>) {
    const deps: string[] = [], seen = new Set<string>();
    const note = (d: string) => { if (!seen.has(d)) { seen.add(d); deps.push(d); } };
    const cx: CellContext = {
      read<T>(key: CellKey, fallback?: T): T {
        note(key);
        const x = nodes.get(key);
        if (!x) { if (arguments.length > 1) return fallback as T; throw new Error(`unknown input cell ${key}`); }
        if (x.kind !== 'input') throw new Error(`${key} is a derived cell – use get()`);
        return x.value as T;
      },
      get<A, T>(fn: CellFn<A, T>, arg: A): T { const id = memoId(fn as CellFn<unknown, unknown>, arg); note(id); return getMemo(fn as CellFn<unknown, unknown>, arg) as T; },
    };
    n.computing = true; stack.push(n.id);
    let value: unknown, error: unknown;
    try { value = n.fn.compute(cx, n.arg); } catch (e) { error = e; }
    finally { n.computing = false; stack.pop(); }
    computed++;
    const same = error === undefined && n.error === undefined && n.verifiedAt > 0 && n.fn.equals(n.value, value);
    n.deps = deps; n.verifiedAt = revision; n.error = error;
    if (!same) { n.value = value; n.changedAt = revision; }
    if (error instanceof CellCycleError) throw error;
  }

  function getMemo(fn: CellFn<unknown, unknown>, arg: unknown): unknown {
    const id = memoId(fn, arg);
    let n = nodes.get(id);
    if (!n) { n = { kind: 'memo', id, value: undefined, changedAt: 0, verifiedAt: 0, deps: [], fn, arg }; nodes.set(id, n); }
    if (n.kind !== 'memo') throw new Error(`${id} is an input cell`);
    if (n.verifiedAt === 0) { if (n.computing) throw new CellCycleError([...stack, id]); recompute(n); }
    else refresh(id);
    if (n.error !== undefined) throw n.error;
    return n.value;
  }

  const db: CellDb = {
    get revision() { return revision; },
    set(key, value) { if (writeInput(key, value)) revision++; },
    batch(writes) { let any = false; for (const [k, v] of Object.entries(writes)) any = writeInput(k, v) || any; if (any) revision++; },
    remove(key) { const n = nodes.get(key); if (n?.kind === 'input') { nodes.delete(key); revision++; } },
    has: key => nodes.has(key),
    peek: <T>(key: CellKey) => nodes.get(key)?.value as T | undefined,
    fn(name, compute, opts) {
      if (fns.has(name)) throw new Error(`cell function ${name} defined twice`);
      const f = { name, compute, key: opts?.key ?? ((a: unknown) => (typeof a === 'string' ? a : JSON.stringify(a))), equals: opts?.equals ?? plainEqual };
      fns.set(name, f as CellFn<unknown, unknown>);
      return f as never;
    },
    get: (fn, arg) => getMemo(fn as CellFn<unknown, unknown>, arg) as never,
    lineage(fn, arg) {
      const out = new Set<string>(), seen = new Set<string>();
      const walk = (id: string) => {
        if (seen.has(id)) return; seen.add(id);
        const n = nodes.get(id);
        if (!n) return;
        if (n.kind === 'input') { out.add(id); return; }
        n.deps.forEach(walk);
      };
      walk(memoId(fn as CellFn<unknown, unknown>, arg));
      return [...out].sort();
    },
    dependants(input) {
      const rev = new Map<string, string[]>();
      for (const n of nodes.values()) if (n.kind === 'memo') for (const d of n.deps) rev.set(d, [...(rev.get(d) ?? []), n.id]);
      const out = new Set<string>(), stack2 = [input];
      while (stack2.length) for (const m of rev.get(stack2.pop()!) ?? []) if (!out.has(m)) { out.add(m); stack2.push(m); }
      return [...out].sort();
    },
    stats() {
      let inputs = 0, memos = 0;
      for (const n of nodes.values()) if (n.kind === 'input') inputs++; else memos++;
      return { revision, inputs, memos, computed, verified, hits };
    },
    resetStats() { computed = 0; verified = 0; hits = 0; },
  };
  return db;
}
