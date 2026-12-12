// On-object toolbar (ux-v2 spec §4.3): docked at the top edge of the canvas box over the selection (bottom edge when
// the selection is under it; see dockToolbar), ≤ 4 actions + "More". role="toolbar" labelled "Actions for: {element}". Hidden while the user drags
// (frame.beginInteraction … endInteraction) or when the editor clears it (nothing selected / a tool is drawing).
// Alt F10 focuses it (EditorFrameV2); Esc returns focus to the canvas.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChromeCommand, ObjectAnchor, ObjectToolbar } from '../../../sdk/chrome';
import { CommandButton, tx, useRoving, type Locale } from './common';

const GAP = 8;

export interface Box { x: number; y: number; width: number; height: number }
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Position of a toolbar of size w×h for an anchor inside a box of size W×H (acceptance-5 minor 9): the first of
 *  above / below / right / left (each kept inside the box) that covers neither the selection nor an obstacle (the
 *  view / zoom bar); if none is free, the one covering the least. Exported for tests. */
export function placeToolbar(anchor: ObjectAnchor, w: number, h: number, W: number, H: number, obstacles: readonly Box[] = []): { left: number; top: number; flipped: boolean } {
  const cx = anchor.x + anchor.width / 2, cy = anchor.y + anchor.height / 2;
  const clampX = (x: number) => Math.max(GAP, Math.min(x, Math.max(GAP, W - w - GAP)));
  const clampY = (y: number) => Math.max(GAP, Math.min(y, Math.max(GAP, H - h - GAP)));
  const cands = [
    { left: clampX(cx - w / 2), top: clampY(anchor.y - h - GAP), flipped: false, fits: anchor.y - h - GAP >= GAP },
    { left: clampX(cx - w / 2), top: clampY(anchor.y + anchor.height + GAP), flipped: true, fits: anchor.y + anchor.height + GAP + h <= H - GAP },
    { left: clampX(anchor.x + anchor.width + GAP), top: clampY(cy - h / 2), flipped: true, fits: anchor.x + anchor.width + GAP + w <= W - GAP },
    { left: clampX(anchor.x - w - GAP), top: clampY(cy - h / 2), flipped: true, fits: anchor.x - w - GAP >= GAP },
  ];
  let best = cands[0], bestCost = Infinity;
  for (const c of cands) {
    const r = { x: c.left, y: c.top, width: w, height: h };
    // covering the selection weighs most, then an obstacle; a side that does not fit unclamped is a last resort
    const cost = overlap(r, anchor) * 4 + obstacles.reduce((t, o) => t + overlap(r, o) * 2, 0) + (c.fits ? 0 : 1);
    if (cost < bestCost - 1e-6) { best = c; bestCost = cost; }
    if (cost === 0) break;
  }
  return { left: best.left, top: best.top, flipped: best.flipped };
}

/** Usability round 7: a bar floating next to the selection covered the neighbouring room or door, and two testers
 *  clicked "Add window" / "Rename" when they meant the element underneath (stray windows, a wrong rename). The bar
 *  now docks at the top edge of the drawing, centred over the selection where it can, like a context bar in CAD:
 *  it moves only along that edge, and goes to the bottom edge only when the selection itself sits under the top one.
 *  Exported for tests. */
export function dockToolbar(anchor: ObjectAnchor, w: number, h: number, W: number, H: number, obstacles: readonly Box[] = []): { left: number; top: number; flipped: boolean } {
  const cx = anchor.x + anchor.width / 2;
  const left = Math.max(GAP, Math.min(cx - w / 2, Math.max(GAP, W - w - GAP)));
  const clampX = (x: number) => Math.max(GAP, Math.min(x, Math.max(GAP, W - w - GAP)));
  // along each edge: centred over the selection, then just right of each obstacle (the view / zoom bar)
  const lefts = [left, ...obstacles.map(o => clampX(o.x + o.width + GAP))];
  const cands = [GAP, Math.max(GAP, H - h - GAP)].flatMap((top, i) => lefts.map(l => ({ left: l, top, flipped: i === 1 })));
  let best = cands[0], bestCost = Infinity;
  for (const c of cands) {
    const r = { x: c.left, y: c.top, width: w, height: h };
    const cost = overlap(r, anchor) * 4 + obstacles.reduce((t, o) => t + overlap(r, o) * 2, 0);
    if (cost < bestCost - 1e-6) { best = c; bestCost = cost; }
    if (cost === 0) break;
  }
  return best;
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
    // obstacles: the view / zoom bar (and any other floating bar of the canvas box)
    const br = box.getBoundingClientRect();
    const obstacles = [...box.querySelectorAll<HTMLElement>('[data-canvas-obstacle]')].map(o => { const r = o.getBoundingClientRect(); return { x: r.left - br.left, y: r.top - br.top, width: r.width, height: r.height }; });
    const p = dockToolbar(a, el.offsetWidth, el.offsetHeight, box.clientWidth, box.clientHeight, obstacles);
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
