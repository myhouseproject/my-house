// Saved 3D views (E16-F02-S02): camera, section box, category visibility, active level/cutaway. Stored in the model
// component through `model.saveView` / `model.deleteView` once agent B adds them (views live in model.yaml `views`);
// until then the editor keeps them in this browser (localStorage) and says so. Shape proposed for the `views`
// output port (contract request in docs/dev/INTERFACE_REQUESTS.md).
import { z } from 'zod';
import { CATEGORIES } from './adapter';

const V3 = z.tuple([z.number(), z.number(), z.number()]);
export const SavedViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  camera: z.object({ target: V3, position: V3, fovDeg: z.number().positive().max(120) }),     // project metres (x, y plan; z up)
  section: z.object({ min: V3, max: V3 }).nullable(),                                         // project metres
  categories: z.array(z.enum(CATEGORIES)),                                                   // visible categories
  level: z.string().nullable(),                                                              // active level (cutaway) or all
  cutaway: z.boolean(),
  xray: z.boolean().optional(),
});
export type SavedView = z.infer<typeof SavedViewSchema>;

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
