// Owner rule "nothing is duplicated" (2026-12-12): a room started in a workspace of its own joins a house that lives
// in ANOTHER workspace. Step 1 (this module) copies the room's items into the house workspace – the room tool, its own
// floor plan, the items of its set and the 3D views of its own walls – with ids and element URNs rewritten; Catalog
// products it uses are merged into the house's Catalog (one Catalog per house). Step 2 is the ordinary "Join the
// house" (join.ts), which moves everything onto the house room and bins the room's own walls. The room's old workspace
// is left untouched (nothing is deleted without the person); the dialog says it can be deleted afterwards.
import type { ComponentId, Json, ProjectState } from '../../core/model';
import type { ProjectRuntime } from '../../core/runtime';
import type { TypeRegistry as Registry } from '../../sdk/plugin';
import { roomsOf } from '../typeTemplates';
import { ROOM_SETTINGS, roomSettingsOf } from './plan';
import { LAYER_OF, layerOf } from '../../sdk/layers';

type Cmd = { type: string; target: string; payload: Json };
export interface BringPlan { commands: Cmd[]; tool: ComponentId; brought: ComponentId[] }

const refOf = (c: unknown) => (typeof c === 'string' ? c : (c as { id?: string })?.id ?? '');
/** A connector source as a local item id; a source in another workspace is never part of the room (''). */
const localId = (ws: string) => (c: unknown) => { const r = refOf(c); return !r.includes('/') ? r : r.startsWith(`${ws}/`) ? r.slice(ws.length + 1) : ''; };
const live = (s: ProjectState) => Object.values(s.components).filter(c => !c.component.lifecycle.deleted);

/** Which items of `src` belong to the room of `tool`: the tool, its own floor plan, the items in its folder, and every
 *  item that reads only from those (its 3D views). Catalogs are not brought when the house has one. */
export function roomItems(src: ProjectState, tool: ComponentId): ComponentId[] {
  const idOf = localId(src.workspace.id);
  const lc = src.components[tool]?.component;
  if (!lc) return [];
  const own = roomSettingsOf(lc.settings)?.plan;
  const set = new Set<ComponentId>([tool, ...(own ? [own] : [])]);
  if (lc.folder) for (const c of live(src)) if (c.component.folder === lc.folder && c.component.type.id !== 'myhouse.library') set.add(c.component.id);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of live(src)) {
      const ks = c.component.connectors;
      if (set.has(c.component.id) || !ks.length || c.component.type.id === 'myhouse.library') continue;
      if (ks.every(k => set.has(idOf(k.source.component)) || src.components[idOf(k.source.component)]?.component.type.id === 'myhouse.library')) { set.add(c.component.id); grew = true; }
    }
  }
  return [...set];
}

export function planBringRoom(src: ProjectState, target: ProjectState, tool: ComponentId): BringPlan {
  const items = roomItems(src, tool), idOf = localId(src.workspace.id);
  if (!items.length) throw new Error('room.join.errNoOwn');
  const sws = src.workspace.id, tws = target.workspace.id;
  const taken = new Set(Object.keys(target.components));
  const map = new Map<ComponentId, ComponentId>();
  for (const id of items) { let n = id; for (let i = 2; taken.has(n); i++) n = `${id}-${i}`; taken.add(n); map.set(id, n); }
  // Catalog products: merged into the house's Catalog; with none there, the room's Catalog comes along
  const srcLibs = live(src).filter(c => c.component.type.id === 'myhouse.library' && items.some(i => src.components[i].component.connectors.some(k => idOf(k.source.component) === c.component.id)));
  const tgtLib = live(target).find(c => c.component.type.id === 'myhouse.library')?.component.id;
  const commands: Cmd[] = [];
  const libMap = new Map<ComponentId, ComponentId>();
  for (const l of srcLibs) {
    if (tgtLib) {
      libMap.set(l.component.id, tgtLib);
      // only what the house Catalog lacks: the house's own entries (prices, edits) are never overwritten
      const lib = Object.values(l.parts)[0] as Record<string, unknown> | undefined;
      const have = (Object.values(target.components[tgtLib].parts)[0] ?? {}) as Record<string, unknown>;
      const missing = lib && Object.fromEntries(Object.entries(lib).map(([k, v]) => [k, Array.isArray(v) && Array.isArray(have[k])
        ? v.filter(x => !(have[k] as { id?: string }[]).some(h => h?.id === (x as { id?: string })?.id)) : v]));
      if (missing) commands.push({ type: 'library.import', target: `${tws}/${tgtLib}`, payload: { library: missing as Json, mode: 'merge' } as Json });
    } else {
      let n = l.component.id; for (let i = 2; taken.has(n); i++) n = `${l.component.id}-${i}`; taken.add(n);
      map.set(l.component.id, n); libMap.set(l.component.id, n); items.push(l.component.id);
    }
  }
  const pairs = [...map, ...[...libMap].filter(([k]) => !map.has(k))].sort((a, b) => b[0].length - a[0].length);
  const rewrite = (v: unknown): Json => {
    let text = JSON.stringify(v ?? {});
    for (const [from, to] of pairs) text = text.split(`${sws}/${from}#`).join(`${tws}/${to}#`).split(`"${sws}/${from}"`).join(`"${tws}/${to}"`);
    return JSON.parse(text) as Json;
  };
  // one folder for the room in the house workspace
  const folderName = (src.components[tool].component.folder && src.workspace.folders.find(f => f.id === src.components[tool].component.folder)?.name) || src.components[tool].component.name;
  let folder = 'room-' + (map.get(tool) ?? tool); for (let i = 2; target.workspace.folders.some(f => f.id === folder); i++) folder = `room-${map.get(tool)}-${i}`;
  commands.unshift({ type: 'core.createFolder', target: `${tws}/`, payload: { id: folder, name: folderName } });
  const create: Cmd[] = [], connect: Cmd[] = [];
  for (const id of items) {
    const lc = src.components[id], nid = map.get(id)!;
    const settings = rewrite(lc.component.settings) as Record<string, Json>;
    const rs = roomSettingsOf(lc.component.settings);
    if (rs?.plan) settings[ROOM_SETTINGS] = { ...(settings[ROOM_SETTINGS] as Record<string, Json>), plan: map.get(rs.plan) ?? rs.plan };
    const lay = layerOf(lc.component.settings);
    if (lay) { if (map.has(lay)) settings[LAYER_OF] = map.get(lay)!; else delete settings[LAYER_OF]; }
    create.push({ type: 'core.createComponent', target: `${tws}/`, payload: { id: nid, type: lc.component.type.id, name: lc.component.name, folder, settings, parts: rewrite(lc.parts) } as Json });
    for (const k of lc.component.connectors) {
      const s = idOf(k.source.component), ns = map.get(s) ?? libMap.get(s);
      if (!ns) continue;   // a source outside the room (none in a room's own workspace) is left for the join to wire
      const { accepted: _a, pin: _p, ...rest } = k as typeof k & { accepted?: unknown; pin?: unknown };
      connect.push({ type: 'core.connect', target: `${tws}/${nid}`, payload: { connector: rewrite({ ...rest, source: { ...k.source, component: ns }, ...(k.policy === 'pinned' ? { policy: 'live' } : {}) }) } as Json });
    }
  }
  // folder, then the Catalog merge (before items that read it), then the items and their connections
  return { commands: [...commands, ...create, ...connect], tool: map.get(tool)!, brought: items.map(i => map.get(i)!) };
}

/** House rooms of a workspace a room can join: rooms on its floor plans, not another room's own walls. */
export function houseRoomsOf(state: ProjectState, outputs: Record<string, Record<string, unknown>>, registry: Registry) {
  const owns = new Set(Object.values(state.components).map(c => roomSettingsOf(c.component.settings)?.plan).filter(Boolean));
  return roomsOf(state, outputs as never, registry).filter(x => !owns.has(x.urn.split('#')[0].split('/').pop()) && !roomSettingsOf(state.components[x.component]?.component.settings));
}

/** Does any of these workspaces hold a house room to join? (offer "Join the house" only then; read once per workspace) */
const seen = new Map<string, Promise<boolean>>();
export async function anyHouseRooms(runtime: ProjectRuntime, registry: Registry, ws: string[]): Promise<boolean> {
  for (const id of ws) {
    if (!seen.has(id)) seen.set(id, runtime.readWorkspace(id).then(r => houseRoomsOf(r.state, r.outputs, registry).length > 0, () => false));
    if (await seen.get(id)) return true;
  }
  return false;
}
