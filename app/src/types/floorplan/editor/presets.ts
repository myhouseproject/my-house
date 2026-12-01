// Wall types and door/window presets for the authoring tools, taken from the kernel's default library
// (kernel/library.ts: DEFAULT_WALL_TYPES, DEFAULT_OPENING_TYPES). `floorplan.addWall` copies a library type into the
// plan on first use (Edit.ensureType), so no upsert is needed. Plan-local types are merged in by the editor.
import { DEFAULT_OPENING_TYPES, DEFAULT_WALL_TYPES, type WallType } from '../../../kernel';
import type { OpeningPreset, WallTypePreset } from './tools/context';

const KIND_OF = (priority: number): WallTypePreset['kind'] => (priority >= 30 ? 'exterior' : priority >= 20 ? 'structural' : 'partition');

export function presetOf(t: Pick<WallType, 'id' | 'name' | 'priority'> & { layers: { name: string; material: string; fn: WallType['layers'][number]['fn']; thickness: { value: number } }[] }): WallTypePreset {
  return {
    id: t.id, name: { pl: t.name, en: t.name }, kind: KIND_OF(t.priority), priority: t.priority,
    thickness: t.layers.reduce((s, l) => s + l.thickness.value, 0),
    layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: l.thickness.value, fn: l.fn })),
  };
}

export const WALL_TYPES: WallTypePreset[] = DEFAULT_WALL_TYPES.map(presetOf);

export const OPENING_PRESETS: OpeningPreset[] = [
  ...DEFAULT_OPENING_TYPES.map(o => {
    const door = o.kind === 'door', sill = door || /taras/i.test(o.id) ? 0 : 850;
    return { id: o.id, name: { pl: o.name, en: o.name }, kind: o.kind as OpeningPreset['kind'], width: o.structural.width_mm, sill, head: sill + o.structural.height_mm, ...(door ? { swing: o.swing ?? ('L' as const) } : {}) };
  }),
  { id: 'passage-90', name: { pl: 'Przejście 90 cm', en: 'Passage 90 cm' }, kind: 'passage', width: 900, sill: 0, head: 2100 },
  { id: 'niche-60', name: { pl: 'Wnęka 60 cm', en: 'Niche 60 cm' }, kind: 'niche', width: 600, sill: 900, head: 2000 },
];
