// Kitchen – cabinet runs along a wall surface: modular units in a base row and an upper row, worktop generated.
import { z } from 'zod';

export const PART = 'kitchen.yaml';
export const TYPE_ID = 'myhouse.kitchen';
export const ICON = 'M4 10h16v10H4zM4 14h16M8 4v3M12 4v3M16 4v3';

export const UNIT_TYPES = ['base', 'drawers', 'sink', 'hob', 'oven', 'dishwasher', 'fridge', 'tall', 'filler', 'wall', 'hood'] as const;
export type UnitType = typeof UNIT_TYPES[number];
export const BASE_TYPES: UnitType[] = ['base', 'drawers', 'sink', 'hob', 'oven', 'dishwasher', 'fridge', 'tall', 'filler'];
export const UPPER_TYPES: UnitType[] = ['wall', 'hood', 'filler'];
export const MODULE_WIDTHS = [150, 200, 300, 400, 450, 500, 600, 800, 900, 1000, 1200];

const pos = z.number().finite().positive();
const nonneg = z.number().finite().nonnegative();
const Id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/);
export const Unit = z.object({ id: Id, type: z.enum(UNIT_TYPES), width: pos, height: pos.optional(), depth: pos.optional(), label: z.string().max(60).optional() });
export type Unit = z.infer<typeof Unit>;
export const Run = z.object({
  id: Id, room: z.string().min(1), wall: z.string().min(1), onWall: z.string().min(1).optional(),   // onWall: the floor plan wall (stable); wall: its label
  start: nonneg,                                   // from the wall surface start corner to the first unit (mm)
  base: z.array(Unit), upper: z.array(Unit),
  label: z.string().max(60).optional(),
});
export type Run = z.infer<typeof Run>;
export const Settings = z.object({
  plinth: nonneg, body: pos, worktop: pos, worktopOverhang: nonneg, baseDepth: pos, upperDepth: pos, upperBottom: pos, tallHeight: pos, frontGap: nonneg,
  clearanceFront: nonneg,                          // free floor in front of the base row
  /** Own prices, PLN per metre of unit width by unit type, and 'worktop' per metre (feature 6; defaults: price.ts). */
  prices: z.record(z.string(), nonneg).optional(),
  /** Interior style (feature 3, kernel/interiors/styles.ts): its price level scales the default rates. */
  style: z.string().max(40).optional(),
});
export type Settings = z.infer<typeof Settings>;
export const KitchenPart = z.object({ runs: z.array(Run), settings: Settings }).superRefine((p, ctx) => {
  const ids = new Set<string>();
  for (const r of p.runs) for (const u of [{ id: r.id }, ...r.base, ...r.upper]) { if (ids.has(u.id)) ctx.addIssue({ code: 'custom', message: `duplicate id ${u.id}` }); ids.add(u.id); }
});
export type KitchenPart = z.infer<typeof KitchenPart>;
export const DEFAULT_SETTINGS: Settings = { plinth: 150, body: 720, worktop: 38, worktopOverhang: 20, baseDepth: 560, upperDepth: 350, upperBottom: 1450, tallHeight: 2100, frontGap: 3, clearanceFront: 1200 };
export const emptyPart = (): KitchenPart => ({ runs: [], settings: { ...DEFAULT_SETTINGS } });

export const UNIT_LABEL: Record<UnitType, { pl: string; en: string }> = {
  base: { pl: 'Szafka dolna', en: 'Base unit' }, drawers: { pl: 'Szuflady', en: 'Drawer unit' }, sink: { pl: 'Szafka zlewowa', en: 'Sink unit' },
  hob: { pl: 'Szafka pod płytę', en: 'Hob unit' }, oven: { pl: 'Piekarnik w zabudowie', en: 'Built-in oven' }, dishwasher: { pl: 'Zmywarka', en: 'Dishwasher' },
  fridge: { pl: 'Lodówka w zabudowie', en: 'Built-in fridge' }, tall: { pl: 'Słupek', en: 'Tall unit' }, filler: { pl: 'Blenda / przerwa', en: 'Filler / gap' },
  wall: { pl: 'Szafka górna', en: 'Wall unit' }, hood: { pl: 'Okap', en: 'Hood' },
};
/** Service needs per unit type: kind, height (mm from FFL), offset from the unit axis. */
export const UNIT_SERVICES: Partial<Record<UnitType, { kind: 'socket' | 'water_cold' | 'water_hot' | 'waste'; h: number; dx: number; label: string }[]>> = {
  sink: [{ kind: 'water_cold', h: 550, dx: -80, label: 'woda zimna – zlew' }, { kind: 'water_hot', h: 550, dx: 80, label: 'woda ciepła – zlew' }, { kind: 'waste', h: 450, dx: 0, label: 'odpływ – zlew' }],
  dishwasher: [{ kind: 'socket', h: 300, dx: 200, label: 'gniazdo – zmywarka' }, { kind: 'water_cold', h: 300, dx: -150, label: 'woda zimna – zmywarka' }],
  hob: [{ kind: 'socket', h: 600, dx: 0, label: 'gniazdo siłowe – płyta' }],
  oven: [{ kind: 'socket', h: 300, dx: 0, label: 'gniazdo – piekarnik' }],
  fridge: [{ kind: 'socket', h: 2100, dx: 0, label: 'gniazdo – lodówka' }],
  hood: [{ kind: 'socket', h: 2100, dx: 0, label: 'gniazdo – okap' }],
};
export const isTall = (t: UnitType) => t === 'tall' || t === 'fridge' || t === 'oven';

export function nextId(ids: string[], prefix: string): string {
  let n = 0;
  for (const id of ids) { const m = id.match(new RegExp(`^${prefix}(\\d+)$`)); if (m) n = Math.max(n, Number(m[1])); }
  return `${prefix}${n + 1}`;
}
export const allIds = (p: KitchenPart) => p.runs.flatMap(r => [r.id, ...r.base.map(u => u.id), ...r.upper.map(u => u.id)]);
