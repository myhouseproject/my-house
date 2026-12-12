// Usability round 5: a storey (floor plan) added to a house that already has a room table or a 3D model joins
// them – testers added a first floor and the schedule and the model kept showing the ground floor only, "Up to date".
// Consumers that already read a floor plan on an input port get the same port of the new plan.
import type { Json, ProjectState } from '../core/model';

/** Types that read every storey (inputs taking many floor plans). */
export const STOREY_CONSUMERS = ['myhouse.schedule', 'myhouse.model'];

const idOf = (c: unknown) => (typeof c === 'string' ? c : (c as { id?: string })?.id ?? '');

export function storeyLinkCommands(project: ProjectState | undefined, planType: string, newPlan: string, ws: string): { type: string; target: string; payload: Json; label: string }[] {
  const comps = project?.components ?? {};
  const isPlan = (id: string) => { const c = comps[id]?.component; return !!c && !c.lifecycle.deleted && c.type.id === planType; };
  const out: { type: string; target: string; payload: Json; label: string }[] = [];
  for (const [cid, lc] of Object.entries(comps)) {
    const c = lc.component;
    if (c.lifecycle.deleted || !STOREY_CONSUMERS.includes(c.type.id) || cid === newPlan) continue;
    const ids = new Set(c.connectors.map(k => k.id));
    const seen = new Set<string>();
    for (const k of c.connectors) {
      const src = idOf(k.source.component), port = k.target.port, key = `${port}|${k.source.port}`;
      if (!isPlan(src) || seen.has(key)) continue;
      seen.add(key);
      if (c.connectors.some(x => x.target.port === port && idOf(x.source.component) === newPlan)) continue;
      let id = `c-${port}-${newPlan}`; for (let i = 2; ids.has(id); i++) id = `c-${port}-${newPlan}-${i}`;
      ids.add(id);
      out.push({ type: 'core.connect', target: `${ws}/${cid}`, label: 'Add the storey', payload: { connector: { id, target: { port }, source: { component: newPlan, port: k.source.port }, policy: k.policy ?? 'live' } } as unknown as Json });
    }
  }
  return out;
}
