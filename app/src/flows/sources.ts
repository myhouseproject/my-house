// "Połącz…" source picker: which outputs may feed an input, grouped and ordered so the obvious choice comes first.
//  - compatible: the same contract (exact version match first, then minors bridged by adapters);
//  - mapped: a different contract that only fits through a connector field mapping (advanced, shown collapsed);
//  - never: outputs that fit neither, the target itself, and outputs that would close a loop (port-level check, the
//    same as the engine's: model.surfaces → Wykończenia → model.finishes is fine, model.surfaces depends not on finishes).
// Within a group: sources in tasks upstream of the target's task first, then the same task, then unassigned, then
// elsewhere in the flow, then tasks downstream of the target; deliverables (drawing sheets, reports) after design
// components; then by name. Pure: reads ProjectState + registry.
import type { Component, ComponentId, ProjectState } from '../core/model';
import type { OutputPortDecl as OutputPort, TypeRegistry } from '../sdk/plugin';
import { contractMatch } from '../shell/canvas/graph';
import { readWorkflows } from './settings';
import { buildGraph, wouldCycleIn } from '../engine/graph';

export interface SourceCandidate { comp: Component; out: OutputPort; match: 'exact' | 'bridged' | 'mapped' }
export interface SourceGroups { compatible: SourceCandidate[]; mapped: SourceCandidate[] }

const walk = (edges: { from: string; to: string }[], start: string, dir: 'up' | 'down') => {
  const out = new Set<string>(); const stack = [start];
  while (stack.length) {
    const n = stack.pop()!;
    for (const e of edges) { const [a, b] = dir === 'up' ? [e.to, e.from] : [e.from, e.to]; if (a === n && !out.has(b)) { out.add(b); stack.push(b); } }
  }
  return out;
};

export function sourceCandidates(state: ProjectState, registry: TypeRegistry, target: { component: ComponentId; port: string; contract: string }): SourceGroups {
  const id = String(target.component);
  let graph: ReturnType<typeof buildGraph> | undefined;
  const loops = (c: string, out: string) => !wouldCycleIn(graph ??= buildGraph(state, registry), state, registry, { component: c, port: out }, { component: id, port: target.port }).ok;
  // workflow position of each candidate relative to the target (first flow the target is assigned in)
  const inst = readWorkflows(state.workspace).flows.find(f => f.assignments[id]);
  const task = inst?.assignments[id];
  const upTasks = inst && task ? walk(inst.def.edges, task, 'up') : new Set<string>();
  const downTasks = inst && task ? walk(inst.def.edges, task, 'down') : new Set<string>();
  const flowScore = (cid: string) => {
    const a = inst?.assignments[cid];
    if (!inst || !task) return 0;
    return !a ? 2 : upTasks.has(a) ? 0 : a === task ? 1 : downTasks.has(a) ? 4 : 3;
  };
  const isDoc = (c: Component) => registry.get(c.type.id)?.manifest.category === 'deliverables';
  const all: SourceCandidate[] = [];
  for (const d of Object.values(state.components)) {
    const c = d.component;
    if (c.lifecycle.deleted || c.id === id) continue;
    for (const out of registry.get(c.type.id)?.manifest.ports.outputs ?? []) {
      const match = contractMatch(out.contract, target.contract);
      if (match && !loops(c.id, out.name)) all.push({ comp: c, out, match });
    }
  }
  const order = (a: SourceCandidate, b: SourceCandidate) =>
    (a.match === 'exact' ? 0 : 1) - (b.match === 'exact' ? 0 : 1)
    || flowScore(a.comp.id) - flowScore(b.comp.id)
    || Number(isDoc(a.comp)) - Number(isDoc(b.comp))
    || a.comp.name.localeCompare(b.comp.name, 'pl');
  return { compatible: all.filter(x => x.match !== 'mapped').sort(order), mapped: all.filter(x => x.match === 'mapped').sort(order) };
}
