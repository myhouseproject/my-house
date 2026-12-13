// Construction stages (owner decision 2026-12-12): a stage is a TAG on an element, a layer or an item, never a
// container. One wall has a block core (raw open), plaster and insulation (developer state) and paint (interior), so
// no data is split by stage – every element and layer carries a stage, the default of its kind unless the user set
// one. Phases are then filters and views: the stage slicer, quantities and costs per stage, the Stages overview.
// Pure and small on purpose: it sits in boot (the semantic model's `stage` column) – labels and descriptions for the
// UI live in contracts/stageLabels.ts.
import { z } from 'zod';

/** In build order. 'land' = everything on the ground where no building is needed (plot, terrain, garden…). */
export const BUILD_STAGES = ['land', 'raw-open', 'raw-closed', 'developer', 'interior'] as const;
export type BuildStage = typeof BUILD_STAGES[number];
export const BuildStageSchema = z.enum(BUILD_STAGES);
export const isBuildStage = (v: unknown): v is BuildStage => typeof v === 'string' && (BUILD_STAGES as readonly string[]).includes(v);
export const stageIndex = (s: BuildStage): number => BUILD_STAGES.indexOf(s);

/** Settings key of an item's own stage (an override of its type's default, `core.updateSettings`). */
export const STAGE_SETTING = 'myhouse.stage';

/** Element kinds the defaults know: plan elements (wall kinds, opening kinds) and 3D scene kinds. */
export type StageElementKind =
  | 'wall' | 'exterior' | 'structural' | 'partition' | 'column' | 'frozen' | 'slab' | 'stair' | 'landing' | 'gable'
  | 'roof' | 'window' | 'door' | 'passage' | 'niche' | 'opening' | 'glass' | 'floor' | 'other';

/**
 * Default stage of an element kind (owner's list, 2026-12-12):
 *  raw open   – foundations, walls, ceilings (slabs), stairs, the attic (gables);
 *  raw closed – the roof with its covering, windows, external doors;
 *  interior   – internal doors, floor finishes.
 * A door is external when its host wall is an exterior wall (`hostKind`).
 */
export function defaultElementStage(kind: string, hostKind?: string): BuildStage {
  switch (kind) {
    case 'roof': case 'window': case 'glass': return 'raw-closed';
    case 'door': case 'opening': return hostKind === 'exterior' ? 'raw-closed' : 'interior';
    case 'floor': return 'interior';
    default: return 'raw-open';
  }
}

/** Default stage of a wall layer by its function: the core (and an air gap in it) is raw open; insulation (external
 *  warming), membranes and plaster/render finishes are developer state. Paint is a finish of the interior, not a layer. */
export const defaultLayerStage = (fn: string): BuildStage => (fn === 'core' || fn === 'air' ? 'raw-open' : 'developer');

const LAND = new Set(['site', 'map', 'terrain', 'surroundings', 'garden']);
const DEVELOPER = new Set(['plumbing', 'lighting', 'electrical']);
const INTERIOR = new Set(['room', 'furnishing', 'kitchen', 'bathroom', 'cladding']);
/** Default stage of an item type, or null when the item holds elements of several stages (floor plan, building
 *  model) or is a view or list over all of them (sheets, schedules, 3D views, Catalog). */
export function defaultItemStage(typeId: string): BuildStage | null {
  const t = typeId.replace(/^myhouse\./, '');
  return LAND.has(t) ? 'land' : DEVELOPER.has(t) ? 'developer' : INTERIOR.has(t) ? 'interior' : null;
}
/** An item's stage: its own setting, else its type's default. */
export function itemStage(typeId: string, settings?: Record<string, unknown> | null): BuildStage | null {
  const own = settings?.[STAGE_SETTING];
  return isBuildStage(own) ? own : defaultItemStage(typeId);
}

/** The stage slicer: show everything built up to a stage, or only that stage. null = all stages. */
export interface StageFilter { stage: BuildStage; mode: 'upTo' | 'only' }
export function inStage(f: StageFilter | null | undefined, s: BuildStage | null | undefined): boolean {
  if (!f || !s) return true;   // no filter, or a thing of no single stage (a view, a list) – always shown
  return f.mode === 'only' ? s === f.stage : stageIndex(s) <= stageIndex(f.stage);
}

/** The stage of every layer of a solved wall, in order: the core run follows the wall's own stage; any other layer
 *  takes its '<fn>:<side>' override (side −1 before the core, +1 after it), else the default of its function. */
export function wallLayerStages(w: { stage?: string; layerStages?: Record<string, string>; layers: readonly { fn: string }[] }): BuildStage[] {
  const c0 = w.layers.findIndex(l => l.fn === 'core');
  let c1 = c0; while (c0 >= 0 && c1 + 1 < w.layers.length && w.layers[c1 + 1].fn === 'core') c1++;
  return w.layers.map((l, i) => {
    if (c0 >= 0 && i >= c0 && i <= c1) return isBuildStage(w.stage) ? w.stage : defaultLayerStage('core');
    const own = w.layerStages?.[`${l.fn}:${c0 >= 0 && i < c0 ? -1 : 1}`];
    return isBuildStage(own) ? own : defaultLayerStage(l.fn);
  });
}
/** An element's stage: its own, else the default of its kind. */
export const elementStage = (kind: string, own?: string, hostKind?: string): BuildStage => (isBuildStage(own) ? own : defaultElementStage(kind, hostKind));
