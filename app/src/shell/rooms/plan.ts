// Room bundles (owner request 2026-12-10): a room card creates the room on its own blank floor – a floor plan item
// "<Room> · walls" and the tool of the room kind, connected, in a folder named after the room – in ONE changeset.
// "Use a room you already have" rewires the tool to a room of another item (floor plan or 3D model) and moves the
// room's own empty floor plan to the recycle bin. Pure: returns commands for runtime.transact.
import type { ComponentId, Connector, Json, ProjectState } from '../../core/model';
import type { InputPortDecl, TypeRegistry } from '../../sdk/plugin';
import { LAYER_OF } from '../../sdk/layers';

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

/** The furniture or units of a tool show on a floor plan (plan.placements ← tool.placements), once. */
export function placementsOnPlan(state: ProjectState, registry: TypeRegistry, toolType: string, tool: ComponentId, plan: ComponentId): Cmd[] {
  // furniture/fixtures (PlacementSet) and floor tiles (FinishLayout) are drawn on the plan of their room
  const outs = registry.get(toolType)?.manifest.ports.outputs ?? [], ins = registry.get('myhouse.floorplan')?.manifest.ports.inputs ?? [];
  const cmds: Cmd[] = [];
  for (const [contract, port] of [['PlacementSet', 'placements'], ['FinishLayout', 'finishes']] as const) {
    const out = outs.find(o => contractId(o.contract) === contract);
    if (!out || !ins.some(i => i.name === port)) continue;
    const id = `c-${port}-${tool}`;
    if (state.components[plan]?.component.connectors.some(k => k.id === id || (k.target.port === port && k.source.component === tool))) continue;
    const connector: Connector = { id, target: { port }, source: { component: tool, port: out.name }, policy: 'live' };
    cmds.push({ type: 'core.connect', target: `${state.workspace.id}/${plan}`, payload: { connector: connector as unknown as Json } });
  }
  return cmds;
}

const outputsOf = (state: ProjectState, registry: TypeRegistry, cid: ComponentId) => registry.get(state.components[cid]?.component.type.id ?? '')?.manifest.ports.outputs ?? [];
/** The floor plan that feeds an item's level (for a room that comes from the 3D model). */
function feederPlan(state: ProjectState, registry: TypeRegistry, cid: ComponentId): ComponentId | undefined {
  return state.components[cid]?.component.connectors.find(k => outputsOf(state, registry, k.source.component).some(o => o.name === k.source.port && contractId(o.contract) === 'Geometry.Level'))?.source.component;
}
/** Connectors that make the given inputs read a chosen room: the room set from the chosen item (filtered to the room
 *  where the input allows it), other contracts (the level) from that item or the floor plan behind it. */
function roomConnectors(state: ProjectState, registry: TypeRegistry, inputs: InputPortDecl[], src: RoomSource, used: Set<string>): Connector[] {
  const out: Connector[] = [];
  for (const inp of inputs) {
    const c = contractId(inp.contract);
    const from = [src.component, feederPlan(state, registry, src.component)].filter((x): x is ComponentId => !!x)
      .map(cid => ({ cid, out: outputsOf(state, registry, cid).find(o => (cid === src.component && c === 'RoomSet' ? o.name === src.port : contractId(o.contract) === c)) }))
      .find(x => x.out);
    if (!from?.out) continue;
    let id = `c-${inp.name}`; for (let i = 2; used.has(id); i++) id = `c-${inp.name}-${i}`;
    used.add(id);
    // the chosen room only (review: kitchen and furniture took the whole floor and lost the pick)
    const filter = c === 'RoomSet' ? { kind: 'elements' as const, urns: [src.urn] } : undefined;
    out.push({ id, target: { port: inp.name }, source: { component: from.cid, port: from.out.name }, policy: 'live', ...(filter ? { filter } : {}) });
  }
  return out;
}

/** The item that asked for this one ("Create source" on an input) reads it. */
function consumerWiring(state: ProjectState, registry: TypeRegistry, toolType: string, tool: ComponentId, consumer?: { component: ComponentId; port: string; contract: string }): Cmd[] {
  if (!consumer) return [];
  const out = registry.get(toolType)?.manifest.ports.outputs.find(o => contractId(o.contract) === contractId(consumer.contract));
  if (!out) return [];
  const connector: Connector = { id: `c-${consumer.port}-${tool}`, target: { port: consumer.port }, source: { component: tool, port: out.name }, policy: 'live' };
  return [{ type: 'core.connect', target: `${state.workspace.id}/${consumer.component}`, payload: { connector: connector as unknown as Json } }];
}

/** Create a room of a kind: unique name ("Kitchen", "Kitchen 2"…), folder, own floor plan, tool, connectors. */
export function planNewRoom(state: ProjectState, registry: TypeRegistry, kind: { id: string; tool: string }, names: { room: string; walls: string; label: string; catalog?: string; model?: string }, opts: { source?: RoomSource; consumer?: { component: ComponentId; port: string; contract: string } } = {}): NewRoomPlan {
  const ws = state.workspace.id;
  const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
  const takenNames = new Set([...live.map(c => c.component.name), ...state.workspace.folders.map(f => f.name)]);
  let name = names.room;
  for (let i = 2; takenNames.has(name); i++) name = `${names.room} ${i}`;
  const ids = new Set([...Object.keys(state.components), ...state.workspace.folders.map(f => f.id)]);
  const uid = (base: string) => { let id = slug(base); for (let i = 2; ids.has(id); i++) id = `${slug(base)}-${i}`; ids.add(id); return id; };
  // no-duplication rule (owner 2026-12-12): a room of the house is referenced, never drawn a second time – the tool
  // reads the chosen room and no own floor plan is made
  if (opts.source) {
    const src = opts.source;
    const folder = uid(`${name}-room`), tool = uid(name);
    const commands: Cmd[] = [
      { type: 'core.createFolder', target: `${ws}/`, payload: { id: folder, name } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: tool, type: kind.tool, name, folder, settings: { [ROOM_SETTINGS]: { kind: kind.id, plan: '' } } } },
    ];
    const inputs = (registry.get(kind.tool)?.manifest.ports.inputs ?? []).filter(i => ['RoomSet', 'Geometry.Level'].includes(contractId(i.contract)));
    for (const k of roomConnectors(state, registry, inputs, src, new Set())) commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: k as unknown as Json } });
    // the house floor plan shows the room's furniture (it owns the walls, the tool owns the furniture)
    const plan = state.components[src.component]?.component.type.id === 'myhouse.floorplan' ? src.component : feederPlan(state, registry, src.component);
    if (plan) commands.push(...placementsOnPlan(state, registry, kind.tool, tool, plan));
    if (kind.tool === 'myhouse.room') commands.push({ type: 'room.selectRoom', target: `${ws}/${tool}`, payload: { room: src.urn } });
    commands.push(...catalogWiring(state, registry, tool, kind.tool, names.catalog ?? 'Catalog', ids));
    commands.push(...consumerWiring(state, registry, kind.tool, tool, opts.consumer));
    return { commands, tool, plan: '', name, label: names.label.replace('{room}', name) };
  }
  const folder = uid(`${name}-room`), plan = uid(`${name}-walls`), tool = uid(name);
  const walls = names.walls.replace('{room}', name);
  const commands: Cmd[] = [
    { type: 'core.createFolder', target: `${ws}/`, payload: { id: folder, name } },
    // the room's own walls (and its 3D view below) are layers of the room item (sdk/layers.ts)
    { type: 'core.createComponent', target: `${ws}/`, payload: { id: plan, type: 'myhouse.floorplan', name: walls, folder, settings: { levelName: name, [LAYER_OF]: tool } } },
    { type: 'core.createComponent', target: `${ws}/`, payload: { id: tool, type: kind.tool, name, folder, settings: { [ROOM_SETTINGS]: { kind: kind.id, plan } } } },
  ];
  // a tool that sees the room only through its surfaces (tiles) gets the room's 3D model, fed by the same walls
  const tIn = registry.get(kind.tool)?.manifest.ports.inputs ?? [];
  const surf = tIn.find(i => contractId(i.contract) === 'SurfaceSet');
  if (surf && !tIn.some(i => contractId(i.contract) === 'RoomSet')) {
    const model = uid(`${name}-3d`);
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: model, type: 'myhouse.model', name: (names.model ?? '{room} · 3D').replace('{room}', name), folder, settings: { [LAYER_OF]: tool, roomView: true } } });
    commands.push({ type: 'model.setCut', target: `${ws}/${model}`, payload: { cut_mm: 1600 } });   // round 9: open with the inside visible
    const lv = registry.get('myhouse.model')?.manifest.ports.inputs.find(i => contractId(i.contract) === 'Geometry.Level');
    if (lv) commands.push({ type: 'core.connect', target: `${ws}/${model}`, payload: { connector: { id: `c-${lv.name}`, target: { port: lv.name }, source: { component: plan, port: 'level' }, policy: 'live' } as unknown as Json } });
    commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: { id: `c-${surf.name}`, target: { port: surf.name }, source: { component: model, port: 'surfaces' }, policy: surf.defaultPolicy ?? 'live' } as unknown as Json } });
  }
  // wire every input of the tool that the floor plan can feed (rooms, level)
  const fp = registry.get('myhouse.floorplan')?.manifest, tm = registry.get(kind.tool)?.manifest;
  for (const inp of tm?.ports.inputs ?? []) {
    const out = fp?.ports.outputs.find(o => contractId(o.contract) === contractId(inp.contract));
    if (!out) continue;
    const connector: Connector = { id: `c-${inp.name}`, target: { port: inp.name }, source: { component: plan, port: out.name }, policy: 'live' };
    commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: connector as unknown as Json } });
  }
  // usability round 3: the furniture or kitchen units of the room show on its own floor plan
  commands.push(...placementsOnPlan(state, registry, kind.tool, tool, plan));
  commands.push(...catalogWiring(state, registry, tool, kind.tool, names.catalog ?? 'Catalog', ids));
  commands.push(...consumerWiring(state, registry, kind.tool, tool, opts.consumer));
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
  // replace what the own floor plan fed; once the room already uses another item (no own plan), replace its room and level
  const replaced = new Set<string>();
  const levelPorts = new Set((tm?.ports.inputs ?? []).filter(i => contractId(i.contract) === 'Geometry.Level').map(i => i.name));
  for (const k of lc.component.connectors) {
    if (own ? k.source.component !== own : k.target.port !== 'rooms' && !levelPorts.has(k.target.port)) continue;
    commands.push({ type: 'core.disconnect', target: `${ws}/${tool}`, payload: { connectorId: k.id } });
    replaced.add(k.target.port);
  }
  const used = new Set(lc.component.connectors.map(k => k.id));
  const inputs = (tm?.ports.inputs ?? []).filter(inp => (replaced.has(inp.name) || inp.name === 'rooms')
    && !lc.component.connectors.some(k => k.target.port === inp.name && !replaced.has(k.target.port)));
  for (const connector of roomConnectors(state, registry, inputs, src, used)) commands.push({ type: 'core.connect', target: `${ws}/${tool}`, payload: { connector: connector as unknown as Json } });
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

// ---------- no item without a room (owner 2026-12-12: "it should not let me create it, give me a button") ----------
/** The input through which an interior or services item stands in a room: its room set, or (tiles) its surfaces.
 *  Undefined for items that do not live in a room (plans, plot, documents, catalog…). */
export function roomInputOf(registry: TypeRegistry, type: string): InputPortDecl | undefined {
  const m = registry.get(type)?.manifest;
  if (!m || (m.category !== 'interiors' && m.category !== 'services')) return undefined;
  return m.ports.inputs.find(i => contractId(i.contract) === 'RoomSet') ?? m.ports.inputs.find(i => contractId(i.contract) === 'SurfaceSet');
}
/** The room kind an item starts with when "Create room walls" makes its room (sizes and inspirations follow it). */
export function kindForTool(type: string): { id: string; tool: string } {
  return { id: type === 'myhouse.kitchen' ? 'kitchen' : type === 'myhouse.bathroom' ? 'bathroom' : 'room', tool: type };
}
/** A tiles item sees rooms through a 3D model's surfaces. Created next to floor plans that have no model yet, it gets
 *  one model fed by every floor plan, so the tiles lie on the drawn walls instead of a room typed a second time.
 *  An existing model is used as it is. Pure: commands for runtime.transact. */
export function surfacesWiring(state: ProjectState, registry: TypeRegistry, item: ComponentId, itemType: string, modelName: string): Cmd[] {
  const ws = state.workspace.id;
  const inputs = registry.get(itemType)?.manifest.ports.inputs ?? [];
  const surf = inputs.find(i => contractId(i.contract) === 'SurfaceSet');
  if (!roomInputOf(registry, itemType) || !surf || inputs.some(i => contractId(i.contract) === 'RoomSet')) return [];
  if (state.components[item]?.component.connectors.some(k => k.target.port === surf.name)) return [];
  const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
  const commands: Cmd[] = [];
  let model = live.find(c => c.component.type.id === 'myhouse.model')?.component.id;
  if (!model) {
    const plans = live.filter(c => c.component.type.id === 'myhouse.floorplan').map(c => c.component.id);
    if (!plans.length) return [];
    const ids = new Set(Object.keys(state.components));
    let id = slug(modelName); for (let i = 2; ids.has(id); i++) id = `${slug(modelName)}-${i}`;
    model = id;
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type: 'myhouse.model', name: modelName } });
    const lv = registry.get('myhouse.model')?.manifest.ports.inputs.find(i => contractId(i.contract) === 'Geometry.Level');
    if (lv) plans.forEach((p, i) => commands.push({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: i ? `c-${lv.name}-${i + 1}` : `c-${lv.name}`, target: { port: lv.name }, source: { component: p, port: 'level' }, policy: 'live' } as unknown as Json } }));
  }
  commands.push({ type: 'core.connect', target: `${ws}/${item}`, payload: { connector: { id: `c-${surf.name}`, target: { port: surf.name }, source: { component: model, port: 'surfaces' }, policy: surf.defaultPolicy ?? 'live' } as unknown as Json } });
  return commands;
}
/** Logical items (2026-12-12): they work with no walls – the electrical scheme (board, circuits, points) is drawn up
 *  before any plan, and its points are placed in rooms later. They are not blocked by the "no room" guard. */
export const LOGICAL_ITEMS = new Set(['myhouse.lighting']);
/** Is there a room (or surfaces) in the workspace that an item of this type could stand in? */
export function hasRoomFor(state: ProjectState, registry: TypeRegistry, itemType: string): boolean {
  if (!roomInputOf(registry, itemType) || LOGICAL_ITEMS.has(itemType)) return true;
  return Object.values(state.components).some(c => !c.component.lifecycle.deleted
    && (registry.get(c.component.type.id)?.manifest.ports.outputs ?? []).some(o => ['RoomSet', 'SurfaceSet'].includes(contractId(o.contract))));
}
/** Does a floor plan other than the room's own (and not another room's own) have rooms? Then "Join the house" helps. */
export function houseHasRooms(state: ProjectState, outputs: Record<string, Record<string, unknown> | undefined>, own: ComponentId): boolean {
  const owns = new Set(Object.values(state.components).map(c => roomSettingsOf(c.component.settings)?.plan).filter(Boolean));
  return Object.values(state.components).some(c => !c.component.lifecycle.deleted && c.component.type.id === 'myhouse.floorplan'
    && c.component.id !== own && !owns.has(c.component.id)
    && ((outputs[c.component.id]?.rooms as { rooms?: unknown[] } | undefined)?.rooms?.length ?? 0) > 0);
}
/** Furniture, units or fixtures of an item made from "New item" show on the floor plan(s) its room comes from
 *  (the plan itself, or every floor plan behind the 3D model it reads rooms from). Each plan draws only the placements
 *  in its own rooms. Without it a kitchen read from the building model never appeared on the house plan. */
export function placementsWiring(state: ProjectState, registry: TypeRegistry, item: ComponentId, itemType: string): Cmd[] {
  const ri = roomInputOf(registry, itemType);
  if (!ri) return [];
  const src = state.components[item]?.component.connectors.find(k => k.target.port === ri.name)?.source.component;
  if (!src) return [];
  const isPlan = (cid: ComponentId) => state.components[cid]?.component.type.id === 'myhouse.floorplan';
  const plans = isPlan(src) ? [src] : [...new Set((state.components[src]?.component.connectors ?? [])
    .filter(k => isPlan(k.source.component) && outputsOf(state, registry, k.source.component).some(o => o.name === k.source.port && contractId(o.contract) === 'Geometry.Level'))
    .map(k => k.source.component))];
  return plans.flatMap(p => placementsOnPlan(state, registry, itemType, item, p));
}
/** Another room's tool (kitchen, furniture, tiles…): its outputs belong to its own room, so a new room item never
 *  picks them up by default (a bathroom made in a house took "Fixtures from: Kitchen" and its set then failed). */
export function isRoomTool(state: ProjectState, registry: TypeRegistry, cid: ComponentId): boolean {
  return !!roomInputOf(registry, state.components[cid]?.component.type.id ?? '');
}
/** Another room tool is a fitting default source only when it reads the same source and that source holds a single
 *  room (a one-room flat: plumbing reads the furniture's requests). With several rooms a bathroom must never pick up
 *  the kitchen's fixtures. */
export function sameRoomTool(state: ProjectState, registry: TypeRegistry, outputs: Record<string, Record<string, unknown> | undefined>, cid: ComponentId, roomsSource: ComponentId | undefined): boolean {
  const ri = roomInputOf(registry, state.components[cid]?.component.type.id ?? '');
  const src = ri && state.components[cid]?.component.connectors.find(x => x.target.port === ri.name)?.source.component;
  if (!src || src !== roomsSource) return false;
  const rooms = (outputs[src]?.rooms as { rooms?: unknown[] } | undefined)?.rooms;
  return Array.isArray(rooms) && rooms.length === 1;
}
