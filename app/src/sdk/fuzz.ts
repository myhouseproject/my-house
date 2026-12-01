// 300-step command fuzz harness (R1-PLAN rule 3, exit criterion 3). TEST-ONLY helper: it drives the REAL command
// bus (commands/) and the REAL canonical YAML writer (store/), so it is not exported from sdk/index.ts and is listed
// in boundaries.ts as a test helper (it never reaches the browser bundle).
//
//   const report = runFuzz(plugin, { fixture, steps: 300, seed: 1 });
//   expect(report.ok, formatFuzzReport(report)).toBe(true);
//
// Each step is apply (random valid command), undo or redo. Invariants after every step:
//   1. parts validate against the plugin's part schemas,
//   2. every output computes (synchronously, no throw) and matches its output contract,
//   3. undo restores the byte-identical canonical YAML of the state before the step; redo the one after it,
//   4. a rejected command (domain error) leaves the state untouched,
//   5. determinism: applying the same envelope twice gives identical bytes, and replaying the whole action log
//      from the start in a fresh run gives the same final bytes.
//
// Payload generation: a command may declare an OPTIONAL generator `fuzz(parts, rng) => P[]` (defineCommand({ fuzz })).
// Without it the harness uses the command's conformance `examples(parts)` and jitters their numbers (re-checked
// against the schema). Requested for freezing as `CommandDef.fuzz` in INTERFACE_REQUESTS (R1 – F platform).
import type { z } from 'zod';
import type { CommandDef, ComponentTypePlugin, Json, LoadedComponent, Parts, ProjectState, ResolvedInputs } from './types';
import { examplesOf } from './define';
import { validateParts } from './parts';
import { computeContext } from './compute';
import { clone } from './json';
import { contracts } from '../contracts/index';
import { applyChangeset, redoApplied, undoApplied, type Applied, type BusContext } from '../commands/bus';
import { serializeState } from '../store/layout';

// ---------- deterministic RNG ----------

export interface FuzzRng {
  /** Uniform in [0, 1). */
  next(): number;
  int(lo: number, hi: number): number;
  pick<T>(xs: readonly T[]): T;
  bool(p?: number): boolean;
}

/** mulberry32 – small, fast, deterministic. */
export function createRng(seed: number): FuzzRng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: xs => xs[Math.floor(next() * xs.length)],
    bool: (p = 0.5) => next() < p,
  };
}

// ---------- generator hook ----------

/** Optional per-command generator: candidate payloads valid for these parts (may use the rng). */
export type FuzzGenerator<P> = (parts: Readonly<Parts>, rng: FuzzRng) => P[];
export type CommandWithFuzz<P = Json> = CommandDef<P> & { fuzz?: FuzzGenerator<P> };
export const fuzzOf = <P>(cmd: CommandDef<P>): FuzzGenerator<P> | undefined => (cmd as CommandWithFuzz<P>).fuzz;

/** Jitter numbers in a payload (kept when the jittered payload still passes the schema). */
function jitter(value: unknown, rng: FuzzRng): unknown {
  if (typeof value === 'number') {
    if (!rng.bool(0.5)) return value;
    if (Number.isInteger(value) && Math.abs(value) < 20) return Math.max(0, value + rng.int(-1, 1));
    return Math.round(value * (0.5 + rng.next()) * 10) / 10;
  }
  if (Array.isArray(value)) return value.map(v => jitter(v, rng));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jitter(v, rng)]));
  return value;
}

function candidates(cmd: CommandDef<unknown>, parts: Readonly<Parts>, rng: FuzzRng): unknown[] {
  const gen = fuzzOf(cmd);
  if (gen) return gen(parts, rng);
  const ex = examplesOf(cmd);
  if (!ex) return [];
  return ex(parts).map(p => {
    const j = jitter(clone(p), rng);
    return (cmd.schema as z.ZodTypeAny).safeParse(j).success ? j : p;
  });
}

// ---------- harness ----------

export interface FuzzOptions {
  /** Component + inputs to start from; default: a blank component from create() with no inputs. */
  fixture?: { component: LoadedComponent; inputs: ResolvedInputs };
  steps?: number;                       // default 300
  seed?: number;                        // default 1
  /** Probabilities of undo / redo per step (the rest is apply). */
  undoRate?: number;                    // default 0.2
  redoRate?: number;                    // default 0.1
  /** Validate outputs against their contracts (default true). */
  checkContracts?: boolean;
  /** Treat compute exceptions as failures (default true). */
  computeMustSucceed?: boolean;
}

export type FuzzAction =
  | { kind: 'apply'; type: string; payload: unknown; outcome: 'applied' | 'rejected'; error?: string }
  | { kind: 'undo' | 'redo'; outcome: 'applied' | 'noop' };

export interface FuzzReport {
  type: string;
  ok: boolean;
  steps: number;
  applied: number;
  rejected: number;
  undos: number;
  redos: number;
  /** Command types exercised at least once successfully / never. */
  covered: string[];
  uncovered: string[];
  failures: { step: number; invariant: string; detail: string; action?: FuzzAction }[];
  log: FuzzAction[];
}

const WS = 'fuzz';
const AT0 = Date.UTC(2026, 0, 1, 0, 0, 0);
const at = (step: number) => new Date(AT0 + step * 1000).toISOString();

function initialState(plugin: ComponentTypePlugin, opts: FuzzOptions): { state: ProjectState; id: string; inputs: ResolvedInputs } {
  const base = opts.fixture?.component;
  const id = 'subject';
  const parts = base ? clone(base.parts) : plugin.definition.create({ workspace: WS, id, at: at(0), author: 'owner' }, {});
  const component: LoadedComponent['component'] = base
    ? { ...clone(base.component), id, workspace: WS, connectors: [], lifecycle: { created: { at: at(0), by: 'owner' }, modified: { at: at(0), by: 'owner' } } }
    : { schema: 'myhouse.component/1', id, workspace: WS, type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Fuzz', parts: [], settings: {}, connectors: [],
      lifecycle: { created: { at: at(0), by: 'owner' }, modified: { at: at(0), by: 'owner' } } };
  if (!component.parts.length) component.parts = Object.entries(plugin.definition.parts).map(([path, d]) => ({ path, schema: `${path}/${d.version}` }));
  delete component.state;
  const state: ProjectState = {
    workspace: { schema: 'myhouse.workspace/1', id: WS, name: 'Fuzz', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [{ user: 'owner', role: 'owner' }] },
    components: { [id]: { component, parts } },
  };
  return { state, id, inputs: opts.fixture?.inputs ?? {} };
}

const bytes = (s: ProjectState) => { const f = serializeState(s); return Object.keys(f).sort().map(k => `# ${k}\n${f[k]}`).join('\n'); };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Run the fuzz for one plugin (default 300 steps, seed 1). */
export function runFuzz(plugin: ComponentTypePlugin, opts: FuzzOptions = {}): FuzzReport {
  const { report, final } = fuzzCore(plugin, opts);
  // determinism over the whole run: replay the recorded log from scratch → identical final bytes
  if (report.ok) {
    const again = fuzzCore(plugin, opts, report.log);
    if (!again.report.ok) { report.ok = false; report.failures.push({ step: report.steps, invariant: 'replay of the action log succeeds', detail: again.report.failures[0]?.detail ?? '' }); }
    else if (again.final !== final) { report.ok = false; report.failures.push({ step: report.steps, invariant: 'replay of the action log is byte-identical', detail: firstDiff(final, again.final) }); }
  }
  return report;
}

/** One run; `replayLog` replays a recorded action log instead of generating actions. */
function fuzzCore(plugin: ComponentTypePlugin, opts: FuzzOptions, replayLog?: FuzzAction[]): { report: FuzzReport; final: string } {
  const steps = replayLog?.length ?? opts.steps ?? 300;
  const rng = createRng(opts.seed ?? 1);
  const undoRate = opts.undoRate ?? 0.2, redoRate = opts.redoRate ?? 0.1;
  const registry = { register() { throw new Error('read-only'); }, get: (id: string) => (id === plugin.manifest.id ? plugin : undefined), list: () => [plugin] };
  const bus: BusContext = { registry, role: 'owner' };
  const init = initialState(plugin, opts);
  const id = init.id;
  let state = init.state;
  const undo: { a: Applied; before: string; after: string }[] = [], redo: typeof undo = [];
  const log: FuzzAction[] = [], failures: FuzzReport['failures'] = [];
  const covered = new Set<string>();
  let applied = 0, rejected = 0, undos = 0, redos = 0;
  const outPorts = new Map(plugin.manifest.ports.outputs.map(o => [o.name, o.contract]));
  const commands = plugin.commands as CommandDef<unknown>[];

  const check = (step: number, action: FuzzAction) => {
    const lc = state.components[id];
    const bad = validateParts(plugin, lc.parts);
    if (bad.length) failures.push({ step, invariant: 'parts validate', detail: bad.join('; '), action });
    const ctx = computeContext(plugin, lc);
    for (const [port, def] of Object.entries(plugin.outputs)) {
      try {
        const v = def.compute(ctx, lc.parts, init.inputs);
        if (v instanceof Promise) { failures.push({ step, invariant: 'outputs compute', detail: `${port}: async compute`, action }); continue; }
        if (opts.checkContracts !== false && v !== undefined) {   // E-R9: undefined = no output yet
          const ref = outPorts.get(port);
          const schema = ref ? contracts.resolve(ref)?.schema : undefined;
          if (schema) { const r = schema.safeParse(v); if (!r.success) failures.push({ step, invariant: 'output contract', detail: `${port} vs ${ref}: ${r.error.issues.slice(0, 2).map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`, action }); }
        }
      } catch (e) {
        if (opts.computeMustSucceed !== false) failures.push({ step, invariant: 'outputs compute', detail: `${port}: ${errText(e)}`, action });
      }
    }
  };

  for (let step = 1; step <= steps && failures.length < 10; step++) {
    const planned = replayLog?.[step - 1];
    const r = planned ? undefined : rng.next();
    const kind = planned?.kind ?? (r! < undoRate ? 'undo' : r! < undoRate + redoRate ? 'redo' : 'apply');
    const before = bytes(state);

    if (kind === 'undo' || kind === 'redo') {
      const from = kind === 'undo' ? undo : redo, to = kind === 'undo' ? redo : undo;
      const top = from.pop();
      const action: FuzzAction = { kind, outcome: top ? 'applied' : 'noop' };
      log.push(action);
      if (!top) continue;
      try {
        state = kind === 'undo' ? undoApplied(state, top.a) : redoApplied(state, top.a);
      } catch (e) { failures.push({ step, invariant: `${kind} applies`, detail: errText(e), action }); break; }
      const now = bytes(state), want = kind === 'undo' ? top.before : top.after;
      if (now !== want) failures.push({ step, invariant: `${kind} restores byte-identical YAML`, detail: firstDiff(want, now), action });
      to.push(top);
      if (kind === 'undo') undos++; else redos++;
      check(step, action);
      continue;
    }

    // apply
    let type: string, payload: unknown;
    if (planned && planned.kind === 'apply') { type = planned.type; payload = planned.payload; }
    else {
      const usable = commands.map(c => ({ c, xs: (() => { try { return candidates(c, state.components[id].parts, rng); } catch { return []; } })() })).filter(x => x.xs.length);
      if (!usable.length) { log.push({ kind: 'undo', outcome: 'noop' }); continue; }
      const pick = rng.pick(usable);
      type = pick.c.type; payload = rng.pick(pick.xs);
    }
    const envelope = { id: `cmd-${String(step).padStart(4, '0')}`, type, target: `${WS}/${id}` as const, payload: payload as Json, author: 'owner', at: at(step) };
    const cs = { id: envelope.id, label: type, author: 'owner', at: envelope.at, commands: [envelope] };
    let res: { state: ProjectState; applied: Applied };
    try {
      res = applyChangeset(state, cs, bus);
    } catch (e) {
      const action: FuzzAction = { kind: 'apply', type, payload, outcome: 'rejected', error: errText(e) };
      log.push(action); rejected++;
      if (bytes(state) !== before) failures.push({ step, invariant: 'rejected command leaves state untouched', detail: type, action });
      continue;
    }
    const action: FuzzAction = { kind: 'apply', type, payload, outcome: 'applied' };
    log.push(action);
    // determinism: the same envelope on the same state gives the same bytes
    let again: string | undefined;
    try { again = bytes(applyChangeset(state, cs, bus).state); } catch (e) { again = `throws: ${errText(e)}`; }
    state = res.state;
    const after = bytes(state);
    if (again !== after) failures.push({ step, invariant: 'apply is deterministic', detail: firstDiff(after, again), action });
    if (!res.applied.forward.length && after !== before) failures.push({ step, invariant: 'patches capture the change', detail: type, action });
    undo.push({ a: res.applied, before, after }); redo.length = 0;
    applied++; covered.add(type);
    check(step, action);
  }

  const report: FuzzReport = {
    type: plugin.manifest.id, ok: failures.length === 0, steps, applied, rejected, undos, redos,
    covered: [...covered].sort(), uncovered: commands.map(c => c.type).filter(t => !covered.has(t)).sort(), failures, log,
  };
  return { report, final: bytes(state) };
}

function firstDiff(a: string, b: string): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const line = a.slice(0, i).split('\n').length;
  return `first difference at line ${line}: expected «${a.slice(i, i + 60).split('\n')[0]}» got «${(b ?? '').slice(i, i + 60).split('\n')[0]}»`;
}

/** Human-readable summary for test output. */
export function formatFuzzReport(r: FuzzReport): string {
  const head = `${r.type}: ${r.ok ? 'OK' : 'FAILED'} – ${r.steps} steps, ${r.applied} applied, ${r.rejected} rejected, ${r.undos} undo, ${r.redos} redo; covered ${r.covered.length}/${r.covered.length + r.uncovered.length}`;
  return [head, ...r.failures.map(f => `  ✗ step ${f.step} [${f.invariant}] ${f.detail}${f.action?.kind === 'apply' ? ` – ${f.action.type} ${JSON.stringify(f.action.payload).slice(0, 200)}` : ''}`)].join('\n');
}
