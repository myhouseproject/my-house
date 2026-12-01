// Commands of the active editor for Ctrl K (E01-F02-S02, ux-v2 S2): every ChromeCommand of the editor's chrome
// (ribbon tabs and their "More tools", trailing, on-object toolbar + More, view-bar menus, Check actions, `more`)
// plus the host's part commands, published by the editor frame. Module-level, last writer wins (one active editor).
// The entry shape stays compatible with the pre-v2 palette (label/icon/onClick/disabled/group); v2 adds the disabled
// reason, keywords and the tab path.
import type { FrameRibbonCommand } from '../sdk/frame';
import type { ChromeCommand, EditorChrome } from '../sdk/chrome';
import { msg } from '../sdk/i18n';

export type ActiveCommand = FrameRibbonCommand & { group: string; reason?: string; keywords?: string[] };
export interface ActiveCommands { component: string; typeId: string; commands: ActiveCommand[] }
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

/** Flatten a chrome declaration into palette entries. Menus contribute their items (with the menu label in the
 *  group path), not themselves. Duplicate ids keep the first occurrence (the ribbon wins over `more`). */
export function chromeToActive(c: EditorChrome, locale: 'pl' | 'en', groups: { more: string; object: string; view: string; check: string }): ActiveCommand[] {
  const out: ActiveCommand[] = [];
  const seen = new Set<string>();
  const add = (cmds: ChromeCommand[] | undefined, group: string) => {
    for (const x of cmds ?? []) {
      if (x.kind === 'menu' || x.items?.length) { add(x.items, [group, msg(locale, x.label)].filter(Boolean).join(' › ')); continue; }
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      out.push({
        id: x.id, label: msg(locale, x.label), icon: x.icon, onClick: () => x.run?.(), group,
        ...(x.shortcut ? { shortcut: x.shortcut } : {}), ...(x.active !== undefined ? { active: x.active } : {}),
        ...(x.disabled ? { disabled: true, reason: msg(locale, x.disabled.reason) } : {}),
        ...(x.keywords ? { keywords: x.keywords } : {}),
      });
    }
  };
  for (const t of c.tabs) add(t.commands, msg(locale, t.label));
  add(c.trailing, '');
  add(c.objectToolbar?.actions, groups.object); add(c.objectToolbar?.more, groups.object);
  for (const v of c.viewBar?.items ?? []) if (v.type === 'menu') add(v.commands, [groups.view, msg(locale, v.label)].join(' › '));
  add(c.panes.check?.actions, groups.check);
  add(c.more, groups.more);
  return out;
}
