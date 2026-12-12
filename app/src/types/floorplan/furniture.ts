// Usability round 3: furniture, fixtures and kitchen units on the floor plan. First-time testers placed a bed, a WC or
// a kitchen run and never saw them on the plan or on the printed plan sheet. The plan reads the PlacementSet of the
// fit-out items that use its rooms (furniture, kitchen) and draws their footprints, thin, the way a plan shows
// furniture. Read-only here: they are moved in their own item. No geometry output of the plan depends on this input
// (only 'drawing'), so the fit-out items can read the plan's rooms while the plan shows their placements (no cycle).
import type { ResolvedInputs } from '../../sdk';

type P = [number, number];
export interface FurniturePlan { urn: string; label: string; outline: P[]; /** where the name goes (none for worktops) */ labelAt?: P }

const pt = (v: unknown): v is P => Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[0]) && Number.isFinite(v[1]);

/** Footprints of everything placed on this storey (placements without a footprint, on another level or in a room of
 *  another floor plan are skipped: a kitchen that reads the whole house through the 3D model is wired to every
 *  storey's plan and shows only on its own). `self` is this plan's urn ('ws/plan'). */
export function furnitureOf(inputs: ResolvedInputs | undefined, level?: string, self?: string): FurniturePlan[] {
  const out: FurniturePlan[] = [];
  for (const inp of inputs?.placements ?? []) {
    const list = (inp?.payload as { placements?: unknown[] } | undefined)?.placements;
    if (!Array.isArray(list)) continue;
    for (const p of list as { urn?: unknown; label?: unknown; footprint?: unknown; level?: unknown; room?: unknown }[]) {
      if (typeof p.urn !== 'string' || !Array.isArray(p.footprint) || p.footprint.length < 3 || !p.footprint.every(pt)) continue;
      if (self && typeof p.room === 'string' && p.room.includes('#') && p.room.slice(0, p.room.indexOf('#')) !== self) continue;
      if (level && typeof p.level === 'string' && p.level && p.level !== level && !p.level.endsWith(`#${level}`)) continue;
      const fp = p.footprint as P[], label = typeof p.label === 'string' ? p.label : '';
      const c: P = [fp.reduce((a, q) => a + q[0], 0) / fp.length, fp.reduce((a, q) => a + q[1], 0) / fp.length];
      // usability round 3: testers saw blank boxes – each piece carries its name (worktops stay unlabelled)
      out.push({ urn: p.urn, label, outline: fp, ...(label && !/worktop/i.test(p.urn + label) ? { labelAt: c } : {}) });
    }
  }
  return out;
}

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
