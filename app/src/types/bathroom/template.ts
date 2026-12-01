// "Bathroom fit-out" template (E21-F01-S01): Room sheet (reused when one already covers the room), Cladding,
// Furniture, Plumbing points, Lighting and the Bathroom façade – created and wired in ONE changeset
// (core.createComponent + core.connect, for runtime.transact). Types we do not own are created by type id only.
// Pure: no runtime access; port names are resolved from the registry manifests when one is given (so the plan
// keeps working while member types add ports), with the R2 defaults as fallback.
import type { ComponentId, Connector, Json, ProjectState } from '../../core/model';
import type { TypeRegistry } from '../../sdk';
import { MEMBER_TYPE, type MemberRole, TYPE_ID } from './model';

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
  created: Partial<Record<MemberRole | 'bathroom', ComponentId>>;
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
  const make = (role: MemberRole | 'bathroom', type: string, name: string): ComponentId => {
    let id = slug(`${name}-${R}`); for (let i = 2; taken.has(id); i++) id = `${slug(`${name}-${R}`)}-${i}`;
    taken.add(id); created[role] = id;
    const planned = registry ? !registry.get(type) : false;
    commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id, type, name: `${name} ${R}`, ...(opts.folder ? { folder: opts.folder } : {}), ...(planned ? { planned: true } : {}) } });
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

  const cl = make('cladding', MEMBER_TYPE.cladding, L ? 'Okładziny' : 'Cladding');
  connect(cl, MEMBER_TYPE.cladding, 'SurfaceSet', opts.surfaces, { policy: 'review', ...(opts.surfaceUrns?.length ? { filter: { kind: 'elements', urns: opts.surfaceUrns } } : {}) });
  connect(cl, MEMBER_TYPE.cladding, 'ProductRef', opts.products, { policy: 'pinned' });
  const fu = make('furnishing', MEMBER_TYPE.furnishing, L ? 'Wyposażenie' : 'Furniture');
  connect(fu, MEMBER_TYPE.furnishing, 'RoomSet', opts.rooms, { filter });
  connect(fu, MEMBER_TYPE.furnishing, 'Geometry.Level', opts.level);
  connect(fu, MEMBER_TYPE.furnishing, 'ProductRef', opts.products, { policy: 'pinned' });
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
  return { label: L ? `Szablon „Łazienka – wykończenie” ${R}` : `Template “Bathroom fit-out” ${R}`, commands, created, reused, focus: ba };
}
