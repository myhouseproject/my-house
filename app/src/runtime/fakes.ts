// Tiny fakes of the type registry and the engine (built by other agents) for store/bus/runtime tests.
// Not used by the app. The fake engine hashes with FNV-1a over JSON – good enough to detect change, not canonical.
import { z } from 'zod';
import type { ComponentId, ComponentStatus, Hash, Json, ProjectState } from '../core/model';
import type { Engine, EngineResult, PortKey } from '../core/engine';
import type { ComponentTypePlugin, TypeRegistry } from '../sdk/plugin';
import type { ImpactReport } from '../core/runtime';

const L = (s: string) => ({ en: s, pl: s });
const editor = async () => ({ default: () => null });

export function fakePlugins(): ComponentTypePlugin[] {
  const source: ComponentTypePlugin = {
    manifest: { id: 'test.source', version: '1.0.0', name: L('Source'), description: L('Values'), category: 'sources', icon: '', capabilities: [], maturity: 'ready',
      ports: { inputs: [], outputs: [{ name: 'values', contract: 'Values@1.0.0', cost: 'cheap', label: L('Values') }] } },
    definition: { parts: { 'values.yaml': { schema: z.object({ values: z.record(z.number()) }), version: 1 } }, create: () => ({ 'values.yaml': { values: {} } }) },
    outputs: { values: { dependsOn: { parts: ['values.yaml'] }, compute: (_c, parts) => (parts['values.yaml'] as { values: Record<string, number> }).values } },
    commands: [
      { type: 'source.setValue', schema: z.object({ key: z.string().min(1), value: z.number().nullable() }),
        apply: (_ctx, parts, p) => {
          const values = { ...((parts['values.yaml'] as { values: Record<string, number> })?.values ?? {}) };
          if (p.value === null) delete values[p.key]; else values[p.key] = p.value;
          return { parts: { ...parts, 'values.yaml': { values } } };
        },
        rights: { minRole: 'editor', aiAllowed: true, forbidsStatuses: ['derived'] }, describe: p => `set ${p.key}` },
      { type: 'source.addNote', schema: z.object({ text: z.string() }),
        apply: (_ctx, parts, p) => ({ parts: { ...parts, 'notes.yaml': { notes: [...(((parts['notes.yaml'] as { notes?: string[] })?.notes) ?? []), p.text] } } }),
        rights: { minRole: 'editor', aiAllowed: false }, describe: () => 'note' },
    ],
    ui: { editor },
  };
  const sink: ComponentTypePlugin = {
    manifest: { id: 'test.sink', version: '1.0.0', name: L('Sink'), description: L('Sum'), category: 'deliverables', icon: '', capabilities: ['compute'], maturity: 'ready',
      ports: {
        inputs: [{ name: 'values', contract: 'Values@^1', cardinality: '0..n', defaultPolicy: 'live', required: false, label: L('Values') },
          { name: 'one', contract: 'Values@^1', cardinality: '0..1', defaultPolicy: 'review', required: false, label: L('One') }],
        outputs: [{ name: 'sum', contract: 'Values@1.0.0', cost: 'cheap', label: L('Sum') }],
      } },
    definition: { parts: {}, create: () => ({}) },
    outputs: { sum: { dependsOn: { inputs: ['values'] }, compute: (_c, _p, inputs) => ({ total: (inputs.values ?? []).reduce((s, x) => s + Object.values(x.payload as Record<string, number>).reduce((a, b) => a + b, 0), 0) }) } },
    commands: [],
    ui: { editor },
  };
  return [source, sink];
}

export function fakeRegistry(plugins = fakePlugins()): TypeRegistry {
  const m = new Map<string, ComponentTypePlugin>();
  const r: TypeRegistry = { register: p => { m.set(p.manifest.id, p); }, get: id => m.get(id), list: () => [...m.values()] };
  plugins.forEach(p => r.register(p));
  return r;
}

export function fnv(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
const fakeHash = (v: unknown): Hash => 'sha256:' + fnv(JSON.stringify(v ?? null)).repeat(8);

/** Engine fake: outputs = plugin compute over live inputs; port hash = hash of output; component-level cycle check. */
export class FakeEngine implements Omit<Engine, 'inputHash' | 'stateFor'> {
  evaluations = 0;
  async evaluate(state: ProjectState, registry: TypeRegistry): Promise<EngineResult> {
    this.evaluations++;
    const outputs: EngineResult['outputs'] = {}, hashes: EngineResult['hashes'] = {}, statuses: Record<ComponentId, ComponentStatus> = {};
    const visit = (id: ComponentId, stack: Set<string>): Record<string, unknown> => {
      if (outputs[id]) return outputs[id];
      const c = state.components[id];
      const plugin = c && registry.get(c.component.type.id);
      if (!c || !plugin || stack.has(id) || c.component.lifecycle.deleted) return {};
      stack.add(id);
      const inputs: Record<string, { connectorId: string; payload: unknown }[]> = {};
      for (const k of c.component.connectors) {
        const src = String(k.source.component);
        (inputs[k.target.port] ??= []).push({ connectorId: k.id, payload: visit(src, stack)[k.source.port] });
      }
      const out: Record<string, unknown> = {};
      for (const [port, d] of Object.entries(plugin.outputs)) out[port] = d.compute({ typeVersion: plugin.manifest.version, componentId: id, workspace: state.workspace.id, settings: c.component.settings, log: () => undefined }, c.parts, inputs);
      outputs[id] = out;
      hashes[id] = { definitionHash: fakeHash([c.parts, c.component.settings, c.component.connectors]), outputs: Object.fromEntries(Object.entries(out).map(([p, v]) => [p, fakeHash(v)])) };
      stack.delete(id);
      return out;
    };
    for (const id of Object.keys(state.components)) visit(id, new Set());
    for (const [id, c] of Object.entries(state.components)) {
      const stale = c.component.connectors.some(k => k.policy === 'review' && k.accepted?.outputHash !== hashes[String(k.source.component)]?.outputs[k.source.port]);
      statuses[id] = { component: id, freshness: c.component.lifecycle.planned ? 'planned' : stale ? 'stale' : 'fresh', ports: [], problems: 0 };
    }
    return { statuses, outputs, hashes, problems: [] };
  }
  async quickStatus(state: ProjectState): Promise<Record<ComponentId, ComponentStatus>> {
    return Object.fromEntries(Object.keys(state.components).map(id => [id, { component: id, freshness: 'fresh', ports: [], problems: 0 }]));
  }
  wouldCycle(state: ProjectState, _r: TypeRegistry, source: PortKey, target: PortKey) {
    // path from target to source along existing edges (consumer → producer) means source depends on target
    const deps = (id: string) => (state.components[id]?.component.connectors ?? []).map(k => String(k.source.component));
    const seen = new Set<string>(), path: string[] = [];
    const dfs = (id: string): boolean => {
      if (id === target.component) { path.push(id); return true; }
      if (seen.has(id)) return false;
      seen.add(id);
      for (const d of deps(id)) if (dfs(d)) { path.push(id); return true; }
      return false;
    };
    return dfs(source.component) ? { ok: false, path: [target.component, ...path.reverse()] } : { ok: true };
  }
  async impact(before: ProjectState, after: ProjectState, registry: TypeRegistry): Promise<ImpactReport> {
    const a = await this.evaluate(before, registry), b = await this.evaluate(after, registry);
    const items = Object.keys(b.hashes).filter(id => JSON.stringify(a.hashes[id]?.outputs) !== JSON.stringify(b.hashes[id]?.outputs))
      .map(id => ({ component: id, change: 'recomputed' as const, summary: 'outputs changed' }));
    return { items, problemsAdded: [], problemsRemoved: [] };
  }
  async outputHash(state: ProjectState, registry: TypeRegistry, key: PortKey): Promise<Hash> {
    return (await this.evaluate(state, registry)).hashes[key.component]?.outputs[key.port] ?? fakeHash(null);
  }
  async hash(value: unknown): Promise<Hash> { return fakeHash(value as Json); }
}

/** Fake engine with the approved extras (inputHash, stateFor, inputHashes in results). */
export class FakeEngineEx extends FakeEngine {
  inputHashCalls = 0;
  async evaluate(state: ProjectState, registry: TypeRegistry): Promise<EngineResult & { inputHashes: Record<string, Record<string, Hash>> }> {
    const r = await super.evaluate(state, registry);
    const inputHashes: Record<string, Record<string, Hash>> = {};
    for (const [id, c] of Object.entries(state.components))
      inputHashes[id] = Object.fromEntries(c.component.connectors.map(k => [k.id, 'in:' + (r.hashes[String(k.source.component)]?.outputs[k.source.port] ?? 'none')]));
    for (const [id, c] of Object.entries(state.components)) {
      const stale = c.component.connectors.some(k => k.policy === 'review' && k.accepted?.outputHash !== inputHashes[id][k.id]);
      if (r.statuses[id].freshness !== 'planned') r.statuses[id] = { ...r.statuses[id], freshness: stale ? 'stale' : 'fresh' };
    }
    return { ...r, inputHashes };
  }
  async inputHash(state: ProjectState, registry: TypeRegistry, target: string, connectorId: string): Promise<Hash> {
    this.inputHashCalls++;
    return (await this.evaluate(state, registry)).inputHashes[target]?.[connectorId] ?? 'in:none';
  }
  stateFor(result: EngineResult, id: string, at: string) {
    const h = result.hashes[id];
    return h ? { definitionHash: h.definitionHash, outputs: Object.fromEntries(Object.entries(h.outputs).map(([p, hash]) => [p, { hash, computedWith: 'cw:' + h.definitionHash, at }])) } : undefined;
  }
}
