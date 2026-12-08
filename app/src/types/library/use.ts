// What a wall type is used as (H1-M8) – tiny on purpose: the catalog output (compute.ts, boot) needs it.
import type { Assembly } from './model';
/** What a wall type is used as: the stated `use`, else read from the id/name, else from the build-up (insulation
 *  ≥ 50 mm on a structure ≥ 150 mm → exterior; structure < 150 mm → partition; otherwise interior). Same rule as the
 *  floor plan's reading of catalog types (floorplan/plan-model.ts wallTypeUse). */
export function assemblyUse(a: Pick<Assembly, 'layers'> & Partial<Pick<Assembly, 'use' | 'id' | 'name'>>): 'exterior' | 'interior' | 'partition' {
  if (a.use) return a.use;
  if (/zewn|ext/i.test(`${a.id ?? ''} ${a.name ?? ''}`)) return 'exterior';
  if (/dział|partition/i.test(a.name ?? '')) return 'partition';
  const sum = (f: string) => a.layers.filter(l => l.function === f).reduce((s, l) => s + l.thickness_mm, 0);
  const structure = sum('structure');
  if (sum('insulation') >= 50 && structure >= 150) return 'exterior';
  return structure > 0 && structure < 150 ? 'partition' : 'interior';
}
