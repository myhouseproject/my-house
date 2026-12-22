// WCAG 2.2 AA automated checks for the shell (E36-F02-S01), dependency-free (puppeteer-core only). Pages include the
// v2 editor frame with each host pane open and in Basic / Pro (ux-v2 S2).
//   1.4.3 text contrast ≥ 4.5:1 (≥ 3:1 for large text) · 1.4.11 non-text: focus ring present and form-control
//   boundaries ≥ 3:1 (ux-v2 §12 --control-border) · 2.5.8 targets ≥ 24 px
//   · 4.1.2 every control has an accessible name · 1.4.10 reflow at 320 CSS px (= 1280 px at 400 %) on document pages
//   · 2.4.7 / 2.4.11 focus visible and not obscured (first 20 Tab stops).
// axe-core is requested in INTERFACE_REQUESTS (package.json is not owned by the platform agent); until then this
// script runs in CI on synthetic data. Usage: node docs/dev/a11y/audit.mjs [app/dist] [out.json]
// Env: E2E_LOCALE=en|pl (UI locale set explicitly before the app loads; default en).
import { writeFileSync } from 'node:fs';
import { CHROME_ARGS, LOCALE, chromePath, floorPlanId, loadPuppeteer, seedSynthetic, serve, setLocale } from '../perf/lib.mjs';

const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const puppeteer = await loadPuppeteer();
const srv = await serve(dist);
const browser = await puppeteer.launch({ executablePath: chromePath(), args: CHROME_ARGS, headless: 'new' });

function inPage() {
  const v = [];
  const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { rgb: p.slice(0, 3), a: p[3] ?? 1 }; };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c.rgb; } return [255, 255, 255]; };
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.1; };
  const desc = el => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} «${(el.textContent ?? '').trim().slice(0, 30)}»`;
  // contrast
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || el.closest('svg, [aria-hidden=true], .is-dim, .is-fade, [disabled], [aria-disabled=true], .is-disabled')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const s = getComputedStyle(el), fg = parse(s.color);
    if (!fg) continue;
    const bg = bgOf(el), mix = fg.rgb.map((c, i) => c * fg.a + bg[i] * (1 - fg.a));
    const L1 = lum(mix), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio + 0.01 < need) { const k = desc(el); if (!seen.has(k)) { seen.add(k); v.push({ rule: '1.4.3 contrast', el: k, detail: `${ratio.toFixed(2)}:1 < ${need}:1` }); } }
  }
  // names and target size (2.5.8 spacing exception: an undersized target passes when a 24 px square centred on it
  // overlaps no other target)
  const targets = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=option], [role=menuitem], [role=radio]')].filter(visible);
  const rects = targets.map(t => t.getBoundingClientRect());
  const spaced = (i) => { const r = rects[i], cx = r.left + r.width / 2, cy = r.top + r.height / 2, sq = { l: cx - 12, r: cx + 12, t: cy - 12, b: cy + 12 };
    return rects.every((o, j) => j === i || targets[j].contains(targets[i]) || targets[i].contains(targets[j]) || o.right <= sq.l || o.left >= sq.r || o.bottom <= sq.t || o.top >= sq.b); };
  for (const [i, el] of targets.entries()) {
    if (!visible(el) || el.closest('[aria-hidden=true]')) continue;
    const label = el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent) || el.textContent?.trim()
      || el.getAttribute('title') || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || el.closest('label')?.textContent?.trim() || el.getAttribute('placeholder');
    if (!label) v.push({ rule: '4.1.2 name', el: desc(el), detail: 'control without an accessible name' });
    const r = el.getBoundingClientRect();
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
    // a text input inside a styled field wrapper: the wrapper is the target
    const field = el.matches('input, select, textarea') ? el.closest('.ds-field, .ds-search, .ds-select, .ds-input') : null;
    const fr = field ? field.getBoundingClientRect() : r;
    if (!inline && !el.disabled && (fr.width < 24 || fr.height < 24) && !spaced(i) && !el.matches('input[type=checkbox], input[type=radio]')) v.push({ rule: '2.5.8 target size', el: desc(el), detail: `${Math.round(r.width)}×${Math.round(r.height)} px` });
  }
  // 1.4.11 non-text contrast of form-control boundaries (ux-v2 §12 --control-border): the visible boundary of every
  // text field, select, textarea, custom checkbox and segmented control is ≥ 3:1 against what is behind it. The
  // boundary is the control's own border, or – for a borderless input inside a styled wrapper (.ds-input, .ds-search)
  // – the border of the nearest wrapper (≤ 2 levels up). A filled control whose background itself contrasts ≥ 3:1
  // passes; so does a native checkbox/radio drawn by the browser (appearance: auto).
  const ratioOf = (a, b) => { const L1 = lum(a), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  const borderOf = e => {
    const s = getComputedStyle(e); let best = null;
    for (const k of sides) {
      if (parseFloat(s[`border${k}Width`]) < 1 || /none|hidden/.test(s[`border${k}Style`])) continue;
      const c = parse(s[`border${k}Color`]); if (!c || c.a < 0.5) continue;
      const behind = bgOf(e.parentElement ?? e), own = parse(s.backgroundColor);
      const inner = own && own.a > 0.5 ? own.rgb : behind;
      const r = Math.min(ratioOf(c.rgb, behind), ratioOf(c.rgb, inner));
      if (!best || r > best.ratio) best = { ratio: r, color: s[`border${k}Color`] };
    }
    return best;
  };
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=range]):not([type=file]):not([type=color]):not([type=submit]):not([type=button]):not([type=image]), select, textarea, .ds-seg')]
    .filter(el => visible(el) && !el.disabled && !el.closest('[aria-hidden=true], [inert]') && el.getAttribute('aria-disabled') !== 'true');
  for (const el of fields) {
    const s = getComputedStyle(el);
    if (el.matches('input[type=checkbox], input[type=radio]') && s.appearance !== 'none') continue;
    const own = parse(s.backgroundColor), behind = bgOf(el.parentElement ?? el);
    if (own && own.a > 0.5 && ratioOf(own.rgb, behind) >= 3) continue;
    let b = borderOf(el);
    for (let p = el.parentElement, n = 0; (!b) && p && n < 2; p = p.parentElement, n++) { if (p.querySelectorAll('input, select, textarea').length === 1) b = borderOf(p); }
    if (!b) v.push({ rule: '1.4.11 control border', el: desc(el), detail: 'no visible boundary (border or filled background)' });
    else if (b.ratio + 0.01 < 3) v.push({ rule: '1.4.11 control border', el: desc(el), detail: `border ${b.color} ${b.ratio.toFixed(2)}:1 < 3:1` });
  }
  return v;
}

const pages = [
  { name: 'home', hash: '#/home', reflow: true }, { name: 'projects', hash: '#/projects', reflow: true }, { name: 'list', hash: '#/w/{ws}', reflow: true },
  // ux-v2 S5: Project › Dependencies (Diagram, Table) replace the connections canvas; the canvas is "Edit connections"
  { name: 'deps', hash: '#/w/{ws}/deps', reflow: true }, { name: 'deps-table', hash: '#/w/{ws}/deps?view=table', reflow: true }, { name: 'canvas', hash: '#/w/{ws}/deps?view=edit' },
  { name: 'editor', hash: '#/w/{ws}/c/{plan}' }, { name: 'history', hash: '#/w/{ws}/history', reflow: true }, { name: 'settings', hash: '#/settings', reflow: true },
  { name: 'kit', hash: '#/settings/ds' },
  // ux-v2 S1b: new shell pages
  { name: 'catalog', hash: '#/catalog', reflow: true }, { name: 'sources', hash: '#/settings/sources' },
  // ux-v2 S6e: the Catalog page with an entry open, the add-product dialog; the catalog part editor (Properties of a
  // product in Basic and Pro, List)
  { name: 'catalog-detail', hash: '#/catalog', reflow: true, then: async page => { await page.click('[data-testid^="cat-card-product-"]').catch(() => undefined); await new Promise(r => setTimeout(r, 300)); } },
  { name: 'catalog-add', hash: '#/catalog', then: async page => { await page.click('[data-testid="cat-add"]').catch(() => undefined); await new Promise(r => setTimeout(r, 300)); } },
  { name: 'library-props', hash: '#/w/{ws}/c/{lib}?sel={libsel}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.library' } },
  { name: 'library-pro', hash: '#/w/{ws}/c/{lib}?sel={libsel}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.library' } },
  { name: 'library-list', hash: '#/w/{ws}/c/{lib}', editor: { mode: 'basic', pane: 'list', type: 'myhouse.library' } },
  // ux-v2 S2: editor frame states – each host pane, Basic and Pro (the floor plan, v2 chrome since S3), then the
  // demo editor that declares its chrome (shell-demo.html; it shares this origin's storage, restored after it)
  { name: 'editor-check', hash: '#/w/{ws}/c/{plan}', editor: { mode: 'basic', pane: 'check' } },
  { name: 'editor-comments', hash: '#/w/{ws}/c/{plan}', editor: { mode: 'basic', pane: 'comments' } },
  { name: 'editor-pro', hash: '#/w/{ws}/c/{plan}', editor: { mode: 'pro', pane: 'props' } },
  // ux-v2 S3: the floor plan declares its chrome – its own List and Catalog panes (Basic and Pro)
  { name: 'plan-list', hash: '#/w/{ws}/c/{plan}', editor: { mode: 'basic', pane: 'list' } },
  { name: 'plan-catalog-pro', hash: '#/w/{ws}/c/{plan}', editor: { mode: 'pro', pane: 'catalog' } },
  // ux-v2 S4a: the building model declares its chrome – Properties (Basic, Pro), List and Check panes
  { name: 'model-props', hash: '#/w/{ws}/c/{model}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.model' } },
  { name: 'model-list-pro', hash: '#/w/{ws}/c/{model}', editor: { mode: 'pro', pane: 'list', type: 'myhouse.model' } },
  { name: 'model-check', hash: '#/w/{ws}/c/{model}', editor: { mode: 'basic', pane: 'check', type: 'myhouse.model' } },
  { name: 'demo-props', path: 'shell-demo.html#/w/dom-demo/c/model?sel=dom-demo%2Fmodel%23P03', editor: { mode: 'basic', pane: 'props', type: 'myhouse.model' } },
  { name: 'demo-list-pro', path: 'shell-demo.html#/w/dom-demo/c/model?sel=dom-demo%2Fmodel%23P03', editor: { mode: 'pro', pane: 'list', type: 'myhouse.model' } },
  // ux-v2 S6p: phone destinations (on the desktop viewport #/walk opens the 3D model, #/comments shows the page)
  { name: 'measure', hash: '#/capture', reflow: true }, { name: 'comments', hash: '#/comments', reflow: true }, { name: 'walk', hash: '#/walk' },
  // ux-v2 S4c: Sheets for print – the sheet with its Properties (Basic), Pro (technical data), Check
  { name: 'sheet-props', hash: '#/w/{ws}/c/{sheet}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.sheet' }, reflow: true },
  { name: 'sheet-pro', hash: '#/w/{ws}/c/{sheet}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.sheet' } },
  { name: 'sheet-check', hash: '#/w/{ws}/c/{sheet}', editor: { mode: 'basic', pane: 'check', type: 'myhouse.sheet' } },
  // ux-v2 S6b: the tile layout (Finishes) – drawing with Properties (Basic, Pro), List, Catalog; the Variants view;
  // the room card
  { name: 'finishes-props', hash: '#/w/{ws}/c/{fin}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.cladding' } },
  { name: 'finishes-pro', hash: '#/w/{ws}/c/{fin}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.cladding' } },
  { name: 'finishes-list', hash: '#/w/{ws}/c/{fin}', editor: { mode: 'basic', pane: 'list', type: 'myhouse.cladding' } },
  { name: 'finishes-catalog', hash: '#/w/{ws}/c/{fin}', editor: { mode: 'basic', pane: 'catalog', type: 'myhouse.cladding' } },
  { name: 'finishes-variants', hash: '#/w/{ws}/c/{fin}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.cladding' }, then: async page => {
    await page.click('[data-testid="rtab-check"]').catch(() => undefined); await new Promise(r => setTimeout(r, 200));
    await page.click('[data-testid="rcmd-compare"]').catch(() => undefined); await new Promise(r => setTimeout(r, 400)); } },
  { name: 'room-props', hash: '#/w/{ws}/c/{room}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.room' } },
  // ux-v2 S4b: the site editor on the contract – Properties (plot balance), List, Check in Pro
  { name: 'site-props', hash: '#/w/{ws}/c/{site}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.site' } },
  { name: 'site-list', hash: '#/w/{ws}/c/{site}', editor: { mode: 'basic', pane: 'list', type: 'myhouse.site' } },
  { name: 'site-props-pro', hash: '#/w/{ws}/c/{site}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.site' } },
  // ux-v2 S6a: the shared interiors editor – a bathroom (set created through its canvas action) with every pane, Pro,
  // and a kitchen part with its Catalog
  { name: 'bath-props', hash: '#/w/{ws}/c/{bath}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.bathroom' }, reflow: true },
  { name: 'bath-catalog', hash: '#/w/{ws}/c/{bath}', editor: { mode: 'basic', pane: 'catalog', type: 'myhouse.bathroom' } },
  { name: 'bath-list-pro', hash: '#/w/{ws}/c/{bath}', editor: { mode: 'pro', pane: 'list', type: 'myhouse.bathroom' } },
  { name: 'bath-check', hash: '#/w/{ws}/c/{bath}', editor: { mode: 'basic', pane: 'check', type: 'myhouse.bathroom' } },
  { name: 'kitchen-catalog', hash: '#/w/{ws}/c/{kitchen}', editor: { mode: 'basic', pane: 'catalog', type: 'myhouse.kitchen' } },
  { name: 'kitchen-props-pro', hash: '#/w/{ws}/c/{kitchen}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.kitchen' } },
  // ux-v2 S6d: section (line through the building), schedule (data grid canvas), render
  { name: 'section-props', hash: '#/w/{ws}/c/{section}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.section' }, reflow: true },
  { name: 'section-pro', hash: '#/w/{ws}/c/{section}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.section' } },
  { name: 'schedule-props', hash: '#/w/{ws}/c/{schedule}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.schedule' }, reflow: true },
  { name: 'schedule-pro', hash: '#/w/{ws}/c/{schedule}', editor: { mode: 'pro', pane: 'props', type: 'myhouse.schedule' } },
  { name: 'render-props', hash: '#/w/{ws}/c/{render}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.render' } },
  // ux-v2 S5: #/create redirects to the project page with the "New part" sheet open – last, because the modal sheet
  // stays open across the hash navigations of this loop
  // ux-v2 S6c: source editors (documents, underlay, photos, survey) – empty parts made through the UI
  { name: 'docs-props', hash: '#/w/{ws}/c/{docs}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.documents' } },
  { name: 'docs-list', hash: '#/w/{ws}/c/{docs}', editor: { mode: 'basic', pane: 'list', type: 'myhouse.documents' } },
  { name: 'underlay-props', hash: '#/w/{ws}/c/{ul}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.underlay' } },
  { name: 'underlay-list-pro', hash: '#/w/{ws}/c/{ul}', editor: { mode: 'pro', pane: 'list', type: 'myhouse.underlay' } },
  { name: 'photos-props', hash: '#/w/{ws}/c/{ph}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.photos' } },
  { name: 'survey-props', hash: '#/w/{ws}/c/{sv}', editor: { mode: 'basic', pane: 'props', type: 'myhouse.survey' } },
  { name: 'survey-list-pro', hash: '#/w/{ws}/c/{sv}', editor: { mode: 'pro', pane: 'list', type: 'myhouse.survey' } },
  { name: 'create', hash: '#/create', reflow: true },
];
const report = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await setLocale(page, LOCALE);
  // the audit edits items right away: items open in Edit and autosave (shell/editMode.ts automation switch)
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('myhouse.itemMode', 'edit'); } catch { /* storage blocked */ } });
  const ws = await seedSynthetic(page, srv.url);
  const plan = await floorPlanId(page, srv.url, ws);
  // the seeded project's building model (ids are slugs of the localised names – read them from the project's links)
  const model = await page.$$eval('a[href*="/c/"]', as => as.map(a => decodeURIComponent(a.getAttribute('href').split('/c/')[1].split(/[?/]/)[0]))).then(ids => ids.find(id => /model/.test(id)) ?? '');
  // S4c: a "Sheets for print" part with one sheet (New part → Create and open → first sheet)
  await page.goto(`${srv.url}#/create?ws=${encodeURIComponent(ws)}&type=myhouse.sheet`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="new-create-open"]', { timeout: 15000 });
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="new-create-open"]')].filter(x => !x.disabled); b.at(-1)?.click(); });
  await page.waitForFunction(() => /\/c\//.test(location.hash), { timeout: 15000 });
  const sheet = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split(/[?/]/)[0]));
  await page.waitForSelector('[data-testid="sh-place-all"], [data-testid="sh-new-sheet"]', { timeout: 15000 });
  await page.evaluate(() => (document.querySelector('[data-testid="sh-place-all"]') ?? document.querySelector('[data-testid="sh-new-sheet"]'))?.click());
  await new Promise(r => setTimeout(r, 2000));    // let the sheet action and its autosave finish
  // ux-v2 S6b: a Finishes part with a room typed by hand and tiles laid, and a room card (synthetic, through the UI)
  const addPart = async type => {
    await page.goto(`${srv.url}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(`[data-testid="type-${type}"]`, { timeout: 15000 });
    await page.evaluate(t => document.querySelector(`[data-testid="type-${t}"]`)?.click(), type);
    await new Promise(r => setTimeout(r, 800));
    await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="new-create-open"]')].filter(x => !x.disabled); b.at(-1)?.click(); });
    await page.waitForSelector('.sh-editor', { timeout: 15000 });
    await new Promise(r => setTimeout(r, 800));
    return page.evaluate(() => decodeURIComponent((location.hash.split('/c/')[1] ?? '').split('?')[0]));
  };
  const fin = await addPart('myhouse.cladding');
  await page.click('[data-testid="cl-empty-room"]').catch(() => undefined);
  await new Promise(r => setTimeout(r, 600));
  if (await page.$('[data-testid="pane-props"]') && (await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') await page.click('[data-testid="pane-props"]');
  await new Promise(r => setTimeout(r, 400));
  await page.click('[data-testid="cl-lay-tiles"]').catch(() => undefined);
  await new Promise(r => setTimeout(r, 2500));   // autosave
  const room = await addPart('myhouse.room');
  await new Promise(r => setTimeout(r, 2500));
  if (!fin || !room || !(await page.evaluate(() => !!document.querySelector('.rm')))) throw new Error(`could not create the Finishes / room parts (${fin}, ${room})`);
  // ux-v2 S4b: a Site part (the New part sheet wires the plan to it)
  const site = await addPart('myhouse.site');
  await new Promise(r => setTimeout(r, 2500));   // autosave
  if (!site) throw new Error('could not create the Site part');
  // ux-v2 S6a: a bathroom (choose its room when asked, then create the set) and a kitchen
  const bath = await addPart('myhouse.bathroom');
  await page.evaluate(() => document.querySelector('[data-testid^="ba-room-"]')?.click()); await new Promise(r => setTimeout(r, 800));
  await page.evaluate(() => document.querySelector('[data-testid="ba-fitout"]')?.click()); await new Promise(r => setTimeout(r, 2500));
  const kitchen = await addPart('myhouse.kitchen');
  await new Promise(r => setTimeout(r, 2500));
  if (!bath || !kitchen) throw new Error(`could not create the interiors parts (${bath}, ${kitchen})`);
  const section = await addPart('myhouse.section');
  await page.click('[data-testid="se-auto-line"]').catch(() => undefined);
  await new Promise(r => setTimeout(r, 1500));
  const schedule = await addPart('myhouse.schedule');
  const render = await addPart('myhouse.render');
  await new Promise(r => setTimeout(r, 2500));   // autosave
  const extra = { section, schedule, render };
  const src = { docs: await addPart('myhouse.documents'), ul: await addPart('myhouse.underlay'), ph: await addPart('myhouse.photos'), sv: await addPart('myhouse.survey') };
  await new Promise(r => setTimeout(r, 2500));   // autosave
  // ux-v2 S6e: the project's catalog part (starts with the basic catalog)
  const lib = await addPart('myhouse.library');
  await new Promise(r => setTimeout(r, 2500));   // autosave
  const libsel = await page.waitForSelector('[data-testid^="lib-card-"]', { timeout: 10000 }).then(e => e.evaluate(x => x.dataset.id)).catch(() => '');
  if (!lib || !libsel) throw new Error(`could not create the catalog part (${lib}, ${libsel})`);
  console.log(`audit parts: ${fin}, ${room}, ${site}, ${bath}, ${kitchen}, ${section}, ${schedule}, ${render}, ${Object.values(src).join(', ')}, ${lib}`);
  for (const vp of [{ width: 1440, height: 900, tag: 'desktop' }, { width: 390, height: 844, tag: 'phone', isMobile: true, hasTouch: true }]) {
    await page.setViewport(vp);
    for (const pg of pages) {
      if (pg.hash?.includes('{model}') && !model) { console.log(`– ${pg.name}: no building model in the seeded project`); continue; }
      const url = pg.path ? `${srv.url}${pg.path}` : `${srv.url}${pg.hash.replace('{ws}', encodeURIComponent(ws)).replace('{plan}', encodeURIComponent(plan)).replace('{fin}', encodeURIComponent(fin)).replace('{room}', encodeURIComponent(room)).replace('{sheet}', encodeURIComponent(sheet)).replace('{site}', encodeURIComponent(site)).replace('{bath}', encodeURIComponent(bath)).replace('{kitchen}', encodeURIComponent(kitchen)).replace('{docs}', encodeURIComponent(src.docs)).replace('{ul}', encodeURIComponent(src.ul)).replace('{ph}', encodeURIComponent(src.ph)).replace('{sv}', encodeURIComponent(src.sv)).replace('{libsel}', encodeURIComponent(`${ws}/${lib}#${libsel}`)).replace('{lib}', encodeURIComponent(lib))}`.replace('{model}', encodeURIComponent(model)).replace(/\{(section|schedule|render)\}/, (_m, k) => encodeURIComponent(extra[k] ?? ''));
      const saved = pg.path ? await page.evaluate(() => JSON.stringify({ ...localStorage })) : null;
      if (pg.editor) {
        // editor-frame preferences (last pane: shell/editor/v2/editorPrefs.ts; mode: shell prefs) are read at load: set them, then load the page fresh
        await page.evaluate(e => {
          localStorage.setItem('myhouse.editor.v2', JSON.stringify({ pane: { [e.type ?? 'myhouse.floorplan']: e.pane } }));
          const prefs = JSON.parse(localStorage.getItem('myhouse.shell.prefs') ?? '{}');   // Basic / Pro lives in the shell prefs
          localStorage.setItem('myhouse.shell.prefs', JSON.stringify({ ...prefs, mode: e.mode }));
        }, pg.editor);
        await page.goto(url, { waitUntil: 'networkidle0' });
        await page.reload({ waitUntil: 'networkidle0' });
      } else await page.goto(url, { waitUntil: 'networkidle0' });
      await new Promise(r => setTimeout(r, 900));
      if (pg.then) await pg.then(page);
      // transient toasts (seeding, autosave) are dismissed first – they are not part of the page under test
      await page.evaluate(() => document.querySelectorAll('.ds-toast__x, .sh-message__x').forEach(b => b.click()));
      const v = await page.evaluate(inPage);
      // focus visible and not obscured: first 20 tab stops
      await page.evaluate(() => document.activeElement?.blur());
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement; if (!el || el === document.body) return null;
          const s = getComputedStyle(el), r = el.getBoundingClientRect();
          const has = st => (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || (st.boxShadow && st.boxShadow !== 'none');
          // the ring may be drawn by the field wrapper (:focus-within)
          const ring = has(s) || (el.parentElement && has(getComputedStyle(el.parentElement))) || (el.parentElement?.parentElement && has(getComputedStyle(el.parentElement.parentElement)));
          const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
          const top = document.elementFromPoint(cx, cy);
          const obscured = top && !el.contains(top) && !top.contains(el) && !top.closest('.ds-tooltip, .ds-tip__bubble, .ds-tip');
          return { el: `${el.tagName.toLowerCase()} «${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}»`, ring, obscured, offscreen: r.bottom < 0 || r.top > innerHeight };
        });
        if (!f) continue;
        if (!f.ring) v.push({ rule: '2.4.7 focus visible', el: f.el, detail: 'no outline / focus ring' });
        if (f.obscured && !f.offscreen) v.push({ rule: '2.4.11 focus not obscured', el: f.el, detail: 'covered by another element' });
      }
      if (pg.reflow && vp.tag === 'desktop') {
        await page.setViewport({ width: 320, height: 640 });
        await new Promise(r => setTimeout(r, 400));
        const sw = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('.sh-main')?.scrollWidth ?? 0));
        if (sw > 322) v.push({ rule: '1.4.10 reflow', el: pg.name, detail: `content ${sw}px wide at 320 CSS px (400 % zoom)` });
        await page.setViewport(vp);
      }
      report.push(...v.map(x => ({ page: `${vp.tag}:${pg.name}`, ...x })));
      // the demo (fake runtime) shares this origin's storage: put the real app's storage back
      if (saved) await page.evaluate(j => { localStorage.clear(); for (const [k, x] of Object.entries(JSON.parse(j))) localStorage.setItem(k, x); }, saved);
    }
  }
} finally { await browser.close(); srv.close(); }
const byRule = report.reduce((m, x) => ({ ...m, [x.rule]: (m[x.rule] ?? 0) + 1 }), {});
console.log(JSON.stringify(byRule, null, 1));
for (const x of report.slice(0, 80)) console.log(`${x.page}  [${x.rule}]  ${x.el}  ${x.detail}`);
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
if (report.length) process.exitCode = 1;
