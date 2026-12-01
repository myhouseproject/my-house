// "Połącz…" source picker: which outputs may feed an input, grouped and ordered so the obvious choice comes first.
//  - compatible: the same contract (exact version match first, then minors bridged by adapters);
//  - mapped: a different contract that only fits through a connector field mapping (advanced, shown collapsed);
//  - never: outputs that fit neither, the target itself, and anything downstream of the target (would close a loop).
// Within a group: sources in tasks upstream of the target's task first, then the same task, then unassigned, then
// elsewhere in the flow, then tasks downstream of the target; deliverables (drawing sheets, reports) after design
// components; then by name. Pure: reads ProjectState + registry.
import type { Component, ComponentId, ProjectState } from '../core/model';
import type { OutputPortDecl as OutputPort, TypeRegistry } from '../sdk/plugin';
import { contractMatch } from '../shell/canvas/graph';
import { readWorkflows } from './settings';

export interface SourceCandidate { comp: Component; out: OutputPort; match: 'exact' | 'bridged' | 'mapped' }
export interface SourceGroups { compatible: SourceCandidate[]; mapped: SourceCandidate[] }

/** Components that read (transitively) from `id` – connecting any of them into `id` would form a cycle. */
export function downstreamOf(state: Pick<ProjectState, 'components'>, id: ComponentId): Set<string> {
  const out = new Set<string>(); const stack = [String(id)];
  const live = Object.values(state.components).filter(d => !d.component.lifecycle.deleted);
  while (stack.length) {
    const n = stack.pop()!;
    for (const d of live) if (!out.has(d.component.id) && d.component.connectors.some(k => String(k.source.component) === n)) { out.add(d.component.id); stack.push(d.component.id); }
  }
  return out;
}

const walk = (edges: { from: string; to: string }[], start: string, dir: 'up' | 'down') => {
  const out = new Set<string>(); const stack = [start];
  while (stack.length) {
    const n = stack.pop()!;
    for (const e of edges) { const [a, b] = dir === 'up' ? [e.to, e.from] : [e.from, e.to]; if (a === n && !out.has(b)) { out.add(b); stack.push(b); } }
  }
  return out;
};

export function sourceCandidates(state: ProjectState, registry: TypeRegistry, target: { component: ComponentId; contract: string }): SourceGroups {
  const id = String(target.component);
  const down = downstreamOf(state, id);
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
    if (c.lifecycle.deleted || c.id === id || down.has(c.id)) continue;
    for (const out of registry.get(c.type.id)?.manifest.ports.outputs ?? []) {
      const match = contractMatch(out.contract, target.contract);
      if (match) all.push({ comp: c, out, match });
    }
  }
  const order = (a: SourceCandidate, b: SourceCandidate) =>
    (a.match === 'exact' ? 0 : 1) - (b.match === 'exact' ? 0 : 1)
    || flowScore(a.comp.id) - flowScore(b.comp.id)
    || Number(isDoc(a.comp)) - Number(isDoc(b.comp))
    || a.comp.name.localeCompare(b.comp.name, 'pl');
  return { compatible: all.filter(x => x.match !== 'mapped').sort(order), mapped: all.filter(x => x.match === 'mapped').sort(order) };
}
