// Wall types and door/window presets for the authoring tools, taken from the kernel's default library
// (kernel/library.ts: DEFAULT_WALL_TYPES, DEFAULT_OPENING_TYPES). `floorplan.addWall` copies a library type into the
// plan on first use (Edit.ensureType), so no upsert is needed. Plan-local types are merged in by the editor.
import { DEFAULT_OPENING_TYPES, DEFAULT_WALL_TYPES, englishLibraryName, type WallType } from '../../../kernel';
import type { OpeningPreset, WallTypePreset } from './tools/context';

/** English names of the default library (kernel/library.ts keeps the Polish catalogue names; ux-v2: English UI). */
const EN: Record<string, string> = {
  'ZW-SIL24-EPS20': 'Exterior wall: sand-lime 24 cm + EPS / wool 20 cm', 'ZW-SIL24-EPS15': 'Exterior wall: sand-lime 24 cm + EPS 15 cm',
  'ZW-CER25-EPS15': 'Exterior wall: clay block 25 cm + EPS 15 cm', 'ZW-GAZ24-EPS12': 'Exterior wall: aerated concrete 24 cm + EPS 12 cm',
  'ZW-CER25-MW15': 'Exterior wall: clay block 25 cm + mineral wool 15 cm', 'ZW-CER44': 'Exterior wall, single layer: clay block 44 cm',
  'WN-SIL18': 'Interior load-bearing wall: sand-lime 18 cm', 'WN-CER25': 'Interior load-bearing wall: clay block 25 cm', 'WN-GAZ24': 'Interior load-bearing wall: aerated concrete 24 cm',
  'DZ-12': 'Partition 12 cm (brick / sand-lime)', 'DZ-10': 'Partition 10 cm (aerated concrete)', 'DZ-GK100': 'Drywall partition 100 mm (CW75 + wool)',
  'DRZWI-70': 'Interior door 70', 'DRZWI-80': 'Interior door 80', 'DRZWI-90': 'Interior door 90', 'DRZWI-ZEWN-100': 'Exterior door 100', 'DRZWI-WEJ-110': 'Entrance door 110',
  'BRAMA-2600x2120': 'Garage door 260 × 212', 'BRAMA-3000x2120': 'Garage door 300 × 212',
  'OKNO-900x1500': 'Window 90 × 150', 'OKNO-1200x1500': 'Window 120 × 150', 'OKNO-1500x1500': 'Window 150 × 150', 'OKNO-TARAS-2400x2200': 'Patio door 240 × 220',
};
/** English name of a library type (ids not in the default library keep their own name). */
export const enName = (id: string, name: string): string => EN[id] ?? (id.endsWith('~') && EN[id.slice(0, -1)] ? `${EN[id.slice(0, -1)]} (mirrored)` : englishLibraryName(name.replace(/^Rdzeń (.*) mm \(z migracji\)$/, 'Core $1 mm (migrated)')));

const KIND_OF = (priority: number): WallTypePreset['kind'] => (priority >= 30 ? 'exterior' : priority >= 20 ? 'structural' : 'partition');

export function presetOf(t: Pick<WallType, 'id' | 'name' | 'priority'> & { layers: { name: string; material: string; fn: WallType['layers'][number]['fn']; thickness: { value: number } }[] }): WallTypePreset {
  return {
    id: t.id, name: { pl: t.name, en: enName(t.id, t.name) }, kind: KIND_OF(t.priority), priority: t.priority,
    thickness: t.layers.reduce((s, l) => s + l.thickness.value, 0),
    layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: l.thickness.value, fn: l.fn })),
  };
}

export const WALL_TYPES: WallTypePreset[] = DEFAULT_WALL_TYPES.map(presetOf);

/** `typeDef` for a command that uses a Catalog type, so the plan copies it on first use (else {}). */
export const typeDefOf = (t: WallTypePreset | undefined) => (t?.catalog
  ? { typeDef: { id: t.id, name: t.name.pl, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: l.thickness, fn: l.fn })) } }
  : {});

export const OPENING_PRESETS: OpeningPreset[] = [
  ...DEFAULT_OPENING_TYPES.map(o => {
    const door = o.kind === 'door', sill = door || /taras/i.test(o.id) ? 0 : 850;
    return { id: o.id, name: { pl: o.name, en: enName(o.id, o.name) }, kind: o.kind as OpeningPreset['kind'], width: o.structural.width_mm, sill, head: sill + o.structural.height_mm, ...(door ? { swing: o.swing ?? ('L' as const) } : {}) };
  }),
  { id: 'passage-90', name: { pl: 'Przejście 90 cm', en: 'Passage 90 cm' }, kind: 'passage', width: 900, sill: 0, head: 2100 },
  { id: 'niche-60', name: { pl: 'Wnęka 60 cm', en: 'Niche 60 cm' }, kind: 'niche', width: 600, sill: 900, head: 2000 },
];
/** Usability round 5: the default door is 80 – the 70 failed the app's own minimum door width check for rooms. */
export const DEFAULT_DOOR: OpeningPreset = OPENING_PRESETS.find(o => o.id === 'DRZWI-80') ?? OPENING_PRESETS.find(o => o.kind === 'door') ?? OPENING_PRESETS[0];
