(() => { if (window.__selShim) return; window.__selShim = true;
  // Headless Chrome draws native <select> lists outside the page, where mouse clicks can't reach. This draws the
  // same list inside the page so a click on an option works like it does for a person in a normal browser.
  let open = null;
  const close = () => { open?.remove(); open = null; };
  addEventListener('mousedown', e => {
    if (open && open.contains(e.target)) return;
    const s = e.target.closest?.('select');
    if (!s || s.multiple || s.size > 1 || s.disabled) { close(); return; }
    e.preventDefault(); s.focus();
    if (open) { close(); return; }
    const r = s.getBoundingClientRect();
    const box = document.createElement('div');
    box.style.cssText = `position:fixed;z-index:2147483647;left:${r.left}px;min-width:${r.width}px;background:#fff;border:1px solid #767676;font:14px system-ui;box-shadow:0 2px 6px rgba(0,0,0,.3);max-height:320px;overflow:auto`;
    [...s.options].forEach((o, i) => {
      const it = document.createElement('div'); it.textContent = o.text;
      it.style.cssText = `padding:3px 10px;cursor:default;white-space:nowrap;${i === s.selectedIndex ? 'background:#1967d2;color:#fff' : ''}${o.disabled ? ';color:#aaa' : ''}`;
      it.addEventListener('mousedown', ev => { ev.preventDefault(); ev.stopPropagation(); if (o.disabled) return;
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        set.call(s, o.value); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); close(); });
      box.appendChild(it);
    });
    document.body.appendChild(box);
    const h = box.offsetHeight; box.style.top = (r.bottom + h < innerHeight ? r.bottom : Math.max(0, r.top - h)) + 'px';
    open = box;
  }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, true);
  addEventListener('scroll', e => { if (!open?.contains(e.target)) close(); }, true);
})();
