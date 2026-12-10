// The one Land canvas behind every Land item's editor (2026-12-10: Land split into layer items). Whichever item is open,
// the editor shows the whole Land – the Plot's plots and placement, the Map's base layers, the Terrain, the
// Surroundings and the Garden – read from the items of the same workspace, and edits go to the item that owns the
// data: the open item through `dispatch`, another one through one `transact` step (a missing item is created and
// connected in that same step, so "Fetch terrain heights" in the Plot simply adds a Terrain item).
import type { Connector, Json, ProjectState } from '../../core/model';
import type { SitePlacement } from '../../contracts/site';
import { ITEM_COMMANDS } from './items';
import { geoOfSite } from './land';
import {
  FeaturesItemSchema, GARDEN_PART, ITEM_PART, LAND, MAP_PART, MapItemSchema, SITE, SitePartSchema, SURROUNDINGS_PART, TERRAIN_PART, TerrainItemSchema,
  type LandKind, type SitePart,
} from './model';
import { landWiring, type Cmd } from './split';

type Item = Exclude<LandKind, 'plot'>;
const ITEMS: Item[] = ['map', 'terrain', 'surroundings', 'garden'];
const NAME: Record<Item, string> = { map: 'Map', terrain: 'Terrain', surroundings: 'Surroundings', garden: 'Garden' };
export const LAND_NAME: Record<LandKind, string> = { plot: 'Plot', ...NAME };

/** The first live item of each Land kind in the workspace (the open one wins for its own kind). */
export function landSiblings(project: Pick<ProjectState, 'components'> | undefined, self: { id: string; kind: LandKind }): Partial<Record<LandKind, string>> {
  const out: Partial<Record<LandKind, string>> = { [self.kind]: self.id };
  for (const c of Object.values(project?.components ?? {})) {
    if (c.component.lifecycle.deleted) continue;
    const k = (Object.keys(LAND) as LandKind[]).find(x => LAND[x] === c.component.type.id);
    if (k && !out[k]) out[k] = c.component.id;
  }
  return out;
}

const safe = <T>(f: () => T, d: T): T => { try { return f(); } catch { return d; } };
const raw = (project: Pick<ProjectState, 'components'> | undefined, id: string | undefined, path: string): unknown => (id ? project?.components[id]?.parts[path] : undefined);

/** The whole Land as one site part (grid coordinates, like the Plot used to hold it). `placed` – the Plot's placement
 *  in force (its published output) for an item, which follows the floor plan's north. */
export function mergedLand(project: Pick<ProjectState, 'components'> | undefined, sib: Partial<Record<LandKind, string>>, own: { kind: LandKind; plot?: SitePart }, placed?: SitePlacement | null): SitePart {
  const base: SitePart = own.plot ?? safe(() => SitePartSchema.parse(raw(project, sib.plot, SITE) ?? {}), SitePartSchema.parse({}));
  const geo = own.plot ? base.geo : geoOfSite(placed) ?? base.geo;
  const t = safe(() => (sib.terrain ? TerrainItemSchema.parse(raw(project, sib.terrain, TERRAIN_PART) ?? {}) : null), null);
  const m = safe(() => (sib.map ? MapItemSchema.parse(raw(project, sib.map, MAP_PART) ?? {}) : null), null);
  const s = safe(() => (sib.surroundings ? FeaturesItemSchema.parse(raw(project, sib.surroundings, SURROUNDINGS_PART) ?? {}).features : []), []);
  const g = safe(() => (sib.garden ? FeaturesItemSchema.parse(raw(project, sib.garden, GARDEN_PART) ?? {}).features : []), []);
  const pads = [...(base.pads ?? []), ...(t?.pads ?? [])];
  return {
    ...base, geo,
    features: [...base.features, ...s, ...g],
    terrain: t?.terrain ?? base.terrain,
    layers: [...(m?.layers ?? []), ...base.layers],
    ...(pads.length ? { pads } : {}),
  };
}

/** Which item owns the data a Plot command writes (removeFeatures: the Garden when the ids are garden elements). */
export function ownerOf(siteType: string, payload: unknown, isGardenId: (id: string) => boolean): LandKind {
  if (siteType === 'site.removeFeatures') {
    const ids = (payload as { ids?: string[] } | null)?.ids;
    return ids?.length && ids.every(isGardenId) ? 'garden' : 'surroundings';
  }
  for (const k of ITEMS) if (k !== 'garden' && ITEM_COMMANDS[k].some(c => c.type === siteType)) return k;
  return ITEM_COMMANDS.garden.some(c => c.type === siteType) ? 'garden' : 'plot';
}

/** The state as it will be after `cmds`, as far as the Land wiring needs it: the created components and new connectors. */
function fold(state: ProjectState, cmds: Cmd[]): ProjectState {
  const components = { ...state.components };
  for (const c of cmds) {
    const id = c.target.split('/')[1];
    if (c.type === 'core.connect' && components[id]) {
      const k = (c.payload as unknown as { connector: Connector }).connector;
      components[id] = { ...components[id], component: { ...components[id].component, connectors: [...components[id].component.connectors, k] } };
    }
  }
  return { ...state, components };
}

/** The changeset that writes a Plot command into another item – creating and connecting that item when it is missing.
 *  `after` – the state as it will be (with the new item and its connectors), for a second routed write in the same
 *  handler, before the editor sees the new project. */
export function routeToItem(state: ProjectState, sib: Partial<Record<LandKind, string>>, owner: LandKind, siteType: string, payload: Json, near?: { folder?: string }): { commands: Cmd[]; created?: string; after?: ProjectState } {
  const type = owner === 'plot' ? siteType : `${owner}.${siteType.slice(5)}`;
  const ws = state.workspace.id;
  const have = sib[owner];
  if (have) return { commands: [{ type, target: `${ws}/${have}`, payload }] };
  if (owner === 'plot') return { commands: [] };
  const taken = new Set(Object.keys(state.components));
  let id: string = owner, n = 2; while (taken.has(id)) id = `${owner}-${n++}`;
  const part = Object.fromEntries(ITEM_PART[owner].fields.map(f => [f, f === 'terrain' ? null : []])) as Record<string, Json>;
  const create: Cmd = { type: 'core.createComponent', target: `${ws}/`, payload: { id, type: LAND[owner], name: NAME[owner], ...(near?.folder ? { folder: near.folder } : {}), parts: { [ITEM_PART[owner].path]: part } } as unknown as Json };
  // the wiring as it will be once the item exists
  const made: ProjectState = { ...state, components: { ...state.components, [id]: {
    component: { schema: 'myhouse.component/1', id, workspace: ws, type: { id: LAND[owner], version: '1.0.0' }, name: NAME[owner], parts: [], settings: {}, connectors: [], lifecycle: { created: { at: '', by: '' }, modified: { at: '', by: '' } } },
    parts: { [ITEM_PART[owner].path]: part },
  } } };
  const wiring = landWiring(made);
  // several Plots: landWiring leaves them to the owner, but the item added from a Plot's editor belongs to that Plot
  if (sib.plot && !wiring.some(c => c.target === `${ws}/${id}` && (c.payload as { connector?: { target?: { port?: string } } }).connector?.target?.port === 'site'))
    wiring.push({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: 'c-site', target: { port: 'site' }, source: { component: sib.plot, port: 'site' }, policy: 'live' } } as unknown as Json });
  return { commands: [create, ...wiring, { type, target: `${ws}/${id}`, payload }], created: id, after: fold(made, wiring) };
}
