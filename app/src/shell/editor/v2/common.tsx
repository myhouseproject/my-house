// Shared pieces of the v2 editor frame: Text resolution, roving focus for toolbars, a ChromeCommand button / menu.
import { useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { ChromeCommand } from '../../../sdk/chrome';
import { msg, type Text } from '../../../sdk/i18n';
import { Icon, Menu, cx, rovingIndex, type MenuItem } from '../../../sdk/ui/kit';
import { ariaKeys, displayKey } from './toolKeys';

export type Locale = 'pl' | 'en';
export const tx = (locale: Locale) => (t: Text | undefined): string => msg(locale, t);

/** data-testid suffix of a command: the last segment of a namespaced id ('floorplan.wall' → 'wall'). */
export const tidOf = (id: string): string => id.slice(id.lastIndexOf('.') + 1);

/** Roving tabindex over the `[data-rv]` descendants of `ref` (one tab stop; arrows move focus, Home/End jump). */
export function useRoving(ref: RefObject<HTMLElement>, count: number, orientation: 'horizontal' | 'vertical' = 'horizontal') {
  const [focus, setFocus] = useState(0);
  const cur = Math.min(focus, Math.max(0, count - 1));
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[data-rv]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const n = rovingIndex(e.key, i, items.length, orientation);
    if (n < 0) return;
    e.preventDefault(); setFocus(n); items[n]?.focus();
  };
  return { cur, setFocus, onKeyDown };
}

const menuItems = (cmds: ChromeCommand[], T: (t: Text | undefined) => string): MenuItem[] => cmds.map(c => ({
  id: tidOf(c.id),
  label: T(c.label),
  icon: c.icon,
  disabled: !!c.disabled,
  title: c.disabled ? T(c.disabled.reason) : undefined,
  hint: c.active ? '✓' : displayKey(c),
  onSelect: () => c.run?.(),
}));

/** One ribbon / view-bar / on-object command: a labelled button (aria-pressed for tools and toggles, aria-keyshortcuts
 *  for tool letters, disabled reason as tooltip + description) or a menu button for kind 'menu'. */
export function CommandButton({ cmd, locale, tabIndex, onFocus, showKey = true, testPrefix = 'rcmd', compact }: {
  cmd: ChromeCommand; locale: Locale; tabIndex: number; onFocus?(): void; showKey?: boolean; testPrefix?: string; compact?: boolean;
}) {
  const T = tx(locale);
  const label = T(cmd.label);
  const reason = cmd.disabled ? T(cmd.disabled.reason) : undefined;
  const shown = displayKey(cmd);
  const key = cmd.kind === 'tool' ? shown : undefined;
  if (cmd.kind === 'menu' || cmd.items?.length) {
    return (
      <Menu label={label} align="start" items={menuItems(cmd.items ?? [], T)} trigger={({ toggle, ref, open }) => (
        <button ref={ref} type="button" data-rv="" tabIndex={tabIndex} onFocus={onFocus} data-testid={`${testPrefix}-${tidOf(cmd.id)}`}
          className={cx('ds-tbtn', 'ev2-cmd', compact && 'ev2-cmd--compact')} aria-haspopup="menu" aria-expanded={open}
          aria-disabled={reason ? true : undefined} title={reason}
          onClick={e => { e.stopPropagation(); if (!reason) toggle(); }}>
          <Icon d={cmd.icon} size={18} /><span className="ds-tbtn__label">{label}</span>
          <Icon d="m6 9 6 6 6-6" size={14} />
        </button>
      )} />
    );
  }
  return (
    <button type="button" data-rv="" tabIndex={tabIndex} onFocus={onFocus} data-testid={`${testPrefix}-${tidOf(cmd.id)}`}
      className={cx('ds-tbtn', 'ev2-cmd', cmd.active && 'is-active', reason && 'is-disabled', compact && 'ev2-cmd--compact')}
      aria-pressed={cmd.active === undefined ? undefined : cmd.active} aria-disabled={reason ? true : undefined}
      aria-keyshortcuts={ariaKeys(key)} title={reason ?? (shown ? `${label} (${shown})` : undefined)}
      onClick={() => { if (!reason) cmd.run?.(); }}>
      <Icon d={cmd.icon} size={18} />
      <span className="ds-tbtn__label">{label}</span>
      {showKey && key && <kbd className="ds-tbtn__key" aria-hidden="true">{key}</kbd>}
      {reason && <span className="ds-sr">. {reason}</span>}
    </button>
  );
}
