// Ribbon (ux-v2 spec §4.2, mockup Plan.dc.html): ONE 40 px row (host-canvas density, E02-F01-S02 – like the Office
// simplified ribbon / the Fabric command bar): the tablist of ≤ 3 task tabs, then the active tab's commands as one
// toolbar (roving tabindex, the tabpanel), the trailing command, Undo / Redo and Basic | Pro on the right. Commands
// always show icon + label; tools show their letter (aria-keyshortcuts). When the row is too narrow it wraps (reflow);
// below 1360 px of ribbon width the tool letters and the Undo / Redo words are hidden first (they stay in the tooltip
// and in the accessible name / aria-keyshortcuts).
import { useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { ChromeCommand, ChromeTab } from '../../../sdk/chrome';
import { Icon, I, Segmented, cx, rovingIndex } from '../../../sdk/ui/kit';
import { CommandButton, tx, useRoving, type Locale } from './common';

export interface RibbonV2Props {
  tabs: ChromeTab[];
  activeTab: string;
  onTab(id: string): void;
  trailing?: ChromeCommand[];
  locale: Locale;
  mode: 'basic' | 'pro';
  onMode(m: 'basic' | 'pro'): void;
  undo: { run(): void; reason?: string };
  redo: { run(): void; reason?: string };
  labels: { ribbon: string; tabs: string; mode: string; basic: string; pro: string; undo: string; redo: string; undoRedo: string };
  /** Extra content in the tab row, left of Basic | Pro (variant switcher, dev-mode legacy badge). */
  extra?: ReactNode;
}

export function CommandRow({ commands, label, locale, className }: { commands: ChromeCommand[]; label: string; locale: Locale; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { cur, setFocus, onKeyDown } = useRoving(ref, commands.length);
  return (
    <div ref={ref} role="toolbar" aria-label={label} className={cx('ds-toolbar', 'ev2-cmds', className)} onKeyDown={onKeyDown}>
      {commands.flatMap((c, i) => {
        const b = <CommandButton key={c.id} cmd={c} locale={locale} tabIndex={i === cur ? 0 : -1} onFocus={() => setFocus(i)} />;
        return c.groupStart && i > 0 ? [<span key={c.id + ':sep'} role="separator" aria-orientation="vertical" className="ds-toolbar__sep" />, b] : [b];
      })}
    </div>
  );
}

export function RibbonV2({ tabs, activeTab, onTab, trailing, locale, mode, onMode, undo, redo, labels, extra }: RibbonV2Props) {
  const uid = useId();
  const T = tx(locale);
  const tabsRef = useRef<HTMLDivElement>(null);
  const cur = tabs.find(t => t.id === activeTab) ?? tabs[0];
  const onTabKey = (e: ReactKeyboardEvent) => {
    const i = tabs.findIndex(t => t.id === cur?.id);
    const n = rovingIndex(e.key, i, tabs.length, 'horizontal');
    if (n < 0) return;
    e.preventDefault(); onTab(tabs[n].id);
    requestAnimationFrame(() => tabsRef.current?.querySelectorAll<HTMLElement>('[role=tab]')[n]?.focus());
  };
  const panelId = `${uid}-panel`;
  const histRef = useRef<HTMLDivElement>(null);
  const hist = useRoving(histRef, 2);
  const histBar = (
    <div ref={histRef} role="toolbar" aria-label={labels.undoRedo} className="ds-toolbar ev2-hist" onKeyDown={hist.onKeyDown}>
      {([['undo', undo, I.undo, 'Control+Z'], ['redo', redo, I.redo, 'Control+Shift+Z']] as const).map(([id, h, icon, keys], i) => (
        <button key={id} type="button" data-rv="" tabIndex={i === hist.cur ? 0 : -1} onFocus={() => hist.setFocus(i)} data-testid={`rcmd-${id}`}
          className={cx('ds-tbtn', 'ev2-cmd', h.reason && 'is-disabled')} aria-disabled={h.reason ? true : undefined} aria-keyshortcuts={keys}
          title={h.reason ?? `${labels[id]} (${id === 'undo' ? 'Ctrl Z' : 'Ctrl Shift Z'})`} onClick={() => { if (!h.reason) h.run(); }}>
          <Icon d={icon} size={18} /><span className="ds-tbtn__label">{labels[id]}</span>
          {h.reason && <span className="ds-sr">. {h.reason}</span>}
        </button>
      ))}
    </div>
  );
  // nothing to show on the command band (no tabs, no trailing command): one slim row – Undo / Redo stay at the
  // ribbon's right next to Basic | Pro, no empty band (m-n)
  if (!tabs.length && !(trailing && trailing.length)) {
    return (
      <div className="ev2-ribbon is-slim" role="region" aria-label={labels.ribbon} data-f6-region="ribbon">
        <div className="ev2-ribbon__bar">
          <span className="ds-grow" />
          {extra}
          {histBar}
          <Segmented size="sm" label={labels.mode} value={mode} onChange={onMode} options={[{ value: 'basic', label: labels.basic }, { value: 'pro', label: labels.pro }]} />
        </div>
      </div>
    );
  }
  return (
    <div className="ev2-ribbon" role="region" aria-label={labels.ribbon} data-f6-region="ribbon">
      <div className="ev2-ribbon__bar">
        {tabs.length > 0 && (
          <div ref={tabsRef} role="tablist" aria-label={labels.tabs} className="ev2-tablist" onKeyDown={onTabKey}>
            {tabs.map(t => (
              <button key={t.id} id={`${uid}-tab-${t.id}`} type="button" role="tab" aria-selected={t.id === cur?.id} aria-controls={panelId}
                tabIndex={t.id === cur?.id ? 0 : -1} data-testid={`rtab-${t.id}`} className={cx('ev2-tab', t.id === cur?.id && 'is-active')} onClick={() => onTab(t.id)}>
                {T(t.label)}
              </button>
            ))}
          </div>
        )}
        <div className="ev2-ribbon__row" {...(cur ? { id: panelId, role: 'tabpanel', 'aria-labelledby': `${uid}-tab-${cur.id}` } : {})}>
          {cur && <CommandRow commands={cur.commands} label={T(cur.label)} locale={locale} />}
          <span className="ds-grow" />
          {trailing && trailing.length > 0 && <CommandRow commands={trailing} label={T(trailing[0].label)} locale={locale} className="ev2-trailing" />}
          {histBar}
        </div>
        {extra}
        <Segmented size="sm" label={labels.mode} value={mode} onChange={onMode} options={[{ value: 'basic', label: labels.basic }, { value: 'pro', label: labels.pro }]} />
      </div>
    </div>
  );
}
