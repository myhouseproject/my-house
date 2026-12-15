// Engine implementation (FROZEN interface: core/engine.ts; design: system-design.md §3).
import type {
  Component, ComponentId, ComponentStatus, Connector, Freshness, Hash, Json, Parts, PortName, PortStatus, Problem, ProjectState,
} from '../core/model';
import type { CycleCheck, Engine, EngineResult, PortKey } from '../core/engine';
import type { ImpactItem, ImpactReport } from '../core/runtime';
import type { ComponentTypePlugin, InputPortDecl, OutputPortDecl, ResolvedInputs, TypeRegistry } from '../sdk/plugin';
import type { DataContract } from '../contracts/types';
import { parseContractRef, satisfies } from '../contracts/types';
import { contracts as defaultContracts, type ContractRegistry } from '../contracts/index';
import { getPath } from '../contracts/common';
import { adapt, bridge, defaultAdapters, type AdapterRegistry, type ContractAdapter } from './adapters';
import { applyFieldMapping, fieldMapMessage, isMappable } from './fieldmap';
import { canonicalJson, hashValue } from './canonical';
import { buildGraph, dependsOnInput, isActive, nodeId, resolveSource, wouldCycleIn, type GraphIndex } from './graph';
import { InThreadExecutor, abortError, isAbort, type ComputeExecutor } from './scheduler';
import { diffPayload } from './diff';
import { ruleOptions, ruleProblems } from './rules';

// ---------------------------------------------------------------- options & extended result

export interface EngineOptions {
  /** Contract registry used for output validation, filters and diffs (default: the v1 catalogue). */
  contracts?: ContractRegistry;
  /** Where compute runs (default: in-thread). */
  executor?: ComputeExecutor;
  /** Run every compute twice and compare hashes (default: on in dev/test builds). */
  purityCheck?: boolean;
  /** Reuse payloads by output hash across evaluations (default: true). */
  memo?: boolean;
  /** Max payloads kept in the memo / pinned-payload cache (default: 1000). */
  cacheSize?: number;
}

export interface EvaluateOptions { signal?: AbortSignal }

export interface EngineResultEx extends EngineResult {
  /** Per component/output: hash of (definitionHash + raw source hashes, pin hash for pinned) – Component.state.outputs[p].computedWith. */
  computedWith: Record<ComponentId, Record<PortName, Hash>>;
  /** Per component/connector: current input hash after filter (projected for element filters). Record THIS in connector.accepted / pin. */
  inputHashes: Record<ComponentId, Record<string, Hash>>;
  /** Port order used for this evaluation. */
  order: PortKey[];
  /** E38-F03-S04: per-port timings (ms, memo hit, compute logs) and the total evaluation time – the engine dev panel. */
  timings?: PortTiming[];
  totalMs?: number;
}

export interface PortTiming { component: ComponentId; port: PortName; ms: number; memo: boolean; freshness: Freshness; logs: string[]; error?: string }
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * E04-F03-S01: read-only outputs of OTHER workspaces (library/porcelanosa-calacatta). Provided by the runtime, which
 * loads the referenced workspaces' saved state; the engine never writes anything back to the source workspace.
 */
export interface ExternalProvider {
  output(ref: string, port: PortName): { payload: unknown; hash: Hash; contract: string; label?: string } | { error: string } | undefined;
  /** An older payload by output hash (pinned connectors behind the source). */
  pinned?(ref: string, port: PortName, hash: Hash): unknown;
}

export interface EngineEx extends Engine {
  /** E04-F03-S01: set the provider of cross-workspace source outputs (null = none). */
  setExternals?(provider: ExternalProvider | null): void;
  evaluate(state: ProjectState, registry: TypeRegistry, opts?: EvaluateOptions): Promise<EngineResultEx>;
  /** Hash a connector's current input (what refresh/pin should store as outputHash). */
  inputHash(state: ProjectState, registry: TypeRegistry, target: ComponentId, connectorId: string): Promise<Hash>;
  /** definitionHash of one component (excludes state, lifecycle.modified, connector accepted, pin.at, PartRef.hash). */
  definitionHash(component: Component, parts: Parts): Promise<Hash>;
  /** Component.state to persist at save, from an evaluation result. */
  stateFor(result: EngineResultEx, id: ComponentId, at: string): Component['state'] | undefined;
  /** The port graph of a state (reverse index + topological order). */
  graph(state: ProjectState, registry: TypeRegistry): GraphIndex;
}

// ---------------------------------------------------------------- helpers

const SEVERITY: Record<Freshness, number> = {
  error: 8, blocked: 7, incomplete: 6, stale: 5, 'pinned-behind': 4, to_verify: 3, computing: 2, fresh: 1, planned: 0,
};
/** Planned: the component's lifecycle says so, or its type is a placeholder (maturity 'planned') without any
 *  compute – its declared ports exist for lineage only (R0-IR-06). Planned components never compute or error. */
const isPlannedType = (plugin: ComponentTypePlugin | undefined): boolean =>
  !!plugin && plugin.manifest.maturity === 'planned' && Object.keys(plugin.outputs).length === 0;
const isPlanned = (c: Component, plugin: ComponentTypePlugin | undefined): boolean => !!c.lifecycle.planned || isPlannedType(plugin);

const worst = (xs: Freshness[], fallback: Freshness = 'fresh'): Freshness =>
  xs.reduce<Freshness>((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a), fallback);

const isDev = (): boolean => {
  const env = (import.meta as unknown as { env?: { DEV?: boolean; MODE?: string } }).env;
  return env?.DEV === true || env?.MODE === 'test';
};

const frag = (s: string) => (s.includes('#') ? s.slice(s.lastIndexOf('#') + 1) : s);

function withPath(value: unknown, path: string, replacement: unknown): unknown {
  const [head, ...rest] = path.split('.');
  const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { ...o, [head]: rest.length ? withPath(o[head], rest.join('.'), replacement) : replacement };
}

/** Definition hash: the envelope without engine cache and volatile stamps, plus sorted part hashes. */
export async function definitionHash(component: Component, parts: Parts): Promise<Hash> {
  const { state: _state, lifecycle, connectors, parts: refs, ...rest } = component;
  const { modified: _modified, ...life } = lifecycle;
  const envelope = {
    ...rest,
    lifecycle: life,
    parts: refs.map(({ hash: _h, ...r }) => r),
    connectors: connectors.map(({ accepted: _a, pin, ...c }) => {
      if (!pin) return c;
      const { at: _at, ...p } = pin;
      return { ...c, pin: p };
    }),
  };
  const paths = [...new Set([...refs.map(r => r.path), ...Object.keys(parts)])].sort();
  const partHashes = await Promise.all(paths.map(async p => [p, await hashValue(parts[p] ?? null)] as const));
  return hashValue({ envelope, parts: Object.fromEntries(partHashes) });
}

interface ConnCheck { broken?: string; inputDecl?: InputPortDecl; srcDecl?: OutputPortDecl; srcId?: ComponentId; srcContract?: DataContract; adapters?: ContractAdapter[]; fieldMap?: DataContract; external?: { payload: unknown; hash: Hash; ref: string } }

/** Structural connector check (no compute): source exists, port exists, contracts compatible. */
function checkConnector(state: ProjectState, registry: TypeRegistry, plugin: ComponentTypePlugin, c: Connector, contracts: ContractRegistry, adapters: AdapterRegistry = defaultAdapters, externals: ExternalProvider | null = null): ConnCheck {
  const inputDecl = plugin.manifest.ports.inputs.find(i => i.name === c.target.port);
  if (!inputDecl) return { broken: `connector ${c.id} targets unknown input port '${c.target.port}' of ${plugin.manifest.id}` };
  const src = resolveSource(state, registry, c);
  switch (src.kind) {
    case 'external': {
      const ext = externals?.output(src.ref, c.source.port);
      if (!ext) return { inputDecl, broken: `connector ${c.id}: cross-workspace source ${src.ref} is not loaded` };
      if ('error' in ext) return { inputDecl, broken: `connector ${c.id}: ${src.ref}: ${ext.error}` };
      const want = parseContractRef(inputDecl.contract), have = parseContractRef(ext.contract);
      let adaptersX: ContractAdapter[] | undefined;
      if (want.id !== have.id || !satisfies(have.range, want.range)) {
        const b = bridge(ext.contract, inputDecl.contract, adapters);
        if (!b.ok) return { inputDecl, broken: `connector ${c.id}: ${src.ref}.${c.source.port} produces ${ext.contract}, input '${c.target.port}' needs ${inputDecl.contract} – ${b.reason}` };
        adaptersX = b.adapters;
      }
      return { inputDecl, srcId: src.ref, srcContract: contracts.resolve(ext.contract), ...(adaptersX ? { adapters: adaptersX } : {}), external: { payload: ext.payload, hash: ext.hash, ref: src.ref } };
    }
    case 'missing': return { inputDecl, broken: `connector ${c.id}: source component '${src.id}' does not exist` };
    case 'deleted': return { inputDecl, broken: `connector ${c.id}: source component '${src.id}' is deleted` };
    case 'unknown-type': return { inputDecl, broken: `connector ${c.id}: source '${src.id}' has unknown type ${src.type}` };
    case 'no-port': return { inputDecl, broken: `connector ${c.id}: source '${src.id}' has no output port '${src.port}'` };
  }
  const srcDecl = src.plugin.manifest.ports.outputs.find(o => o.name === c.source.port)!;
  const want = parseContractRef(inputDecl.contract), have = parseContractRef(srcDecl.contract);
  if (want.id !== have.id || !satisfies(have.range, want.range)) {
    // E04-F01-S03: minor versions are bridged by adapters; a major mismatch is a hard error naming both versions
    const b = bridge(srcDecl.contract, inputDecl.contract, adapters);
    // E04-F02-S07: different but mappable contracts (Table → Quantities) go through the connector's field mapping
    if (!b.ok && want.id !== have.id) {
      const sc = contracts.resolve(srcDecl.contract), tc = contracts.resolve(inputDecl.contract);
      if (isMappable(sc, tc, !!c.mapping && Object.keys(c.mapping).length > 0)) return { inputDecl, srcDecl, srcId: src.id, srcContract: sc, fieldMap: tc };
    }
    if (!b.ok) return { inputDecl, srcDecl, srcId: src.id, broken: `connector ${c.id}: source ${src.id}.${c.source.port} produces ${srcDecl.contract}, input '${c.target.port}' needs ${inputDecl.contract} – ${b.reason}` };
    return { inputDecl, srcDecl, srcId: src.id, srcContract: contracts.resolve(srcDecl.contract), adapters: b.adapters };
  }
  return { inputDecl, srcDecl, srcId: src.id, srcContract: contracts.resolve(srcDecl.contract) };
}

function requiredMissing(plugin: ComponentTypePlugin, c: Component): InputPortDecl[] {
  return plugin.manifest.ports.inputs.filter(i =>
    (i.required || i.cardinality === '1' || i.cardinality === '1..n') && !c.connectors.some(k => k.target.port === i.name));
}

function overfilled(plugin: ComponentTypePlugin, c: Component): InputPortDecl[] {
  return plugin.manifest.ports.inputs.filter(i =>
    (i.cardinality === '1' || i.cardinality === '0..1') && c.connectors.filter(k => k.target.port === i.name).length > 1);
}

function computedWithHash(defHash: Hash, conns: { id: string; hash: Hash }[]): Promise<Hash> {
  return hashValue({ definition: defHash, inputs: [...conns].sort((a, b) => a.id.localeCompare(b.id)) });
}

class LruCache<V> {
  private m = new Map<string, V>();
  constructor(private max: number) {}
  get(k: string): V | undefined {
    const v = this.m.get(k);
    if (v !== undefined) { this.m.delete(k); this.m.set(k, v); }
    return v;
  }
  has(k: string) { return this.m.has(k); }
  set(k: string, v: V) {
    this.m.delete(k); this.m.set(k, v);
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value as string);
  }
}

// ---------------------------------------------------------------- the engine

interface PortRun {
  freshness: Freshness;
  hash?: Hash;
  computedWith?: Hash;
  payload?: unknown;
  error?: string;
}

interface ConnRun {
  verdict: Freshness;                              // fresh | stale | pinned-behind | blocked | incomplete
  required: boolean;
  payload?: unknown;
  status?: ReturnType<NonNullable<DataContract['statusOf']>>;
  usedHash?: Hash;                                 // effective hash of the payload fed to compute
  currentHash?: Hash;                              // effective hash of the current source payload
  withHash?: Hash;                                 // raw hash for computedWith (pin hash for pinned)
  reason?: string;
}

export function createEngine(options: EngineOptions = {}): EngineEx {
  const contracts = options.contracts ?? defaultContracts;
  const executor = options.executor ?? new InThreadExecutor();
  const memoOn = options.memo ?? true;
  const cache = new LruCache<{ payload: unknown }>(options.cacheSize ?? 1000);
  let current: AbortController | null = null;
  let externals: ExternalProvider | null = null;

  async function project(srcContract: DataContract | undefined, payload: unknown, raw: Hash, c: Connector, problems: Problem[], target: ComponentId, srcName?: string):
    Promise<{ payload: unknown; hash: Hash }> {
    const f = c.filter;
    if (!f) return { payload, hash: raw };
    if (f.kind === 'elements' && srcContract?.collection && srcContract.key) {
      const recs = getPath(payload, srcContract.collection);
      if (Array.isArray(recs)) {
        const want = new Set(f.urns.map(frag));
        const picked = recs.filter(r => want.has(frag(srcContract.key!(r))));
        if (picked.length === 0) {
          // #901: plain words – the element this item was set to (usually a room) was deleted in its source
          problems.push({ id: `${target}:filter-empty:${c.id}`, severity: 'warning', component: target,
            message: `The element this item uses (such as its room) is no longer in ${srcName ?? c.source.component}; it was probably deleted.`,
            hint: `Undo the delete in ${srcName ?? c.source.component}, or choose another one for this item.` });
        }
        return { payload: withPath(payload, srcContract.collection, picked), hash: await hashValue({ projected: srcContract.id, records: picked }) };
      }
    }
    if (f.kind === 'query') {
      problems.push({ id: `${target}:filter-query:${c.id}`, severity: 'info', component: target,
        message: `connector ${c.id}: query filters are not evaluated in R0 – the full payload is passed` });
    }
    return { payload, hash: await hashValue({ source: raw, filter: f as unknown as Json }) };
  }

  async function run(state: ProjectState, registry: TypeRegistry, signal: AbortSignal | undefined, purity: boolean): Promise<EngineResultEx> {
    const check = () => { if (signal?.aborted) throw abortError(); };
    const graph = buildGraph(state, registry);
    const problems: Problem[] = [];
    const ports = new Map<string, PortRun>();      // nodeId → result
    const conns = new Map<string, ConnRun>();      // `${comp}\u0000${connId}` → result
    const defHashes = new Map<ComponentId, Hash>();
    const partHashes = new Map<ComponentId, Map<string, Hash>>();
    const settingsHashes = new Map<ComponentId, Hash>();
    const checks = new Map<ComponentId, Map<string, ConnCheck>>();
    const ids = Object.keys(state.components).sort();

    // ---- pre-pass: hashes and structural checks
    for (const id of ids) {
      const { component: c, parts } = state.components[id];
      if (!isActive(c)) continue;
      defHashes.set(id, await definitionHash(c, parts));
      const ph = new Map<string, Hash>();
      for (const p of [...new Set([...c.parts.map(r => r.path), ...Object.keys(parts)])].sort()) ph.set(p, await hashValue(parts[p] ?? null));
      partHashes.set(id, ph);
      settingsHashes.set(id, await hashValue(c.settings));
      const plugin = registry.get(c.type.id);
      if (!plugin) {
        problems.push({ id: `${id}:unknown-type`, severity: 'error', component: id, message: `unknown component type ${c.type.id}` });
        continue;
      }
      const m = new Map<string, ConnCheck>();
      for (const k of c.connectors) {
        const r = checkConnector(state, registry, plugin, k, contracts, defaultAdapters, externals);
        if (r.broken) problems.push({ id: `${id}:broken:${k.id}`, severity: 'error', component: id, message: r.broken });
        m.set(k.id, r);
      }
      checks.set(id, m);
      if (!isPlanned(c, plugin)) {
        for (const i of requiredMissing(plugin, c))
          problems.push({ id: `${id}:missing-input:${i.name}`, severity: 'info', component: id, message: `required input '${i.name}' (${i.contract}) is not connected` });
        for (const i of overfilled(plugin, c))
          problems.push({ id: `${id}:cardinality:${i.name}`, severity: 'error', component: id, message: `input '${i.name}' accepts one connector (cardinality ${i.cardinality})` });
        if (plugin.definition.validate) {
          try { problems.push(...plugin.definition.validate(parts)); }
          catch (e) { problems.push({ id: `${id}:validate`, severity: 'error', component: id, message: `definition validation threw: ${(e as Error).message}` }); }
        }
      }
    }

    // ---- connector resolution (needs the source port evaluated first)
    async function resolveConn(id: ComponentId, c: Connector): Promise<ConnRun> {
      const key = `${id}\u0000${c.id}`;
      const known = conns.get(key);
      if (known) return known;
      const ck = checks.get(id)?.get(c.id);
      const required = !!(ck?.inputDecl && (ck.inputDecl.required || ck.inputDecl.cardinality === '1' || ck.inputDecl.cardinality === '1..n'));
      let r: ConnRun;
      if (!ck || ck.broken) r = { verdict: 'blocked', required, reason: ck?.broken ?? 'unknown connector' };
      else {
        if (ck.external) cache.set(ck.external.hash, { payload: ck.external.payload });
        const src = ck.external ? { payload: ck.external.payload, hash: ck.external.hash, freshness: 'fresh' as Freshness } : ports.get(nodeId({ component: ck.srcId!, port: c.source.port }));
        const srcComp = ck.external ? undefined : state.components[ck.srcId!].component;
        if (!src || src.payload === undefined || !src.hash) {
          const f = src?.freshness;
          r = f === 'error' || f === 'blocked'
            ? { verdict: 'blocked', required, reason: `upstream ${ck.srcId}.${c.source.port} is ${f}` }
            : { verdict: 'incomplete', required, reason: (srcComp && isPlanned(srcComp, registry.get(srcComp.type.id))) || f === 'planned' ? `upstream ${ck.srcId} is planned` : `upstream ${ck.srcId}.${c.source.port} has no output` };
        } else {
          const cur0 = await project(ck.srcContract, ck.adapters?.length ? adapt(src.payload, ck.adapters) : src.payload, src.hash, c, problems, id, state.components[c.source.component]?.component.name);
          const mapped = ck.fieldMap ? applyFieldMapping(ck.srcContract, ck.fieldMap, cur0.payload, c.mapping, { sourceName: `${ck.srcId}.${c.source.port}` }) : undefined;
          if (mapped && !mapped.ok) {
            const reason = fieldMapMessage(mapped, c.target.port);
            problems.push({ id: `${id}:mapping:${c.id}`, severity: 'error', component: id, message: reason });
            const blockedRun: ConnRun = { verdict: 'blocked', required, reason };
            conns.set(key, blockedRun);
            return blockedRun;
          }
          const cur = mapped ? { payload: mapped.payload, hash: await hashValue({ mapped: cur0.hash, mapping: (c.mapping ?? {}) as Json }) } : cur0;
          let used = cur, withHash = src.hash, verdict: Freshness = 'fresh';
          if (c.policy === 'review') {
            const a = c.accepted?.outputHash;
            // a review connection that has never accepted anything has nothing to review: it uses the current output
            // (a new component wired to a source must not start out as "Wymaga aktualizacji")
            if (a && a !== src.hash && a !== cur.hash) verdict = 'stale';
          } else if (c.policy === 'pinned') {
            const p = c.pin?.outputHash;
            if (!p) verdict = 'stale';
            else {
              withHash = p;
              let pinned = p !== src.hash ? cache.get(p) : undefined;
              if (!pinned && p !== src.hash && ck.external && externals?.pinned) {
                const old = externals.pinned(ck.external.ref, c.source.port, p);
                if (old !== undefined) { pinned = { payload: old }; cache.set(p, pinned); }
              }
              if (pinned) used = await project(ck.srcContract, ck.adapters?.length ? adapt(pinned.payload, ck.adapters) : pinned.payload, p, c, [], id);
              if (pinned && ck.fieldMap) {
                const mm = applyFieldMapping(ck.srcContract, ck.fieldMap, used.payload, c.mapping);
                if (mm.ok) used = { payload: mm.payload, hash: await hashValue({ mapped: used.hash, mapping: (c.mapping ?? {}) as Json }) };
              }
              // the source has moved past the pin. With the pinned payload at hand, a projection (element filter) may still
              // show no difference; without it we cannot tell, so the connector is pinned-behind (never silently fresh).
              if (p !== src.hash && p !== cur.hash && (!pinned || used.hash !== cur.hash)) verdict = 'pinned-behind';
              if (verdict === 'pinned-behind' && !pinned) {
                problems.push({ id: `${id}:pin-unavailable:${c.id}`, severity: 'info', component: id,
                  message: `connector ${c.id}: pinned payload not in cache – computed with the current source output` });
              }
            }
          }
          r = { verdict, required, payload: used.payload, usedHash: used.hash, currentHash: cur.hash, withHash,
            status: ck.srcContract?.statusOf?.(used.payload as never) };
        }
      }
      conns.set(key, r);
      return r;
    }

    // ---- outputs in topological order
    const order: PortKey[] = [];
    const timings: PortTiming[] = [];
    const t0All = now();
    let tPort = 0, memoHit = false, portLogs: string[] = [];
    const recordTiming = (key: PortKey) => {
      const r = ports.get(nodeId(key));
      timings.push({ component: key.component, port: key.port, ms: Math.round((now() - tPort) * 1000) / 1000, memo: memoHit, freshness: r?.freshness ?? 'error', logs: portLogs, ...(r?.error ? { error: r.error } : {}) });
    };
    let prevKey: PortKey | null = null;
    for (const nid of [...graph.topo, ...[...graph.cyclic].sort()]) {
      if (prevKey) recordTiming(prevKey);
      tPort = now(); memoHit = false; portLogs = [];
      prevKey = graph.nodes.get(nid)!.key;
      check();
      const node = graph.nodes.get(nid)!;
      const { component: id, port } = node.key;
      order.push(node.key);
      const { component: c, parts } = state.components[id];
      const plugin = registry.get(c.type.id)!;
      const decl = plugin.manifest.ports.outputs.find(o => o.name === port)!;
      const def = plugin.outputs[port];
      if (isPlanned(c, plugin)) { ports.set(nid, { freshness: 'planned' }); continue; }
      if (graph.cyclic.has(nid)) {
        problems.push({ id: `${id}:cycle:${port}`, severity: 'error', component: id, message: `output '${port}' is part of (or behind) a dependency cycle` });
        ports.set(nid, { freshness: 'error', error: 'dependency cycle' });
        continue;
      }
      if (!def && plugin.manifest.maturity === 'planned') { ports.set(nid, { freshness: 'planned' }); continue; }   // port not implemented yet
      if (!def) {
        problems.push({ id: `${id}:no-compute:${port}`, severity: 'error', component: id, message: `${plugin.manifest.id}: output '${port}' has no compute` });
        ports.set(nid, { freshness: 'error', error: 'no compute' });
        continue;
      }
      const relevant = c.connectors.filter(k => dependsOnInput(def, k.target.port));
      const missing = requiredMissing(plugin, c).filter(i => dependsOnInput(def, i.name));
      const runs = await Promise.all(relevant.map(async k => [k, await resolveConn(id, k)] as const));
      const over = overfilled(plugin, c).some(i => dependsOnInput(def, i.name));
      const blocked = runs.find(([, r]) => r.verdict === 'blocked');
      if (blocked || over) { ports.set(nid, { freshness: 'blocked', error: blocked?.[1].reason ?? 'too many connectors' }); continue; }
      const incomplete = runs.find(([, r]) => r.verdict === 'incomplete' && r.required);
      if (missing.length || incomplete) {
        ports.set(nid, { freshness: 'incomplete', error: incomplete?.[1].reason ?? `required input '${missing[0].name}' is not connected` });
        continue;
      }
      const usable = runs.filter(([, r]) => r.payload !== undefined);

      // output hash: type version, port, relevant parts/settings, input hashes
      const ph = partHashes.get(id)!;
      const partKeys = def.dependsOn.parts ?? [...ph.keys()];
      const hash = await hashValue({
        type: c.type.id, typeVersion: plugin.manifest.version, port,
        parts: Object.fromEntries(partKeys.map(p => [p, ph.get(p) ?? null])),
        settings: def.dependsOn.settings === false ? null : settingsHashes.get(id)!,
        inputs: usable.map(([k, r]) => ({ connector: k.id, port: k.target.port, hash: r.usedHash! })).sort((a, b) => a.connector.localeCompare(b.connector)),
      });
      const computedWith = await computedWithHash(defHashes.get(id)!, runs.filter(([, r]) => r.withHash).map(([k, r]) => ({ id: k.id, hash: r.withHash! })));

      let payload: unknown;
      const memo = memoOn ? cache.get(hash) : undefined;
      if (memo) { payload = memo.payload; memoHit = true; }
      else {
        const inputs: ResolvedInputs = {};
        for (const i of plugin.manifest.ports.inputs) if (dependsOnInput(def, i.name)) inputs[i.name] = [];
        for (const [k, r] of usable) (inputs[k.target.port] ??= []).push({ connectorId: k.id, payload: r.payload, ...(r.status && r.status !== 'to_verify' ? { status: r.status } : {}) });
        const task = { typeId: c.type.id, port, parts, inputs, ctx: { typeVersion: plugin.manifest.version, componentId: id, workspace: state.workspace.id, settings: c.settings } };
        try {
          const res = await executor.run(task, plugin, signal);
          payload = res.value; portLogs = res.logs ?? [];
        } catch (e) {
          if (isAbort(e)) throw e;
          const msg = e instanceof Error ? e.message : String(e);
          problems.push({ id: `${id}:compute:${port}`, severity: 'error', component: id, message: `${plugin.manifest.id} › ${port}: compute failed: ${msg}` });
          ports.set(nid, { freshness: 'error', error: msg, hash, computedWith });
          continue;
        }
        check();
        // E-R9: `undefined` = "no output yet" (e.g. no rendered still): no hash, no problem, downstream sees a missing source
        if (payload === undefined) { ports.set(nid, { freshness: 'incomplete' }); continue; }
        // contract validation of the output
        const contract = contracts.resolve(decl.contract);
        if (!contract) {
          problems.push({ id: `${id}:unknown-contract:${port}`, severity: 'warning', component: id, message: `${plugin.manifest.id} › ${port}: contract ${decl.contract} is not registered; output not validated` });
        } else {
          const v = contract.schema.safeParse(payload);
          if (!v.success) {
            const issues = v.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
            const msg = `${plugin.manifest.id} › ${port}: output violates ${contract.id}@${contract.version}: ${issues}`;
            problems.push({ id: `${id}:contract:${port}`, severity: 'error', component: id, message: msg });
            ports.set(nid, { freshness: 'error', error: msg, hash, computedWith });
            continue;
          }
        }
        // purity guard: a second run must hash identically
        if (purity) {
          try {
            const again = (await executor.run(task, plugin, signal)).value;
            if (canonicalJson(again) !== canonicalJson(payload)) {
              problems.push({ id: `${id}:impure:${port}`, severity: 'error', component: id,
                message: `${plugin.manifest.id} › ${port}: compute is not deterministic (two runs gave different outputs) – no Date, Math.random or network in compute` });
            }
          } catch (e) {
            if (isAbort(e)) throw e;
            problems.push({ id: `${id}:impure:${port}`, severity: 'error', component: id, message: `${plugin.manifest.id} › ${port}: second compute run threw: ${(e as Error).message}` });
          }
        }
        try { canonicalJson(payload); } catch (e) {
          const msg = `${plugin.manifest.id} › ${port}: output is not JSON-serialisable: ${(e as Error).message}`;
          problems.push({ id: `${id}:json:${port}`, severity: 'error', component: id, message: msg });
          ports.set(nid, { freshness: 'error', error: msg, hash, computedWith });
          continue;
        }
        cache.set(hash, { payload });
      }
      const contract = contracts.resolve(decl.contract);
      const st = contract?.statusOf?.(payload as never);
      const freshness = worst([
        ...runs.map(([, r]) => (r.verdict === 'incomplete' ? 'fresh' : r.verdict)),
        st === 'to_verify' ? 'to_verify' : 'fresh',
      ]);
      ports.set(nid, { freshness, hash, computedWith, payload });
    }

    if (prevKey) recordTiming(prevKey);
    const totalMs = Math.round((now() - t0All) * 1000) / 1000;

    // ---- connectors of components without dependent outputs, checks, statuses
    const statuses: Record<ComponentId, ComponentStatus> = {};
    const outputs: EngineResultEx['outputs'] = {};
    const hashes: EngineResultEx['hashes'] = {};
    const computedWith: EngineResultEx['computedWith'] = {};
    const inputHashes: EngineResultEx['inputHashes'] = {};
    for (const id of ids) {
      const { component: c, parts } = state.components[id];
      if (!isActive(c)) continue;
      const plugin = registry.get(c.type.id);
      const portIds = graph.byComponent.get(id) ?? [];
      const ps: PortStatus[] = portIds.map(n => {
        const r = ports.get(n)!;
        return { port: graph.nodes.get(n)!.key.port, freshness: r.freshness, ...(r.hash ? { hash: r.hash } : {}), ...(r.error ? { error: r.error } : {}) };
      });
      let freshness: Freshness;
      if (isPlanned(c, plugin)) freshness = 'planned';
      else if (!plugin) freshness = 'error';
      else {
        const cr = await Promise.all(c.connectors.map(k => resolveConn(id, k)));
        const ih: Record<string, Hash> = {};
        c.connectors.forEach((k, i) => { if (cr[i].currentHash) ih[k.id] = cr[i].currentHash!; });
        inputHashes[id] = ih;
        const connVerdicts = cr.map(r => (r.verdict === 'incomplete' && !r.required ? 'fresh' : r.verdict));
        const structural: Freshness[] = [
          requiredMissing(plugin, c).length ? 'incomplete' : 'fresh',
          overfilled(plugin, c).length ? 'blocked' : 'fresh',
        ];
        freshness = worst([...ps.map(p => p.freshness), ...connVerdicts, ...structural]);
        const outs: Record<PortName, unknown> = {};
        const oh: Record<PortName, Hash> = {}, cw: Record<PortName, Hash> = {};
        for (const n of portIds) {
          const r = ports.get(n)!, p = graph.nodes.get(n)!.key.port;
          if (r.payload !== undefined) { outs[p] = r.payload; oh[p] = r.hash!; }
          if (r.computedWith && r.payload !== undefined) cw[p] = r.computedWith;
        }
        outputs[id] = outs;
        computedWith[id] = cw;
        hashes[id] = { definitionHash: defHashes.get(id)!, outputs: oh };
        for (const chk of plugin.checks ?? []) {
          try {
            problems.push(...chk.run({ typeVersion: plugin.manifest.version, componentId: id, workspace: state.workspace.id, settings: c.settings, log: () => {} }, parts, outs));
          } catch (e) {
            problems.push({ id: `${id}:check:${chk.id}`, severity: 'error', component: id, message: `check ${chk.id} threw: ${(e as Error).message}` });
          }
        }
        // E40: building rules on published level geometry (engine/rules.ts)
        try { problems.push(...ruleProblems(plugin, id, state.workspace.id, outs, ruleOptions(state.workspace.settings as Record<string, unknown> | undefined))); }
        catch (e) { problems.push({ id: `${id}:check:rules`, severity: 'error', component: id, message: `rules threw: ${(e as Error).message}` }); }
      }
      if (!hashes[id]) hashes[id] = { definitionHash: defHashes.get(id)!, outputs: {} };
      statuses[id] = { component: id, freshness, ports: ps, problems: 0 };
    }
    for (const p of problems) if (statuses[p.component]) statuses[p.component].problems++;
    return { statuses, outputs, hashes, problems, computedWith, inputHashes, order, timings, totalMs };
  }

  const engine: EngineEx = {
    setExternals(p) { externals = p; },
    async evaluate(state, registry, opts = {}) {
      current?.abort();
      const ctl = new AbortController();
      current = ctl;
      const onOuter = () => ctl.abort();
      opts.signal?.addEventListener('abort', onOuter, { once: true });
      if (opts.signal?.aborted) ctl.abort();
      try {
        return await run(state, registry, ctl.signal, options.purityCheck ?? isDev());
      } finally {
        opts.signal?.removeEventListener('abort', onOuter);
        if (current === ctl) current = null;
      }
    },

    async quickStatus(state, registry) {
      const out: Record<ComponentId, ComponentStatus> = {};
      const graph = buildGraph(state, registry);
      const storedHash = (id: ComponentId | undefined, port: PortName) =>
        (id ? state.components[id]?.component.state?.outputs[port]?.hash : undefined) ?? 'missing';
      for (const id of Object.keys(state.components).sort()) {
        const { component: c, parts } = state.components[id];
        if (!isActive(c)) continue;
        const plugin = registry.get(c.type.id);
        if (isPlanned(c, plugin)) {
          out[id] = { component: id, freshness: 'planned', ports: plugin?.manifest.ports.outputs.map(o => ({ port: o.name, freshness: 'planned' as const })) ?? [], problems: 0 };
          continue;
        }
        if (!plugin) { out[id] = { component: id, freshness: 'error', ports: [], problems: 1 }; continue; }
        let problems = 0;
        const verdicts: Freshness[] = [];
        const cks = new Map(c.connectors.map(k => [k.id, checkConnector(state, registry, plugin, k, contracts, defaultAdapters, externals)] as const));
        for (const [, ck] of cks) if (ck.broken) { verdicts.push('blocked'); problems++; }
        if (requiredMissing(plugin, c).length) verdicts.push('incomplete');
        if (overfilled(plugin, c).length) { verdicts.push('blocked'); problems++; }
        for (const k of c.connectors) {
          const ck = cks.get(k.id)!;
          if (ck.broken) continue;
          const src = ck.external ? ck.external.hash : storedHash(ck.srcId, k.source.port);
          if (k.policy === 'review' && k.accepted && k.accepted.outputHash !== src) verdicts.push('stale');
          if (k.policy === 'pinned' && k.pin?.outputHash !== src) verdicts.push(k.pin ? 'pinned-behind' : 'stale');
        }
        const st = c.state;
        const defHash = await definitionHash(c, parts);
        const ps: PortStatus[] = [];
        for (const n of graph.byComponent.get(id) ?? []) {
          const port = graph.nodes.get(n)!.key.port;
          const stored = st?.outputs[port];
          let f: Freshness = 'fresh';
          if (!st || !stored || st.definitionHash !== defHash) f = 'stale';
          else {
            const def = plugin.outputs[port];
            const rel = c.connectors.filter(k => dependsOnInput(def, k.target.port) && !cks.get(k.id)!.broken);
            const cw = await computedWithHash(defHash, rel.map(k => ({
              id: k.id, hash: k.policy === 'pinned' && k.pin ? k.pin.outputHash : cks.get(k.id)!.external?.hash ?? storedHash(cks.get(k.id)!.srcId, k.source.port),
            })));
            if (cw !== stored.computedWith) f = 'stale';
          }
          ps.push({ port, freshness: f, ...(stored ? { hash: stored.hash } : {}) });
        }
        out[id] = { component: id, freshness: worst([...verdicts, ...ps.map(p => p.freshness)]), ports: ps, problems };
      }
      return out;
    },

    wouldCycle(state, registry, source, target): CycleCheck {
      return wouldCycleIn(buildGraph(state, registry), state, registry, source, target);
    },

    async impact(before, after, registry): Promise<ImpactReport> {
      const purity = false;
      // Sequential on purpose: `after` resolves pinned connectors from the payload cache, and the pinned payloads are
      // the outputs `before` computes. Running both at once raced on that shared cache (flaky pinned-behind vs recomputed).
      const a = await run(before, registry, undefined, purity);
      const b = await run(after, registry, undefined, purity);
      const items: ImpactItem[] = [];
      for (const id of Object.keys(b.statuses).sort()) {
        const sb = b.statuses[id], sa = a.statuses[id];
        const lc = after.components[id];
        const plugin = registry.get(lc.component.type.id);
        const policyFor = (port?: PortName): ImpactItem['policy'] => {
          const def = port ? plugin?.outputs[port] : undefined;
          const changed = lc.component.connectors.filter(k => (!port || dependsOnInput(def, k.target.port))
            && a.inputHashes[id]?.[k.id] !== b.inputHashes[id]?.[k.id]);
          return changed[0]?.policy;
        };
        const classify = (f: Freshness): ImpactItem['change'] | undefined =>
          f === 'error' || f === 'blocked' || f === 'incomplete' ? 'blocked'
            : f === 'pinned-behind' ? 'pinned-behind' : f === 'stale' ? 'needs-update' : undefined;
        if (sb.ports.length === 0) {
          if (sa?.freshness === sb.freshness) continue;
          const change = classify(sb.freshness);
          if (change) items.push({ component: id, change, summary: sb.freshness, policy: policyFor() });
          continue;
        }
        for (const p of sb.ports) {
          const pa = sa?.ports.find(x => x.port === p.port);
          if (pa && pa.hash === p.hash && pa.freshness === p.freshness) continue;
          const decl = plugin?.manifest.ports.outputs.find(o => o.name === p.port);
          const contract = decl ? contracts.resolve(decl.contract) : undefined;
          const d = diffPayload(contract, a.outputs[id]?.[p.port], b.outputs[id]?.[p.port]);
          const change = classify(p.freshness) ?? 'recomputed';
          if (change === 'recomputed' && d.total === 0 && pa?.freshness === p.freshness) continue;
          const summary = change === 'blocked' ? `${p.freshness}${p.error ? `: ${p.error}` : ''}`
            : d.total === 0 ? (change === 'needs-update' ? 'source changed; output unchanged' : 'status changed') : d.summary;
          items.push({
            component: id, port: p.port, change, summary,
            policy: change === 'pinned-behind' ? 'pinned' : change === 'needs-update' ? (policyFor(p.port) ?? 'review') : policyFor(p.port),
            ...(d.total ? { recordsChanged: d.total } : {}),
          });
        }
      }
      const sig = (p: Problem) => `${p.id}\u0000${p.message}`;
      const sa = new Set(a.problems.map(sig)), sb = new Set(b.problems.map(sig));
      return {
        items,
        problemsAdded: b.problems.filter(p => !sa.has(sig(p))),
        problemsRemoved: a.problems.filter(p => !sb.has(sig(p))),
      };
    },

    async outputHash(state, registry, key) {
      const r = await run(state, registry, undefined, false);
      const h = r.hashes[key.component]?.outputs[key.port];
      if (!h) throw new Error(`no output hash for ${key.component}.${key.port} (${r.statuses[key.component]?.freshness ?? 'unknown component'})`);
      return h;
    },

    async inputHash(state, registry, target, connectorId) {
      const r = await run(state, registry, undefined, false);
      const h = r.inputHashes[target]?.[connectorId];
      if (!h) throw new Error(`connector ${target}/${connectorId} has no resolvable input`);
      return h;
    },

    hash: value => hashValue(value),
    definitionHash,

    stateFor(result, id, at) {
      const h = result.hashes[id];
      if (!h) return undefined;
      const outs: NonNullable<Component['state']>['outputs'] = {};
      for (const [p, hash] of Object.entries(h.outputs)) {
        const cw = result.computedWith[id]?.[p];
        if (cw) outs[p] = { hash, computedWith: cw, at };
      }
      return { definitionHash: h.definitionHash, outputs: outs };
    },

    graph: (state, registry) => buildGraph(state, registry),
  };
  return engine;
}
