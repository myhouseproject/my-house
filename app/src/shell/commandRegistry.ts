// Commands of the active editor (its ribbon tabs + Home groups, published by the editor frame) for the Ctrl K '>'
// palette (E01-F02-S02). Module-level, last writer wins (one active editor at a time).
import type { FrameRibbonCommand } from '../sdk/frame';

export interface ActiveCommands { component: string; typeId: string; commands: (FrameRibbonCommand & { group: string })[] }
let active: ActiveCommands | null = null;
export const activeCommands = {
  set(v: ActiveCommands | null) { active = v; },
  get: () => active,
};

// ---- S5 (additive): global commands for the Ctrl K palette, registered by shell areas (e.g. "Custom workflows").
// register() returns the unregister function; the palette lists the commands whose `when()` is true.
export interface GlobalCommand { id: string; label: string; icon?: string; when?(ctx: { ws?: string }): boolean; run(ctx: { ws?: string; navigate(hash: string): void }): void }
const globals = new Map<string, GlobalCommand>();
export const globalCommands = {
  register(c: GlobalCommand) { globals.set(c.id, c); return () => { if (globals.get(c.id) === c) globals.delete(c.id); }; },
  list: (): GlobalCommand[] => [...globals.values()],
};
