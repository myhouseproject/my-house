// Inspiration rooms (room planner feature 7): finished rooms – a shape with sizes, a style and a furnishing set –
// that start a room in one step. Applying one builds the walls on the room's own floor (specCommands) and fills the
// room's tool (furniture items or kitchen runs) in the SAME changeset, then locks the room: its editors open
// read-only with an "Unlock to change" banner, so the inspiration is kept as it was until the person decides to change
// it. Unlock is one settings change and stays in History.
// Items are placed by wall index (A = 0, clockwise from the top-left) and an offset from the wall's middle, so the
// layouts are independent of which end of a wall the floor plan measures from. Pure: no runtime, no React.
import type { Json } from '../../core/model';
import type { RoomKindId } from './kinds';
import { ROOM_SETTINGS, type RoomSettings } from './plan';
export { lockedTo, unlockCommand } from './plan';
import { defaultSpec, outline, specCommands, wallsOf, type Cmd, type RoomSpec, type ShapeId } from './shapes';

export type UnitT = 'base' | 'drawers' | 'sink' | 'hob' | 'oven' | 'dishwasher' | 'fridge' | 'tall' | 'filler' | 'wall' | 'hood';
export interface ItemDef { key: string; wall?: number; off?: number; fit?: true; centre?: true }
export interface RunDef { wall: number; /** mm from the wall's start; left out: centred */ start?: number; base: [UnitT, number][]; upper: [UnitT, number][] }

export interface Inspiration {
  id: string;
  kind: RoomKindId;
  name: { pl: string; en: string };
  lead: { pl: string; en: string };
  style?: string;
  shape: ShapeId; size: [number, number]; ceiling?: number;
  /** Left out: the default door and window of the shape (defaultSpec). */
  door?: { wall: number; width: number }; window?: { wall: number; width: number; sill: number };
  items?: ItemDef[];
  runs?: RunDef[];
}

export const INSPIRATIONS: Inspiration[] = [
  { id: 'scandi-bedroom', kind: 'bedroom', style: 'scandinavian', name: { pl: 'Skandynawska sypialnia', en: 'Scandinavian bedroom' }, lead: { pl: 'Łóżko 160 między szafkami nocnymi, szafa wnękowa na całą ścianę', en: 'Bed 160 between bedside tables, a full-wall built-in wardrobe' },
    shape: 'rect', size: [4000, 3800], door: { wall: 3, width: 900 }, window: { wall: 1, width: 1500, sill: 900 },
    items: [{ key: 'generic:bed-160', wall: 0 }, { key: 'generic:bedside', wall: 0, off: -1075 }, { key: 'generic:bedside', wall: 0, off: 1075 }, { key: 'generic:builtin-wardrobe', wall: 2, fit: true }] },
  { id: 'japandi-living', kind: 'living', style: 'japandi', name: { pl: 'Salon japandi', en: 'Japandi living room' }, lead: { pl: 'Sofa naprzeciw ściany TV w zabudowie, obraz nad sofą', en: 'Sofa facing a built-in TV wall, a picture above the sofa' },
    shape: 'rect', size: [5500, 4500], door: { wall: 2, width: 900 }, window: { wall: 0, width: 2400, sill: 600 },
    items: [{ key: 'generic:sofa', wall: 3 }, { key: 'generic:picture', wall: 3 }, { key: 'generic:builtin-tv-wall', wall: 1 }] },
  { id: 'modern-kitchen', kind: 'kitchen', style: 'modern', name: { pl: 'Nowoczesna kuchnia na dwóch ścianach', en: 'Modern two-wall kitchen' }, lead: { pl: 'Lodówka i piekarnik w słupkach, zlew i płyta naprzeciw', en: 'Fridge and oven in tall units, sink and hob opposite' },
    shape: 'rect', size: [3600, 3000], door: { wall: 2, width: 900 }, window: { wall: 0, width: 1200, sill: 1050 },
    runs: [
      { wall: 3, base: [['fridge', 600], ['oven', 600], ['drawers', 600], ['base', 600]], upper: [['filler', 1200], ['wall', 600], ['wall', 600]] },
      { wall: 1, base: [['sink', 800], ['dishwasher', 600], ['hob', 600], ['drawers', 600]], upper: [['wall', 800], ['wall', 600], ['hood', 600], ['wall', 600]] },
    ] },
  { id: 'kids-room', kind: 'kids', style: 'boho', name: { pl: 'Pokój dziecka', en: "Kids' room" }, lead: { pl: 'Łóżko 90 pod ścianą, biurko z półką', en: 'Single bed against a wall, a desk with a shelf' },
    shape: 'rect', size: [3800, 3200], door: { wall: 2, width: 800 }, window: { wall: 0, width: 1200, sill: 900 },
    items: [{ key: 'generic:bed-90', wall: 3 }, { key: 'generic:desk', wall: 1 }, { key: 'generic:shelf', wall: 1 }] },
  { id: 'home-office', kind: 'office', style: 'industrial', name: { pl: 'Gabinet', en: 'Home office' }, lead: { pl: 'Biurko pod oknem, regał w zabudowie na całą ścianę', en: 'Desk under the window, a full-wall built-in bookcase' },
    shape: 'rect', size: [3500, 3000], door: { wall: 2, width: 800 }, window: { wall: 0, width: 1500, sill: 900 },
    items: [{ key: 'generic:desk', wall: 0 }, { key: 'generic:builtin-bookcase', wall: 3, fit: true }] },
  { id: 'scandi-dining', kind: 'dining', style: 'scandinavian', name: { pl: 'Jadalnia', en: 'Dining room' }, lead: { pl: 'Stół 160 na środku, obraz na ścianie', en: 'Table 160 in the middle, a picture on the wall' },
    shape: 'rect', size: [4000, 3500], door: { wall: 2, width: 900 }, window: { wall: 0, width: 1800, sill: 900 },
    items: [{ key: 'generic:table', centre: true }, { key: 'generic:picture', wall: 1 }] },
];

export const inspirationById = (id: string | undefined) => (id ? INSPIRATIONS.find(x => x.id === id) : undefined);
export const inspirationsFor = (kind: string | undefined) => INSPIRATIONS.filter(x => !kind || x.kind === kind);

/** The room spec of an inspiration (named after the room). */
export function inspirationSpec(x: Inspiration, name: string): RoomSpec {
  const d = defaultSpec(name, x.shape, x.size, x.ceiling ?? 2600);
  return { ...d, door: x.door ?? d.door, window: x.window ?? d.window };
}

/** Item sizes of the generic catalogue the layouts need (width only: for centring and fitting). */
export type Sizes = Record<string, { w: number; d: number; h: number }>;

/** Commands that build the inspiration: walls on the own floor plan, the tool's content, the style and the lock.
 *  `sizes` = the tool's catalogue sizes (Furniture's generic catalogue); unknown keys are skipped. */
export function inspirationCommands(x: Inspiration, o: { ws: string; plan: string; tool: string; toolType: string; name: string; settings: RoomSettings; sizes: Sizes; taken?: string[]; lock?: boolean }): Cmd[] {
  const used = new Set(o.taken ?? []);
  const uid = (prefix: string) => { let i = 1; while (used.has(`${prefix}${i}`)) i++; used.add(`${prefix}${i}`); return `${prefix}${i}`; };
  const spec = inspirationSpec(x, o.name);
  const target = `${o.ws}/${o.tool}`;
  const cmds: Cmd[] = specCommands(spec, `${o.ws}/${o.plan}`);
  const walls = wallsOf(spec);
  const host = (wall: number, u: number) => ({ wall: `W${wall + 1}`, onWall: `W${wall + 1}`, u: Math.round(u), from: 'start', gap: 0 });
  if (o.toolType === 'myhouse.furnishing' && x.items) {
    if (x.style) cmds.push({ type: 'furnishing.setSettings', target, payload: { style: x.style } });
    for (const it of x.items) {
      const size = o.sizes[it.key]; if (!size) continue;
      const id = uid('F');
      if (it.centre) {
        const pts = outline(spec), cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        cmds.push({ type: 'furnishing.place', target, payload: { id, product: it.key, room: 'R01', at: [Math.round(cx), Math.round(cy)], rot: 0, status: 'project' } });
        continue;
      }
      const len = walls[it.wall ?? 0].length;
      if (it.fit) cmds.push({ type: 'furnishing.place', target, payload: { id, product: it.key, room: 'R01', host: host(it.wall ?? 0, len / 2), rot: 0, status: 'project', size: { ...size, w: len }, fit: 'wall' } });
      else cmds.push({ type: 'furnishing.place', target, payload: { id, product: it.key, room: 'R01', host: host(it.wall ?? 0, len / 2 + (it.off ?? 0)), rot: 0, status: 'project' } });
    }
  }
  if (o.toolType === 'myhouse.kitchen' && x.runs) {
    if (x.style) cmds.push({ type: 'kitchen.setSettings', target, payload: { style: x.style } });
    x.runs.forEach(r => {
      const run = uid('C'), len = walls[r.wall].length, total = r.base.reduce((s, [, w]) => s + w, 0);
      cmds.push({ type: 'kitchen.addRun', target, payload: { id: run, room: 'R01', wall: `W${r.wall + 1}`, onWall: `W${r.wall + 1}`, start: r.start ?? Math.max(0, Math.round((len - total) / 2)) } });
      for (const [type, width] of r.base) cmds.push({ type: 'kitchen.insertUnit', target, payload: { run, type, width, id: uid('D'), row: 'base' } });
      for (const [type, width] of r.upper) cmds.push({ type: 'kitchen.insertUnit', target, payload: { run, type, width, id: uid('G'), row: 'upper' } });
    });
  }
  if (o.lock !== false) cmds.push({ type: 'core.updateSettings', target, payload: { settings: { [ROOM_SETTINGS]: { ...o.settings, locked: x.id, lockedName: x.name } as unknown as Json } } });
  return cmds;
}
