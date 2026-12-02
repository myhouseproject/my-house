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

/** "R3 Bathroom: no ventilation – the bathroom has no window…" → title, line break, explanation (Check pane). */
export function remarkText(s: string): string {
  const i = s.indexOf(' – ');
  return i > 0 ? `${s.slice(0, i)}\n${s.charAt(i + 3).toUpperCase()}${s.slice(i + 4)}` : s;
}
/** "WT 2026 §70 ust. 1 (formerly WT 2002 §75 ust. 1) · wt26.openings.door-habitable" → the citation without the rule id. */
export const citationOnly = (s: string) => s.replace(/ · [\w.-]+$/, '');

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
        message: f.message.pl, hint: f.hint.en, source: { label: f.source.pl, rule: f.rule.id, verify: f.source.verify },
        // ux-v2 S3: the English remark for the Check pane (title, then the explanation) and its basis – the WT 2026
        // citation of the pack (rule id left to Pro's meta line), or good practice
        text: { en: remarkText(f.message.en), pl: remarkText(f.message.pl) },
        basis: f.rule.kind === 'practice' ? { kind: 'practice', label: 'Good practice, not a regulation' } : { kind: 'regulation', label: citationOnly(f.source.en) },
        ...(cmd ? { fix: { label: f.fix!.label.en, command: { id: '', at: '', author: 'owner', type: cmd.type, target: `${workspace}/${component}`, payload: cmd.payload, label: f.fix!.label.en } } } : {}),
      });
    }
  }
  return out;
}
