// Host-side limits (ux-v2 spec §4.1): the conformance test fails a declaration above the limits, and the host never
// lets one break the layout – the overflow moves to "More tools" / "More" / "View options" / Ctrl K, nothing is
// dropped. Pure function, tested in v2.test.tsx.
import { CHROME_LIMITS, type ChromeCommand, type ChromeTab, type EditorChrome, type ViewItem } from '../../../sdk/chrome';
import { withMoreTools } from './legacyAdapter';

const viewItemAsCommands = (v: ViewItem): ChromeCommand[] => {
  const icon = 'M4 12h16';
  if (v.type === 'menu') return v.commands;
  if (v.type === 'toggle') return [{ id: `view.${v.id}`, label: v.label, icon, active: v.on, run: () => v.onChange(!v.on) }];
  return v.options.map(o => ({ id: `view.${v.id}.${o.value}`, label: o.label, icon, active: v.value === o.value, run: () => v.onChange(o.value) }));
};

export function enforceLimits(c: EditorChrome, moreToolsLabel: string, viewOptionsLabel: string): EditorChrome {
  const L = CHROME_LIMITS;
  let tabs: ChromeTab[] = c.tabs.slice(0, L.tabs);
  const extraTabs = c.tabs.slice(L.tabs).flatMap(t => t.commands);
  if (extraTabs.length && tabs.length) tabs = [...tabs.slice(0, -1), { ...tabs[tabs.length - 1], commands: [...tabs[tabs.length - 1].commands, ...extraTabs] }];
  tabs = tabs.map(t => {
    // an own trailing "More tools" menu stays last and receives everything beyond 7 visible commands
    const last = t.commands.at(-1);
    const own = last?.kind === 'menu' && t.commands.length > 1 ? last : undefined;
    const visible = own ? t.commands.slice(0, -1) : t.commands;
    if (visible.length <= L.commandsPerTab) return t;
    return { ...t, commands: withMoreTools(t.id, [...visible, ...(own?.items ?? [])], own ? own.label as string : moreToolsLabel) };
  });
  const trailing = c.trailing?.slice(0, L.trailing);
  const more = [...(c.trailing?.slice(L.trailing) ?? []), ...(c.more ?? [])];
  const ot = c.objectToolbar
    ? { ...c.objectToolbar, actions: c.objectToolbar.actions.slice(0, L.objectActions), more: [...c.objectToolbar.actions.slice(L.objectActions), ...(c.objectToolbar.more ?? [])] }
    : c.objectToolbar;
  let viewBar = c.viewBar;
  if (viewBar && viewBar.items.length > L.viewItems) {
    const keep = viewBar.items.slice(0, L.viewItems - 1);
    const rest = viewBar.items.slice(L.viewItems - 1).flatMap(viewItemAsCommands);
    viewBar = { ...viewBar, items: [...keep, { type: 'menu', id: 'view-options', label: viewOptionsLabel, commands: rest }] };
  }
  return { ...c, tabs, trailing, more, objectToolbar: ot, viewBar };
}
