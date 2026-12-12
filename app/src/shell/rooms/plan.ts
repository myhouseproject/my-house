// Room bundles (owner request 2026-12-10): a room card creates the room on its own blank floor – a floor plan item
// "<Room> · walls" and the tool of the room kind, connected, in a folder named after the room – in ONE changeset.
// "Use a room you already have" rewires the tool to a room of another item (floor plan or 3D model) and moves the
// room's own empty floor plan to the recycle bin. Pure: returns commands for runtime.transact.
import type { ComponentId, Connector, Json, ProjectState } from '../../core/model';
import type { TypeRegistry } from '../../sdk/plugin';
import type { RoomKind } from './kinds';

/** Settings key on the room's tool: the kind of room and the id of its own floor plan. */
export const ROOM_SETTINGS = 'myhouse.room';
export interface RoomSettings { kind: string; plan: ComponentId }
export function roomSettingsOf(settings: Record<string, Json> | undefined): RoomSettings | undefined {
  const v = settings?.[ROOM_SETTINGS] as Record<string, unknown> | undefined;
  return v && typeof v === 'object' && typeof v.kind === 'string' && typeof v.plan === 'string' ? { kind: v.kind, plan: v.plan } : undefined;
}

type Cmd = { type: string; target: string; payload: Json };
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'room';
const contractId = (c: string) => c.split('@')[0];

export interface NewRoomPlan { commands: Cmd[]; tool: ComponentId; plan: ComponentId; name: string; label: string }

/** Create a room of a kind: unique name ("Kitchen", "Kitchen 2"…), folder, own floor plan, tool, connectors. */
export function planNewRoom(state: ProjectState, registry: TypeRegistry, kind: RoomKind, names: { room: string; walls: string; label: string; catalog?: string }): NewRoomPlan {
  const ws = state.workspace.id;
  const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
  const takenNames = new Set([...live.map(c => c.component.name), ...state.workspace.folders.map(f => f.name)]);
  let name = names.room;
  for (let i = 2; takenNames.has(name); i++) name = `${names.room} ${i}`;
  const ids = new Set([...Object.keys(state.components), ...state.workspace.folders.map(f => f.id)]);
  const uid = (base: string) => { let id = slug(base); for (let i = 2; ids.has(id); i++) id = `${slug(base)}-${i}`; ids.add(id); return id; };
  const folder = uid(`${name}-room`), plan = uid(`${name}-walls`), tool = uid(name);
  const walls = names.walls.replace('{room}', name);
  const commands: Cmd[] = [
    { type: 'core.createFolder', target: `${ws}/`, payload: { id: folder, name } },
    { type: 'core.createComponent', target: `${ws}/`, payload: { id: plan, type: 'myhouse.floorplan', name: walls, folder, settings: { levelName: name } } },
    { type: 'core.createComponent', target: `${ws}/`, payload: { id: tool, type: kind.tool, name, folder, settings: { [ROOM_SETTINGS]: { kind: kind.id, plan } } } },
  ];
  // wire every input of the tool that the floor plan can feed (rooms, level)
  const fp = registry.get('myhouse.floorplan')?.manifest, tm = registry.get(kind.tool)?.manifest;
  for (const inp of tm?.ports.inputs ?? []) {
    const out = fp?.ports.outputs.find(o => contractId(o.contract) === contractId(inp.contract));
    if (!out) continue;
    const connector: Connector = { id: `c-${inp.name}`, target: { port: inp.name }, source: { component: plan, port: out.name }, policy: 'live' };
    commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: connector as unknown as Json } });
  }
  // usability round 3: the furniture or kitchen units of the room show on its own floor plan
  if (registry.get(kind.tool)?.manifest.ports.outputs.some(o => o.name === 'placements' && contractId(o.contract) === 'PlacementSet')
    && registry.get('myhouse.floorplan')?.manifest.ports.inputs.some(i => i.name === 'placements')) {
    const connector: Connector = { id: `c-placements-${tool}`, target: { port: 'placements' }, source: { component: tool, port: 'placements' }, policy: 'live' };
    commands.push({ type: 'core.connect', target: `${ws}/${plan}`, payload: { connector: connector as unknown as Json } });
  }
  commands.push(...catalogWiring(state, registry, tool, kind.tool, names.catalog ?? 'Catalog', ids));
  return { commands, tool, plan, name, label: names.label.replace('{room}', name) };
}

/** Usability round 2: tiles, fixtures and units come from the workspace's Catalog. First-time testers met an empty
 *  tile list ("Nothing matches") because a new workspace has no Catalog until someone finds "Start with the basic
 *  catalog" on another page. A new item that takes products is wired to the workspace's Catalog, and the Catalog is
 *  created (with the basic products) when there is none. Pure: commands for the same changeset. */
export function catalogWiring(state: ProjectState, registry: TypeRegistry, item: ComponentId, itemType: string, catalogName: string, taken?: Set<string>): Cmd[] {
  const ws = state.workspace.id;
  const libOut = registry.get(LIBRARY)?.manifest.ports.outputs ?? [];
  // products only: wall types and patterns have built-in defaults, and a floor plan should not change under the person
  const inputs = (registry.get(itemType)?.manifest.ports.inputs ?? []).filter(i => libOut.some(o => o.name === 'products' && contractId(o.contract) === contractId(i.contract)));
  if (!inputs.length || itemType === LIBRARY) return [];
  const commands: Cmd[] = [];
  let lib = Object.values(state.components).find(c => !c.component.lifecycle.deleted && c.component.type.id === LIBRARY)?.component.id;
  if (!lib) {
    const ids = taken ?? new Set(Object.keys(state.components));
    let id = slug(catalogName); for (let i = 2; ids.has(id); i++) id = `${slug(catalogName)}-${i}`; ids.add(id);
    lib = id;
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type: LIBRARY, name: catalogName } });
  }
  const used = new Set(state.components[item]?.component.connectors.map(k => k.target.port) ?? []);
  for (const inp of inputs) {
    if (used.has(inp.name)) continue;
    const out = libOut.find(o => contractId(o.contract) === contractId(inp.contract))!;
    const connector: Connector = { id: `c-${inp.name}`, target: { port: inp.name }, source: { component: lib, port: out.name }, policy: inp.defaultPolicy ?? 'live' };   // the input's own refresh (kitchen, costs… pin prices)
    commands.push({ type: 'core.connect', target: `${ws}/${item}`, payload: { connector: connector as unknown as Json } });
  }
  return commands;
}
const LIBRARY = 'myhouse.library';

/** Does the room's own floor plan have anything drawn yet? */
export function planIsEmpty(state: ProjectState, plan: ComponentId): boolean {
  const lc = state.components[plan];
  if (!lc || lc.component.lifecycle.deleted) return false;
  const walls = (lc.parts['walls.yaml'] as { walls?: unknown[] } | undefined)?.walls ?? [];
  const rooms = (lc.parts['rooms.yaml'] as { rooms?: unknown[] } | undefined)?.rooms ?? [];
  return !walls.length && !rooms.length;
}

export interface RoomSource { component: ComponentId; port: string; urn: string; id: string }

/** Point the room's tool at a room of another item: replace the connectors its own floor plan fed, add the same
 *  contracts from the chosen item (or, for the level, from the floor plan behind it), filter to the room where the
 *  input allows it, and move the own floor plan to the recycle bin when nothing was drawn on it. */
export function planUseRoom(state: ProjectState, registry: TypeRegistry, tool: ComponentId, src: RoomSource): Cmd[] {
  const ws = state.workspace.id, lc = state.components[tool];
  if (!lc) throw new Error(`No item ${tool}`);
  const own = roomSettingsOf(lc.component.settings)?.plan;
  const tm = registry.get(lc.component.type.id)?.manifest;
  const commands: Cmd[] = [];
  const outputsOf = (cid: ComponentId) => registry.get(state.components[cid]?.component.type.id ?? '')?.manifest.ports.outputs ?? [];
  // the floor plan that feeds a model (for the level when the room comes from the 3D model)
  const feeder = (cid: ComponentId) => state.components[cid]?.component.connectors.find(k => outputsOf(k.source.component).some(o => o.name === k.source.port && contractId(o.contract) === 'Geometry.Level'))?.source.component;
  // replace what the own floor plan fed; once the room already uses another item (no own plan), replace its room and level
  const replaced = new Set<string>();
  const levelPorts = new Set((tm?.ports.inputs ?? []).filter(i => contractId(i.contract) === 'Geometry.Level').map(i => i.name));
  for (const k of lc.component.connectors) {
    if (own ? k.source.component !== own : k.target.port !== 'rooms' && !levelPorts.has(k.target.port)) continue;
    commands.push({ type: 'core.disconnect', target: `${ws}/${tool}`, payload: { connectorId: k.id } });
    replaced.add(k.target.port);
  }
  const used = new Set(lc.component.connectors.map(k => k.id));
  for (const inp of tm?.ports.inputs ?? []) {
    if (!replaced.has(inp.name) && inp.name !== 'rooms') continue;
    if (lc.component.connectors.some(k => k.target.port === inp.name && !replaced.has(k.target.port))) continue;
    const c = contractId(inp.contract);
    const from = [src.component, feeder(src.component)].filter((x): x is ComponentId => !!x)
      .map(cid => ({ cid, out: outputsOf(cid).find(o => (cid === src.component && c === 'RoomSet' ? o.name === src.port : contractId(o.contract) === c)) }))
      .find(x => x.out);
    if (!from?.out) continue;
    let id = `c-${inp.name}`; for (let i = 2; used.has(id); i++) id = `c-${inp.name}-${i}`;
    used.add(id);
    const filter = c === 'RoomSet' && inp.filter === 'elements' ? { kind: 'elements' as const, urns: [src.urn] } : undefined;
    const connector: Connector = { id, target: { port: inp.name }, source: { component: from.cid, port: from.out.name }, policy: 'live', ...(filter ? { filter } : {}) };
    commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: connector as unknown as Json } });
  }
  // room sheets keep the choice in room.yaml too (an input without an element filter shows every room)
  if (lc.component.type.id === 'myhouse.room') commands.push({ type: 'room.selectRoom', target: `${ws}/${tool}`, payload: { room: src.urn } });
  if (own && planIsEmpty(state, own)) commands.push({ type: 'core.deleteComponent', target: `${ws}/${own}`, payload: {} });
  commands.push({ type: 'core.updateSettings', target: `${ws}/${tool}`, payload: { settings: { [ROOM_SETTINGS]: { kind: roomSettingsOf(lc.component.settings)?.kind ?? 'room', plan: '' } } } });
  return commands;
}

// ---------- inspiration lock (feature 7) – here, not in inspirations.ts, so the editor host stays small ----------
/** The inspiration a room is locked to (undefined = free to edit). */
export function lockedTo(settings: Record<string, Json> | undefined): string | undefined {
  const v = settings?.[ROOM_SETTINGS] as { locked?: unknown } | undefined;
  return v && typeof v.locked === 'string' && v.locked ? v.locked : undefined;
}
/** Display name of the inspiration a room is locked to (stored with the lock), in a language. */
export function lockedName(settings: Record<string, Json> | undefined, locale: 'pl' | 'en'): string | undefined {
  const v = settings?.[ROOM_SETTINGS] as { locked?: unknown; lockedName?: Record<string, unknown> } | undefined;
  const n = v?.lockedName?.[locale] ?? v?.lockedName?.en;
  return typeof n === 'string' ? n : lockedTo(settings);
}
/** Unlock: the same settings without `locked`. */
export function unlockCommand(ws: string, tool: string, settings: Record<string, Json> | undefined): { type: string; target: string; payload: Json } {
  const { locked: _l, lockedName: _n, ...rest } = (settings?.[ROOM_SETTINGS] ?? {}) as Record<string, Json>;
  return { type: 'core.updateSettings', target: `${ws}/${tool}`, payload: { settings: { [ROOM_SETTINGS]: rest } } };
}
