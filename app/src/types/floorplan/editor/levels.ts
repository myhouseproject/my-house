// Level switcher data (E15-F01-S03): every floor plan component of the workspace is one storey; sorted by
// elevation. The ghost is the storey directly below, solved with the same adapter and drawn at 15 %.
import type { PlanSolution } from '../../../kernel/api';
import type { ProjectState } from '../../../sdk';
import { planParts } from '../plan-model';
import { readable, solvePlanView } from './fromLegacy';

export interface LevelEntry { component: string; name: string; level: string; elevation: number }

export function levelsOf(project: ProjectState | undefined, typeId: string): LevelEntry[] {
  const out: LevelEntry[] = [];
  for (const [id, lc] of Object.entries(project?.components ?? {})) {
    if (lc.component.type.id !== typeId || lc.component.lifecycle.deleted || !readable(lc.parts)) continue;
    try {
      const levels = planParts(lc.parts).levels.levels, lv = levels.find(l => l.id === lc.component.settings.level) ?? levels[0];
      out.push({ component: id, name: lc.component.name, level: lv.name, elevation: lv.elevation_mm });
    } catch { /* unreadable parts: skip */ }
  }
  return out.sort((a, b) => a.elevation - b.elevation || a.name.localeCompare(b.name));
}

export function levelBelow(levels: LevelEntry[], current: string): LevelEntry | null {
  const i = levels.findIndex(l => l.component === current);
  if (i <= 0) return null;
  const me = levels[i];
  return [...levels.slice(0, i)].reverse().find(l => l.elevation < me.elevation) ?? null;
}

export function ghostSolution(project: ProjectState | undefined, entry: LevelEntry | null): PlanSolution | null {
  const lc = entry && project?.components[entry.component];
  if (!lc) return null;
  try { return solvePlanView(lc.parts, lc.component.settings); } catch { return null; }
}

const KEY = (c: string) => `myhouse.floorplan.ghost.${c}`;
export const loadGhost = (c: string) => { try { return globalThis.localStorage?.getItem(KEY(c)) !== '0'; } catch { return true; } };
export const saveGhost = (c: string, on: boolean) => { try { globalThis.localStorage?.setItem(KEY(c), on ? '1' : '0'); } catch { /* ignore */ } };
