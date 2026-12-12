/** Scroll `el` into view inside its nearest scrolling pane only, then focus it.
 *  `Element.scrollIntoView` also scrolls every `overflow: hidden` ancestor, which shifted the whole app shell up
 *  and hid the ribbon (round 8: Sheets › "Title block"). */
export function revealInPane(el: HTMLElement, opts: { block?: 'center' | 'nearest'; focus?: boolean } = {}): void {
  const pane = scrollParent(el);
  if (pane) {
    const pr = pane.getBoundingClientRect(), er = el.getBoundingClientRect();
    const top = er.top - pr.top, bottom = er.bottom - pr.top;
    if (opts.block === 'center') pane.scrollTop += top - (pane.clientHeight - er.height) / 2;
    else if (top < 0) pane.scrollTop += top;
    else if (bottom > pane.clientHeight) pane.scrollTop += bottom - pane.clientHeight;
  }
  if (opts.focus !== false) el.focus({ preventScroll: true });
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
