// Port-level dependency graph (system-design.md §3.2).
// Nodes: (component, output port). Edge: connector source output → every output of the target whose
// dependsOn.inputs includes the connector's target port (undeclared = all inputs).
// The per-component "definition node" of the design is implicit: every output depends on its own definition
// parts/settings through dependsOn, which the hashing step folds in.
import type { Component, ComponentId, Connector, PortName, ProjectState } from '../core/model';
import { splitRef } from '../core/model';
import type { CycleCheck, PortKey } from '../core/engine';
import type { ComponentTypePlugin, OutputDef, TypeRegistry } from '../sdk/plugin';

export type NodeId = string;
export const nodeId = (k: PortKey): NodeId => `${k.component}.${k.port}`;

export interface PortNode {
  id: NodeId;
  key: PortKey;
  /** Upstream nodes (sources of connectors this output depends on). */
  deps: NodeId[];
  /** Connectors of the owning component this output depends on. */
  connectors: string[];
}

export interface GraphIndex {
  nodes: Map<NodeId, PortNode>;
  /** Downstream adjacency: node → nodes that depend on it. */
  reverse: Map<NodeId, NodeId[]>;
  /** Topological order of all acyclic nodes (deterministic). */
  topo: NodeId[];
  /** Nodes that sit on or behind a cycle (never computed). */
  cyclic: Set<NodeId>;
  /** Output nodes per component, in manifest order. */
  byComponent: Map<ComponentId, NodeId[]>;
}

export type SourceResolution =
  | { kind: 'ok'; component: LoadedLike; plugin: ComponentTypePlugin; id: ComponentId }
  | { kind: 'external'; ref: string }
  | { kind: 'missing'; id: ComponentId }
  | { kind: 'deleted'; id: ComponentId }
  | { kind: 'unknown-type'; id: ComponentId; type: string }
  | { kind: 'no-port'; id: ComponentId; port: PortName };

type LoadedLike = ProjectState['components'][string];

export const isActive = (c: Component | undefined): c is Component => !!c && !c.lifecycle.deleted;

/** Inputs an output depends on (undefined = all). */
export const dependsOnInput = (def: OutputDef | undefined, port: PortName): boolean =>
  !def?.dependsOn.inputs || def.dependsOn.inputs.includes(port);

export function resolveSource(state: ProjectState, registry: TypeRegistry, c: Connector): SourceResolution {
  const { workspace, id } = splitRef(c.source.component, state.workspace.id);
  if (workspace !== state.workspace.id) return { kind: 'external', ref: `${workspace}/${id}` };
  const lc = state.components[id];
  if (!lc) return { kind: 'missing', id };
  if (lc.component.lifecycle.deleted) return { kind: 'deleted', id };
  const plugin = registry.get(lc.component.type.id);
  if (!plugin) return { kind: 'unknown-type', id, type: lc.component.type.id };
  if (!plugin.manifest.ports.outputs.some(o => o.name === c.source.port)) return { kind: 'no-port', id, port: c.source.port };
  return { kind: 'ok', component: lc, plugin, id };
}

export function buildGraph(state: ProjectState, registry: TypeRegistry): GraphIndex {
  const nodes = new Map<NodeId, PortNode>();
  const byComponent = new Map<ComponentId, NodeId[]>();
  const ids = Object.keys(state.components).sort();

  for (const id of ids) {
    const c = state.components[id].component;
    if (!isActive(c)) continue;
    const plugin = registry.get(c.type.id);
    if (!plugin) continue;
    const list: NodeId[] = [];
    for (const o of plugin.manifest.ports.outputs) {
      const key = { component: id, port: o.name };
      const nid = nodeId(key);
      nodes.set(nid, { id: nid, key, deps: [], connectors: [] });
      list.push(nid);
    }
    byComponent.set(id, list);
  }

  for (const id of ids) {
    const c = state.components[id].component;
    const plugin = isActive(c) ? registry.get(c.type.id) : undefined;
    if (!plugin) continue;
    for (const conn of c.connectors) {
      const src = resolveSource(state, registry, conn);
      const srcNode = src.kind === 'ok' ? nodeId({ component: src.id, port: conn.source.port }) : undefined;
      for (const o of plugin.manifest.ports.outputs) {
        if (!dependsOnInput(plugin.outputs[o.name], conn.target.port)) continue;
        const n = nodes.get(nodeId({ component: id, port: o.name }))!;
        n.connectors.push(conn.id);
        if (srcNode && nodes.has(srcNode) && !n.deps.includes(srcNode)) n.deps.push(srcNode);
      }
    }
  }

  const reverse = new Map<NodeId, NodeId[]>();
  for (const n of nodes.values()) for (const d of n.deps) {
    const r = reverse.get(d) ?? [];
    r.push(n.id);
    reverse.set(d, r);
  }
  for (const r of reverse.values()) r.sort();

  // Kahn's algorithm with a sorted ready-queue → deterministic order.
  const indeg = new Map<NodeId, number>();
  for (const n of nodes.values()) indeg.set(n.id, n.deps.length);
  const ready = [...nodes.keys()].filter(k => indeg.get(k) === 0).sort();
  const topo: NodeId[] = [];
  while (ready.length) {
    const k = ready.shift()!;
    topo.push(k);
    for (const m of reverse.get(k) ?? []) {
      const d = indeg.get(m)! - 1;
      indeg.set(m, d);
      if (d === 0) { ready.push(m); ready.sort(); }
    }
  }
  const done = new Set(topo);
  const cyclic = new Set([...nodes.keys()].filter(k => !done.has(k)));
  return { nodes, reverse, topo, cyclic, byComponent };
}

/** Would an edge source → target (an input port of the target) close a cycle? Returns the closing path. */
export function wouldCycleIn(graph: GraphIndex, state: ProjectState, registry: TypeRegistry, source: PortKey, target: PortKey): CycleCheck {
  const tc = state.components[target.component]?.component;
  const plugin = isActive(tc) ? registry.get(tc.type.id) : undefined;
  if (!plugin) return { ok: true };
  const src = nodeId(source);
  const starts = plugin.manifest.ports.outputs
    .filter(o => dependsOnInput(plugin.outputs[o.name], target.port))
    .map(o => nodeId({ component: target.component, port: o.name }));
  for (const s of starts) {
    if (s === src) return { ok: false, path: [src, s] };
    // DFS downstream from the target output looking for the source node.
    const prev = new Map<NodeId, NodeId>();
    const stack = [s];
    const seen = new Set([s]);
    while (stack.length) {
      const k = stack.pop()!;
      if (k === src) {
        const path: NodeId[] = [];
        for (let x: NodeId | undefined = k; x !== undefined; x = prev.get(x)) path.unshift(x);
        return { ok: false, path: [src, ...path] };
      }
      for (const m of graph.reverse.get(k) ?? []) if (!seen.has(m)) { seen.add(m); prev.set(m, k); stack.push(m); }
    }
  }
  return { ok: true };
}
