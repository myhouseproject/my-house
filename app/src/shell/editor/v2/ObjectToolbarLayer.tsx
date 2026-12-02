// On-object toolbar (ux-v2 spec §4.3): floats above the selection (flips below when there is no room), stays inside
// the canvas box, ≤ 4 actions + "More". role="toolbar" labelled "Actions for: {element}". Hidden while the user drags
// (frame.beginInteraction … endInteraction) or when the editor clears it (nothing selected / a tool is drawing).
// Alt F10 focuses it (EditorFrameV2); Esc returns focus to the canvas.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChromeCommand, ObjectAnchor, ObjectToolbar } from '../../../sdk/chrome';
import { CommandButton, tx, useRoving, type Locale } from './common';

const GAP = 8;

/** Position of a toolbar of size w×h for an anchor inside a box of size W×H: centred above, flipped below when it
 *  would leave the top, clamped to the box. Exported for tests. */
export function placeToolbar(anchor: ObjectAnchor, w: number, h: number, W: number, H: number): { left: number; top: number; flipped: boolean } {
  const cx = anchor.x + anchor.width / 2;
  const left = Math.max(GAP, Math.min(cx - w / 2, Math.max(GAP, W - w - GAP)));
  let top = anchor.y - h - GAP, flipped = false;
  if (top < GAP) { top = anchor.y + anchor.height + GAP; flipped = true; }
  top = Math.max(GAP, Math.min(top, Math.max(GAP, H - h - GAP)));
  return { left, top, flipped };
}

export interface AnchorSource { subscribe(f: () => void): () => void; get(): ObjectAnchor | null }
const NO_ANCHOR: AnchorSource = { subscribe: () => () => undefined, get: () => null };

/** The toolbar follows the anchor channel (frame.setObjectAnchor) without re-rendering the host; the declaration's
 *  own anchor is the fallback. No anchor → not shown. */
export function ObjectToolbarLayer({ toolbar, anchors = NO_ANCHOR, ...rest }: { toolbar: ObjectToolbar; anchors?: AnchorSource; locale: Locale; moreLabel: string; onEscape?(): void }) {
  const live = useSyncExternalStore(anchors.subscribe, anchors.get, anchors.get);
  const a = live ?? toolbar.anchor;
  return a ? <PlacedToolbar toolbar={toolbar} anchor={a} {...rest} /> : null;
}

function PlacedToolbar({ toolbar, anchor: a, locale, moreLabel, onEscape }: { toolbar: ObjectToolbar; anchor: ObjectAnchor; locale: Locale; moreLabel: string; onEscape?(): void }) {
  const T = tx(locale);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const items: ChromeCommand[] = [...toolbar.actions, ...(toolbar.more?.length ? [{ id: 'object.more', label: moreLabel, icon: 'M5 12h.01M12 12h.01M19 12h.01', kind: 'menu' as const, items: toolbar.more }] : [])];
  const { cur, setFocus, onKeyDown } = useRoving(ref, items.length);
  useLayoutEffect(() => {
    const el = ref.current, box = el?.parentElement;
    if (!el || !box) return;
    const p = placeToolbar(a, el.offsetWidth, el.offsetHeight, box.clientWidth, box.clientHeight);
    setPos({ left: p.left, top: p.top });
  }, [a.x, a.y, a.width, a.height, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} role="toolbar" aria-label={T(toolbar.label)} className="ev2-ot" data-f6-region="object-toolbar" data-testid="object-toolbar"
      style={pos ? { left: pos.left, top: pos.top } : { left: a.x, top: a.y, visibility: 'hidden' }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onEscape?.(); return; } onKeyDown(e); }}>
      {items.map((c, i) => <CommandButton key={c.id} cmd={c} locale={locale} tabIndex={i === cur ? 0 : -1} onFocus={() => setFocus(i)} testPrefix="ocmd" compact />)}
    </div>
  );
}
