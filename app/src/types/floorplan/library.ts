// Type library of the floor plan (E31-F01-S03): the default Polish wall types copied into a new plan, and
// the TypeLibrary@1 view of them (wall/slab/door/window types; ordered windows/doors are a stub list of
// typical sizes with nominal and structural opening sizes until the Library component lands).
import type { Json } from '../../sdk';
import { param } from '../../sdk';
import { DEFAULT_OPENING_TYPES, DEFAULT_SLAB_TYPES, DEFAULT_WALL_TYPES } from '../../kernel';
import type { WallTypeP } from './model';

export const defaultTypes = (): Json => DEFAULT_WALL_TYPES.map((t): WallTypeP => ({
  id: t.id, name: t.name, priority: t.priority, source: 'library',
  layers: t.layers.map(l => ({ name: l.name, material: l.material, fn: l.fn, thickness: param(l.thickness.value, l.thickness.status) })),
})) as unknown as Json;

const FN: Record<string, 'structure' | 'insulation' | 'finish' | 'membrane' | 'other'> = { core: 'structure', insulation: 'insulation', finish: 'finish', membrane: 'membrane', air: 'other' };
/** TypeLibrary@1 payload of the default library (+ nominal/structural sizes as additive fields). */
export function typeLibrary(wallTypes: WallTypeP[] = defaultTypes() as unknown as WallTypeP[]) {
  return {
    wallTypes: wallTypes.map(t => ({ id: t.id, name: t.name, priority: t.priority, layers: t.layers.filter(l => l.thickness.value > 0).map(l => ({ material: l.material, thickness_mm: l.thickness.value, function: FN[l.fn] })) })),
    slabTypes: DEFAULT_SLAB_TYPES.map(t => ({ id: t.id, name: t.name, layers: t.layers.map(l => ({ material: l.material, thickness_mm: l.thickness_mm, function: FN[l.fn] })) })),
    openingTypes: DEFAULT_OPENING_TYPES.map(o => ({ id: o.id, kind: o.kind, width_mm: o.structural.width_mm, height_mm: o.structural.height_mm, nominal: o.nominal, structural: o.structural, name: o.name })),
  };
}
