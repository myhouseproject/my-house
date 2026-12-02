// Legacy adapter (ux-v2 plan S2, "Migration approach"): builds an EditorChrome for an editor that has NOT called
// frame.setChrome – it only published frame.setRibbon(tabs, home) / frame.setStatus(items). Deleted in S7.
//
//   legacy input                         → v2 chrome
//   home groups (+ a tab with id 'home') → tab "Tools": the first 7 commands, the rest in "More tools"
//   tabs with an own id ('plumbing' …)   → one tab each, in order (7 + "More tools")
//   tab id 'insert'                      → tab "Insert" (7 + "More tools")
//   tab id 'analyze'                     → tab "Check"
//   tab id 'view'                        → view bar "View options" menu (and Ctrl K)
//   tabs beyond 3                        → their commands join the last tab's "More tools" (nothing is lost)
//   setStatus(items)                     → status.facts; hint = the first item (tones kept)
//   disabled: true                       → disabled with a reason (read-only, else "not available now")
// Groups become separators (groupStart). Ids are kept, so data-testid="rcmd-<id>" stays stable for e2e.
import type { ChromeCommand, ChromeTab, EditorChrome, PaneSlot, ViewItem } from '../../../sdk/chrome';
import type { FrameRibbonCommand, FrameRibbonGroup, FrameRibbonTab, FrameStatusItem } from '../../../sdk/frame';
import { CHROME_LIMITS } from '../../../sdk/chrome';
import type { Text } from '../../../sdk/i18n';

export interface LegacyLabels {
  tools: string; insert: string; check: string; moreTools: string; viewOptions: string;
  notNow: string; readOnly: string; ready: string;
}
export interface LegacyInput {
  tabs: FrameRibbonTab[];
  home: FrameRibbonGroup[];
  status: FrameStatusItem[];
  readOnly: boolean;
  labels: LegacyLabels;
  /** Properties slot of the host (the generic part-level properties). */
  props: PaneSlot;
  canvasSummary: string;
  /** Host commands appended for Ctrl K (rename, edit as text, dependencies …). */
  more?: ChromeCommand[];
  /** Host "create" commands shown in the Insert tab (e.g. type templates for the selected room). */
  insertExtras?: ChromeCommand[];
}

const MORE_ICON = 'M5 12h.01M12 12h.01M19 12h.01';

export function adaptCommand(c: FrameRibbonCommand, readOnly: boolean, labels: LegacyLabels, groupStart = false): ChromeCommand {
  return {
    id: c.id,
    label: c.label,
    icon: c.icon,
    kind: 'action',
    ...(c.active !== undefined ? { active: c.active } : {}),
    ...(c.shortcut ? { shortcut: c.shortcut } : {}),
    ...(c.disabled || readOnly ? { disabled: { reason: readOnly ? labels.readOnly : labels.notNow } } : {}),
    ...(groupStart ? { groupStart: true } : {}),
    run: c.onClick,
  };
}

const flatten = (groups: FrameRibbonGroup[], readOnly: boolean, labels: LegacyLabels): ChromeCommand[] =>
  groups.flatMap((g, gi) => g.commands.map((c, ci) => adaptCommand(c, readOnly, labels, gi > 0 && ci === 0)));

/** Split into ≤ 7 visible commands + a "More tools" menu holding the rest. */
export function withMoreTools(tabId: string, cmds: ChromeCommand[], moreLabel: Text): ChromeCommand[] {
  const max = CHROME_LIMITS.commandsPerTab;
  if (cmds.length <= max) return cmds;
  const rest = cmds.slice(max).map(c => ({ ...c, groupStart: undefined }));
  return [...cmds.slice(0, max), { id: `${tabId}.more-tools`, label: moreLabel, icon: MORE_ICON, kind: 'menu', groupStart: true, items: rest }];
}

export function adaptLegacy(input: LegacyInput): EditorChrome {
  const { readOnly, labels } = input;
  const homeTab = input.tabs.find(t => t.id === 'home');
  const homeCmds = flatten([...input.home, ...(homeTab?.groups ?? [])], readOnly, labels);
  const insert = input.tabs.find(t => t.id === 'insert');
  const analyze = input.tabs.find(t => t.id === 'analyze');
  const view = input.tabs.find(t => t.id === 'view');
  const custom = input.tabs.filter(t => !['home', 'insert', 'analyze', 'view'].includes(t.id));

  const candidates: { id: string; label: string; commands: ChromeCommand[] }[] = [];
  if (homeCmds.length) candidates.push({ id: 'tools', label: labels.tools, commands: homeCmds });
  for (const t of custom) candidates.push({ id: t.id, label: t.label, commands: flatten(t.groups, readOnly, labels) });
  const insertCmds = [...(insert ? flatten(insert.groups, readOnly, labels) : []), ...(input.insertExtras ?? []).map((c, i) => (i === 0 && insert ? { ...c, groupStart: true } : c))];
  if (insertCmds.length) candidates.push({ id: 'insert', label: labels.insert, commands: insertCmds });
  if (analyze) candidates.push({ id: 'check', label: labels.check, commands: flatten(analyze.groups, readOnly, labels) });
  const nonEmpty = candidates.filter(c => c.commands.length);

  const kept = nonEmpty.slice(0, CHROME_LIMITS.tabs);
  const overflow = nonEmpty.slice(CHROME_LIMITS.tabs).flatMap(c => c.commands);
  if (overflow.length && kept.length) kept[kept.length - 1] = { ...kept[kept.length - 1], commands: [...kept[kept.length - 1].commands, ...overflow] };
  const tabs: ChromeTab[] = kept.map(c => ({ id: c.id, label: c.label, commands: withMoreTools(c.id, c.commands, labels.moreTools) }));

  const viewCmds = view ? flatten(view.groups, readOnly, labels).map(c => ({ ...c, groupStart: undefined })) : [];
  const items: ViewItem[] = viewCmds.length ? [{ type: 'menu', id: 'view-options', label: labels.viewOptions, commands: viewCmds }] : [];

  return {
    tabs,
    viewBar: items.length ? { items } : undefined,
    panes: { props: input.props },
    status: {
      hint: input.status[0]?.text ?? labels.ready,
      ...(input.status[0]?.tone && input.status[0].tone !== 'neutral' ? { tone: input.status[0].tone } : {}),
      facts: input.status.slice(1).map(s => ({ id: s.id, text: s.text, ...(s.tone && s.tone !== 'neutral' ? { tone: s.tone } : {}) })),
    },
    canvasSummary: input.canvasSummary,
    more: input.more ?? [],
  };
}

/** Every command id a legacy editor published (home, tabs) – the "no lost command" check compares it with
 *  chromeCommandIds(adaptLegacy(…)). */
export const legacyCommandIds = (tabs: FrameRibbonTab[], home: FrameRibbonGroup[]): string[] =>
  [...new Set([...home, ...tabs.flatMap(t => t.groups)].flatMap(g => g.commands.map(c => c.id)))].sort();
