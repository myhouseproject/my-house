// Usability round 5: a storey (floor plan) added to a house that already has a room table or a 3D model joins
// them – testers added a first floor and the schedule and the model kept showing the ground floor only, "Up to date".
// Consumers that already read a floor plan on an input port get the same port of the new plan.
import type { Json, ProjectState } from '../core/model';

/** Types that read every storey (inputs taking many floor plans). */
export const STOREY_CONSUMERS = ['myhouse.schedule', 'myhouse.model'];

const ownPlans = (comps: ProjectState['components']) => new Set(Object.values(comps).map(c => (c.component.settings?.['myhouse.room'] as { plan?: string } | undefined)?.plan).filter(Boolean));
const idOf = (c: unknown) => (typeof c === 'string' ? c : (c as { id?: string })?.id ?? '');

export function storeyLinkCommands(project: ProjectState | undefined, planType: string, newPlan: string, ws: string): { type: string; target: string; payload: Json; label: string }[] {
  const comps = project?.components ?? {};
  // a room's own walls (one-room workspace) are not a storey of the house: consumers of them never take the new plan
  const own = ownPlans(comps);
  const isPlan = (id: string) => { const c = comps[id]?.component; return !!c && !c.lifecycle.deleted && c.type.id === planType && !own.has(id); };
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
  // Usability round 7: a plot (or a room table / 3D model) made BEFORE the first floor plan stayed empty – the architect
  // tester had to wire the plan to the plot in the advanced connection editor. A consumer with nothing at all on
  // these ports takes the new plan there.
  const first = !Object.keys(comps).some(id => id !== newPlan && isPlan(id));
  for (const [cid, lc] of Object.entries(first ? comps : {})) {
    const c = lc.component, wants = FIRST_PLAN_PORTS[c.type.id];
    if (c.lifecycle.deleted || !wants || cid === newPlan) continue;
    const ids = new Set(c.connectors.map(k => k.id));
    for (const [port, srcPort, unlessPort] of wants) {
      if (c.connectors.some(k => k.target.port === port || (unlessPort && k.target.port === unlessPort))) continue;
      if (out.some(o => o.target === `${ws}/${cid}` && (o.payload as { connector: { target: { port: string } } }).connector.target.port === port)) continue;
      let id = `c-${port}-${newPlan}`; for (let i = 2; ids.has(id); i++) id = `c-${port}-${newPlan}-${i}`;
      ids.add(id);
      out.push({ type: 'core.connect', target: `${ws}/${cid}`, label: 'Use the floor plan', payload: { connector: { id, target: { port }, source: { component: newPlan, port: srcPort }, policy: 'live' } } as unknown as Json });
    }
  }
  out.push(...sharedWallTypes(comps, isPlan, newPlan, ws));
  return out;
}

/** One owner of the wall types (owner rule 2026-12-12): a new storey reads them from the lowest floor plan of the house
 *  (a room's own floor plan never counts), so a wall type is defined once and edited in one place. */
function sharedWallTypes(comps: ProjectState['components'], isPlan: (id: string) => boolean, newPlan: string, ws: string) {
  const own = ownPlans(comps);
  const elev = (id: string) => { const e = comps[id]?.component.settings?.elevation; return typeof e === 'number' ? e : 0; };
  const plans = Object.keys(comps).filter(id => id !== newPlan && isPlan(id) && !own.has(id)).sort((a, b) => elev(a) - elev(b) || a.localeCompare(b));
  if (!plans.length || own.has(newPlan) || comps[newPlan]?.component.connectors.some(k => k.target.port === 'wallTypes')) return [];
  // the root: the lowest plan, or the plan it already reads its wall types from
  const fed = comps[plans[0]]?.component.connectors.find(k => k.target.port === 'wallTypes' && isPlan(idOf(k.source.component)));
  const root = fed ? idOf(fed.source.component) : plans[0];
  return [{ type: 'core.connect', target: `${ws}/${newPlan}`, label: 'Share the wall types', payload: { connector: { id: `c-wallTypes-${root}`, target: { port: 'wallTypes' }, source: { component: root, port: 'types' }, policy: 'live' } } as unknown as Json }];
}

/** Consumer type → [input port, floor plan output port, skip when this other port is already fed]. */
const FIRST_PLAN_PORTS: Record<string, [string, string, string?][]> = {
  'myhouse.site': [['plan', 'level']],
  'myhouse.model': [['levels', 'level']],
  'myhouse.schedule': [['rooms', 'rooms', 'semantic']],
};
