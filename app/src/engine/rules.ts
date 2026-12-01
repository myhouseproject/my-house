// Building rules in the engine (E40, first set): every active component that publishes level geometry
// (Geometry.Level – the floor plan) gets the WT 2026 / practice checks of kernel/rules on that payload, whichever
// type produced it. The engine owns this pass so the rules need no change in the producing type; quick fixes map to
// the producer's own commands where the producer is known (one undoable command each).
import type { ComponentId, Json, Problem, WorkspaceId } from '../core/model';
import type { ComponentTypePlugin } from '../sdk/plugin';
import { parseContractRef } from '../contracts/types';
import { checkBuilding, factsFromLevel, type FixIntent, type LevelLike, type RuleOptions } from '../kernel/rules';

const FIXES: Record<string, (i: FixIntent) => { type: string; payload: Json } | undefined> = {
  'myhouse.floorplan': (i): { type: string; payload: Json } => i.kind === 'opening-width'
    ? { type: 'floorplan.setOpeningParam', payload: { opening: i.opening, param: 'width', value: i.value_mm } }
    : { type: 'floorplan.setRoom', payload: { room: i.room, clearHeight: i.value_mm } },
};

/** Rule options from the workspace settings ('rules': { practice?: boolean, mechanicalVentilation?: boolean }). */
export function ruleOptions(settings: Record<string, unknown> | undefined): RuleOptions {
  const r = (settings?.rules ?? {}) as Record<string, unknown>;
  return { ...(r.practice === false ? { practice: false } : {}), ...(r.mechanicalVentilation === true ? { mechanicalVentilation: true } : {}) };
}

export function ruleProblems(plugin: ComponentTypePlugin, component: ComponentId, workspace: WorkspaceId, outs: Record<string, unknown>, opts: RuleOptions = {}): Problem[] {
  const out: Problem[] = [];
  for (const port of plugin.manifest.ports.outputs) {
    if (parseContractRef(port.contract).id !== 'Geometry.Level') continue;
    const g = outs[port.name] as LevelLike | undefined;
    if (!g || !Array.isArray(g.rooms) || !Array.isArray(g.openings)) continue;
    const mapFix = FIXES[plugin.manifest.id];
    for (const f of checkBuilding(factsFromLevel({ ...g, walls: Array.isArray(g.walls) ? g.walls : [] }), opts)) {
      const cmd = f.fix && mapFix?.(f.fix.intent);
      out.push({
        id: `${component}:rule:${f.key}`, severity: f.severity, component, urn: f.elementUrn,
        message: f.message.pl, hint: f.hint.pl, source: { label: f.source.pl, rule: f.rule.id, verify: f.source.verify },
        ...(cmd ? { fix: { label: f.fix!.label.pl, command: { id: '', at: '', author: 'owner', type: cmd.type, target: `${workspace}/${component}`, payload: cmd.payload, label: f.fix!.label.pl } } } : {}),
      });
    }
  }
  return out;
}
