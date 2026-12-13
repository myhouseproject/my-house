// "Bathroom fit-out" template (E21-F01-S01): Room sheet (reused when one already covers the room), Cladding,
// Furniture, Plumbing points, Lighting and the Bathroom façade – created and wired in ONE changeset
// (core.createComponent + core.connect, for runtime.transact). Types we do not own are created by type id only.
// Pure: no runtime access; port names are resolved from the registry manifests when one is given (so the plan
// keeps working while member types add ports), with the R2 defaults as fallback.
import type { ComponentId, Connector, Json, ProjectState } from '../../core/model';
import type { TypeRegistry } from '../../sdk';
import { MEMBER_TYPE, type MemberRole, TYPE_ID } from './model';
import { LAYER_OF } from '../../sdk';

export interface Source { component: ComponentId; port: string }
export interface FitOutOptions {
  room: string;                       // room id ('R07')
  roomUrn?: string;                   // full URN used for element filters (defaults to the id)
  rooms: Source;                      // RoomSet source (model or floor plan)
  level?: Source;                     // Geometry.Level source (floor plan) – doors and swings
  surfaces?: Source;                  // SurfaceSet source (model) – for cladding
  surfaceUrns?: string[];             // the room's surface URNs (element filter of the cladding input)
  products?: Source;                  // Library products
  locale?: 'pl' | 'en';
  folder?: string;
  /** Reuse this bathroom façade instead of creating one (template started from its editor). */
  bathroom?: ComponentId;
}
export interface FitOutPlan {
  label: string;
  commands: { type: string; target: string; payload: Json }[];
  created: Partial<Record<MemberRole | 'bathroom' | 'model' | 'catalog', ComponentId>>;
  reused: Partial<Record<MemberRole | 'bathroom', ComponentId>>;
  focus: ComponentId;
}

const DEFAULT_PORTS: Record<string, Record<string, string>> = {   // type → contract id → input port
  'myhouse.room': { RoomSet: 'rooms' }, 'myhouse.cladding': { SurfaceSet: 'surfaces', ProductRef: 'products' },
  'myhouse.furnishing': { RoomSet: 'rooms', 'Geometry.Level': 'level', ProductRef: 'products' },
  'myhouse.plumbing': { RoomSet: 'rooms', 'Geometry.Level': 'level', ServicePointSet: 'requests', PlacementSet: 'placements' },
  'myhouse.lighting': { RoomSet: 'rooms', 'Geometry.Level': 'level', ServicePointSet: 'requests', PlacementSet: 'placements', ProductRef: 'products' },
  [TYPE_ID]: { RoomSet: 'rooms', 'Geometry.Level': 'level', SurfaceSet: 'surfaces', PlacementSet: 'placements', FinishLayout: 'layout' },
};
const portFor = (registry: TypeRegistry | undefined, type: string, contract: string, prefer?: string): string | undefined => {
  const ins = registry?.get(type)?.manifest.ports.inputs;
  if (ins) return (ins.find(i => i.name === prefer && i.contract.startsWith(contract + '@')) ?? ins.find(i => i.contract.startsWith(contract + '@')))?.name;
  return prefer ?? DEFAULT_PORTS[type]?.[contract];
};
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';

/** Find an existing component of a type that already covers the room (element filter or room.yaml selection). */
export function findCovering(state: ProjectState, type: string, room: string, roomUrn?: string): ComponentId | undefined {
  const keys = new Set([room, roomUrn].filter(Boolean) as string[]);
  const hit = (u: string) => keys.has(u) || keys.has(u.split('#').pop()!);
  for (const lc of Object.values(state.components)) {
    if (lc.component.type.id !== type || lc.component.lifecycle.deleted) continue;
    if (lc.component.connectors.some(c => c.filter?.kind === 'elements' && c.filter.urns.some(hit))) return lc.component.id;
    const sel = (lc.parts['room.yaml'] as { room?: string | null } | undefined)?.room;
    if (sel && hit(sel)) return lc.component.id;
  }
  return undefined;
}

export function planBathroomFitOut(state: ProjectState, opts: FitOutOptions, registry?: TypeRegistry): FitOutPlan {
  const L = (opts.locale ?? 'pl') === 'pl';
  const ws = state.workspace.id, R = opts.room, filter = { kind: 'elements' as const, urns: [opts.roomUrn ?? R] };
  const taken = new Set(Object.keys(state.components));
  const commands: FitOutPlan['commands'] = [];
  const created: FitOutPlan['created'] = {}, reused: FitOutPlan['reused'] = {};
  // one room = one item (owner rule 2026-12-12): every part the set adds is a LAYER of the bathroom – named after it
  // ("Bathroom · Tiles") and marked with LAYER_OF, so the sidebar and the item list show one bathroom with its layers
  const bathName = opts.bathroom ? state.components[opts.bathroom]?.component.name ?? (L ? 'Łazienka' : 'Bathroom') : `${L ? 'Łazienka' : 'Bathroom'} ${R}`;
  const LAYER: Partial<Record<MemberRole | 'model', string>> = L
    ? { cladding: 'Płytki', furnishing: 'Wyposażenie', plumbing: 'Wod-kan', lighting: 'Elektryka', room: 'Karta pomieszczenia', model: 'Widok 3D' }
    : { cladding: 'Tiles', furnishing: 'Fixtures', plumbing: 'Plumbing', lighting: 'Lighting', room: 'Room sheet', model: '3D view' };
  const layers: { index: number; role: MemberRole | 'model' }[] = [];
  const make = (role: MemberRole | 'bathroom' | 'model' | 'catalog', type: string, name: string, plain = false): ComponentId => {
    const full = plain ? name : `${name} ${R}`;
    if (role !== 'bathroom' && role !== 'catalog') layers.push({ index: commands.length, role });
    let id = slug(plain ? name : `${name}-${R}`); for (let i = 2; taken.has(id); i++) id = `${slug(`${name}-${R}`)}-${i}`;
    taken.add(id); created[role] = id;
    const planned = registry ? !registry.get(type) : false;
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type, name: full, ...(opts.folder ? { folder: opts.folder } : {}), ...(planned ? { planned: true } : {}) } });
    return id;
  };
  const used = new Map<string, Set<string>>();
  const connect = (target: ComponentId, type: string, contract: string, source: Source | undefined, opt: { prefer?: string; filter?: Connector['filter']; policy?: Connector['policy'] } = {}) => {
    if (!source) return;
    const port = portFor(registry, type, contract, opt.prefer); if (!port) return;
    const ids = used.get(target) ?? new Set(state.components[target]?.component.connectors.map(c => c.id) ?? []);
    let kid = `c-${port}`; for (let i = 2; ids.has(kid); i++) kid = `c-${port}-${i}`;
    ids.add(kid); used.set(target, ids);
    const connector: Connector = { id: kid, target: { port }, source: { component: source.component, port: source.port }, policy: opt.policy ?? 'live', ...(opt.filter ? { filter: opt.filter } : {}) };
    commands.push({ type: 'core.connect', target: `${ws}/${target}`, payload: { connector: connector as unknown as Json } });
  };

  const existingRoom = findCovering(state, MEMBER_TYPE.room, R, opts.roomUrn);
  const room = existingRoom ?? make('room', MEMBER_TYPE.room, L ? 'Karta pomieszczenia' : 'Room sheet');
  if (existingRoom) reused.room = existingRoom; else connect(room, MEMBER_TYPE.room, 'RoomSet', opts.rooms, { filter });

  // usability round 3: a room on its own floor has no building model, so the tiles part had no surfaces ("no surfaces
  // yet", then an invented 2.4 × 1.8 m room). Make the room's 3D model from its floor plan, and the workspace Catalog
  // (basic products) when there is none, in the same changeset, so the tiles see the walls and floor that were drawn.
  let surfaces = opts.surfaces, products = opts.products;
  let model: ComponentId | undefined;
  if (!surfaces && opts.level) {
    // same id and folder as the room's "View in 3D" step (shell/rooms/steps.ts planRoomView), so that step finds it
    let id = opts.bathroom ? `${opts.bathroom}-3d` : slug(`3d-model-${R}`);
    for (let i = 2; taken.has(id); i++) id = opts.bathroom ? `${opts.bathroom}-3d-${i}` : `${slug(`3d-model-${R}`)}-${i}`;
    taken.add(id); created.model = model = id;
    layers.push({ index: commands.length, role: 'model' });
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type: 'myhouse.model', name: L ? 'Widok 3D' : '3D view', settings: { roomView: true }, ...(opts.folder ? { folder: opts.folder } : {}) } });
    // usability round 9: a room's 3D view opened as a closed box (fixtures hidden until "Cutaway") – it opens cut at 1.6 m
    commands.push({ type: 'model.setCut', target: `${ws}/${id}`, payload: { cut_mm: 1600 } });
    connect(id, 'myhouse.model', 'Geometry.Level', opts.level, { prefer: 'levels' });
    surfaces = { component: id, port: 'surfaces' };
  }
  if (!products) {
    products = { component: make('catalog', 'myhouse.library', L ? 'Katalog' : 'Catalog', true), port: 'products' };
    delete (commands.at(-1)!.payload as { folder?: string }).folder;   // the workspace Catalog serves every room: top level
  }
  const cl = make('cladding', MEMBER_TYPE.cladding, L ? 'Okładziny' : 'Cladding');
  connect(cl, MEMBER_TYPE.cladding, 'SurfaceSet', surfaces, { policy: 'review', ...(opts.surfaceUrns?.length ? { filter: { kind: 'elements', urns: opts.surfaceUrns } } : {}) });
  connect(cl, MEMBER_TYPE.cladding, 'ProductRef', products, { policy: 'pinned' });
  const fu = make('furnishing', MEMBER_TYPE.furnishing, L ? 'Wyposażenie' : 'Furniture');
  connect(fu, MEMBER_TYPE.furnishing, 'RoomSet', opts.rooms, { filter });
  connect(fu, MEMBER_TYPE.furnishing, 'Geometry.Level', opts.level);
  connect(fu, MEMBER_TYPE.furnishing, 'ProductRef', products, { policy: 'pinned' });
  if (model) connect(model, 'myhouse.model', 'PlacementSet', { component: fu, port: 'placements' }, { prefer: 'placements' });
  // usability round 7: the room's 3D view showed white walls – it now reads the tile layout too
  if (model) connect(model, 'myhouse.model', 'FinishLayout', { component: cl, port: 'layout' }, { prefer: 'finishes' });
  // usability round 3: the tiler's sheets show where the WC, basin and tray stand (the floor under the tray is not tiled)
  connect(cl, MEMBER_TYPE.cladding, 'PlacementSet', { component: fu, port: 'placements' }, { prefer: 'placements' });
  // usability round 3: the fixtures show on the floor plan they stand in (and on its printed sheet)
  if (opts.level) connect(opts.level.component, 'myhouse.floorplan', 'PlacementSet', { component: fu, port: 'placements' }, { prefer: 'placements' });
  // …and the floor tiles too (the plan draws the laid floor of the active option)
  if (opts.level) connect(opts.level.component, 'myhouse.floorplan', 'FinishLayout', { component: cl, port: 'layout' }, { prefer: 'finishes' });
  const services = (role: 'plumbing' | 'lighting', name: string) => {
    const id = make(role, MEMBER_TYPE[role], name);
    connect(id, MEMBER_TYPE[role], 'RoomSet', opts.rooms, { filter });
    connect(id, MEMBER_TYPE[role], 'Geometry.Level', opts.level);
    connect(id, MEMBER_TYPE[role], 'ServicePointSet', { component: fu, port: 'requests' }, { prefer: 'requests' });
    connect(id, MEMBER_TYPE[role], 'PlacementSet', { component: fu, port: 'placements' }, { prefer: 'placements' });
    return id;
  };
  const pl = services('plumbing', L ? 'Instalacje wod-kan' : 'Plumbing');
  const li = services('lighting', L ? 'Elektryka' : 'Lighting');

  const ba = opts.bathroom ?? make('bathroom', TYPE_ID, L ? 'Łazienka' : 'Bathroom');
  if (opts.bathroom) reused.bathroom = opts.bathroom;
  if (!opts.bathroom) { connect(ba, TYPE_ID, 'RoomSet', opts.rooms, { filter }); connect(ba, TYPE_ID, 'Geometry.Level', opts.level); }
  connect(ba, TYPE_ID, 'PlacementSet', { component: fu, port: 'placements' }, { prefer: 'placements' });
  connect(ba, TYPE_ID, 'ServicePointSet', { component: pl, port: 'points' }, { prefer: 'points' });
  connect(ba, TYPE_ID, 'ServicePointSet', { component: li, port: 'points' }, { prefer: 'points' });
  connect(ba, TYPE_ID, 'ServicePointSet', { component: fu, port: 'requests' }, { prefer: 'requests' });
  connect(ba, TYPE_ID, 'FinishLayout', { component: cl, port: 'layout' }, { prefer: 'layout' });
  commands.push({ type: 'bathroom.setScope', target: `${ws}/${ba}`, payload: { room: R, members: { furnishing: fu, plumbing: pl, lighting: li, cladding: cl, room } } });
  for (const { index, role } of layers) {
    const p = commands[index].payload as Record<string, Json>;
    p.name = `${bathName} · ${LAYER[role] ?? p.name}`;
    p.settings = { ...(p.settings as Record<string, Json> | undefined), [LAYER_OF]: ba };
  }
  return { label: L ? `Szablon „Łazienka – wykończenie” ${R}` : `Template “Bathroom fit-out” ${R}`, commands, created, reused, focus: ba };
}
