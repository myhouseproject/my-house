// View modes (#823, owner 2026-12-14): Building, Installations and Interior design items share one switcher –
// Plan, Plan + wall, Unfolded room, Split 2D/3D, 3D, Dollhouse. Plan is the default; the chosen mode is saved with
// the item (component settings `viewMode`, so it travels in the project file). The 3D modes show the building's 3D
// model item – the one that reads this building – loaded lazily; the 2D modes never load the 3D engine (#831).
// The 3D model item itself has no switcher: it is the 3D view. Pure helpers; the switcher is editor/ViewModeSwitch.tsx
// and the layouts are in editor/SplitHost.tsx.
import type { ComponentId, ProjectState } from '../core/model';
import type { TypeRegistry } from '../sdk/plugin';

export const VIEW_MODE_KEY = 'viewMode';
export type ViewMode = 'plan' | 'plan-wall' | 'unfolded' | 'split' | '3d' | 'dollhouse';
export const VIEW_MODES: ViewMode[] = ['plan', 'plan-wall', 'unfolded', 'split', '3d', 'dollhouse'];
/** Modes that show the 3D model (the 3D engine loads only for these). */
export const MODES_3D: ReadonlySet<ViewMode> = new Set(['split', '3d', 'dollhouse']);
/** Modes built so far; the others are listed but not offered yet. */
export const VIEW_MODES_READY: ReadonlySet<ViewMode> = new Set(['plan', 'split', '3d', 'dollhouse']);

/** Item categories that get the switcher: Building, Installations and Interior design. */
const CATS = new Set(['building', 'services', 'interiors']);
export const hasViewModes = (state: ProjectState | null | undefined, registry: TypeRegistry, id: ComponentId): boolean => {
  const c = state?.components[id]?.component;
  const m = c && registry.get(c.type.id)?.manifest;
  return !!m && CATS.has(m.category) && c.type.id !== 'myhouse.section' && c.type.id !== 'myhouse.model';
};

export function viewModeOf(settings: Record<string, unknown> | undefined): ViewMode {
  const v = settings?.[VIEW_MODE_KEY];
  return typeof v === 'string' && (VIEW_MODES as string[]).includes(v) && VIEW_MODES_READY.has(v as ViewMode) ? v as ViewMode : 'plan';
}

const live = (state: ProjectState) => Object.values(state.components).filter(c => !c.component.lifecycle.deleted);

/** The floor plans this item is about: itself, or the plans behind the item it reads its rooms or levels from. */
export function plansOf(state: ProjectState, id: ComponentId): ComponentId[] {
  const c = state.components[id]?.component;
  if (!c) return [];
  if (c.type.id === 'myhouse.floorplan') return [id];
  const out = new Set<ComponentId>();
  for (const k of c.connectors) {
    const src = state.components[String(k.source.component)]?.component;
    if (!src) continue;
    if (src.type.id === 'myhouse.floorplan') out.add(src.id);
    else if (src.type.id === 'myhouse.model') for (const kk of src.connectors) {
      const p = state.components[String(kk.source.component)]?.component;
      if (p?.type.id === 'myhouse.floorplan') out.add(p.id);
    }
  }
  return [...out];
}

/** The 3D model item of this item's building: the item itself when it is one, a model it reads, or a model that
 *  reads one of its floor plans. Undefined when the building has no 3D model yet. */
export function modelFor(state: ProjectState, id: ComponentId): ComponentId | undefined {
  const c = state.components[id]?.component;
  if (!c) return undefined;
  if (c.type.id === 'myhouse.model') return id;
  const models = live(state).filter(x => x.component.type.id === 'myhouse.model');
  const direct = c.connectors.map(k => String(k.source.component)).find(s => models.some(m => m.component.id === s));
  if (direct) return direct;
  const plans = new Set(plansOf(state, id));
  return models.find(m => m.component.connectors.some(k => plans.has(String(k.source.component))))?.component.id;
}

/** The storey the 2D view shows (the floor plan's level), which the 3D side follows. */
export function levelOf(state: ProjectState, id: ComponentId): string | undefined {
  const p = plansOf(state, id)[0];
  const lv = p ? state.components[p]?.component.settings?.level : undefined;
  return typeof lv === 'string' ? lv : undefined;
}
