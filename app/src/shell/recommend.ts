// "Recommended for this workspace" (E01-F04-S02): up to 3 suggestions computed from the graph, each with its reason
// and a stable id (dismissible per workspace). Pure – recomputed on every graph change. Help, never a gate.
//   1. unsatisfied required inputs  → a type that can produce them
//   2. levels without plans          → a floor plan ('Poziom L1 nie ma rzutu')
//   3. rooms without finishes        → cladding ('R07 nie ma wykończeń')
//   4. unused outputs                → a type that consumes them
import type { LoadedComponent } from '../core/model';
import type { Localized, TypeRegistry } from '../sdk/plugin';
import { contractsCompatible } from './canvas/graph';

export interface Recommendation { id: string; type: string; reason: string; priority: number }

type T = (k: 'recUnsatisfied' | 'recUnused' | 'recLevel' | 'recFinishes', v: Record<string, string>) => string;

const contractId = (ref: string) => ref.split('@')[0];

export function recommend(components: LoadedComponent[], outputs: Record<string, Record<string, unknown>>, registry: TypeRegistry, L: (l: Localized) => string, tr: T, dismissed: Set<string> = new Set()): Recommendation[] {
  const live = components.filter(c => !c.component.lifecycle.deleted);
  const out: Recommendation[] = [];
  const add = (r: Recommendation) => { if (!dismissed.has(r.id) && !out.some(o => o.type === r.type)) out.push(r); };
  const producerOf = (contract: string) => registry.list().find(p => p.manifest.maturity !== 'planned' && p.manifest.ports.outputs.some(o => contractsCompatible(o.contract, contract)))
    ?? registry.list().find(p => p.manifest.ports.outputs.some(o => contractsCompatible(o.contract, contract)));

  for (const lc of live) {
    const m = registry.get(lc.component.type.id)?.manifest;
    if (!m) continue;
    for (const p of m.ports.inputs.filter(p => p.required && !lc.component.connectors.some(k => k.target.port === p.name))) {
      const producer = producerOf(p.contract);
      if (producer) add({ id: `unsat:${lc.component.id}:${p.name}`, type: producer.manifest.id, priority: 0, reason: tr('recUnsatisfied', { name: lc.component.name, port: L(p.label) }) });
    }
  }
  // levels without plans: LevelDefs / Geometry.Building payloads list levels; each needs a floor plan (Geometry.Level producer)
  const plans = live.filter(c => registry.get(c.component.type.id)?.manifest.ports.outputs.some(o => contractId(o.contract) === 'Geometry.Level'));
  const planLevels = new Set(plans.flatMap(c => Object.values(outputs[c.component.id] ?? {}).map(v => (v as { level?: string })?.level).filter((x): x is string => typeof x === 'string')));
  for (const lc of live) {
    for (const v of Object.values(outputs[lc.component.id] ?? {})) {
      const levels = (v as { levels?: { id?: string; name?: string }[] })?.levels;
      if (!Array.isArray(levels) || !plans.length) continue;
      for (const lv of levels) if (lv?.id && !planLevels.has(lv.id)) {
        const producer = producerOf('Geometry.Level@^1');
        if (producer) add({ id: `level:${lv.id}`, type: producer.manifest.id, priority: 1, reason: tr('recLevel', { level: lv.name ?? lv.id }) });
      }
    }
  }
  // rooms without finishes: a SurfaceSet/RoomSet exists but nothing consumes surfaces for finishes
  const finishTypes = registry.list().filter(p => p.manifest.ports.inputs.some(i => contractId(i.contract) === 'SurfaceSet') && p.manifest.ports.outputs.some(o => contractId(o.contract) === 'Quantities'));
  const hasFinish = live.some(c => finishTypes.some(f => f.manifest.id === c.component.type.id));
  if (!hasFinish && finishTypes.length) {
    for (const lc of live) {
      const m = registry.get(lc.component.type.id)?.manifest;
      const port = m?.ports.outputs.find(o => contractId(o.contract) === 'RoomSet');
      const rooms = port ? (outputs[lc.component.id]?.[port.name] as { rooms?: { name?: string; number?: number; urn?: string }[] } | undefined)?.rooms : undefined;
      if (rooms?.length) {
        const r = rooms[0];
        const label = r.urn?.split('#')[1] ?? (r.number !== undefined ? `R${String(r.number).padStart(2, '0')}` : r.name ?? '');
        add({ id: `finishes:${lc.component.id}`, type: finishTypes[0].manifest.id, priority: 2, reason: tr('recFinishes', { room: label + (rooms.length > 1 ? ` (+${rooms.length - 1})` : '') }) });
        break;
      }
    }
  }
  for (const lc of live) {
    const m = registry.get(lc.component.type.id)?.manifest;
    if (!m) continue;
    for (const o of m.ports.outputs) {
      if (live.some(d => d.component.connectors.some(k => String(k.source.component) === lc.component.id && k.source.port === o.name))) continue;
      const consumer = registry.list().find(pl => pl.manifest.maturity !== 'planned' && pl.manifest.ports.inputs.some(p => contractsCompatible(o.contract, p.contract)))
        ?? registry.list().find(pl => pl.manifest.ports.inputs.some(p => contractsCompatible(o.contract, p.contract)));
      if (consumer) add({ id: `unused:${lc.component.id}:${o.name}`, type: consumer.manifest.id, priority: 3, reason: tr('recUnused', { port: `${lc.component.name} · ${L(o.label)}` }) });
    }
  }
  return out.sort((a, b) => a.priority - b.priority).slice(0, 3);
}
