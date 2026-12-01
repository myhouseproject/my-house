// Saved 3D views (E16-F02-S02, E30-F01-S02): camera (lens, position, target, two-point correction), section box,
// category visibility, active level/cutaway, option per option group. Stored in model.yaml `views` through
// `model.saveView` / `model.deleteView` and published as Scene3D `cameras`; a browser-local list (localStorage) is
// kept only for parts that predate model.yaml v3 (read-only legacy import).
import { SavedViewSchema, type SavedView } from '../model';
export { SavedViewSchema, type SavedView };

/** 35 mm-equivalent focal length ↔ vertical field of view (24 mm frame height). */
export const lensOfFov = (fovDeg: number) => Math.round((12 / Math.tan((fovDeg * Math.PI) / 360)) * 10) / 10;
export const fovOfLens = (lens: number) => Math.round(((2 * Math.atan(12 / Math.max(1, lens)) * 180) / Math.PI) * 100) / 100;

/** Views stored in the model part (B's `views` field), if that field exists; null = not supported yet. */
export function viewsInPart(part: unknown): SavedView[] | null {
  const v = (part as { views?: unknown } | undefined)?.views;
  if (!Array.isArray(v)) return null;
  return v.flatMap(x => { const r = SavedViewSchema.safeParse(x); return r.success ? [r.data] : []; });
}

export function parseStoredViews(json: string | null): SavedView[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.flatMap(x => { const r = SavedViewSchema.safeParse(x); return r.success ? [r.data] : []; }) : [];
  } catch { return []; }
}

export const localViewsKey = (workspace: string, component: string) => `myhouse.model.views/${workspace}/${component}`;
