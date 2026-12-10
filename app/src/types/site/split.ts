// Land split into layer items (2026-12-10). Pure planners over the project state:
//   splitPlan   a Plot that still holds a terrain, surroundings, a garden or base maps hands them to new Terrain,
//               Surroundings, Garden and Map items (same data, nothing dropped) and the readers of the Plot's old ports
//               are connected to the items instead. The shell runs it once when a workspace opens (Plot `upgrade`),
//               as one undoable step.
//   landWiring  the connectors the Land items need between each other and to the building model and the floor plan
//               (an item added later, or a model that reads the Plot but not the new Terrain). Only missing ones.
import type { Connector, Json, LoadedComponent, ProjectState } from '../../core/model';
import { gardenKindOf, ITEM_PART, LAND, SITE, SitePartSchema, landKindOf, type LandKind, type SitePart } from './model';

export interface Cmd { type: string; target: string; payload: Json }
type Item = Exclude<LandKind, 'plot'>;

const live = (state: Pick<ProjectState, 'components'>) => Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
const srcId = (k: Connector) => String(k.source.component).replace(/^[^/]+\//, '');
const NAME: Record<Item, string> = { map: 'Map', terrain: 'Terrain', surroundings: 'Surroundings', garden: 'Garden' };
/** Old Plot output → the item that publishes it now. */
const MOVED: Record<string, { kind: Item; port: string }> = {
  terrain: { kind: 'terrain', port: 'terrain' }, background: { kind: 'map', port: 'background' }, features: { kind: 'surroundings', port: 'features' },
};

/** What a Plot part still holds for the items (empty lists = nothing to move). */
export function legacyOf(p: SitePart): Record<Item, Record<string, Json> | null> {
  const garden = p.features.filter(f => gardenKindOf(f)), context = p.features.filter(f => !gardenKindOf(f));
  return {
    map: p.layers.length ? { layers: p.layers as unknown as Json } : null,
    terrain: p.terrain || p.pads?.length ? { terrain: (p.terrain ?? null) as unknown as Json, pads: (p.pads ?? []) as unknown as Json } : null,
    surroundings: context.length ? { features: context as unknown as Json } : null,
    garden: garden.length ? { features: garden as unknown as Json } : null,
  };
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  taken.add(id);
  return id;
}

/** Planner state: the components as they will be after the commands so far (ids, connectors, types). */
class Plan {
  cmds: Cmd[] = [];
  ids: Set<string>;
  comps = new Map<string, { type: string; connectors: { id: string; port: string; src: string; srcPort: string }[] }>();
  constructor(readonly state: ProjectState) {
    this.ids = new Set(Object.keys(state.components));
    for (const c of live(state)) this.comps.set(c.component.id, { type: c.component.type.id, connectors: c.component.connectors.map(k => ({ id: k.id, port: k.target.port, src: srcId(k), srcPort: k.source.port })) });
  }
  get ws() { return this.state.workspace.id; }
  of(kind: LandKind) { return [...this.comps].filter(([, c]) => c.type === LAND[kind]).map(([id]) => id); }
  has(target: string, port: string, src: string, srcPort: string) { return !!this.comps.get(target)?.connectors.some(k => k.port === port && k.src === src && k.srcPort === srcPort); }
  taken(target: string, port: string) { return !!this.comps.get(target)?.connectors.some(k => k.port === port); }
  connect(target: string, port: string, src: string, srcPort: string) {
    const c = this.comps.get(target);
    if (!c || this.has(target, port, src, srcPort)) return;
    const used = new Set(c.connectors.map(k => k.id));
    const id = uniqueId(`c-${port}`, used);
    c.connectors.push({ id, port, src, srcPort });
    this.cmds.push({ type: 'core.connect', target: `${this.ws}/${target}`, payload: { connector: { id, target: { port }, source: { component: src, port: srcPort }, policy: 'live' } } as unknown as Json });
  }
  disconnect(target: string, id: string) {
    const c = this.comps.get(target);
    if (!c) return;
    c.connectors = c.connectors.filter(k => k.id !== id);
    this.cmds.push({ type: 'core.disconnect', target: `${this.ws}/${target}`, payload: { connectorId: id } });
  }
  create(kind: Item, near: LoadedComponent, part: Record<string, Json>): string {
    const id = uniqueId(`${near.component.id}-${kind}`, this.ids);
    this.comps.set(id, { type: LAND[kind], connectors: [] });
    this.cmds.push({ type: 'core.createComponent', target: `${this.ws}/`, payload: {
      id, type: LAND[kind], name: NAME[kind], ...(near.component.folder ? { folder: near.component.folder } : {}),
      parts: { [ITEM_PART[kind].path]: part },
    } as unknown as Json });
    return id;
  }
}

/** Consumers outside Land that read it, by type: port → what feeds it. `many` ports take every item of that kind. */
const READERS: Record<string, { port: string; from: LandKind; out: string; many?: boolean }[]> = {
  'myhouse.model': [
    { port: 'terrain', from: 'terrain', out: 'terrain' }, { port: 'background', from: 'map', out: 'background' },
    { port: 'context', from: 'plot', out: 'scene', many: true }, { port: 'context', from: 'surroundings', out: 'scene', many: true }, { port: 'context', from: 'garden', out: 'scene', many: true },
  ],
  'myhouse.floorplan': [{ port: 'siteFeatures', from: 'surroundings', out: 'features', many: true }, { port: 'siteFeatures', from: 'garden', out: 'features', many: true }],
};

/** Connectors within Land and to its readers (a component reads Land when it already reads any Land item). */
function wire(pl: Plan) {
  const plots = pl.of('plot');
  if (plots.length !== 1) return;   // several Plots: the owner connects them (we cannot tell which items belong where)
  const plot = plots[0];
  const one = (k: LandKind) => { const xs = pl.of(k); return xs.length === 1 ? xs[0] : null; };
  const terrain = one('terrain');
  for (const k of ['map', 'terrain', 'surroundings', 'garden'] as const) for (const id of pl.of(k)) if (!pl.taken(id, 'site')) pl.connect(id, 'site', plot, 'site');
  for (const id of [...pl.of('surroundings'), ...pl.of('garden')]) {
    if (terrain && !pl.taken(id, 'terrain')) pl.connect(id, 'terrain', terrain, 'terrain');
    pl.connect(plot, 'features', id, 'features');
  }
  if (terrain) { for (const g of pl.of('garden')) pl.connect(terrain, 'features', g, 'features'); if (!pl.taken(plot, 'terrain')) pl.connect(plot, 'terrain', terrain, 'terrain'); }
  const land = new Set(LAND_IDS(pl));
  for (const [id, c] of pl.comps) {
    const rules = READERS[c.type];
    if (!rules || !c.connectors.some(k => land.has(k.src))) continue;
    for (const r of rules) {
      const srcs = r.from === 'plot' ? [plot] : r.many ? pl.of(r.from) : [one(r.from)].filter((x): x is string => !!x);
      for (const s of srcs) if (r.many || !pl.taken(id, r.port)) pl.connect(id, r.port, s, r.out);
    }
  }
}
const LAND_IDS = (pl: Plan) => [...pl.comps].filter(([, c]) => landKindOf(c.type)).map(([id]) => id);

/** The split of every Plot that still holds item data, plus the wiring. null when there is nothing to do. */
export function splitPlan(state: ProjectState): { label: string; commands: Cmd[] } | null {
  const pl = new Plan(state);
  let moved = false;
  for (const c of live(state).filter(x => x.component.type.id === LAND.plot)) {
    let p: SitePart;
    try { p = SitePartSchema.parse(c.parts[SITE] ?? {}); } catch { continue; }
    const legacy = legacyOf(p);
    if (!Object.values(legacy).some(Boolean)) continue;
    moved = true;
    const made: Partial<Record<Item, string>> = {};
    for (const k of ['map', 'terrain', 'surroundings', 'garden'] as const) if (legacy[k]) made[k] = pl.create(k, c, legacy[k]!);
    const { features: _f, terrain: _t, layers: _l, pads: _p, ...rest } = c.parts[SITE] as Record<string, Json>;
    pl.cmds.push({ type: 'core.replacePart', target: `${pl.ws}/${c.component.id}`, payload: { path: SITE, value: { ...rest, features: [], terrain: null, layers: [] } } });
    // readers of the Plot's old ports read the items now (a port with no item to read is simply disconnected)
    for (const [id, comp] of pl.comps) for (const k of [...comp.connectors]) {
      if (k.src !== c.component.id || !MOVED[k.srcPort]) continue;
      const to = MOVED[k.srcPort], item = made[to.kind] ?? (to.kind === 'surroundings' ? made.garden : undefined);
      pl.disconnect(id, k.id);
      if (item) pl.connect(id, k.port, item, to.port);
      if (k.srcPort === 'features' && made.garden && item !== made.garden) pl.connect(id, k.port, made.garden, 'features');
    }
  }
  if (!moved) return null;
  wire(pl);
  return { label: 'Land split into Plot, Map, Terrain, Surroundings and Garden', commands: pl.cmds };
}

/** Missing Land connectors (an item added later, a reader that does not read it yet). Empty when all are there. */
export function landWiring(state: ProjectState): Cmd[] {
  const pl = new Plan(state);
  wire(pl);
  return pl.cmds;
}
