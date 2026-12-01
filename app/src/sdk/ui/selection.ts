// Selection model (ux.md §6.1): click, Shift adds/toggles, Ctrl/Cmd toggles, window (left→right, fully inside)
// vs crossing (right→left, touches), Tab cycles overlapping candidates, selection filter by element kind.
// Pure functions over element ids; the editor maps them to URNs for the shared selection.
import type { Pt } from './geom2d';

export interface Mods { shift?: boolean; ctrl?: boolean }

export function clickSelect(current: readonly string[], hit: string | null, mods: Mods = {}): string[] {
  if (!mods.shift && !mods.ctrl) return hit ? [hit] : [];
  if (!hit) return [...current];
  return current.includes(hit) ? current.filter(x => x !== hit) : [...current, hit];
}

export const boxModeOf = (start: Pt, end: Pt): 'window' | 'crossing' => (end[0] >= start[0] ? 'window' : 'crossing');

export function boxSelect(current: readonly string[], ids: readonly string[], mods: Mods = {}): string[] {
  if (mods.ctrl) { const s = new Set(current); for (const id of ids) { if (s.has(id)) s.delete(id); else s.add(id); } return [...s]; }
  if (mods.shift) return [...new Set([...current, ...ids])];
  return [...ids];
}

export type FilterKind = 'wall' | 'opening' | 'room' | 'annotation' | 'other';
export function applyFilter(ids: readonly string[], kindOf: (id: string) => FilterKind, allowed: ReadonlySet<FilterKind>): string[] {
  return ids.filter(id => allowed.has(kindOf(id)));
}

/** Tab cycling: remembers the candidates under the last pointer position. */
export class PickCycler {
  private at: Pt | null = null;
  private list: string[] = [];
  private i = 0;
  /** Set the candidates at a point; returns the pre-highlighted one. Same point and same candidates keep the index. */
  update(at: Pt, candidates: string[], tol: number): string | null {
    const same = this.at && Math.hypot(at[0] - this.at[0], at[1] - this.at[1]) <= tol && candidates.join('|') === this.list.join('|');
    if (!same) { this.at = at; this.list = candidates; this.i = 0; }
    return this.list[this.i] ?? null;
  }
  next(): string | null { if (!this.list.length) return null; this.i = (this.i + 1) % this.list.length; return this.list[this.i]; }
  current(): string | null { return this.list[this.i] ?? null; }
  count(): number { return this.list.length; }
  reset() { this.at = null; this.list = []; this.i = 0; }
}

/** Esc semantics: first cancel the running tool gesture, then the tool itself, then clear the selection. */
export function escapeStep(state: { gesture: boolean; tool: string; selection: readonly string[] }): 'gesture' | 'tool' | 'selection' | 'none' {
  if (state.gesture) return 'gesture';
  if (state.tool !== 'select') return 'tool';
  if (state.selection.length) return 'selection';
  return 'none';
}
