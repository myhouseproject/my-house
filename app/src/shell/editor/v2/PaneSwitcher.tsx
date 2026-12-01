// Pane switcher (ux-v2 spec §4.4, mockup "Panele"): a vertical, labelled toolbar at the far right – icon + word for
// each available pane. Exactly one pane is open; clicking the open pane's button collapses it (aria-expanded,
// aria-controls). Arrow keys move between buttons (one tab stop).
import { useRef } from 'react';
import type { PaneId } from '../../../sdk/chrome';
import { Icon, cx } from '../../../sdk/ui/kit';
import { useRoving } from './common';

export const PANE_ICONS: Record<PaneId, string> = {
  props: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  check: 'M12 4l9 16H3zM12 10v4M12 17v.01',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  catalog: 'M4 5h16v14H4zM4 10h16M10 10v9',
  comments: 'M4 5h16v11H9l-5 4z',
};

export interface PaneEntry { id: PaneId; label: string }

/** Next pane state after a click on `clicked` (open pane id or null = collapsed). Exported for tests. */
export const nextPane = (open: PaneId | null, clicked: PaneId): PaneId | null => (open === clicked ? null : clicked);

export function PaneSwitcher({ panes, open, onChange, paneId, label }: { panes: PaneEntry[]; open: PaneId | null; onChange(p: PaneId | null): void; paneId: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { cur, setFocus, onKeyDown } = useRoving(ref, panes.length, 'vertical');
  return (
    <div ref={ref} role="toolbar" aria-label={label} aria-orientation="vertical" className="ev2-switcher" data-f6-region="panes" onKeyDown={onKeyDown}>
      {panes.map((p, i) => (
        <button key={p.id} type="button" data-rv="" tabIndex={i === cur ? 0 : -1} onFocus={() => setFocus(i)} data-testid={`pane-${p.id}`}
          className={cx('ev2-switcher__btn', open === p.id && 'is-on')} aria-expanded={open === p.id} aria-controls={paneId}
          onClick={() => onChange(nextPane(open, p.id))}>
          <Icon d={PANE_ICONS[p.id]} size={20} />
          <span>{p.label}</span>
        </button>
      ))}
    </div>
  );
}
