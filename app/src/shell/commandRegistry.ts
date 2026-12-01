// Commands of the active editor (its ribbon tabs + Home groups, published by the editor frame) for the Ctrl K '>'
// palette (E01-F02-S02). Module-level, last writer wins (one active editor at a time).
import type { FrameRibbonCommand } from '../sdk/frame';

export interface ActiveCommands { component: string; typeId: string; commands: (FrameRibbonCommand & { group: string })[] }
let active: ActiveCommands | null = null;
export const activeCommands = {
  set(v: ActiveCommands | null) { active = v; },
  get: () => active,
};
