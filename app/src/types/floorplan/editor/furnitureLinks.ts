// Connectors from the plan to the furniture and kitchen items that read it – the floor plan editor only, kept out
// of furniture.ts (boot chunk).

const FITOUT = new Set(['myhouse.furnishing', 'myhouse.kitchen']);
type Comp = { component: { id: string; type: { id: string }; lifecycle: { deleted?: unknown }; connectors?: { source?: { component?: unknown; port?: string }; target?: { port: string } }[] } };

/** Connectors the plan is missing: one per furniture or kitchen item that takes its rooms or walls from this plan. */
export function furnitureConnectors(project: { components: Record<string, Comp> } | undefined, plan: string,
  connectors: { id: string; target: { port: string }; source: { component: unknown; port: string } }[]) {
  const have = new Set(connectors.filter(k => k.target.port === 'placements').map(k => String(k.source.component)));
  const taken = new Set(connectors.map(k => k.id));
  const out: { id: string; target: { port: string }; source: { component: string; port: string }; policy: 'live' }[] = [];
  for (const c of Object.values(project?.components ?? {})) {
    const cc = c.component;
    if (!FITOUT.has(cc.type.id) || cc.lifecycle.deleted || have.has(cc.id)) continue;
    // only items whose rooms come from this plan (an item reading the building model's rooms spans every storey)
    if (!(cc.connectors ?? []).some(k => k.source?.component === plan && k.target?.port === 'rooms')) continue;
    let id = `c-placements-${cc.id}`, n = 2;
    while (taken.has(id)) id = `c-placements-${cc.id}-${n++}`;
    taken.add(id);
    out.push({ id, target: { port: 'placements' }, source: { component: cc.id, port: 'placements' }, policy: 'live' });
  }
  // floor tiles: Finishes items whose surfaces come from a 3D model of this plan
  const haveF = new Set(connectors.filter(k => k.target.port === 'finishes').map(k => String(k.source.component)));
  const comps = project?.components ?? {};
  for (const c of Object.values(comps)) {
    const cc = c.component;
    if (cc.type.id !== 'myhouse.cladding' || cc.lifecycle.deleted || haveF.has(cc.id)) continue;
    const model = (cc.connectors ?? []).find(k => k.target?.port === 'surfaces')?.source?.component;
    const m = typeof model === 'string' ? comps[model]?.component : undefined;
    if (!m || !(m.connectors ?? []).some(k => k.source?.component === plan && k.target?.port === 'levels')) continue;
    let id = `c-finishes-${cc.id}`, n = 2;
    while (taken.has(id)) id = `c-finishes-${cc.id}-${n++}`;
    taken.add(id);
    out.push({ id, target: { port: 'finishes' }, source: { component: cc.id, port: 'layout' }, policy: 'live' });
  }
  return out;
}
