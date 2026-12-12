// Owner rule "nothing is duplicated" (2026-12-12): a room started in a workspace of its own joins a house that lives
// in ANOTHER workspace. Step 1 (this module) copies the room's items into the house workspace – the room tool, its own
// floor plan, the items of its set and the 3D views of its own walls – with ids and element URNs rewritten; Catalog
// products it uses are merged into the house's Catalog (one Catalog per house). Step 2 is the ordinary "Join the
// house" (join.ts), which moves everything onto the house room and bins the room's own walls. The room's old workspace
// is left untouched (nothing is deleted without the person); the dialog says it can be deleted afterwards.
import type { ComponentId, Json, ProjectState } from '../../core/model';
import { ROOM_SETTINGS, roomSettingsOf } from './plan';

type Cmd = { type: string; target: string; payload: Json };
export interface BringPlan { commands: Cmd[]; tool: ComponentId; brought: ComponentId[] }

const idOf = (c: unknown) => (typeof c === 'string' ? c.split('/').pop()! : (c as { id?: string })?.id ?? '');
const live = (s: ProjectState) => Object.values(s.components).filter(c => !c.component.lifecycle.deleted);

/** Which items of `src` belong to the room of `tool`: the tool, its own floor plan, the items in its folder, and every
 *  item that reads only from those (its 3D views). Catalogs are not brought when the house has one. */
export function roomItems(src: ProjectState, tool: ComponentId): ComponentId[] {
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
  const items = roomItems(src, tool);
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
      const lib = Object.values(l.parts)[0];
      if (lib) commands.push({ type: 'library.import', target: `${tws}/${tgtLib}`, payload: { library: lib as Json, mode: 'merge' } as Json });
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
