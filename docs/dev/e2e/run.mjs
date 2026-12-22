// End-to-end suite of the key flows (E38-F03-S03) – synthetic data only, puppeteer-core + the runner's Chrome.
// Usage: node docs/dev/e2e/run.mjs [app/dist] [report.json]      (exit 1 when a flow fails)
// Env: PUPPETEER_CORE (path to puppeteer-core), CHROME (binary), E2E_ONLY=flow1,flow2, E2E_VIEWPORTS=desktop,phone, E2E_NET=slow,
//      E2E_LOCALE=en|pl (UI locale set explicitly before the app loads; default en).
// Controls are found by data-testid / data-template / ARIA, never by their (localised) label.
// Flows (each on the desktop 1440×900 and the phone 390×844 viewport):
//   new-house      Home → "New house" start card → the floor plan editor opens directly (not the canvas); the
//                  workspace has the plan, the building model and the room schedule;
//   pdf-start      Home → "I have a plan or a design" start card → lands in the first part's editor (never the
//                  dependencies diagram); Dependencies lists documents → underlay → plan; a synthetic PDF is
//                  uploaded into the documents editor when it offers a file input;
//   phone-capture  (ux-v2 S6p) phone: a room drawn on the plan (desktop), then on the phone, offline: Measure → survey →
//                  room → four walls with the big field (plausibility line, "Saved on this phone", "No signal"), the
//                  summary cannot send offline; back online the outbox is sent by itself ("Sent to the project").
//                  Desktop: #/capture renders the capture surface;
//   phone-nav      (ux-v2 S6p, phone only) exactly four labelled destinations; Project → overview → a part opens view
//                  only (explanation line; no ribbon, pane switcher, phone toolbar or drawing tool); a page the phone
//                  does not do (#/catalog, Dependencies) shows "Open on a computer to edit" and its Measure action
//                  works; Comments shows Share; 3D walkthrough opens the 3D model;
//   phone-view     (ux-v2 S6p, phone only) a room selected on the plan opens the bottom sheet with its properties and
//                  the comments placeholder; closing it clears the selection;
//   room-by-size   (usability round 2) "One room" lands on the empty plan → Room by size 2.4 × 3 → a 7.20 m² room;
//   r07-replay     "One room" start card → open the floor plan → select a room → the inspector shows its area
//                  and the why button opens the chain (R07-like single-room replay on synthetic data);
//   option-switch  (ux-v2 S6b) a Finishes part (the type with variants, sdk/options): Check › Compare variants →
//                  the Variants view switches A → B → A through its radiogroup (click and arrow keys); no options bar;
//   finishes-tiles (ux-v2 S6b) tile layout: room by hand → Lay tiles → tile length typed in Properties → Optimise
//                  start point (result in the status bar) → duplicate A as B, switch → undo twice;
//   canvas-keys    Project › Dependencies › Diagram: Tab moves between part cards (each announces its state), Enter
//                  selects one (the panel names it), "Open …" opens the editor (E05-F01-S03, retargeted in ux-v2 S5);
//   deps-review    draw a room on the plan → Dependencies shows the last change and its effect on each dependent part
//                  → "Undo this change everywhere" removes the room (ux-v2 S5, E09-F02-S01/S02).
//   catalog-browse (ux-v2 S6e) rail Catalog (already holding the basic catalog) → search "tile" → a product's properties and
//                  "Used in this project" → Add product → Finishes uses the catalog → the product laid from the Finishes
//                  Catalog pane → the Catalog lists the product as used in Finishes.
//   shell-nav      ux-v2 S1b: Home → Projects (rail) → project → part via the rail → switch part via the breadcrumb →
//                  Ctrl K "floor plan" → Enter; never more than one transient message on screen.
//   sheet-export   (ux-v2 S4c) a plan + a section → New part "Sheets for print" → the drawings are ready to place
//                  without Dependencies → "Place all drawings" → standard scales (1:100) → Export ▾ PDF for print.
//   plan-keyboard  (ux-v2 S3) the floor plan by keyboard only: crosshair wall start, Check fix + undo/redo, canvas
//                  render counter across pane / tab / mode changes, List → rename, List → wall length.
//   site-plot      (ux-v2 S4b) new house → keyboard walls → new Site part (plan wired) → "Plot by size" 13 × 30 m → Place
//                  building (P, Enter) → the boundary remark in the Check pane names the drawn distance → ] rotates the
//                  building by keyboard → the remark follows the new distance (finding m-k) → Ctrl Z restores it; the
//                  map canvas does not re-render for tab / pane changes.
//   section-elevation (ux-v2 S6d) 12 × 8 m house, gable along the longer side → Section part → line through the
//                  building → ridge / eaves on the section match the elevations within 10 mm, English texts → roof
//                  turned into a hip → the section follows → schedule template "Door and window schedule (by type)".
//   model-roof     (ux-v2 S4a) Massing and roof: walls drawn by keyboard on the plan → the model's 3D view fills the
//                  editor region → "Roof shape" adds the roof and focuses its Shape → Pitch typed and stepped by
//                  keyboard in Properties → keyboard orbit → opening / closing the pane keeps the camera → Ctrl Z undoes
//                  the pitch steps → chrome updates never re-render the 3D canvas.
//   view-edit      (owner 2026-12-12) an empty item opens in Edit; View asks Save / Don't save / Cancel; Don't save
//                  reverts; View has no editing tabs; Ctrl S saves; leaving asks, Save then navigates; a drawn item
//                  opens in View; Ctrl Z does nothing in View. Every other flow runs with myhouse.itemMode = 'edit'.
//   per-part-undo  (owner decision m-c) walls on the floor plan → roof + pitch 45° in the 3D model → back on the plan
//                  Undo is enabled and removes the plan's last wall; the roof keeps 45°; Ctrl Shift Z on the plan
//                  brings the wall back.
//   interiors-place (ux-v2 S6a) the shared interiors editor: a drawn room → new Bathroom part → "Create the bathroom set"
//                  → Catalog › WC and Basin placed by keyboard (Enter on the card, arrows, Enter) next to each other →
//                  the Check pane names the tight WC side space (To consider, good practice) → R turns the basin, M +
//                  arrows + Enter moves it along the wall → remark gone → Ctrl Z twice brings it back.
//   source-underlay (ux-v2 S6c, acceptance-5 A) Home "I have a plan" → file chooser → synthetic PDF → exactly ONE underlay
//                  (the template's, connected to the plan) opens; after calibration Trace walls is enabled; no empty-plan card
//                  → the Underlay: S, crosshair by arrows + Enter for A and B, the distance typed (9.45 m) → measured
//                  scale in Properties / List → the floor plan DRAWS the page (raster; canvas pixels) and View options › Underlay hides it → Ctrl Z restores "Not calibrated".
//   host-canvas    (E02-F01-S02 / E02-F06-S05) canvas share = editor canvas region area / window area at 1440×900 for the
//                  floor plan, massing and roof, plot, finishes and sheets, Basic and Pro: ≥ 58 % with the pane open and
//                  ≥ 76 % with it closed (fails below; two-row ribbon since 2026-12-12); the pane splitter resizes by keyboard (End,
//                  Enter = default) and the width survives a reload.
//   editor-contract (ux-v2 S2) the demo editor (shell-demo.html, declares its chrome with useEditorChrome): ribbon
//                  tablist ≤ 3 tabs, one pane at a time (switcher collapses), on-object toolbar for the selection
//                  (Alt F10), status hint, F6 region cycling, Ctrl . pane toggle, Basic|Pro survives a reload; the
//                  floor plan's v2 chrome (Draw tab, rcmd-wall, View options); the parts of the new-house project are
//                  opened one by one (the legacy-adapter check went with the adapter in S7).
import { writeFileSync } from 'node:fs';
import { CHROME_ARGS, LOCALE, chromePath, loadPuppeteer, serve, setLocale } from '../perf/lib.mjs';

const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const only = (process.env.E2E_ONLY ?? '').split(',').filter(Boolean);
const viewports = (process.env.E2E_VIEWPORTS ?? 'desktop,phone').split(',');
const VP = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Smallest valid single-page PDF (synthetic, no content). */
function syntheticPdf() {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>'];
  let body = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

/** Synthetic one-page plan PDF (no real data): a large dark filled block and a few lines, so a drawn underlay is
 *  measurable in the plan canvas pixels. */
function syntheticPlanPdf() {
  const content = '0.15 g 60 160 475 560 re f 1 g 2 w 120 300 m 470 300 l S 120 300 m 120 620 l S';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let body = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

/** The item each task flow's editor opens on (ids are slugs of the English item names, shell/templates.ts). */
const FLOW_FOCUS = { 'new-house': 'ground-floor-plan', 'plot-house': 'site', measure: 'survey', 'blank-plot': 'site', 'one-room': 'room-plan', installations: 'electrical-scheme' };
/** Click a task flow card on Home ('new-house', 'plot-house', 'existing-pdf', 'measure', 'blank-plot', 'one-room',
 *  'installations'). Task flows open the workspace page (#750); unless `stay` is set, the flow's first item is then
 *  opened, so the flows below keep starting in its editor. */
async function startTemplate(page, base, id, file, { stay = false } = {}) {
  // starting a project is computer work (ux-v2 S6p: the phone shows no start cards) – start it at desktop width
  const vp0 = page.viewport();
  if (vp0 && vp0.width < 768) { await page.setViewport({ width: 1440, height: 900 }); try { return await startTemplate(page, base, id, file, { stay }); } finally { await page.setViewport(vp0); } }
  await page.goto(`${base}#/home`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-startcard', { timeout: 15000 });
  const card = await page.$(`.sh-startcard[data-template="${id}"]`);
  if (!card) throw new Error(`no start card ${id}`);
  if (id === 'existing-pdf') {
    // acceptance-5 A: "I have a plan" opens a file chooser first (a synthetic plan PDF, generated here, never committed)
    const path = file ?? `/tmp/e2e-plan-${Date.now()}.pdf`;
    if (!file) writeFileSync(path, syntheticPlanPdf());
    const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), card.click()]);
    await chooser.accept([path]);
  } else await card.click();
  if (id === 'existing-pdf') {
    await page.waitForFunction(() => /#\/w\/[^/]+\/c\//.test(location.hash), { timeout: 20000 });
    return page.evaluate(() => decodeURIComponent(location.hash.split('/')[2]));
  }
  await page.waitForFunction(() => /^#\/w\/[^/?]+\/?(\?|$)/.test(location.hash), { timeout: 20000 });
  const ws = await page.evaluate(() => decodeURIComponent(location.hash.split('/')[2].split('?')[0]));
  if (!stay) await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(FLOW_FOCUS[id])}`, { waitUntil: 'domcontentloaded' });
  return ws;
}
/** Draw a closed 4 × 3 m room on the plan of a new "one-room" project (desktop viewport). Returns { ws, plan }. */
async function drawRoom(page, base) {
  const ws = await startTemplate(page, base, 'one-room');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
  if (!plan) throw new Error('the one-room template has no floor plan');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
  await sleep(1000);
  await page.keyboard.press('Escape');
  const box = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
  await (await page.$('[data-testid="rcmd-wall"], [data-testid="fp-tool-wall"]')).click();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
  for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(800);
  const place = await page.$('.mh-editor [data-testid="fp-place-room"]');
  if (!place) throw new Error('closed loop not detected: no "Place a room" action');
  await place.evaluate(b => b.click()); await sleep(1500);
  return { ws, plan };
}
/** Phone: no host ribbon, pane switcher, phone toolbar or drawing tool is visible (E27-F01-S01). */
const phoneChromeLeaks = page => page.evaluate(() => {
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  return [...document.querySelectorAll('.ev2-ribbon, [data-testid^="rcmd-"], [data-testid^="pane-"], .sh-edtoolbar, .ev2-status, [data-testid^="fp-tool-"], .sh-bnav')].filter(vis).map(e => e.getAttribute('data-testid') || e.className);
});
const PHONE_VP = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/** Count shown by a data-testid element (e.g. the floor plan summary). */
const countOf = (page, id) => page.evaluate(i => Number(document.querySelector(`[data-testid="${i}"]`)?.textContent ?? 0), id);
/** Click a context-menu item by its id (sdk/ui ContextMenu renders data-testid="menu-<id>"). */
const clickMenu = (page, id) => page.evaluate(i => { const b = document.querySelector(`[data-testid="menu-${i}"]`); b?.click(); return !!b; }, id);
/** The project's parts: Dependencies on a computer; on the phone (Dependencies is computer work) the project overview. */
async function openParts(page, base, ws, tab) {
  const phone = (page.viewport()?.width ?? 1440) < 768;
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}${phone ? '' : '/' + tab}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(phone ? '[data-testid^="phone-part-"]' : '[data-node]', { timeout: 15000 });
}
async function componentIds(page) {
  return page.evaluate(async () => {
    // read the component cards / rows the shell renders (no private API); the phone overview lists its part links
    const nodes = [...document.querySelectorAll('[data-node]')].map(n => n.getAttribute('data-node'));
    return nodes.length ? nodes : [...document.querySelectorAll('[data-testid^="phone-part-"]')].map(n => n.dataset.testid.slice('phone-part-'.length));
  });
}

/** ux-v2 S3: "Place a room" lives in the Properties pane (nothing selected) – open the pane when it is closed. */
async function placeRoomButton(page) {
  let b = await page.$('[data-testid="fp-place-room"]');
  if (!b && await page.$('[data-testid="pane-props"]')) {
    if ((await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') await page.click('[data-testid="pane-props"]');
    await sleep(300); b = await page.$('[data-testid="fp-place-room"]');
  }
  return b;
}

/** New item sheet (#751, #752): nothing is linked unless the user picks it. Pick, for every input the sheet shows,
 *  the first existing item it offers ("Use …"), as a user who wants it linked would, then Create and open. */
async function pickInputsAndCreate(page) {
  await page.evaluate(() => {
    for (const sel of document.querySelectorAll('[data-testid^="new-input-"] select')) {
      const opt = [...sel.options].find(o => o.value && !o.value.startsWith('*'));
      if (!opt) continue;
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      set.call(sel, opt.value); sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await sleep(200);
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="new-create-open"]')].filter(x => !x.disabled); b.at(-1)?.click(); });
}
/** ux-v2 S6b: create a Finishes (tile layout) part in a fresh "one room" project and open its editor. */
async function createFinishesPart(page, base) {
  const ws = await startTemplate(page, base, 'one-room');
  await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="type-myhouse.cladding"]', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.cladding"]')?.click());
  await sleep(800);
  await pickInputsAndCreate(page);
  await page.waitForSelector('.sh-editor', { timeout: 15000 });
  await page.waitForSelector('.cl-root', { timeout: 15000 });
  const id = await page.evaluate(() => decodeURIComponent((location.hash.split('/c/')[1] ?? '').split('?')[0]));
  return { ws, id };
}
/** Open a pane of the v2 editor frame when it is not already open. */
async function openPane(page, pane) {
  const sw = `[data-testid="pane-${pane}"]`;
  await page.waitForSelector(sw, { timeout: 10000 });
  if ((await page.$eval(sw, e => e.getAttribute('aria-expanded'))) !== 'true') await page.click(sw);
  await sleep(300);
}
/** Review tab → "Compare variants" → the Variants view. */
async function openVariants(page) {
  await page.click('[data-testid="rtab-review"]');
  await page.waitForSelector('[data-testid="rcmd-compare"]', { timeout: 5000 });
  await page.click('[data-testid="rcmd-compare"]');
  await page.waitForSelector('[data-testid="cl-variants"]', { timeout: 5000 });
}

/** Transient messages on screen (spec §7: at most one). */
const transientCount = page => page.evaluate(() => document.querySelectorAll('.sh-message, .ds-toast').length);

const FLOWS = {
  // task flows (#750): optional ready sets of EMPTY items; the card opens the workspace page, never an editor or a step
  async 'new-house'(page, base) {
    const ws = await startTemplate(page, base, 'new-house', undefined, { stay: true });
    const hash = await page.evaluate(() => decodeURIComponent(location.hash));
    if (/\/c\/|connections|deps/.test(hash)) throw new Error(`expected the workspace page, got ${hash}`);
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/ground-floor-plan`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor, [data-testid="phone-viewer"]', { timeout: 15000 });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await openParts(page, base, ws, 'connections');
    const nodes = await componentIds(page);
    for (const re of [/plan|rzut/i, /model/i, /schedule|zestaw/i]) if (!nodes.some(n => re.test(n))) throw new Error(`missing ${re} in ${nodes.join(', ')}`);
    return { ws, opened: hash.split('/c/')[1], nodes: nodes.length };
  },

  // Building view modes (#823): Plan is the default and never loads the 3D engine (#831); Split, 3D and Dollhouse show
  // the model that reads this floor plan, and the chosen mode is kept on the item.
  async 'view-modes'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'view modes are computer work' };
    const three = [];
    page.on('request', r => { if (/three\.module/.test(r.url())) three.push(r.url()); });
    // count WebGL contexts (#825: Plan creates none)
    await page.evaluateOnNewDocument(() => { const g = HTMLCanvasElement.prototype.getContext; window.__webgl = 0; HTMLCanvasElement.prototype.getContext = function (k, ...r) { if (/webgl/i.test(String(k))) window.__webgl++; return g.call(this, k, ...r); }; });
    const ws = await startTemplate(page, base, 'new-house');
    await page.waitForSelector('[data-testid="vm-select"]', { timeout: 20000 }).catch(() => { throw new Error('the floor plan has no view-mode switcher'); });
    if (await page.$eval('[data-testid="vm-select"]', s => s.value) !== 'plan') throw new Error('a new floor plan does not open in Plan');
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 }); await sleep(1500);
    if (three.length) throw new Error(`Plan loaded the 3D engine: ${three[0]}`);
    if (await page.evaluate(() => window.__webgl)) throw new Error('Plan created a WebGL context');
    const editing = async () => page.$$eval('[data-testid="mode-save"]', xs => xs.some(x => x.offsetParent));
    if (!(await editing())) { await page.click('[data-testid="mode-edit"]'); await page.waitForSelector('[data-testid="mode-save"]', { timeout: 10000 }); }
    for (const m of ['split', '3d', 'dollhouse']) {
      await page.select('[data-testid="vm-select"]', m);
      await page.waitForSelector(`[data-view-mode="${m}"] canvas`, { timeout: 30000 }).catch(() => { throw new Error(`${m} shows no 3D view`); });
      if (m === 'split' && (await page.$$(`[data-view-mode="${m}"] .mh-editor`)).length < 2) throw new Error('Split does not show the plan beside the 3D view');
      const n = await page.$$eval('[data-testid="vm-select"]', xs => xs.filter(x => x.offsetParent).length);
      if (n !== 1) throw new Error(`${m} shows the switcher ${n} times`);
      await page.waitForFunction(m => document.querySelector('[data-testid="vm-select"]')?.value === m, { timeout: 10000 }, m);
    }
    await page.select('[data-testid="vm-select"]', 'plan');
    await page.waitForFunction(() => !document.querySelector('[data-view-mode]'), { timeout: 10000 });
    if (!(await editing())) throw new Error('switching view modes ended the Edit session of the plan');
    await sleep(300);
    if (await page.evaluate(() => !!window.__modelViewer)) throw new Error('back in Plan, the 3D view was not freed');
    await page.select('[data-testid="vm-select"]', 'dollhouse');
    await page.waitForSelector('[data-view-mode="dollhouse"] canvas', { timeout: 30000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-view-mode="dollhouse"] canvas', { timeout: 30000 }).catch(() => { throw new Error('the chosen mode is not kept on the item'); });
    await page.select('[data-testid="vm-select"]', 'plan');
    await page.waitForFunction(() => !document.querySelector('[data-view-mode]'), { timeout: 10000 });
    return { ws, threeLoadedAfterSwitch: three.length > 0 };
  },

  // #937: the History page's export section says what its button does (this workspace only) and points to the
  // full backup in Settings
  async 'history-export'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'exporting is computer work' };
    const ws = await startTemplate(page, base, 'new-house', undefined, { stay: true });
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/history`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="chg-bundle-h"]', { timeout: 15000 });
    const { head, lead, buttons } = await page.evaluate(() => {
      const h = document.querySelector('[data-testid="chg-bundle-h"]'), sec = h.closest('section');
      return { head: h.textContent, lead: sec.textContent, buttons: [...sec.querySelectorAll('button')].map(b => b.textContent) };
    });
    if (!/this workspace/i.test(head) || /all workspaces/i.test(head)) throw new Error(`heading does not match the export: ${head}`);
    if (!buttons.some(b => /Export this workspace/.test(b))) throw new Error(`no "Export this workspace" button under it: ${buttons.join(' | ')}`);
    if (!/this workspace only/i.test(lead)) throw new Error('the text does not say it holds this workspace only');
    if (!(await page.$('[data-testid="chg-backup-all"] button'))) throw new Error('no way to the full backup in Settings');
    await page.click('[data-testid="chg-backup-all"] button');
    await page.waitForFunction(() => location.hash.startsWith('#/settings'), { timeout: 10000 });
    return { ws };
  },

  // #940: within one build the New item gallery offers the same item types on every load and in every workspace;
  // "Ready-made sets" sits under its own Templates heading after the nine categories.
  async 'gallery-stable'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'creating items is computer work' };
    const typesIn = async ws => {
      await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid^="type-myhouse."]', { timeout: 15000 });
      await sleep(500);
      return page.$$eval('[data-testid^="type-myhouse."]', xs => xs.map(x => x.getAttribute('data-testid')).sort());
    };
    const a = await startTemplate(page, base, 'blank-plot', undefined, { stay: true });
    const first = await typesIn(a);
    await page.reload({ waitUntil: 'domcontentloaded' }); await sleep(500);
    const reloaded = await typesIn(a);   // #/create opens the New item sheet over the workspace page
    await page.keyboard.press('Escape'); await sleep(300);
    const b = await startTemplate(page, base, 'new-house', undefined, { stay: true });
    const other = await typesIn(b);
    const again = await typesIn(a);
    for (const [name, list] of [['after a reload', reloaded], ['in another workspace', other], ['on a second visit', again]])
      if (list.join() !== first.join()) throw new Error(`the gallery offers different types ${name}: ${first.filter(x => !list.includes(x)).join(', ') || '-'} missing, ${list.filter(x => !first.includes(x)).join(', ') || '-'} added`);
    const order = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="ni-group-"], [data-testid="ni-templates-head"]')].map(x => x.getAttribute('data-testid')));
    const head = order.indexOf('ni-templates-head'), sets = order.indexOf('ni-group-sets');
    if (sets >= 0 && (head < 0 || head !== sets - 1 || order.slice(0, head).length !== 9)) throw new Error(`Ready-made sets is not under its own heading after the nine categories: ${order.join(', ')}`);
    return { types: first.length, sets: sets >= 0 };
  },

  // Plan + wall (#826) and Unfolded room (#827): a typed room, its wall elevation beside the plan with next / previous,
  // and the room folded out; neither loads the 3D engine.
  async 'wall-views'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'view modes are computer work' };
    const three = [];
    page.on('request', r => { if (/three\.module/.test(r.url())) three.push(r.url()); });
    const ws = await startTemplate(page, base, 'new-house');
    await page.waitForSelector('[data-testid="fp-roomsize-w"]', { timeout: 20000 });
    await page.click('[data-testid="fp-roomsize-w"]'); await page.keyboard.type('4');
    await page.click('[data-testid="fp-roomsize-l"]'); await page.keyboard.type('3');
    await page.click('[data-testid="fp-roomsize-create"]'); await sleep(1500);
    const unfoldedOff = await page.$eval('[data-testid="vm-select"] option[value="unfolded"]', o => o.disabled);
    await page.select('[data-testid="vm-select"]', 'plan-wall');
    await page.waitForSelector('[data-view-mode="plan-wall"]', { timeout: 10000 }).catch(() => { throw new Error('Plan + wall did not open'); });
    // pick the room: a click inside it on the plan
    const box = await (await page.$('[data-view-mode="plan-wall"] .mh-editor canvas, [data-view-mode="plan-wall"] .mh-editor svg')).boundingBox();
    const hashSel = () => page.evaluate(() => decodeURIComponent(location.hash).split('sel=')[1] ?? '');
    if (!(await hashSel())) { await page.keyboard.press('Escape'); await page.click('[data-testid="rtab-home"]').catch(() => undefined); }
    if (!(await hashSel())) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForSelector('[data-testid="vm-wall"]', { timeout: 10000 }).catch(async () => { throw new Error(`no wall elevation for the selected room (sel=${await hashSel()})`); });
    const first = await page.$eval('[data-testid="vm-wall"]', e => e.textContent);
    if (!/S1 \(1\//.test(first)) throw new Error(`with no wall clicked the walk should start at the top wall S1, got ${first}`);
    if (!(await page.$('[data-testid="vm-pane-plan-wall"] svg'))) throw new Error('the wall elevation draws nothing');
    await page.click('[data-testid="vm-next"]'); await sleep(400);
    const second = await page.$eval('[data-testid="vm-wall"]', e => e.textContent);
    if (second === first) throw new Error(`Next did not move to the next wall (${first})`);
    await page.click('[data-testid="vm-prev"]'); await sleep(400);
    if (await page.$eval('[data-testid="vm-wall"]', e => e.textContent) !== first) throw new Error('Previous did not go back');
    if (await page.$eval('[data-testid="vm-select"] option[value="unfolded"]', o => o.disabled)) throw new Error('Unfolded room stays disabled with a room selected');
    await page.select('[data-testid="vm-select"]', 'unfolded');
    await page.waitForSelector('[data-testid="vm-pane-unfolded"] svg', { timeout: 10000 }).catch(() => { throw new Error('Unfolded room draws nothing'); });
    const visible = await page.$$eval('[data-testid="vm-select"]', xs => xs.filter(x => x.offsetParent).length);
    if (visible !== 1) throw new Error(`Unfolded room shows ${visible} switchers`);
    await page.select('[data-testid="vm-pane-unfolded"] [data-testid="vm-select"]', 'plan');
    await page.waitForFunction(() => !document.querySelector('[data-view-mode]'), { timeout: 10000 });
    if (three.length) throw new Error(`a 2D view mode loaded the 3D engine: ${three[0]}`);
    return { ws, unfoldedOffWithoutRoom: unfoldedOff, walls: [first, second] };
  },

  // "New house on a plot" is one optional task flow (#750): plot, floor plan, model and schedule, all empty
  async 'plot-house'(page, base) {
    const ws = await startTemplate(page, base, 'plot-house', undefined, { stay: true });
    await openParts(page, base, ws, 'connections');
    const nodes = await componentIds(page);
    for (const re of [/site/i, /plan/i, /model/i, /schedule/i]) if (!nodes.some(n => re.test(n))) throw new Error(`missing ${re} in ${nodes.join(', ')}`);
    return { ws, nodes: nodes.length };
  },

  // New workspace is an empty sandbox (#749): no "What are you working on?" step, no item until the user adds one
  async 'empty-workspace'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'creating a workspace is computer work' };
    await page.goto(`${base}#/home`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid="home-new-ws"]', { timeout: 15000 });
    await page.click('[data-testid="home-new-ws"]');
    await page.waitForSelector('[data-testid="nws-name"]', { timeout: 5000 });
    if (await page.$('[data-testid="nws-flows"]')) throw new Error('New workspace still asks what the user is working on');
    await page.type('[data-testid="nws-name"]', `Sandbox ${Date.now()}`);
    await page.click('[data-testid="nws-create"]');
    await page.waitForFunction(() => /^#\/w\/[^/?]+\/?(\?|$)/.test(location.hash), { timeout: 15000 });
    const ws = await page.evaluate(() => decodeURIComponent(location.hash.split('/')[2].split('?')[0]));
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await sleep(2000);
    const n = (await componentIds(page)).length;
    if (n !== 0) throw new Error(`a new workspace has ${n} items before the user added any`);
    return { ws, items: n };
  },

  // item model (owner 2026-12-14): an item that needs a room can always be created (#751) and is never linked on its
  // own (#752). It starts blank; its first open offers use existing / start blank / build new, and "Build new" opens a
  // floor plan already linked to it, with the way back.
  async 'first-open'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'creating items is computer work' };
    const ws = await startTemplate(page, base, 'blank-plot', undefined, { stay: true });
    await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="type-myhouse.furnishing"]', { timeout: 15000 });
    await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.furnishing"]')?.click());
    await page.waitForSelector('[data-testid="new-input-rooms"] select', { timeout: 5000 }).catch(() => { throw new Error('the sheet does not ask where the rooms come from'); });
    const opts = await page.$eval('[data-testid="new-input-rooms"] select', s => ({ value: s.value, all: [...s.options].map(o => o.value) }));
    if (opts.value !== '') throw new Error(`an input was preselected: ${opts.value}`);
    if (!opts.all.includes('*build-new')) throw new Error(`no "Build new" choice: ${opts.all.join(', ')}`);
    await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="new-create-open"]')].filter(x => !x.disabled); b.at(-1)?.click(); });
    await page.waitForSelector('[data-testid="first-open"]', { timeout: 15000 }).catch(() => { throw new Error('creating furniture with no room was blocked, or its first open offers no choice'); });
    for (const id of ['first-use', 'first-blank', 'first-build']) if (!(await page.$(`[data-testid="${id}"]`))) throw new Error(`first open lacks ${id}`);
    const item = await page.evaluate(() => decodeURIComponent((location.hash.split('/c/')[1] ?? '').split('?')[0]));
    await page.click('[data-testid="first-build"]');
    await page.waitForSelector('[data-testid="first-back-btn"]', { timeout: 15000 }).catch(() => { throw new Error('"Build new" did not open the new item with the way back'); });
    const built = await page.evaluate(() => decodeURIComponent((location.hash.split('/c/')[1] ?? '').split('?')[0]));
    await page.click('[data-testid="first-back-btn"]');
    await page.waitForFunction(id => decodeURIComponent(location.hash).includes(`/c/${id}`), { timeout: 10000 }, item);
    await sleep(800);
    if (await page.$('[data-testid="first-open"]')) throw new Error('back on the item, the new input is not linked');
    return { ws, item, built };
  },

  // #753: an item's details list what it reads (with the linked items) and what it provides (with the items using it)
  async 'item-io'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'item details are computer work' };
    const ws = await startTemplate(page, base, 'new-house', undefined, { stay: true });
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/building-model?details=overview`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="details-inputs"]', { timeout: 15000 });
    const ins = await page.$eval('[data-testid="details-inputs"]', e => e.textContent);
    const outs = await page.$eval('[data-testid="details-outputs"]', e => e.textContent);
    if (!/Ground floor plan/.test(ins)) throw new Error(`inputs do not name the linked floor plan: ${ins}`);
    if (!/Room schedule/.test(outs)) throw new Error(`outputs do not name the room schedule using them: ${outs}`);
    return { ws };
  },

  // #895: Ctrl K "Use in a new item: Schedule" from a floor plan with unsaved edits asks Save / Don't save first, and
  // whichever is picked opens a schedule that exists (it used to be created inside the plan's edit session, so
  // "Don't save" took the new item away and left a dead link)
  async 'use-in-new'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'creating items is computer work' };
    const out = {};
    for (const answer of ['unsaved-discard', 'unsaved-save']) {
      const ws = await startTemplate(page, base, 'new-house');
      await page.waitForSelector('[data-testid="fp-roomsize-w"]', { timeout: 20000 });
      if (!(await page.$('[data-testid="mode-save"]'))) { await page.click('[data-testid="mode-edit"]'); await page.waitForSelector('[data-testid="mode-save"]', { timeout: 10000 }); }
      await page.click('[data-testid="fp-roomsize-w"]'); await page.keyboard.type('4');
      await page.click('[data-testid="fp-roomsize-l"]'); await page.keyboard.type('3');
      await page.click('[data-testid="fp-roomsize-create"]'); await sleep(1200);
      // save, then one more edit that stays unsaved: the storey's name in Properties
      if (await page.$eval('[data-testid="mode-save"]', b => b.getAttribute('aria-disabled') !== 'true')) { await page.click('[data-testid="mode-save"]'); await sleep(1200); }
      await page.keyboard.press('Escape'); await sleep(300);
      const named = await page.evaluate(() => { const l = [...document.querySelectorAll('label')].find(x => /^Storey name/.test(x.textContent.trim())); const i = l && (l.control ?? l.parentElement.querySelector('input')); if (!i) return false; i.focus(); i.select?.(); return true; });
      if (!named) throw new Error('no Storey name field to edit');
      await page.keyboard.type('Ground floor A'); await page.keyboard.press('Tab'); await sleep(800);
      await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'top-search', { timeout: 3000 });
      await page.keyboard.type('Use in a new item: Schedule');
      await page.waitForFunction(() => [...document.querySelectorAll('[role=listbox] [role=option]')].some(o => /Use in a new item: Schedule/.test(o.textContent)), { timeout: 5000 })
        .catch(() => { throw new Error('Ctrl K offers no "Use in a new item: Schedule"'); });
      await page.evaluate(() => [...document.querySelectorAll('[role=listbox] [role=option]')].find(o => /Use in a new item: Schedule/.test(o.textContent))?.click());
      await page.waitForSelector(`[data-testid="${answer}"]`, { timeout: 5000 }).catch(async () => { throw new Error(`no Save / Don't save question: ${await page.evaluate(() => decodeURIComponent(location.hash) + ' :: ' + document.body.innerText.slice(0, 300).replace(/\s+/g, ' '))}`); });
      await page.click(`[data-testid="${answer}"]`);
      await page.waitForFunction(() => /\/c\/[^/?]*schedule/i.test(decodeURIComponent(location.hash)), { timeout: 10000 }).catch(async () => { throw new Error(`no schedule opened after ${answer}: ${await page.evaluate(() => location.hash)}`); });
      await page.waitForFunction(() => document.querySelector('.sh-editor') || /does not exist/.test(document.body.innerText), { timeout: 15000 }); await sleep(800);
      const dead = await page.evaluate(() => /does not exist/.test(document.body.innerText));
      if (dead) throw new Error(`after ${answer} the new schedule does not exist`);
      out[answer] = { ws, at: await page.evaluate(() => decodeURIComponent(location.hash)) };
    }
    return out;
  },

  async 'land-add-discard'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'adding land items is computer work' };
    // #866: add a Map from the Plot's Land items in Edit, then leave with "Don't save": never land on a dead link
    const ws = await startTemplate(page, base, 'blank-plot');
    await openParts(page, base, ws, 'connections');
    const ids = await componentIds(page); const plot = ids.find(n => /^(plot|site|dzialka|działka)$/i.test(n)) ?? ids.find(n => /plot|site|dzialk|działk/i.test(n) && !/doc/i.test(n));
    if (!plot) throw new Error(`the new house has no Plot item: ${ids.join(', ')}`);
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plot)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor', { timeout: 20000 }); await sleep(800);
    if (!(await page.$('[data-testid="mode-save"]'))) { await page.click('[data-testid="mode-edit"]'); await page.waitForSelector('[data-testid="mode-save"]', { timeout: 10000 }); }
    await page.waitForSelector('[data-land-item="map"] button', { timeout: 10000 })
      .catch(async () => { throw new Error(`no Add for Map in Land items: ${await page.evaluate(() => document.body.innerText.slice(0, 400).replace(/\s+/g, ' '))}`); });
    const added = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-land-item="map"] button')].find(x => x.textContent.trim() === 'Add'); b?.click(); return !!b; });
    if (!added) throw new Error('the Map row offers no Add');
    await page.waitForSelector('[data-testid="unsaved-discard"]', { timeout: 8000 })
      .catch(async () => { throw new Error(`no Save / Don't save question: ${await page.evaluate(() => decodeURIComponent(location.hash))}`); });
    await page.click('[data-testid="unsaved-discard"]'); await sleep(1500);
    const at = await page.evaluate(() => decodeURIComponent(location.hash));
    const dead = await page.evaluate(() => /does not exist/.test(document.body.innerText));
    if (dead) throw new Error(`after Don't save the app shows a dead item link: ${at}`);
    return { ws, at };
  },

  async 'join-other-house'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'joining a room is computer work' };
    // the house: a one-room project with its walls drawn and a room placed on them
    const house = await startTemplate(page, base, 'one-room');
    await openParts(page, base, house, 'connections');
    const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
    await page.goto(`${base}#/w/${encodeURIComponent(house)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 }); await sleep(1000);
    await page.keyboard.press('Escape');
    const box = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
    const wallBtn = await page.$('[data-testid="rcmd-wall"], [data-testid="fp-tool-wall"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
    for (const [len, ang] of [['4000', '0'], ['3500', '90'], ['4000', '180'], ['3500', '270']]) {
      await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    const place = await placeRoomButton(page);
    if (!place) throw new Error('the house room could not be placed');
    await place.evaluate(b => b.click()); await sleep(1200);
    // a second project: a bathroom drawn on its own walls
    const own = await startTemplate(page, base, 'blank-plot');
    await page.goto(`${base}#/create?ws=${encodeURIComponent(own)}`, { waitUntil: 'domcontentloaded' });
    // a room on its own floor (#751: the room card brings its own walls)
    await page.waitForSelector('[data-testid="type-room:bedroom"]', { timeout: 15000 });
    await page.evaluate(() => document.querySelector('[data-testid="type-room:bedroom"]')?.click());
    await page.waitForSelector('[data-testid="room-opt-shape"]', { timeout: 15000 }); await page.click('[data-testid="room-opt-shape"]');
    await page.waitForSelector('[data-testid="room-shape-rect"]', { timeout: 5000 }); await page.click('[data-testid="room-shape-rect"]');
    await page.waitForSelector('[data-testid="room-build"]', { timeout: 5000 }); await page.click('[data-testid="room-build"]');
    await sleep(1500);
    const toolHash = await page.evaluate(() => location.hash);
    if (process.env.E2E_DEBUG) { console.log('after build', toolHash, house, own, await page.evaluate(() => [...document.querySelectorAll('a[href*="#/w/"]')].map(a => a.getAttribute('href')).filter((v, i, x) => x.indexOf(v) === i).slice(0, 12).join(' '))); await page.screenshot({ path: '/tmp/e2e-join-1.png' }); }
    await page.goto(`${base}${toolHash.split('?')[0]}`, { waitUntil: 'domcontentloaded' }); await sleep(1200);
    await page.waitForSelector('[data-testid="room-join-banner"]', { timeout: 10000 }).catch(() => { throw new Error(`no "Join the house" offer on the room with its own walls (${toolHash})`); });
    await page.click('[data-testid="room-join-open"]');
    await page.waitForSelector('[data-testid="room-join-other"]', { timeout: 10000 }).catch(() => { throw new Error('the join dialog does not offer the other project'); });
    const sel = await page.$('[data-testid="room-join-other"] ~ * select, .ds-dialog select');
    if (!sel) throw new Error('no project picker');
    await sel.select(house); await sleep(1500);
    if (process.env.E2E_DEBUG) await page.screenshot({ path: '/tmp/e2e-join-2.png' });
    const room = await page.waitForSelector('[data-testid^="room-join-other-"]:not([data-testid="room-join-other"])', { timeout: 10000 }).catch(() => null);
    if (!room) throw new Error('the house room is not listed');
    await room.click();
    await page.waitForFunction(h => location.hash.includes(`/w/${encodeURIComponent(h)}/`) || location.hash.includes(`/w/${h}/`), { timeout: 15000 }, house).catch(async () => { await page.screenshot({ path: '/tmp/e2e-join-x.png' }); throw new Error(`did not land in the house project: ${await page.evaluate(() => location.hash + ' | ' + [...document.querySelectorAll('[role=status],[role=alert],.ds-toast')].map(x => x.textContent).join(' | '))}`); });
    await sleep(1500);
    if (process.env.E2E_DEBUG) await page.screenshot({ path: '/tmp/e2e-join-3.png' });
    await openParts(page, base, house, 'connections');
    const nodes = await componentIds(page);
    const plans = nodes.filter(n => /plan|rzut|walls|ścian/i.test(n));
    if (await page.$('[data-testid="room-join-banner"]')) throw new Error('still asked to join after joining');
    return { house, own, nodes: nodes.length, plans };
  },

  async 'bathroom-one-item'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'creating items is computer work' };
    // one room = one item: a bathroom with its set reads as ONE item with layers (sidebar and item list)
    const ws = await startTemplate(page, base, 'blank-plot');
    await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="type-room:bathroom"]', { timeout: 15000 });
    await page.evaluate(() => document.querySelector('[data-testid="type-room:bathroom"]')?.click());
    await page.waitForSelector('[data-testid="room-opt-shape"]', { timeout: 15000 }); await page.click('[data-testid="room-opt-shape"]');
    await page.waitForSelector('[data-testid="room-shape-rect"]', { timeout: 5000 }); await page.click('[data-testid="room-shape-rect"]');
    await page.waitForSelector('[data-testid="room-build"]', { timeout: 5000 }); await page.click('[data-testid="room-build"]');
    await sleep(1500);
    const hash = await page.evaluate(() => location.hash.split('?')[0]);
    await page.goto(`${base}${hash}`, { waitUntil: 'domcontentloaded' }); await sleep(1200);
    const fit = await page.waitForSelector('[data-testid="ba-fitout"]', { timeout: 15000 }).catch(() => null);
    if (fit) { await fit.click(); await sleep(2000); }
    const report = await page.evaluate(() => [...document.querySelectorAll('[role=status],[role=alert],.ds-toast')].map(x => x.textContent).join(' | '));
    if (process.env.E2E_DEBUG) { console.log('REPORT', report); await page.screenshot({ path: '/tmp/e2e-bath-1.png' }); }
    // the item list: the bathroom once, its layers on a line beneath it
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' }); await sleep(1500);
    const rows = await page.$$eval('.pj-parts tbody th a.pj-partlink', as => as.map(a => a.textContent.trim()));
    const layers = await page.$$eval('[data-testid^="layers-"]', ds => ds.map(d => d.textContent.trim()));
    if (process.env.E2E_DEBUG) { console.log('ROWS', rows, 'LAYERS', layers); await page.screenshot({ path: '/tmp/e2e-bath-2.png' }); }
    if (rows.some(r => /· (Tiles|Fixtures|Plumbing|Lighting|3D view|Room sheet)|walls/i.test(r))) throw new Error(`layers listed as items: ${rows.join(' | ')}`);
    if (!layers.some(l => /Tiles/.test(l) && /Fixtures/.test(l))) throw new Error(`no layers line under the bathroom: ${layers.join(' | ')}`);
    return { ws, rows: rows.length, layers: layers[0] };
  },

  async 'pdf-start'(page, base, vp) {
    const ws = await startTemplate(page, base, 'existing-pdf');
    const landed = await page.evaluate(() => decodeURIComponent(location.hash));
    if (!/\/c\//.test(landed)) throw new Error(`expected the first part's editor, got ${landed}`);
    await page.waitForSelector('.sh-editor, [data-testid="phone-viewer"]', { timeout: 15000 });
    // #840: the plan chosen on Home reaches the Documents item, which opened before the chooser closed (the phone shows a viewer)
    if (vp !== 'phone') await page.waitForFunction(() => /e2e-plan-\d+\.pdf/.test(document.body.innerText), { timeout: 15000 }).catch(() => { throw new Error('the plan chosen on Home did not reach Documents'); });
    await openParts(page, base, ws, 'deps');
    const nodes = await componentIds(page);
    if (nodes.length < 2) throw new Error(`expected the PDF template to create several components, got ${nodes.join(', ')}`);
    const docs = nodes.find(n => /doc|dokument|pdf/i.test(n)) ?? nodes[0];
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(docs)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor, [data-testid="phone-viewer"]', { timeout: 15000 });
    const input = vp === 'phone' ? null : await page.$('.sh-editor input[type=file]');
    if (input) {
      const path = `/tmp/e2e-synthetic-${Date.now()}.pdf`;
      writeFileSync(path, syntheticPdf());
      await input.uploadFile(path);
      await sleep(1500);
    }
    const err = await page.$('.sh-edheaderr');
    if (err) throw new Error('editor reported an error after the PDF start');
    return { ws, landed: landed.split('/c/')[1], nodes: nodes.length, uploaded: !!input };
  },

  /** #840: "I have a plan" creates the workspace with its Documents item in the same click as the file chooser;
   *  cancelling the chooser leaves the empty Documents item open (never a silent no-op). */
  async 'pdf-start-cancel'(page, base, vp) {
    const vp0 = page.viewport();
    if (vp === 'phone') await page.setViewport({ width: 1440, height: 900 });
    try {
      await page.goto(`${base}#/home`, { waitUntil: 'networkidle0' });
      const card = await page.waitForSelector('.sh-startcard[data-template="existing-pdf"]', { timeout: 15000 });
      const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), card.click()]);
      await chooser.cancel();
      await page.waitForFunction(() => /#\/w\/[^/]+\/c\//.test(location.hash), { timeout: 20000 });
      await page.waitForSelector('.sh-editor', { timeout: 15000 });
      const landed = await page.evaluate(() => decodeURIComponent(location.hash));
      return { landed };
    } finally { if (vp === 'phone' && vp0) await page.setViewport(vp0); }
  },

  /** #857: the workspace page's Export holds that workspace only – never the other workspaces in this browser. */
  async 'export-one'(page, base, vp) {
    const first = await startTemplate(page, base, 'one-room', undefined, { stay: true });
    const second = await startTemplate(page, base, 'one-room', undefined, { stay: true });
    if (first === second) throw new Error('expected two workspaces');
    const vp0 = page.viewport();
    if (vp === 'phone') await page.setViewport({ width: 1440, height: 900 });
    try {
      await page.goto(`${base}#/w/${encodeURIComponent(second)}`, { waitUntil: 'domcontentloaded' });
      const btn = await page.waitForSelector('[data-testid="proj-export"]', { timeout: 15000 });
      await page.evaluate(() => { const o = URL.createObjectURL.bind(URL); window.__mhBlobs = []; URL.createObjectURL = b => { window.__mhBlobs.push(b); return o(b); }; });
      await btn.click();
      await page.waitForFunction(() => window.__mhBlobs?.length > 0, { timeout: 15000 });
      const text = await page.evaluate(() => window.__mhBlobs.at(-1).text());
      const b = JSON.parse(text);
      const ids = [...new Set(Object.keys(b.files).filter(p => /^workspaces\/[^/]+\/workspace\.yaml$/.test(p)).map(p => p.split('/')[1]))];
      if (ids.length !== 1 || ids[0] !== second) throw new Error(`the export holds ${ids.join(', ')} (expected only ${second})`);
      if (Object.keys(b.files).some(p => p.startsWith(`workspaces/${first}/`))) throw new Error('the other workspace is in the export');
      return { exported: second, files: Object.keys(b.files).length };
    } finally { if (vp === 'phone' && vp0) await page.setViewport(vp0); }
  },

  async 'phone-capture'(page, base, vp) {
    if (vp === 'phone') {
      await page.setViewport({ width: 1440, height: 900 });
      const { ws } = await drawRoom(page, base);
      await page.setViewport(PHONE_VP);
      // the phone viewport reloads the page: wait for the app (and its open project) before going to Measure, or the
      // capture flow mounts before the project is open and asks which project (a race, not a product path)
      await page.waitForSelector('[data-testid="phone-nav-measure"]', { timeout: 20000 }); await sleep(800);
      await page.goto(`${base}#/capture`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid="phone-nav-measure"][aria-current="page"]', { timeout: 15000 });
      await page.setOfflineMode(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      // the project is open: pick (or create) the survey, then the room
      await page.waitForSelector('.cap-row', { timeout: 10000 });
      await page.evaluate(() => document.querySelector('.cap-row')?.click()); await sleep(500);
      await page.waitForSelector('.cap-row', { timeout: 10000 });
      await page.evaluate(() => document.querySelector('.cap-row')?.click());
      await page.waitForSelector('[data-testid="capture-value"]', { timeout: 10000 });
      const progress = await page.$eval('[data-testid="capture-progress"]', e => e.textContent);
      if (!/Wall 1 of 4/.test(progress)) throw new Error(`progress line: ${progress}`);
      const lengths = ['3700', '2700', '3705', '2702'];
      for (const [i, v] of lengths.entries()) {
        await page.type('[data-testid="capture-value"]', v);
        if (i === 2) {
          const check = await page.$eval('[data-testid="capture-check"]', e => e.textContent);
          if (!/opposite wall/.test(check) || !/within tolerance/.test(check)) throw new Error(`plausibility line: ${check}`);
        }
        await page.click('[data-testid="capture-save"]'); await sleep(250);
        if (i < 3) await page.waitForFunction(n => document.querySelector('[data-testid="capture-progress"]')?.textContent.includes(`Wall ${n} of 4`), { timeout: 5000 }, i + 2);
      }
      const offState = await page.$eval('[data-testid="capture-save-state"]', e => e.textContent);
      const offLine = await page.$eval('[data-testid="capture-progress"]', e => e.textContent);
      if (!/Saved on this phone/.test(offState)) throw new Error(`offline save state: ${offState}`);
      if (!/No signal/.test(offLine)) throw new Error(`offline line: ${offLine}`);
      if (!(await page.$eval('[data-testid="capture-send"]', b => b.disabled))) throw new Error('Send is enabled offline');
      const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('myhouse.capture.v1.')).map(k => JSON.parse(localStorage.getItem(k)).length).reduce((a, b) => a + b, 0));
      if (stored !== 4) throw new Error(`expected 4 readings in the phone outbox, found ${stored}`);
      await page.setOfflineMode(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForFunction(() => /Sent to the project/.test(document.querySelector('[data-testid="capture-save-state"]')?.textContent ?? ''), { timeout: 8000 })
        .catch(() => { throw new Error('the outbox was not sent when the phone came back online'); });
      if (await phoneChromeLeaks(page).then(x => x.length)) throw new Error('desktop chrome on the phone Measure screen');
      return { ws, walls: lengths.length };
    }
    await page.goto(`${base}#/capture`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main, .sh-page, .sh-capture'), { timeout: 15000 });
    const text = await page.evaluate(() => document.body.innerText);
    if (/not found|nie znaleziono strony/i.test(text)) throw new Error('capture route not found');
    const actionable = await page.evaluate(() => document.querySelectorAll('button:not([disabled])').length);
    if (!actionable) throw new Error('capture page has no actionable control');
    return { buttons: actionable };
  },

  async 'r07-replay'(page, base, vp) {
    const ws = await startTemplate(page, base, 'one-room');
    await openParts(page, base, ws, 'connections');
    const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
    if (!plan) throw new Error('the one-room template has no floor plan');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await sleep(1000);
    // R07-like replay: draw the room's walls with the Wall tool (W), close the loop, insert the room from the hint
    await page.keyboard.press('Escape');
    const cv = await page.$('.mh-editor canvas, .mh-editor svg');
    const box = await cv.boundingBox();
    await page.focus('.mh-editor canvas, .mh-editor svg').catch(() => undefined);
    const wallBtn = await page.$('[data-testid="rcmd-wall"], [data-testid="fp-tool-wall"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    // exact rectangle: first corner by click, then each side typed: length, Tab, angle, ⏎ (no pointer precision needed)
    const cx = box.x + box.width * 0.3, cy = box.y + box.height * 0.3;
    await page.mouse.click(cx, cy); await sleep(150);
    for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
      await page.keyboard.type(len); await sleep(120);                       // digits open the value box (length)
      await page.keyboard.press('Tab'); await sleep(60);                      // → angle field
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    const walls = await countOf(page, 'fp-count-walls');
    if (vp === 'phone') return { ws, skipped: 'drawing walls is covered on desktop; the phone opens the plan editor only' };
    if (walls < 3) throw new Error(`expected ≥ 3 walls after drawing, the summary says ${walls}`);
    // the closed loop is reported without a room → the inspector's one-click "Place a room" (= Room tool click)
    const place = await placeRoomButton(page);
    if (!place) throw new Error('closed loop not detected: no "Place a room" action');
    if (process.env.E2E_DEBUG) await page.screenshot({ path: "/tmp/e2e-before-place.png" });
    await place.evaluate(b => b.click());   // DOM click: a toast may cover the inspector button await sleep(1000);
    if (process.env.E2E_DEBUG) await page.screenshot({ path: "/tmp/e2e-after-place.png" });
    const rooms = await countOf(page, 'fp-count-rooms');
    if (rooms < 1) { if (process.env.E2E_DEBUG) console.log("TOASTS:", await page.evaluate(() => [...document.querySelectorAll("[role=status],[role=alert],.ds-toast")].map(x => x.textContent).join(" | "))); throw new Error("the room was not created"); }
    // select the room by URN and open the why button from the inspector → the chain dialog
    let why = false, roomId = '';
    for (const id of ['R1', 'R01', 'R001']) {
      await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}?sel=${encodeURIComponent(`${ws}/${plan}#${id}`)}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.mh-editor', { timeout: 15000 }); await sleep(900);
      const btn = await page.$('.mh-editor .mh-why');
      if (!btn) continue;
      await btn.click();
      await page.waitForSelector('.sh-why, [role=dialog] .sh-why__link', { timeout: 8000 });
      why = (await page.$$('.sh-why__link')).length > 0; roomId = id;
      await page.keyboard.press('Escape');
      break;
    }
    if (!why) throw new Error('the why-chain did not open for the new room');
    // undo / redo of the replay keep the plan consistent
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(300);
    await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Z'); await page.keyboard.up('Shift'); await page.keyboard.up('Control'); await sleep(500);
    return { ws, walls, rooms, room: roomId, why };
  },

  // Owner feedback R2: heights. Draw a room, give it 2880 mm through the on-plan height box (click the room tag), and
  // verify the plan, the Heights view and the downstream room sheet (KPI + wall areas) reflect it; undo restores.
  // usability round 2: the "One room" start lands on the empty plan; typing the room's INSIDE size (2.40 × 3.00 m)
  // gives a closed room of exactly that floor area (first-time testers got 2.40 × 3.00 drawn on the wall centre lines)
  async 'room-by-size'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'drawing is a desktop flow' };
    const ws = await startTemplate(page, base, 'one-room');
    await page.waitForSelector('[data-testid="fp-room-by-size"]', { timeout: 20000 }).catch(() => { throw new Error('"One room" did not land on the plan with "Room by size"'); });
    await page.click('[data-testid="fp-roomsize-w"]'); await page.keyboard.type('2.4');
    await page.click('[data-testid="fp-roomsize-l"]'); await page.keyboard.type('3');
    await page.click('[data-testid="fp-roomsize-create"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="fp-room-by-size"]'), { timeout: 10000 }).catch(() => { throw new Error('"Create room" left the plan empty'); });
    await page.waitForFunction(() => /7[.,]20? ?m²/.test(document.body.innerText), { timeout: 10000 }).catch(() => { throw new Error('the created room is not reported as 7.2 m²'); });
    return { ws };
  },

  async 'room-height'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'drawing walls is covered on desktop' };
    const ws = await startTemplate(page, base, 'one-room');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    const ids = await componentIds(page);
    const plan = ids.find(n => /plan|rzut/i.test(n)), sheet = ids.find(n => n !== plan && /pomieszcz|room/i.test(n) && !/inwent|survey/i.test(n));
    if (!plan || !sheet) throw new Error(`template lacks plan/room sheet: ${ids.join(', ')}`);
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await sleep(1000);
    await page.keyboard.press('Escape');
    const cv = await page.$('.mh-editor canvas, .mh-editor svg');
    const box = await cv.boundingBox();
    const wallBtn = await page.$('[data-testid="rcmd-wall"], [data-testid="fp-tool-wall"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
    for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
      await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    const place = await placeRoomButton(page);
    if (!place) throw new Error('closed loop not detected');
    await place.evaluate(b => b.click());   // DOM click: a toast may cover the inspector button await sleep(1200);
    // the Heights view (ribbon View tab or the context menu) – then right-click the room → "Clear height…"
    // the plan view no longer refits while drawing (it stays put): "Zoom to fit" centres the room, then right-click
    // the canvas centre – well inside the room
    await page.mouse.click(box.x + box.width - 20, box.y + box.height - 20, { button: 'right' }); await sleep(300);   // empty corner (a toast may cover the left one) → "Zoom to fit"
    await clickMenu(page, 'fit');
    await sleep(400);
    const fitBox = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
    await page.mouse.click(fitBox.x + fitBox.width / 2, fitBox.y + fitBox.height / 2, { button: 'right' }); await sleep(300);
    const item = await page.$('[data-testid="menu-height"]');
    if (!item) throw new Error('no "Clear height" in the room context menu');
    await item.click();
    // ux-v2 S3: "Clear height" opens the Properties pane and focuses the room's Height field
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-fp-focus') === 'height', { timeout: 5000 })
      .catch(() => { throw new Error('"Clear height" did not focus the Height field in Properties'); });
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type('288cm'); await page.keyboard.press('Enter'); await sleep(1200);
    const planText = await page.evaluate(() => document.querySelector('[data-fp-focus="height"]')?.value ?? '');
    if (!/2[\s,.]?880/.test(planText)) throw new Error(`Properties do not show 2880: ${planText}`);
    if (!(await page.$('[data-testid="editor-pane"] [data-testid="fp-height-why"][data-basis="room"]'))) throw new Error('why text (override vs level default) missing');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(sheet)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor', { timeout: 15000 }); await sleep(1500);
    // the room sheet may ask which room – pick the first
    const pick = await page.$('.mh-editor select');
    if (pick) { const v = await page.evaluate(el => [...el.options].find(o => o.value)?.value ?? '', pick); if (v) { await page.select('.mh-editor select', v); await sleep(1200); } }
    const sheetText = await page.evaluate(() => document.querySelector('.mh-editor')?.innerText ?? document.body.innerText);
    if (process.env.E2E_DEBUG) { console.log(sheetText.slice(0, 600)); await page.screenshot({ path: '/tmp/e2e-height.png' }); }
    if (!/2[\s,.]?880|288(,0)?\s?cm|2[,.]88\s?m/.test(sheetText)) throw new Error('room sheet does not reflect the 2880 mm clear height');
    return { ws, plan, sheet };
  },

  async 'option-switch'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'phone: parts are read-only viewers (S6p); variants are switched on desktop' };
    // ux-v2 S6b: the host's options bar is gone – variants live in the Finishes editor ("Compare variants" → Variants)
    const { ws, id } = await createFinishesPart(page, base);
    await openVariants(page);
    if (!(await page.$('[data-testid="variant-opt-B"]'))) { await page.click('[data-testid="variant-duplicate"]'); await page.waitForSelector('[data-testid="variant-opt-B"]', { timeout: 5000 }); }
    const t0 = Date.now();
    await page.click('[data-testid="variant-opt-B"]'); await sleep(50); await page.click('[data-testid="variant-opt-A"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="variant-opt-A"]')?.getAttribute('aria-checked') === 'true', { timeout: 3000 });
    // the radiogroup also moves by arrow keys
    await page.focus('[data-testid="variant-opt-A"]'); await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-testid="variant-opt-B"]')?.getAttribute('aria-checked') === 'true', { timeout: 3000 })
      .catch(() => { throw new Error('ArrowRight did not activate variant B'); });
    if (await page.$('.sh-options')) throw new Error('the old options bar is still shown in the editor header');
    return { ws, component: id, switchMs: Date.now() - t0 };
  },

  // ux-v2 S6b: a tile layout end to end – a room typed by hand, tiles laid, the tile size changed by keyboard in
  // Properties, "Optimise start point" as one command with a result in the status bar, variants A/B compared, undo.
  async 'finishes-tiles'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'phone: parts are read-only viewers (S6p)' };
    const { ws, id } = await createFinishesPart(page, base);
    const num = tid => countOf(page, tid);
    await page.waitForSelector('[data-testid="cl-empty-room"]', { timeout: 10000 });
    await page.click('[data-testid="cl-empty-room"]');
    await openPane(page, 'props');
    await page.waitForSelector('[data-testid="cl-lay-tiles"]', { timeout: 10000 });
    await page.click('[data-testid="cl-lay-tiles"]');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="cl-count-tiles"]')?.textContent) > 0, { timeout: 10000 });
    const tiles600 = await num('cl-count-tiles');
    const qty600 = await page.$eval('[data-testid="cl-qty"]', e => e.textContent);
    if (!/pcs/.test(qty600) || !/%/.test(qty600)) throw new Error(`quantities without units / waste: ${qty600}`);
    // tile size by keyboard: focus the field, type, Enter
    await page.focus('[data-testid="cl-tile-length"]');
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type('300'); await page.keyboard.press('Enter');
    await page.waitForFunction(n => Number(document.querySelector('[data-testid="cl-count-tiles"]')?.textContent) > n, { timeout: 5000 }, tiles600)
      .catch(() => { throw new Error('changing the tile length did not change the layout'); });
    const tiles300 = await num('cl-count-tiles');
    const lenShown = await page.$eval('[data-testid="cl-tile-length"]', e => e.value);
    if (!/^300$/.test(lenShown)) throw new Error(`the tile length field shows ${lenShown}`);
    // optimise the start point: one command, a clear result
    const origin0 = await page.$eval('[data-testid="cl-origin"]', e => e.textContent);
    await page.click('[data-testid="rcmd-optimise"]');
    await page.waitForFunction(() => /start point/i.test(document.querySelector('[data-testid="status-hint"]')?.textContent ?? ''), { timeout: 5000 })
      .catch(() => { throw new Error('"Optimise start point" reported nothing in the status bar'); });
    const optimised = await page.$eval('[data-testid="status-hint"]', e => e.textContent);
    const origin1 = await page.$eval('[data-testid="cl-origin"]', e => e.textContent);
    // compare variants: duplicate A as B, switch, the layouts stay per variant
    await openVariants(page);
    await page.click('[data-testid="variant-duplicate"]');
    await page.waitForSelector('[data-testid="variant-opt-B"][aria-checked="true"]', { timeout: 5000 });
    await page.click('[data-testid="variant-opt-A"]');
    await page.waitForSelector('[data-testid="variant-opt-A"][aria-checked="true"]', { timeout: 5000 });
    // undo: back to B, then undo again removes B
    await page.click('[data-testid="rcmd-undo"]');
    await page.waitForSelector('[data-testid="variant-opt-B"][aria-checked="true"]', { timeout: 5000 }).catch(() => { throw new Error('undo did not restore variant B as active'); });
    await page.click('[data-testid="rcmd-undo"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="variant-opt-B"]'), { timeout: 5000 }).catch(() => { throw new Error('undo did not remove variant B'); });
    if ((await num('cl-count-tiles')) !== tiles300) throw new Error('the layout of variant A changed after undoing the variant steps');
    // a remark link (sel=) opens exactly that surface (architect M1)
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(id)}?sel=${encodeURIComponent('free:F3')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.cl-root', { timeout: 15000 });
    await openPane(page, 'props');
    await page.waitForFunction(() => /wall 2/.test(document.querySelector('.cl-props .ds-fhead__title')?.textContent ?? ''), { timeout: 5000 })
      .catch(() => { throw new Error('sel= did not open the linked surface'); });
    return { ws, component: id, tiles600, tiles300, origin: [origin0, origin1], optimised };
  },

  // ux-v2 S6e: the Catalog page – open it from the rail, start the project's catalog, search "tile", open a product
  // (properties, "Used in this project"), add a local product, let the Finishes part use the catalog and lay the new
  // product from its Catalog pane; back on the Catalog page the product is used in Finishes.
  async 'catalog-browse'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'phone: the Catalog page is computer work (phone-nav checks "Open on a computer")' };
    const { ws, id: fin } = await createFinishesPart(page, base);
    await page.waitForSelector('[data-testid="cl-empty-room"]', { timeout: 10000 });
    await page.click('[data-testid="cl-empty-room"]'); await sleep(500);
    await page.click('[data-testid="rail-catalog"]');
    await page.waitForFunction(() => location.hash === '#/catalog', { timeout: 5000 });
    await page.waitForSelector('[data-testid="rail-catalog"][aria-current="page"]', { timeout: 5000 }).catch(() => { throw new Error('the rail does not mark Catalog as current'); });
    // #752: a new Finishes item no longer adds a Catalog on its own – the user starts the basic catalog here
    await page.waitForSelector('[data-testid="cat-start-basic"], [data-testid^="cat-card-"]', { timeout: 15000 });
    if (await page.$('[data-testid="cat-start-basic"]')) await page.click('[data-testid="cat-start-basic"]');
    await page.waitForSelector('[data-testid^="cat-card-"]', { timeout: 15000 }).catch(() => { throw new Error('starting the basic catalog showed no products'); });
    const total = await page.$$eval('[data-testid^="cat-card-"]', els => els.length);
    // search "tile"
    await page.click('.cat-search input'); await page.keyboard.type('tile');
    await page.waitForFunction(n => document.querySelectorAll('[data-testid^="cat-card-"]').length < n && document.querySelectorAll('[data-testid^="cat-card-"]').length > 0, { timeout: 5000 }, total)
      .catch(() => { throw new Error('searching "tile" did not narrow the catalog to some tiles'); });
    const tiles = await page.$$eval('[data-testid^="cat-card-"]', els => els.map(e => e.textContent));
    if (!tiles.every(x => /tile|stone/i.test(x))) throw new Error(`"tile" also shows non-tiles: ${tiles.slice(0, 3).join(' | ')}`);
    // open a product: properties and "Used in this project"
    await page.click('[data-testid^="cat-card-product-"]');
    await page.waitForSelector('[data-testid="cat-detail-name"]', { timeout: 5000 });
    // keyboard: picking a card moves focus to the details heading; the picked card is aria-current
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'cat-detail-name', { timeout: 3000 })
      .catch(() => { throw new Error('picking a card did not move focus to the details heading'); });
    if (await page.$('[data-testid^="cat-card-"][aria-pressed]')) throw new Error('catalog cards still use aria-pressed');
    if (!(await page.$('[data-testid^="cat-card-product-"][aria-current="true"]'))) throw new Error('the picked card is not aria-current');
    const picked = await page.$eval('[data-testid="cat-detail-name"]', e => e.textContent);
    const used0 = await page.$eval('[data-testid="cat-used"]', e => e.textContent);
    if (!/Not used yet/.test(used0)) throw new Error(`an unused product says: ${used0}`);
    // add a local product
    await page.click('[data-testid="cat-add"]');
    await page.waitForSelector('[data-testid="cat-f-name"]', { timeout: 5000 });
    await page.type('[data-testid="cat-f-name"]', 'Test tile 30×60');
    await page.type('[data-testid="cat-f-nominal"]', '30×60');
    await page.type('[data-testid="cat-f-w"]', '598'); await page.type('[data-testid="cat-f-h"]', '298');
    await page.type('[data-testid="cat-f-amount"]', '79.90'); await page.type('[data-testid="cat-f-source"]', 'Quote 12/2026');
    await page.click('[data-testid="cat-dlg-save"]');
    await page.waitForFunction(() => /Test tile 30×60/.test(document.querySelector('[data-testid="cat-detail-name"]')?.textContent ?? ''), { timeout: 5000 })
      .catch(() => { throw new Error('the added product is not shown in the details'); });
    const card = await page.$('[data-testid="cat-card-product-test-tile-30-60"]');
    if (!card) throw new Error('the added product has no card (id test-tile-30-60)');
    // let the Finishes part use the catalog, then lay the product from its Catalog pane
    // #752: the user links the Finishes item to the Catalog here ("Use in"); nothing was linked when it was created
    if (await page.$(`[data-testid="cat-connect-${fin}"]`)) { await page.click(`[data-testid="cat-connect-${fin}"]`); await sleep(600); }
    const openPaneSel = `[data-testid="cat-open-pane-${fin}"]`;
    await page.waitForSelector(openPaneSel, { timeout: 5000 }).catch(() => { throw new Error('the new Finishes item is not marked as using the Catalog'); });
    await page.click(openPaneSel);
    await page.waitForSelector('.cl-root', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="pane-catalog"]')?.getAttribute('aria-expanded') === 'true', { timeout: 5000 })
      .catch(() => { throw new Error('the Finishes part did not open with its Catalog pane'); });
    const prod = '[data-testid$="#test-tile-30-60"][data-testid^="cl-product-"]';
    await page.waitForSelector(prod, { timeout: 10000 }).catch(() => { throw new Error('the new product is not in the Finishes Catalog pane'); });
    await page.click(prod); await sleep(800);
    // back to the Catalog: the product is used in Finishes
    await page.click('[data-testid="rail-catalog"]');
    await page.waitForSelector('[data-testid="cat-card-product-test-tile-30-60"]', { timeout: 10000 });
    await page.click('[data-testid="cat-card-product-test-tile-30-60"]');
    await page.waitForSelector(`[data-testid="cat-used-${fin}"]`, { timeout: 5000 }).catch(async () => {
      throw new Error(`the product laid in Finishes is not listed as used: ${await page.$eval('[data-testid="cat-used"]', e => e.textContent).catch(() => '?')}`);
    });
    return { ws, finishes: fin, total, tiles: tiles.length, picked };
  },

  async 'shell-nav'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'the rail, breadcrumb switcher and top-bar search are desktop chrome (phone: phone-nav)' };
    const ws = await startTemplate(page, base, 'new-house');
    let maxMsgs = await transientCount(page);
    await page.waitForSelector('[data-testid^="rail-part-"]', { timeout: 15000 });
    await page.goto(`${base}#/home`, { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="rail-projects"]');
    await page.waitForFunction(() => location.hash === '#/projects', { timeout: 5000 });
    const row = `[data-testid="projects-row-${ws}"]`;
    await page.waitForSelector(row, { timeout: 10000 });
    await page.click(row);
    await page.waitForFunction(w => decodeURIComponent(location.hash) === `#/w/${w}`, { timeout: 5000 }, ws);
    await page.waitForSelector('[data-testid="rail-project"][aria-current="page"]', { timeout: 5000 }).catch(() => { throw new Error('the rail does not mark the project page as current'); });
    await page.click('[data-testid^="rail-part-"]');
    await page.waitForFunction(() => location.hash.includes('/c/'), { timeout: 10000 });
    const first = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split('?')[0]));
    await page.waitForSelector(`[data-testid="rail-part-${first}"][aria-current="page"]`, { timeout: 5000 }).catch(() => { throw new Error('the open part is not marked current in the rail'); });
    maxMsgs = Math.max(maxMsgs, await transientCount(page));
    // focus alone never opens the search dropdown
    await page.focus('[data-testid="top-search"]'); await sleep(150);
    if (await page.$eval('[data-testid="top-search"]', e => e.getAttribute('aria-expanded')) !== 'false') throw new Error('focusing the search field opened the dropdown');
    // breadcrumb part switcher: a second click on the trigger closes it
    await page.click('[data-testid="crumb-part"]');
    await page.waitForSelector('[data-testid="crumb-part-menu"]', { timeout: 5000 });
    await page.click('[data-testid="crumb-part"]'); await sleep(200);
    if (await page.$('[data-testid="crumb-part-menu"]')) throw new Error('clicking the switcher again did not close it');
    // open it again and pick another part
    await page.click('[data-testid="crumb-part"]');
    await page.waitForSelector('[data-testid="crumb-part-menu"] [role=menuitemradio]', { timeout: 5000 });
    const other = await page.evaluate(() => [...document.querySelectorAll('[data-testid="crumb-part-menu"] [role=menuitemradio][aria-checked="false"]')].map(b => b.dataset.testid)[0]);
    if (!other) throw new Error('the part switcher lists no other part');
    await page.click(`[data-testid="${other}"]`);
    const otherId = other.replace(/^menu-part-/, '');
    await page.waitForFunction(id => decodeURIComponent(location.hash).includes(`/c/${id}`), { timeout: 5000 }, otherId);
    await page.waitForSelector('.sh-editor', { timeout: 15000 }); await sleep(1000);   // let the editor take its initial focus first
    // Ctrl K → "floor plan" → Enter opens a floor plan part
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'top-search', { timeout: 3000 });
    await page.keyboard.type('floor plan');
    await page.waitForFunction(() => [...document.querySelectorAll('[role=listbox] [role=option]')].some(o => /^pal-k:/.test(o.dataset.testid ?? '')), { timeout: 5000 })
      .catch(() => { throw new Error('Ctrl K found no part for "floor plan"'); });
    await sleep(300);
    const selected = () => page.evaluate(() => document.querySelector('[role=listbox] [role=option][aria-selected=true]')?.dataset.testid ?? '');
    for (let i = 0; i < 12 && !/^pal-k:/.test(await selected()); i++) await page.keyboard.press('ArrowDown');
    if (!/^pal-k:/.test(await selected())) throw new Error('could not reach the part result with the arrow keys');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /\/c\/[^?]*(plan|rzut)/i.test(decodeURIComponent(location.hash)), { timeout: 5000 });
    await sleep(300);
    if (await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'top-search')) throw new Error('focus stayed in the search field after opening a part');
    maxMsgs = Math.max(maxMsgs, await transientCount(page));
    if (maxMsgs > 1) throw new Error(`${maxMsgs} transient messages on screen at once`);
    return { ws, first, switchedTo: otherId, maxMsgs };
  },

  async 'canvas-keys'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'diagram keyboard flow is covered on desktop' };
    const ws = await startTemplate(page, base, 'measure');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="deps-diagram"] [data-node][tabindex="0"]', { timeout: 15000 });
    await page.focus('[data-node][tabindex="0"]');
    const first = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    await page.keyboard.press('Tab');
    const second = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    if (!first || !second || first === second) throw new Error(`Tab did not move between parts (${first} → ${second})`);
    if (!/state|stan|status/i.test(label)) throw new Error(`part card does not announce its state: ${label}`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(id => document.querySelector(`[data-node="${id}"]`)?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('[data-testid="deps-open"]'), { timeout: 5000 }, second);
    await page.focus('[data-testid="deps-open"]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.includes('/c/'), { timeout: 5000 });
    return { first, second };
  },

  async 'deps-review'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'drawing walls is covered on desktop' };
    const ws = await startTemplate(page, base, 'one-room');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
    if (!plan) throw new Error('the one-room template has no floor plan');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await sleep(1000);
    await page.keyboard.press('Escape');
    const box = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
    const wallBtn = await page.$('[data-testid="rcmd-wall"], [data-testid="fp-tool-wall"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
    for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
      await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    // the closed loop → "Place a room": the room reaches the parts that use the plan (the room interior)
    const place = await placeRoomButton(page);
    if (!place) throw new Error('closed loop not detected: no "Place a room" action');
    await place.evaluate(b => b.click()); await sleep(1200);
    const before = await countOf(page, 'fp-count-rooms');
    if (before < 1) throw new Error('the room was not created');
    // Dependencies: select the plan → the last change and its effects on the dependent parts
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps?sel=${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="deps-panel"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid="deps-undo-all"]', { timeout: 10000 });
    const effects = await page.$$eval('[data-testid="deps-effect"]', els => els.map(e => e.textContent.trim().slice(0, 80)));
    if (!effects.length) throw new Error('the last change lists no effect on the parts that use the plan');
    await page.click('[data-testid="deps-undo-all"]'); await sleep(800);
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="fp-count-rooms"]', { timeout: 20000 }); await sleep(800);
    const after = await countOf(page, 'fp-count-rooms');
    if (after !== before - 1) throw new Error(`undo everywhere: rooms ${before} → ${after}, expected ${before - 1}`);
    return { ws, effects, rooms: [before, after] };
  },

  // ux-v2 S4c (architect finding N2): a project with a floor plan and a section → New part "Sheets for print" → every
  // drawing is ready to place without Dependencies → "Place all drawings" → standard scale 1:100 → Export ▾ PDF.
  async 'sheet-export'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'phones show parts read-only; placing and exporting sheets is covered on desktop' };
    const ws = await startTemplate(page, base, 'new-house');
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await sleep(1000);
    await page.keyboard.press('Escape');
    const box = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
    const wallBtn = await page.$('[data-testid="rcmd-wall"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
    for (const [len, ang] of [['10000', '0'], ['8000', '90'], ['10000', '180'], ['8000', '270']]) {
      await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    const hashes = [];
    page.on('framenavigated', f => { if (f === page.mainFrame()) hashes.push(f.url()); });
    const create = async type => {
      await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}&type=${type}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="new-create-open"]', { timeout: 15000 });
      await sleep(400);
      await pickInputsAndCreate(page);
      await page.waitForFunction(() => /\/c\//.test(location.hash), { timeout: 15000 });
      await page.waitForSelector('.sh-editor', { timeout: 15000 });
      await sleep(1200);
    };
    await create('myhouse.section');
    // acceptance-5 B: Elevation ▾ South is ADDED alongside the section – the section stays
    await page.waitForSelector('[data-testid="rcmd-elevation"]', { timeout: 15000 });
    await page.click('[data-testid="rcmd-elevation"]'); await sleep(200); await page.click('[data-testid="menu-elevationS"]'); await sleep(1200);
    const elevTexts = await page.$$eval('[data-testid="se-canvas-S"] text', els => els.map(e => e.textContent.trim()));
    if (!elevTexts.includes('SOUTH ELEVATION')) throw new Error(`Elevation › South did not show the south elevation: ${elevTexts.filter(t => /[A-Z]{4}/.test(t)).join(' | ')}`);
    await page.click('[data-testid="vcmd-show"]'); await sleep(200); await page.click('[data-testid="menu-show-view"]'); await sleep(800);
    const secTexts = await page.$$eval('[data-testid="se-canvas-view"] text', els => els.map(e => e.textContent.trim()));
    if (!secTexts.includes('SECTION A-A')) throw new Error('choosing an elevation replaced the section');
    await create('myhouse.sheet');
    // every drawing of the project is ready to place – no Dependencies, no Inputs dialog
    await page.waitForSelector('[data-testid="sh-place-all"]', { timeout: 20000 });
    const drawings = await countOf(page, 'sh-count-drawings');
    if (drawings < 2) throw new Error(`expected the plan and the section drawings to be ready to place, got ${drawings}`);
    await page.click('[data-testid="rcmd-addDrawing"]'); await sleep(300);
    const listed = await page.$$eval('[data-testid^="menu-draw-"]', els => els.map(e => e.textContent.trim()));
    await page.keyboard.press('Escape'); await sleep(200);
    if (listed.length < 2) throw new Error(`Add drawing lists ${listed.length} drawings`);
    if (listed.some(t => /::|^[a-z0-9-]+$/.test(t))) throw new Error(`raw ids in Add drawing: ${listed.join(' | ')}`);
    await page.click('[data-testid="sh-place-all"]'); await sleep(1500);
    const sheets = await countOf(page, 'sh-count-sheets');
    if (sheets < 3) throw new Error(`Place all drawings made ${sheets} sheets (plan, section and south elevation expected)`);
    // m4: sheets are named after their drawings, the section and the elevation each on their own
    const sheetTitles = await page.$$eval('.sh2-strip [role=option]', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    if (!sheetTitles.some(t => /Section A-A/.test(t)) || !sheetTitles.some(t => /South elevation/.test(t))) throw new Error(`sheet titles: ${sheetTitles.join(' | ')}`);
    if (sheetTitles.some(t => /Section \/ elevation/.test(t))) throw new Error(`a sheet is titled with the part type: ${sheetTitles.join(' | ')}`);
    // standard scales only; the permit set's default is 1:100 (no 1:150)
    const scales = [];
    const pages = await page.$$('.sh2-strip [role=option]');
    for (const opt of pages) {
      await opt.click(); await sleep(400);
      scales.push(...await page.$$eval('.sh2-vp', els => els.map(e => Number(e.getAttribute('data-scale')))));
    }
    if (!scales.length || scales.some(s => ![10, 20, 25, 50, 100, 200, 500, 1000].includes(s))) throw new Error(`non-standard scales on the sheets: ${scales.join(', ')}`);
    if (!scales.includes(100)) throw new Error(`no drawing at 1:100: ${scales.join(', ')}`);
    const label = await page.evaluate(() => [...document.querySelectorAll('.sh2-svg text')].map(t => t.textContent).filter(t => /^1:\d+$/.test(t ?? '')));
    if (!label.includes('1:100')) throw new Error(`title block scale label: ${label.join(', ')}`);
    // Export ▾ → PDF for print: a PDF blob is produced and the status bar says so
    await page.evaluate(() => { const o = URL.createObjectURL; window.__pdf = []; URL.createObjectURL = b => { window.__pdf.push({ type: b.type, size: b.size }); return o.call(URL, b); }; });
    await page.click('[data-testid="rcmd-export"]'); await sleep(200);
    await page.click('[data-testid="menu-exportPdf"]');
    await page.waitForFunction(() => (window.__pdf ?? []).length > 0, { timeout: 30000 });
    const pdf = await page.evaluate(() => window.__pdf[0]);
    if (pdf.type !== 'application/pdf' || pdf.size < 2000) throw new Error(`export produced ${JSON.stringify(pdf)}`);
    await page.waitForFunction(() => /PDF ready/.test(document.body.innerText), { timeout: 10000 });
    if (hashes.some(h => /\/deps|\/connections/.test(h))) throw new Error('the flow needed Dependencies');
    return { ws, drawings, listed, sheets, scales, pdf };
  },
};


FLOWS['phone-nav'] = async (page, base, vp) => {
  if (vp !== 'phone') return { skipped: 'phone layout only' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.waitForSelector('[data-testid="phone-viewer"] .mh-editor', { timeout: 20000 });
  const items = await page.$$eval('[data-testid="phone-nav"] a', as => as.map(a => ({ id: a.dataset.testid, text: a.textContent.trim(), h: a.getBoundingClientRect().height })));
  if (items.map(i => i.text).join('|') !== 'Workspace|Measure|3D walkthrough|Comments') throw new Error(`phone nav: ${items.map(i => i.text).join(', ')}`);
  if (items.some(i => i.h < 44)) throw new Error('a phone nav target is smaller than 44 px');
  if (!(await page.$('[data-testid="phone-viewer-line"]'))) throw new Error('the viewer does not explain that drawing works on a computer');
  let leaks = await phoneChromeLeaks(page);
  if (leaks.length) throw new Error(`desktop chrome in the phone viewer: ${leaks.join(', ')}`);
  // Project → overview → a part
  await page.click('[data-testid="phone-nav-project"]');
  await page.waitForFunction(w => decodeURIComponent(location.hash) === `#/w/${w}`, { timeout: 5000 }, ws);
  await page.waitForSelector('[data-testid^="phone-part-"]', { timeout: 10000 });
  await page.click('[data-testid^="phone-part-"]');
  await page.waitForSelector('[data-testid="phone-viewer"]', { timeout: 10000 });
  // pages the phone does not do → "Open on a computer to edit" with what can be done instead
  for (const h of ['#/catalog', `#/w/${encodeURIComponent(ws)}/deps`, '#/settings']) {
    await page.goto(`${base}${h}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="phone-desktop-only"]', { timeout: 10000 }).catch(() => { throw new Error(`${h} does not say "Open on a computer"`); });
    leaks = await phoneChromeLeaks(page);
    if (leaks.length) throw new Error(`desktop chrome on ${h}: ${leaks.join(', ')}`);
  }
  await page.click('[data-testid="phone-instead-measure"]');
  await page.waitForFunction(() => location.hash.startsWith('#/capture'), { timeout: 5000 });
  // Comments → empty state with Share
  await page.click('[data-testid="phone-nav-comments"]');
  await page.waitForSelector('[data-testid="comments-share"]', { timeout: 5000 });
  // 3D walkthrough → the project's 3D model in the viewer, the nav marks it
  await page.click('[data-testid="phone-nav-walk"]');
  await page.waitForFunction(() => location.hash.includes('/c/'), { timeout: 10000 });
  await page.waitForSelector('[data-testid="phone-nav-walk"][aria-current="page"]', { timeout: 5000 });
  const primary = await page.evaluate(() => [...document.querySelectorAll('.sh-ph__actions .ds-btn--primary')].length);
  return { ws, items: items.length, primary };
};

FLOWS['phone-view'] = async (page, base, vp) => {
  if (vp !== 'phone') return { skipped: 'phone layout only' };
  await page.setViewport({ width: 1440, height: 900 });
  const { ws, plan } = await drawRoom(page, base);
  await page.setViewport(PHONE_VP);
  let opened = false;
  for (const id of ['R1', 'R01', 'R001']) {
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}?sel=${encodeURIComponent(`${ws}/${plan}#${id}`)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="phone-viewer"] .mh-editor', { timeout: 15000 }); await sleep(800);
    if (await page.$('[data-testid="phone-sheet"]')) { opened = true; break; }
  }
  if (!opened) throw new Error('selecting a room did not open the bottom sheet');
  const text = await page.$eval('[data-testid="phone-sheet"]', e => e.innerText);
  if (!/Properties/.test(text) || !/Comments/.test(text)) throw new Error(`bottom sheet content: ${text.slice(0, 200)}`);
  const leaks = await phoneChromeLeaks(page);
  if (leaks.length) throw new Error(`desktop chrome in the phone viewer: ${leaks.join(', ')}`);
  const said = await page.$eval('[data-testid="phone-sheet-announce"]', e => e.textContent);
  if (!/Selected:/.test(said)) throw new Error(`opening the sheet is not announced: "${said}"`);
  // Escape in the sheet closes it and puts focus back on the drawing region
  await page.focus('[data-testid="phone-sheet"] .sh-pv__sheethead .ds-iconbtn');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-testid="phone-sheet"]') && !location.hash.includes('sel='), { timeout: 5000 });
  if (!(await page.evaluate(() => !!document.activeElement?.closest('.sh-pv__canvas')))) throw new Error('focus did not return to the drawing after closing the sheet');
  return { ws, plan };
};

FLOWS['editor-contract'] = async (page, base, vp) => {
  const has = sel => page.$(sel).then(Boolean);
  const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.closest('[data-f6-region]')?.getAttribute('data-f6-region') ?? a.tagName) : ''; });
  if (vp === 'phone') {
    // the phone has no editor frame (S6p): the part opens in the view-only phone viewer
    const ws = await startTemplate(page, base, 'new-house');
    await page.waitForSelector('[data-testid="phone-viewer"] .mh-editor', { timeout: 15000 });
    const leaks = await phoneChromeLeaks(page);
    if (leaks.length) throw new Error(`desktop editor chrome on the phone: ${leaks.join(', ')}`);
    return { ws, skipped: 'ribbon / pane switcher are desktop regions; the phone viewer shows none' };
  }
  // ---- the floor plan declares v2 chrome; the project's parts are opened one by one (Check / Comments on the last) ----
  const ws = await startTemplate(page, base, 'new-house');
  await page.waitForSelector('.sh-editor[data-chrome="v2"] [data-testid="rtab-draw"]', { timeout: 20000 })
    .catch(() => { throw new Error('the floor plan does not declare its v2 chrome (Draw tab)'); });
  if (!(await has('.ev2-ribbon [data-testid="rcmd-wall"]'))) throw new Error('floor plan Wall command is not in the Draw tab');
  // since 2026-12-12 View options sit in the ribbon's View tab (same place for every item)
  await page.click('[data-testid="rtab-view"]'); await sleep(150);
  if (!(await has('.ev2-ribbon [data-testid="rcmd-options"]'))) throw new Error('floor plan View options missing in the View tab');
  await page.click('[data-testid="rtab-draw"]'); await sleep(150);
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  for (const id of await componentIds(page)) {
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor[data-chrome]', { timeout: 15000 }).catch(() => undefined); await sleep(800);
  }
  await page.click('[data-testid="pane-check"]'); await sleep(200);
  if (!(await has('[data-testid="check-pane"]'))) throw new Error('Check pane did not open');
  await page.click('[data-testid="pane-comments"]'); await sleep(200);
  if (!(await has('[data-testid="comments-share"]'))) throw new Error('Comments pane has no "Share project"');
  // ---- v2 declaration: the demo editor ----
  await page.goto(`${base}shell-demo.html#/w/dom-demo/c/model`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-editor[data-chrome="v2"]', { timeout: 15000 });
  const tabs = await page.$$eval('.ev2-ribbon [role=tab]', ts => ts.map(t => t.textContent));
  // one layout for every item (2026-12-12): Home, Insert, ≤ 2 more own tabs, then Review, View, Item
  const fixed = ['Home', 'Insert', 'Review', 'View', 'Item'];
  if (tabs[0] !== 'Home' || tabs[1] !== 'Insert' || tabs.slice(-3).join() !== 'Review,View,Item' || tabs.length > 7 || !fixed.every(f => tabs.includes(f))) throw new Error(`ribbon tabs: ${tabs.join(', ')}`);
  const unlabelled = await page.$$eval('.ev2-ribbon [role=toolbar] button', bs => bs.filter(b => !b.textContent.trim()).length);
  if (unlabelled) throw new Error(`${unlabelled} ribbon commands without a visible label`);
  // one pane at a time; clicking the open pane collapses it
  await page.click('[data-testid="pane-list"]'); await sleep(200);
  if ((await page.$$('[data-testid="editor-pane"]')).length !== 1 || (await page.$eval('[data-testid="editor-pane"]', e => e.getAttribute('data-pane'))) !== 'list') throw new Error('List pane did not open');
  await page.click('[data-testid="pane-list"]'); await sleep(200);
  if (await has('[data-testid="editor-pane"]')) throw new Error('clicking the open pane did not collapse it');
  await page.keyboard.down('Control'); await page.keyboard.press('.'); await page.keyboard.up('Control'); await sleep(200);
  if (!(await has('[data-testid="editor-pane"]'))) throw new Error('Ctrl . did not reopen the pane');
  // selection → on-object toolbar + status hint; Alt F10 focuses the toolbar
  await page.click('[data-el="P03"]'); await sleep(400);
  const ot = await page.$eval('[data-testid="object-toolbar"]', e => e.getAttribute('aria-label')).catch(() => '');
  if (!/P03/.test(ot)) throw new Error(`on-object toolbar missing or unlabelled: "${ot}"`);
  const hint = await page.$eval('[data-testid="status-hint"]', e => e.textContent);
  if (!/P03/.test(hint)) throw new Error(`status hint does not name the selection: ${hint}`);
  await page.keyboard.down('Alt'); await page.keyboard.press('F10'); await page.keyboard.up('Alt'); await sleep(100);
  if ((await active()) !== 'object-toolbar') throw new Error('Alt F10 did not focus the on-object toolbar');
  // Shift F10 on the drawing opens the selection's More menu
  await page.focus('[data-canvas-focus]');
  await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift'); await sleep(200);
  if (!(await has('[data-testid="menu-remarks"]'))) throw new Error('Shift F10 did not open the on-object More menu');
  await page.keyboard.press('Escape'); await sleep(100);
  // F6 reaches the drawing surface itself (data-canvas-focus), not a button inside the canvas region
  await page.focus('[data-testid="pane-props"]');
  for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.hasAttribute('data-canvas-focus'))); i++) { await page.keyboard.press('F6'); await sleep(60); }
  if (!(await page.evaluate(() => document.activeElement?.hasAttribute('data-canvas-focus')))) throw new Error('F6 never focused the drawing surface');
  // F6 cycles regions
  const seen = new Set();
  for (let i = 0; i < 10; i++) { await page.keyboard.press('F6'); await sleep(60); seen.add(await active()); }
  for (const r of ['top-bar', 'rail', 'ribbon', 'canvas', 'pane', 'panes']) if (!seen.has(r)) throw new Error(`F6 never reached the ${r} region (${[...seen].join(', ')})`);
  // two parts of the same type one after the other: the second keeps its ribbon (chrome tagged per part)
  await page.goto(`${base}shell-demo.html#/w/dom-demo/c/rzut-parter`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-editor[data-chrome="v2"] [data-testid="rtab-edit"]', { timeout: 15000 });
  await page.goto(`${base}shell-demo.html#/w/dom-demo/c/rzut-pietro`, { waitUntil: 'networkidle0' }); await sleep(400);
  if (!(await has('.sh-editor[data-chrome="v2"] [data-testid="rtab-edit"]'))) throw new Error('switching to a second part of the same type lost the ribbon');
  // Basic | Pro: same commands, preference survives a reload
  const ids = () => page.$$eval('.ev2-ribbon [data-testid^="rcmd-"]', bs => bs.map(b => b.getAttribute('data-testid')).join());
  await page.click('[data-testid="rtab-view"]'); await sleep(150);               // Basic | Pro live in the View tab
  const basicIds = await ids();
  await page.click('[data-testid="rcmd-mode-pro"]'); await sleep(200);
  if (basicIds !== await ids()) throw new Error('Basic and Pro show different ribbon commands');
  await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.sh-editor[data-mode]', { timeout: 15000 });
  if ((await page.$eval('.sh-editor', e => e.getAttribute('data-mode'))) !== 'pro') throw new Error('Pro was not remembered');
  await page.click('[data-testid="rtab-view"]'); await sleep(150); await page.click('[data-testid="rcmd-mode-basic"]');
  return { tabs: tabs.length, ws };
};

// ux-v2 S3: the floor plan by keyboard only (spec §13.2) – start a wall with the keyboard crosshair (W, arrows, Enter)
// and type the sides; apply the Check pane's "Place a room" fix with Enter, undo and redo it; prove that pane / tab /
// Basic|Pro changes never re-render the canvas (window.__mhCount.fpCanvas); select a room in the List pane and rename
// it; select a wall in the List and type its length in Properties.
FLOWS['plan-keyboard'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone views and measures; drawing by keyboard is a desktop flow' };
  const ws = await startTemplate(page, base, 'one-room');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
  if (!plan) throw new Error('the one-room template has no floor plan');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(1000);
  const count = (id) => page.evaluate(i => Number(document.querySelector(`[data-testid="${i}"]`)?.textContent ?? -1), id);
  const ctrl = async (k, shift = false) => { await page.keyboard.down('Control'); if (shift) await page.keyboard.down('Shift'); await page.keyboard.press(k); if (shift) await page.keyboard.up('Shift'); await page.keyboard.up('Control'); };
  // 1. the drawing surface is one tab stop with a visible focus ring
  await page.focus('[data-canvas-focus]');
  const ring = await page.evaluate(() => { const el = document.activeElement; const cs = getComputedStyle(el); return el.hasAttribute('data-canvas-focus') && (cs.boxShadow !== 'none' || cs.outlineStyle !== 'none'); });
  if (!ring) throw new Error('the drawing surface has no visible focus indicator');
  // 2. W, arrows move the crosshair, Enter places the first point, then length / Tab / angle / Enter per side
  await page.keyboard.press('w'); await sleep(200);
  if ((await page.$eval('[data-testid="rcmd-wall"]', b => b.getAttribute('aria-pressed'))) !== 'true') throw new Error('W did not arm the Wall tool');
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(40); }
  await page.keyboard.press('Enter'); await sleep(200);
  for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(200);
  // Tab is not trapped once no gesture runs
  await page.keyboard.press('Escape'); await page.focus('[data-canvas-focus]'); await page.keyboard.press('Tab'); await sleep(100);
  if (await page.evaluate(() => document.activeElement?.hasAttribute('data-canvas-focus'))) throw new Error('Tab is trapped in the drawing');
  await sleep(600);
  const walls = await count('fp-count-walls');
  if (walls < 3) throw new Error(`keyboard drawing made ${walls} walls`);
  // 3. Check pane: "Place a room" fix by keyboard, then undo / redo
  await page.click('[data-testid="pane-check"]'); await sleep(300);
  const fix = await page.$('[data-testid="check-pane"] [data-testid^="fix-"][data-testid*="face-no-seed"]');
  if (!fix) throw new Error('the Check pane offers no "Place a room" fix for the closed outline');
  await fix.focus(); await page.keyboard.press('Enter'); await sleep(1000);
  if ((await count('fp-count-rooms')) !== 1) throw new Error('the Check fix did not place the room');
  await page.focus('[data-canvas-focus]');
  await ctrl('z'); await sleep(600);
  if ((await count('fp-count-rooms')) !== 0) throw new Error('Ctrl Z did not undo the fix');
  await ctrl('Z', true); await sleep(800);
  if ((await count('fp-count-rooms')) !== 1) throw new Error('Ctrl Shift Z did not redo the fix');
  // 4. chrome updates never re-render the canvas
  await page.evaluate(() => { window.__mhCount = { fpCanvas: 0 }; });
  await page.mouse.move(5, 5); await sleep(4500);   // settle hover state and the autosave of the last change first
  const before = await page.evaluate(() => window.__mhCount.fpCanvas);
  // (opening / closing the pane resizes the canvas – a layout change, measured separately below)
  const steps = {};
  const step = async (name, fn) => { const a = await page.evaluate(() => window.__mhCount.fpCanvas); await fn(); await sleep(250); steps[name] = (await page.evaluate(() => window.__mhCount.fpCanvas)) - a; };
  await step('tabs', async () => { await page.click('[data-testid="rtab-insert"]'); await sleep(150); await page.click('[data-testid="rtab-review"]'); await sleep(150); await page.click('[data-testid="rtab-draw"]'); });
  await step('mode', async () => { await page.click('[data-testid="rtab-view"]'); await sleep(150); await page.click('[data-testid="rcmd-mode-pro"]'); await sleep(250); await page.click('[data-testid="rcmd-mode-basic"]'); await sleep(150); await page.click('[data-testid="rtab-draw"]'); });
  await step('panes', async () => { await page.click('[data-testid="pane-props"]'); await sleep(250); await page.click('[data-testid="pane-list"]'); });
  const after = await page.evaluate(() => window.__mhCount.fpCanvas);
  if (after !== before) throw new Error(`pane / tab / mode changes re-rendered the canvas: ${JSON.stringify(steps)} (changed: ${await page.evaluate(() => (window.__mhCount.fpChanged ?? []).join(','))})`);
  await step('pane close+open', async () => { await ctrl('.'); await sleep(250); await ctrl('.'); });
  // 5. List pane → room → rename by keyboard
  const row = await page.waitForSelector('[data-testid="editor-pane"] [data-testid^="fp-row-R"]', { timeout: 5000 });
  const roomId = (await row.evaluate(e => e.getAttribute('data-testid'))).slice(7);
  await row.focus(); await page.keyboard.press('Enter'); await sleep(400);
  if (!(await page.$('[data-testid="object-toolbar"]'))) throw new Error('selecting a List row did not show the on-object toolbar');
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('Enter'); await sleep(500);    // Enter on the selection → its main field
  if ((await page.evaluate(() => document.activeElement?.getAttribute('data-fp-focus'))) !== 'name') throw new Error('Enter on the selected room did not focus its name');
  await ctrl('a'); await page.keyboard.type('Studio'); await page.keyboard.press('Enter'); await sleep(800);
  const summary = await page.evaluate(() => document.querySelector('.ev2-canvas .ds-sr')?.textContent ?? '');
  if (!/Studio/.test(summary)) throw new Error(`rename did not reach the plan: ${summary}`);
  // 6. List → a wall → Length typed in Properties
  await page.click('[data-testid="pane-list"]'); await sleep(300);
  const wrow = await page.$('[data-testid="editor-pane"] [data-testid^="fp-row-"]:not([data-testid^="fp-row-R"])');
  if (!wrow) throw new Error('the List pane lists no wall');
  await wrow.focus(); await page.keyboard.press('Enter'); await sleep(400);
  // the on-object toolbar by keyboard: Alt F10, arrows to "Length", Enter → the Length field in Properties
  await page.focus('[data-canvas-focus]');
  await page.keyboard.down('Alt'); await page.keyboard.press('F10'); await page.keyboard.up('Alt'); await sleep(150);
  for (let i = 0; i < 6 && (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) !== 'ocmd-length'; i++) { await page.keyboard.press('ArrowRight'); await sleep(50); }
  await page.keyboard.press('Enter'); await sleep(500);
  if ((await page.evaluate(() => document.activeElement?.getAttribute('data-fp-focus'))) !== 'main') throw new Error('"Length" on the on-object toolbar did not focus the wall length');
  await ctrl('a'); await page.keyboard.type('4200'); await page.keyboard.press('Enter'); await sleep(800);
  const len = await page.evaluate(() => document.querySelector('[data-fp-focus="main"]')?.value ?? '');
  if (!/^4[\s,.]?200$/.test(len)) throw new Error(`the typed length is not shown: ${len}`);
  return { ws, walls, room: roomId, canvasRenders: steps };
};

// #907: with a wall selected, the arrows nudge it 10 mm per press (the status hint promises it), and a clicked room
// dimension takes a typed value
FLOWS['wall-nudge'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'nudging by keyboard is a desktop flow' };
  const { ws } = await drawRoom(page, base);
  const summary = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="editor-pane"] [data-testid^="fp-row-"]')].map(r => r.textContent).join(' | '));
  await page.click('[data-testid="pane-list"]'); await sleep(300);
  const wrow = await page.$('[data-testid="editor-pane"] [data-testid^="fp-row-"]:not([data-testid^="fp-row-R"])');
  if (!wrow) throw new Error('the List pane lists no wall');
  await wrow.focus(); await page.keyboard.press('Enter'); await sleep(400);
  await page.focus('[data-canvas-focus]'); await sleep(200);
  const hint = await page.evaluate(() => document.querySelector('.ev2-status')?.textContent ?? '');
  const s0 = await summary();
  for (const k of ['ArrowUp', 'ArrowLeft']) { for (let i = 0; i < 10; i++) { await page.keyboard.press(k); await sleep(40); } }
  await sleep(1000);
  const s1 = await summary();
  if (s1 === s0) throw new Error(`arrows did not move the selected wall (hint: ${hint.slice(0, 160)}; plan: ${s0.slice(0, 200)})`);
  // the room dimension of the selected wall: click it, type a value, Enter → the wall moves to it
  // the room dimension runs from the selected wall straight across the room, through the room's middle
  // (the plan is centred in the canvas; the dimension line crosses the upper part of the room)
  const cv = await (await page.$('[data-canvas-focus]')).boundingBox();
  await page.mouse.click(cv.x + cv.width / 2, cv.y + cv.height * 0.35); await sleep(300);
  const armed = await page.evaluate(() => document.querySelector('.ev2-status')?.textContent ?? '');
  if (!/Type the new dimension/.test(armed)) throw new Error(`clicking the room dimension did not open it for typing: ${armed.slice(0, 160)}`);
  await page.keyboard.type('2500'); await sleep(150); await page.keyboard.press('Enter'); await sleep(1000);
  const s2 = await summary();
  if (s2 === s1) throw new Error(`typing a value on the clicked dimension changed nothing (${s1.slice(0, 120)})`);
  return { ws, before: s0.slice(0, 120), nudged: s1.slice(0, 120), typed: s2.slice(0, 120) };
};

FLOWS['site-plot'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone views the site read-only; placing and rotating is a desktop flow' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(800);
  const ctrl = async (k, shift = false) => { await page.keyboard.down('Control'); if (shift) await page.keyboard.down('Shift'); await page.keyboard.press(k); if (shift) await page.keyboard.up('Shift'); await page.keyboard.up('Control'); };
  // 1. a 10 × 8 m house by keyboard on the floor plan
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('w'); await sleep(200);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(40); }
  await page.keyboard.press('Enter'); await sleep(200);
  for (const [len, ang] of [['10000', '0'], ['8000', '90'], ['10000', '180'], ['8000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(1500);
  const walls = await page.evaluate(() => Number(document.querySelector('[data-testid="fp-count-walls"]')?.textContent ?? 0));
  if (walls < 4) throw new Error(`keyboard drawing made ${walls} walls`);
  // 2. a Site part – the plan is wired to it automatically (suggested source)
  await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="type-myhouse.site"]', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.site"]')?.click()); await sleep(800);
  await pickInputsAndCreate(page);
  await page.waitForSelector('.st-map[data-canvas-focus]', { timeout: 20000 }); await sleep(1000);
  // 3. Plot by size 13 × 30 m (Properties), then Place building by keyboard (P, Enter = the middle of our plot);
  //    every step waits for a STATE (test ids), never for the network (map services may answer slowly on CI)
  const until = async (fn, what, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(150); } };
  if ((await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') await page.click('[data-testid="pane-props"]');
  const rect = await page.waitForSelector('[data-st-focus="rect"]', { timeout: 5000 });
  await rect.click({ clickCount: 3 }); await page.keyboard.type('13 x 30'); await page.keyboard.press('Enter');
  await until(() => page.evaluate(() => /m²/.test(document.querySelector('[data-testid="st-balance-plot"]')?.textContent ?? '')), 'the 13 × 30 m plot');
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('p');
  await until(() => page.$eval('[data-testid="rcmd-place"]', b => b.getAttribute('aria-pressed') === 'true'), '"Place building" armed by P');
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('Enter');
  const nearest = () => page.evaluate(() => document.querySelector('[data-testid="st-nearest"]')?.textContent ?? '-');
  const rotation = () => page.evaluate(() => document.querySelector('[data-testid="st-rotation-value"]')?.textContent ?? '-');
  const d0 = await until(async () => { const d = await nearest(); return d !== '-' && d; }, 'the building placed on the plot');
  const remarks = async () => {
    if ((await page.$eval('[data-testid="pane-check"]', e => e.getAttribute('aria-expanded'))) !== 'true') await page.click('[data-testid="pane-check"]');
    return page.evaluate(() => document.querySelector('[data-testid="check-pane"]')?.textContent ?? '');
  };
  const remarkWith = (d, what) => until(async () => { const r = await remarks(); return r.includes(`${d} m from boundary`) && r; }, what);
  const r0 = await remarkWith(d0, `the Check pane naming the drawn distance ${d0} m`);
  if (!/WT 2026 §11/.test(r0)) throw new Error('the boundary remark has no WT 2026 §11 basis');
  // walls 1.2 m from the side boundaries: below 1.5 m no exception applies (not even "no 16 × 16 m square") → To fix
  if (!/To fix/.test(r0)) throw new Error(`the boundary remark is not "To fix": ${r0.slice(0, 200)}`);
  // 4. rotate by keyboard (Move building is armed after placing): ] three times → the remark follows the drawing
  await page.focus('[data-canvas-focus]');
  if ((await page.$eval('[data-testid="rcmd-move"]', b => b.getAttribute('aria-pressed'))) !== 'true') await page.keyboard.press('m');
  await until(() => page.$eval('[data-testid="rcmd-move"]', b => b.getAttribute('aria-pressed') === 'true'), '"Move building" armed');
  const rot0 = await rotation();
  for (let i = 0; i < 3; i++) { const before = await rotation(); await page.keyboard.press(']'); await until(async () => (await rotation()) !== before, `turn ${i + 1}`); }
  const d1 = await until(async () => { const d = await nearest(); return d !== d0 && d; }, 'a new nearest distance after rotating');
  const r1 = await remarkWith(d1, `the remark following the rotation (${d1} m)`);
  if (r1.includes(`${d0} m from boundary`)) throw new Error(`the Check pane still shows the old distance ${d0} m`);
  // 5. one Ctrl Z undoes the three turns (grouped) and the remark returns to the first distance
  await page.focus('[data-canvas-focus]'); await ctrl('z');
  await until(async () => (await rotation()) === rot0, `Ctrl Z restoring the rotation ${rot0}`);
  const d2 = await nearest();
  if (d2 !== d0) throw new Error(`Ctrl Z did not restore the placement: ${d2} m instead of ${d0} m`);
  await remarkWith(d0, 'the remark following the undo');
  // 6. chrome updates never re-render the map canvas
  await page.evaluate(() => { window.__mhCount = { stCanvas: 0 }; });
  await page.mouse.move(5, 5); await sleep(4500);   // settle hover state and the autosave of the last change first (as plan-keyboard)
  const before = await page.evaluate(() => window.__mhCount.stCanvas);
  await page.click('[data-testid="rtab-review"]'); await sleep(150); await page.click('[data-testid="rtab-draw"]'); await sleep(150);
  await page.click('[data-testid="pane-list"]'); await sleep(300); await page.click('[data-testid="pane-props"]'); await sleep(300);
  const after = await page.evaluate(() => window.__mhCount.stCanvas);
  if (after !== before) throw new Error(`tab / pane changes re-rendered the map ${after - before}×`);
  if (process.env.E2E_SHOTS) { await openPane(page, 'props'); await sleep(400); await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-site.png` }); }
  return { ws, nearest: { placed: d0, rotated: d1, undone: d2 } };
};

FLOWS['model-roof'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone shows a read-only viewer (S6p); roof editing is a desktop flow' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const nodes = await componentIds(page);
  const plan = nodes.find(n => /plan|rzut/i.test(n)), model = nodes.find(n => /model/i.test(n));
  if (!plan || !model) throw new Error(`the new-house template lacks a plan or a model: ${nodes.join(', ')}`);
  const ctrl = async (k, shift = false) => { await page.keyboard.down('Control'); if (shift) await page.keyboard.down('Shift'); await page.keyboard.press(k); if (shift) await page.keyboard.up('Shift'); await page.keyboard.up('Control'); };
  // 1. a 9 × 6 m outline drawn by keyboard on the floor plan (the model is built from its walls)
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(800);
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('w'); await sleep(200);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(40); }
  await page.keyboard.press('Enter'); await sleep(200);
  for (const [len, ang] of [['9000', '0'], ['6000', '90'], ['9000', '180'], ['6000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(1500);
  // 2. the model: the 3D view fills the editor region
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(model)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.me-canvas[data-canvas-focus]', { timeout: 20000 });
  await page.waitForFunction(() => !!window.__modelViewer, { timeout: 15000 }); await sleep(1200);
  if (await page.$('[data-testid="pane-props"]') && (await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') { await page.click('[data-testid="pane-props"]'); await sleep(400); }
  const share = () => page.evaluate(() => { const c = document.querySelector('.me-canvas').getBoundingClientRect(), a = document.querySelector('.ev2-canvas').getBoundingClientRect(); return { ofRegion: (c.width * c.height) / (a.width * a.height), ofWindow: (c.width * c.height) / (innerWidth * innerHeight) }; });
  const open = await share();
  if (open.ofRegion < 0.95) throw new Error(`the 3D view fills ${Math.round(open.ofRegion * 100)} % of the editor region`);
  for (const id of ['me-pane', 'me-status', 'me-ribbon', 'me-navbtns']) if (await page.$(`.${id}`)) throw new Error(`the editor still renders its own .${id}`);
  // 3. Roof shape → the roof is added and its Shape field gets the focus
  await page.click('[data-testid="rtab-roof"]'); await sleep(150);
  await page.click('[data-testid="rcmd-roofShape"]');
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-me-focus') === 'shape', { timeout: 10000 })
    .catch(() => { throw new Error('"Roof shape" did not focus the Shape field of the new roof'); });
  await sleep(600);
  const pitchVal = () => page.evaluate(() => document.querySelector('[data-me-focus="pitch"]')?.value ?? '');
  const first = await pitchVal();
  if (first !== '38') throw new Error(`the new roof's pitch is ${first} (expected the 38° default)`);
  // 4. pitch by keyboard: typed, then stepped with the arrow key
  await page.focus('[data-me-focus="pitch"]'); await ctrl('a'); await page.keyboard.type('45'); await page.keyboard.press('Enter'); await sleep(900);
  if ((await pitchVal()) !== '45') throw new Error(`typed pitch not stored: ${await pitchVal()}`);
  await page.keyboard.press('ArrowUp'); await sleep(900);
  if ((await pitchVal()) !== '46') throw new Error(`ArrowUp did not step the pitch: ${await pitchVal()}`);
  // 5. orbit by keyboard; opening / closing the pane keeps the camera
  const pose = () => page.evaluate(() => { const p = window.__modelViewer.pose(); return p.dir.map(v => Math.round(v * 1000) / 1000).join(','); });
  await page.focus('[data-canvas-focus]'); const p0 = await pose();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await sleep(60); }
  await sleep(300); const p1 = await pose();
  if (p1 === p0) throw new Error('arrow keys on the 3D view did not orbit');
  await ctrl('.'); await sleep(500); const closed = await share(); await ctrl('.'); await sleep(500);
  if ((await pose()) !== p1) throw new Error('opening / closing the pane changed the camera');
  // 6. undo the two pitch steps
  await page.focus('[data-canvas-focus]'); await ctrl('z'); await sleep(900);
  if ((await pitchVal()) !== '45') throw new Error(`Ctrl Z did not undo the pitch step: ${await pitchVal()}`);
  await ctrl('z'); await sleep(900);
  if ((await pitchVal()) !== '38') throw new Error(`the second Ctrl Z did not restore 38°: ${await pitchVal()}`);
  // 7. chrome updates never re-render the 3D canvas
  await page.evaluate(() => { window.__mhCount = { meCanvas: 0 }; });
  await page.click('[data-testid="rtab-present"]'); await sleep(150); await page.click('[data-testid="rtab-review"]'); await sleep(150); await page.click('[data-testid="rtab-roof"]'); await sleep(150);
  await page.click('[data-testid="pane-list"]'); await sleep(300); await page.click('[data-testid="pane-props"]'); await sleep(300);
  const renders = await page.evaluate(() => window.__mhCount.meCanvas);
  if (renders) throw new Error(`tab / pane changes re-rendered the 3D canvas ${renders} times`);
  return { ws, share: { paneOpen: Math.round(open.ofWindow * 100), paneClosed: Math.round(closed.ofWindow * 100) }, orbit: [p0, p1] };
};

FLOWS['per-part-undo'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone shows read-only viewers (S6p): no undo there; per-part undo is a desktop flow' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const nodes = await componentIds(page);
  const plan = nodes.find(n => /plan|rzut/i.test(n)), model = nodes.find(n => /model/i.test(n));
  if (!plan || !model) throw new Error(`the new-house template lacks a plan or a model: ${nodes.join(', ')}`);
  const ctrl = async k => { await page.keyboard.down('Control'); await page.keyboard.press(k); await page.keyboard.up('Control'); };
  const count = id => page.evaluate(i => Number(document.querySelector(`[data-testid="${i}"]`)?.textContent ?? -1), id);
  const disabled = id => page.$eval(`[data-testid="${id}"]`, b => b.getAttribute('aria-disabled') === 'true');
  const openPlan = async () => {
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await page.waitForSelector('[data-testid="fp-count-walls"]', { timeout: 10000 }); await sleep(800);
  };
  const openModel = async () => {
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(model)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.me-canvas[data-canvas-focus]', { timeout: 20000 }); await sleep(1200);
  };
  const pitchVal = () => page.evaluate(() => document.querySelector('[data-me-focus="pitch"]')?.value ?? '');
  // 1. floor plan: an outline drawn by keyboard (each wall is a change of the plan)
  await openPlan();
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('w'); await sleep(200);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(40); }
  await page.keyboard.press('Enter'); await sleep(200);
  for (const [len, ang] of [['9000', '0'], ['6000', '90'], ['9000', '180'], ['6000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(1200);
  const walls = await count('fp-count-walls');
  if (walls < 3) throw new Error(`keyboard drawing made ${walls} walls`);
  // 2. the 3D model: a roof and its pitch (changes of another part, made after the plan's)
  await openModel();
  if (await page.$('[data-testid="pane-props"]') && (await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') { await page.click('[data-testid="pane-props"]'); await sleep(400); }
  await page.click('[data-testid="rtab-roof"]'); await sleep(150);
  await page.click('[data-testid="rcmd-roofShape"]'); await sleep(1200);
  await page.focus('[data-me-focus="pitch"]'); await ctrl('a'); await page.keyboard.type('45'); await page.keyboard.press('Enter'); await sleep(900);
  if ((await pitchVal()) !== '45') throw new Error(`typed pitch not stored: ${await pitchVal()}`);
  const roofUrl = await page.evaluate(() => location.href);
  // 3. back to the floor plan: Undo is enabled and undoes the PLAN's latest change
  await openPlan();
  if (await disabled('rcmd-undo')) throw new Error(`Undo is disabled on the floor plan after editing the roof: ${await page.$eval('[data-testid="rcmd-undo"]', b => b.title)}`);
  await page.click('[data-testid="rcmd-undo"]'); await sleep(900);
  const afterUndo = await count('fp-count-walls');
  if (afterUndo !== walls - 1) throw new Error(`Undo on the plan: ${walls} → ${afterUndo} walls (expected one wall less)`);
  if (await disabled('rcmd-redo')) throw new Error('Redo is disabled after the per-part undo');
  // 4. the roof is unchanged
  await openModel();
  if (await page.$('[data-testid="pane-props"]') && (await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded'))) !== 'true') { await page.click('[data-testid="pane-props"]'); await sleep(400); }
  if (!(await page.$('[data-me-focus="pitch"]'))) {   // reselect the roof: the model's URL with the roof selected
    await page.goto(roofUrl, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-me-focus="pitch"]', { timeout: 15000 }); await sleep(600);
  }
  const pitch = await pitchVal();
  if (pitch !== '45') throw new Error(`the roof changed after the plan's undo: pitch ${pitch}`);
  // 5. Redo on the plan (Ctrl Shift Z) restores the wall
  await openPlan();
  await page.focus('[data-canvas-focus]');
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Z'); await page.keyboard.up('Shift'); await page.keyboard.up('Control'); await sleep(900);
  const afterRedo = await count('fp-count-walls');
  if (afterRedo !== walls) throw new Error(`Redo on the plan: ${afterRedo} walls (expected ${walls})`);
  return { ws, walls, afterUndo, afterRedo, pitch };
};

FLOWS['interiors-place'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone shows a read-only viewer (S6p); placing fixtures is a desktop flow' };
  const until = async (fn, what, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(150); } };
  const { ws } = await drawRoom(page, base);
  // 1. a Bathroom part – rooms and plan are wired by the New part sheet
  await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="type-myhouse.bathroom"]', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.bathroom"]')?.click()); await sleep(800);
  await pickInputsAndCreate(page);
  await page.waitForSelector('.ik-bathroom[data-canvas-focus]', { timeout: 20000 }); await sleep(800);
  // 2. the set: fixtures, plumbing, electrics and tiles parts in one step
  await until(() => page.$('[data-testid="ba-fitout"]'), 'the "Create the bathroom set" action');
  await page.click('[data-testid="ba-fitout"]');
  await until(() => page.evaluate(() => !document.querySelector('[data-testid="ba-fitout"]') && !!document.querySelector('.ik-bathroom svg.ik-svg')), 'the bathroom drawing after creating the set');
  const count = () => page.evaluate(() => Number(document.querySelector('[data-testid="ik-count"]')?.textContent ?? -1));
  const mode = () => page.$eval('[data-testid="ik-canvas"]', e => e.getAttribute('data-mode'));
  // 3. Catalog › WC by keyboard: Enter on the card arms it and focuses the drawing; Enter places it at the cross
  const placeByKeys = async (card, arrows) => {
    await openPane(page, 'catalog');
    const c = await until(() => page.$(`[data-testid="${card}"]`), `catalog card ${card}`);
    await c.focus(); await page.keyboard.press('Enter');
    await until(async () => (await mode()) === 'place', `${card} armed`);
    const n0 = await count();
    for (const k of arrows) { await page.keyboard.press(k); await sleep(40); }
    await page.keyboard.press('Enter');
    await until(async () => (await count()) === n0 + 1, `${card} placed`);
  };
  const down = Array(5).fill('ArrowDown');
  await placeByKeys('ba-cat-wc', down);
  await placeByKeys('ba-cat-basin', ['ArrowRight', 'ArrowRight', 'ArrowRight', ...down]);
  // the basin is selected after placing: the on-object toolbar names it
  await until(() => page.evaluate(() => /basin/i.test(document.querySelector('.ev2-ot')?.getAttribute('aria-label') ?? document.querySelector('.ev2-ot')?.textContent ?? '')), 'the basin selected (on-object toolbar)');
  const remarks = async () => { await openPane(page, 'check'); return page.evaluate(() => document.querySelector('[data-testid="check-pane"]')?.textContent ?? ''); };
  const tight = r => /Too little space beside [^:]*WC[^:]*: \d+ mm to [^.]*basin/i.test(r);
  // 4. the basin right next to the WC → To consider remark (WC side space, good practice)
  const r1 = await until(async () => { const r = await remarks(); return tight(r) && r; }, 'the WC side-space remark');
  if (!/To consider/.test(r1) || !/Good practice/.test(r1)) throw new Error(`the side-space remark is not "To consider" with a good-practice basis: ${r1.slice(0, 240)}`);
  // 5. rotate the basin (R), then Move it along the wall: M, arrows, Enter – it stays on the wall face
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('r'); await sleep(400);
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('m');
  await until(async () => (await mode()) === 'move', 'Move armed by M');
  for (let i = 0; i < 12; i++) { await page.keyboard.press('ArrowRight'); await sleep(30); }
  await page.keyboard.press('Enter');
  await until(async () => (await mode()) === 'idle', 'the move committed');
  await until(async () => !tight(await remarks()), 'the remark gone after moving the basin away');
  if ((await count()) !== 2) throw new Error(`expected 2 fixtures after the move, found ${await count()}`);
  // 6. undo the move and the turn (the bathroom undoes what it routed to the fixtures part) → the remark is back
  const ctrlZ = async () => { await page.focus('[data-canvas-focus]'); await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control'); await sleep(500); };
  for (let i = 0; i < 2; i++) await ctrlZ();
  await until(async () => tight(await remarks()), 'Ctrl Z restoring the basin (remark back)');
  if ((await count()) !== 2) throw new Error(`undo removed a fixture: ${await count()} left`);
  if (process.env.E2E_SHOTS) {   // review screenshots (desktop, then the phone viewer of the same part)
    await openPane(page, 'catalog'); await page.screenshot({ path: `${process.env.E2E_SHOTS}/interiors-desktop.png` });
    await page.setViewport(PHONE_VP); await page.reload({ waitUntil: 'domcontentloaded' }); await sleep(2500);
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/interiors-phone.png` });
  }
  return { ws, fixtures: await count() };
};

// ux-v2 S6d (architect findings D1 / M4): a 12 × 8 m house with a gable roof whose ridge runs along the longer side →
// a new Section part → "Line through the building" → the section's ridge and eaves marks match the elevations' within
// 10 mm and are English; the roof turned into a hip → the section follows; the room schedule's template "Door and
// window schedule (by type)" groups the doors and windows by type with English titles; the grid is keyboard-driven.
FLOWS['section-elevation'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone shows a read-only viewer (S6p); drawing a section line and editing the roof are desktop flows' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const nodes = await componentIds(page);
  const plan = nodes.find(n => /plan|rzut/i.test(n)), model = nodes.find(n => /model/i.test(n)), sched = nodes.find(n => /sched|zestaw/i.test(n));
  if (!plan || !model) throw new Error(`the new-house template lacks a plan or a model: ${nodes.join(', ')}`);
  const ctrl = async k => { await page.keyboard.down('Control'); await page.keyboard.press(k); await page.keyboard.up('Control'); };
  const open = async id => { await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(900); };
  // 1. walls 12 × 8 m drawn by keyboard on the floor plan
  await open(plan);
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('w'); await sleep(200);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(40); }
  await page.keyboard.press('Enter'); await sleep(200);
  for (const [len, ang] of [['12000', '0'], ['8000', '90'], ['12000', '180'], ['8000', '270']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(800);
  const place = await placeRoomButton(page);                  // a room in the closed outline (rows for the room schedule)
  if (place) { await place.evaluate(b => b.click()); await sleep(1200); }
  // 2. the roof: "Roof shape" adds a gable with the ridge along the longer side
  await open(model);
  await page.click('[data-testid="rtab-roof"]'); await sleep(150);
  await page.click('[data-testid="rcmd-roofShape"]'); await sleep(1500);
  const shape0 = await page.$eval('[data-me-focus="shape"]', e => e.value);
  if (shape0 !== 'gable-x') throw new Error(`the new roof on a 12 × 8 m house is ${shape0} (expected a gable with the ridge along x)`);
  // 3. a Section part, line through the building
  await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}&type=myhouse.section`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="new-create-open"]', { timeout: 15000 }); await sleep(400);
  await pickInputsAndCreate(page);
  await page.waitForFunction(() => /\/c\//.test(location.hash), { timeout: 15000 });
  await page.waitForSelector('[data-testid="rcmd-auto"]', { timeout: 20000 }); await sleep(1000);
  const section = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split('?')[0]));
  for (const id of ['.se .ribbon', '.se-grid', '.se-tabs']) if (await page.$(id)) throw new Error(`the section editor still renders its own ${id}`);
  await page.click('[data-testid="rcmd-auto"]'); await sleep(1500);
  const marks = sel => page.evaluate(sel => {
    const t = [...document.querySelectorAll(`${sel} text`)].map(x => x.textContent.trim().replace(/\s+/g, ' '));
    const num = re => t.filter(x => re.test(x)).map(x => Math.round(Number(x.split(' ')[0].replace('±', '').replace('−', '-').replace('+', '')) * 1000));
    return { ridge: num(/^[±+−]\S+ (.* )?ridge( |$)/), eaves: num(/^[±+−]\S+ (.* )?eaves( |$)/), texts: t };
  }, sel);
  await page.waitForSelector('[data-testid="se-canvas-view"] svg', { timeout: 15000 });
  const shot = async n => { if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/s6d-${n}.png` }); };
  await shot('section');
  const s1 = await marks('[data-testid="se-canvas-view"]');
  if (!s1.ridge.length || !s1.eaves.length) throw new Error(`the section shows no ridge / eaves marks: ${s1.texts.filter(x => /^[±+−]/.test(x)).join(' | ')}`);
  if (s1.texts.some(x => /kalenica|okap|teren|PRZEKRÓJ|ELEWACJA|skala|Narysuj/.test(x))) throw new Error(`Polish text on the section: ${s1.texts.filter(x => /kalenica|okap|teren|PRZEKRÓJ|skala/.test(x)).join(' | ')}`);
  if (!s1.texts.some(x => /^SECTION A-A$/.test(x))) throw new Error('the section title is not "SECTION A-A"');
  await page.click('[data-testid="vcmd-show"]'); await sleep(200); await page.click('[data-testid="menu-show-elevations"]'); await sleep(1200);
  await shot('elevations');
  const e1 = await marks('[data-testid="se-canvas-elevations"]');
  const titles = e1.texts.filter(x => /ELEVATION$/.test(x));
  if (titles.join('|') !== 'NORTH ELEVATION|EAST ELEVATION|SOUTH ELEVATION|WEST ELEVATION') throw new Error(`elevation titles: ${titles.join(', ')}`);
  const close = (a, b) => a.length && b.length && Math.abs(Math.max(...a) - Math.max(...b)) <= 10;
  if (!close(s1.ridge, e1.ridge) || !close(s1.eaves.map(v => -v), e1.eaves.map(v => -v))) throw new Error(`section ridge ${s1.ridge} / eaves ${s1.eaves} vs elevations ridge ${e1.ridge} / eaves ${e1.eaves}`);
  // 4. hip roof → the section follows (the line crosses the ridge, so ridge and eaves keep their heights; the hip planes
  //    seen beyond the cut change the drawing) and still agrees with the elevations
  const beyond = () => page.$$eval('[data-testid="se-canvas-view"] svg *', els => els.length);
  await page.click('[data-testid="vcmd-show"]'); await sleep(200); await page.click('[data-testid="menu-show-view"]'); await sleep(800);
  const n0 = await beyond();
  await open(model);
  // select the roof in the List, then its Shape in Properties
  await page.click('[data-testid="pane-list"]'); await sleep(400);
  await page.evaluate(() => { const r = [...document.querySelectorAll('[data-testid="editor-pane"] [role=option], [data-testid="editor-pane"] button, [data-testid="editor-pane"] li')].find(e => /^Roof /.test(e.textContent.trim())); r?.click(); });
  await sleep(500); await page.click('[data-testid="pane-props"]'); await sleep(500);
  await page.waitForSelector('[data-me-focus="shape"]', { timeout: 10000 });
  await page.select('[data-me-focus="shape"]', 'hip'); await sleep(1500);
  await open(section);
  await page.waitForSelector('[data-testid="se-canvas-view"] svg', { timeout: 15000 }); await sleep(600);
  const s2 = await marks('[data-testid="se-canvas-view"]'), n1 = await beyond();
  if (n1 === n0) throw new Error('changing the roof to hip did not change the section');
  await page.click('[data-testid="vcmd-show"]'); await sleep(200); await page.click('[data-testid="menu-show-elevations"]'); await sleep(1200);
  const e2 = await marks('[data-testid="se-canvas-elevations"]');
  if (!close(s2.ridge, e2.ridge) || !close(s2.eaves.map(v => -v), e2.eaves.map(v => -v))) throw new Error(`hip: section ridge ${s2.ridge} / eaves ${s2.eaves} vs elevations ${e2.ridge} / ${e2.eaves}`);
  // 5. the schedule: the data grid is the canvas (keyboard grid on the room schedule), then the template "Door and
  //    window schedule (by type)" with its English title (its grouping by type is covered by types/schedule/joinery.test.ts)
  let schedule = null;
  if (sched) {
    await open(sched);
    for (const id of ['.sc-fields', '.sc-bar', '.sc-calc']) if (await page.$(id)) throw new Error(`the schedule editor still renders its own ${id}`);
    await page.waitForSelector('[data-testid="sc-grid"]', { timeout: 15000 });
    await shot('schedule');
    const heads = await page.$$eval('[data-testid="sc-grid"] [role=columnheader]', els => els.map(e => e.textContent.trim()));
    if (heads.some(h => /_m2|_mm\b|^[a-z]+_[a-z]/.test(h))) throw new Error(`raw field ids as column names: ${heads.join(', ')}`);
    if (!heads.some(h => /^Floor finish/.test(h)) || !heads.some(h => /^Area class/.test(h))) throw new Error(`room schedule columns: ${heads.join(', ')}`);
    await page.focus('[data-testid="sc-grid"] [tabindex="0"]');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('End'); await sleep(150);
    const cell = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'));
    if (!cell || cell === '0:0' || cell.endsWith(':0')) throw new Error(`grid keyboard: active cell ${cell}`);
    await page.keyboard.down('Control'); await page.keyboard.press('Home'); await page.keyboard.up('Control'); await sleep(100);
    if ((await page.evaluate(() => document.activeElement?.getAttribute('data-cell'))) !== '0:0') throw new Error('Ctrl Home did not return to the first cell');
    const sort0 = await page.$eval('[data-testid="sc-grid"] [role=columnheader]', e => e.getAttribute('aria-sort'));
    await page.keyboard.press('Enter'); await sleep(900);
    const sort1 = await page.$eval('[data-testid="sc-grid"] [role=columnheader]', e => e.getAttribute('aria-sort'));
    if (sort1 === sort0 || sort1 === 'none') throw new Error(`Enter on a column header did not sort (${sort0} → ${sort1})`);
    await page.click('[data-testid="rtab-schedule"]'); await sleep(150);
    await page.click('[data-testid="rcmd-template"]'); await sleep(200);
    await page.click('[data-testid="menu-tpl-joinery"]'); await sleep(1500);
    const text = await page.$eval('.sc', e => e.innerText);
    if (!/Door and window schedule/.test(text)) throw new Error('the door and window schedule has no English title');
    if (/drzwi|okno|Zestawienie/i.test(text)) throw new Error('Polish words in the door and window schedule');
    await shot('joinery');
    if (process.env.E2E_SHOTS) {
      await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}&type=myhouse.render`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="new-create-open"]', { timeout: 15000 }); await sleep(400);
      await pickInputsAndCreate(page);
      await page.waitForFunction(() => /\/c\//.test(location.hash), { timeout: 15000 }); await sleep(2000); await shot('render');
    }
    schedule = { heads, cell };
  }
  return { ws, gable: { section: s1, elevations: { ridge: e1.ridge, eaves: e1.eaves } }, hip: { ridge: s2.ridge, eaves: s2.eaves }, schedule };
};

FLOWS['source-underlay'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone views parts read-only (S6p); calibrating an underlay is a desktop flow' };
  const until = async (fn, what, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(200); } };
  const ctrl = async k => { await page.keyboard.down('Control'); await page.keyboard.press(k); await page.keyboard.up('Control'); };
  // 1-2. acceptance-5 A: Home "I have a plan" opens a file chooser → a synthetic plan PDF (generated here, never
  // committed) → the project is created, Documents uploads the file and "uses it as the PDF underlay": the template's
  // own underlay (already connected to the floor plan) opens – no second underlay
  const path = `/tmp/e2e-underlay-${Date.now()}.pdf`;
  writeFileSync(path, syntheticPlanPdf());
  const ws = await startTemplate(page, base, 'existing-pdf', path);
  await until(() => page.evaluate(() => !!document.querySelector('[data-testid="ul-canvas"]')), 'the underlay editor opened after the upload', 30000);
  const ulOpened = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split('?')[0]));
  await openParts(page, base, ws, 'deps');
  const nodes = await componentIds(page);
  const uls = nodes.filter(n => /underlay|podklad|podkład/i.test(n));
  if (uls.length !== 1) throw new Error(`expected exactly one underlay part, got ${uls.join(', ') || 'none'}`);
  const ul = uls[0], docs = nodes.find(n => n !== ul && /doc|dokument/i.test(n)), plan = nodes.find(n => n !== ul && /plan|rzut/i.test(n));
  if (!docs || !plan) throw new Error(`the PDF template lacks documents / plan: ${nodes.join(', ')}`);
  if (ulOpened !== ul) throw new Error(`"Use as underlay" opened ${ulOpened}, not the project's underlay ${ul}`);
  const open = async idc => { await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(idc)}`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.sh-editor', { timeout: 15000 }); await sleep(600); };
  // 3. the underlay shows the connected page; Set scale by keyboard: S, arrows + Enter (A), arrows + Enter (B), typed distance
  await open(ul);
  await page.waitForSelector('[data-testid="ul-canvas"]', { timeout: 20000 });
  // the PNG raster the floor plan draws is rendered and staged first, then stored with the page in the calibration change
  await until(() => page.$eval('.ul-root', e => e.dataset.raster === 'staged' || e.dataset.raster === 'ready'), 'the page raster for the floor plan', 30000);
  await sleep(300);
  await page.focus('[data-testid="ul-canvas"]'); await page.keyboard.press('s');
  await until(() => page.$eval('[data-testid="rcmd-scale"]', b => b.getAttribute('aria-pressed') === 'true'), '"Set scale" armed by S');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter'); await sleep(200);
  await page.keyboard.down('Shift'); for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight'); await page.keyboard.up('Shift');
  await page.keyboard.press('Enter');
  await until(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'ul-distance'), 'the "Real distance A→B" field focused after B');
  await page.keyboard.type('9.45 m'); await page.keyboard.press('Enter');
  const scale = await until(() => page.evaluate(() => { const t = document.querySelector('[data-testid="ul-result"]')?.textContent ?? ''; return /Scale 1:/.test(t) && t; }), 'the measured scale in Properties');
  const status = await page.evaluate(() => document.querySelector('.ev2-status')?.textContent ?? '');
  if (!/Scale set: 1:/.test(status)) throw new Error(`no "Scale set" result in the status bar: ${status}`);
  // calibrated + connected → "Trace walls" is enabled (it opens the floor plan that draws this underlay)
  const traceOff = await page.$eval('[data-testid="rcmd-trace"]', b => b.getAttribute('aria-disabled') === 'true' || b.disabled);
  if (traceOff) throw new Error('"Trace walls" is still disabled after calibration');
  await openPane(page, 'list');
  const row = await page.$eval('[data-testid="ul-page-p1"]', e => e.textContent);
  if (!/1:/.test(row)) throw new Error(`the page list does not show the scale: ${row}`);
  // 4. the floor plan DRAWS the underlay (pixels of its canvas), and its View options can hide it again
  await open(plan);
  await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(800);
  const ink = () => page.evaluate(() => {
    let dark = 0, n = 0;
    for (const c of document.querySelectorAll('.sh-editor .mh-editor canvas')) {
      if (!c.width || !c.height) continue;
      const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data; if (!d) continue;
      for (let i = 0; i < d.length; i += 4 * 7) { n++; if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] < 600) dark++; }
    }
    return n ? dark / n : 0;
  });
  const drawn = await until(async () => { const v = await ink(); return v > 0.05 && v; }, 'the underlay drawn on the floor plan canvas', 20000);
  if (await page.$('.fp-empty')) throw new Error('the empty-plan card still covers the shown underlay');
  await page.click('[data-testid="rtab-view"]'); await sleep(150);              // View options: the ribbon's View tab
  const menus = await page.$$('.ev2-ribbon [aria-haspopup="menu"]');
  let toggled = false;
  for (const m of menus) {
    await m.click(); await sleep(250);
    toggled = await page.evaluate(() => { const it = [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].find(e => /^\s*Underlay/.test(e.textContent ?? '')); it?.click(); return !!it; });
    if (toggled) break;
    await page.keyboard.press('Escape');
  }
  if (!toggled) throw new Error('the floor plan does not offer the underlay layer (View options › Underlay)');
  const hidden = await until(async () => { const v = await ink(); return v < drawn / 2 ? v + 1e-9 : 0; }, 'the underlay hidden after View options › Underlay', 8000);

  // 5. undo: one Ctrl Z removes the calibration (page added + calibrated in one change)
  await open(ul);
  await page.waitForSelector('[data-testid="ul-canvas"]', { timeout: 20000 }); await sleep(500);
  await page.focus('[data-testid="ul-canvas"]'); await ctrl('z');
  await openPane(page, 'props');
  await until(() => page.evaluate(() => /Not calibrated/.test(document.querySelector('[data-testid="ul-result"]')?.textContent ?? '')), 'Ctrl Z restoring "Not calibrated"');
  if (await transientCount(page) > 1) throw new Error('more than one transient message on screen');
  return { ws, scale: scale.replace(/\s+/g, ' ').slice(0, 60), plan: { drawn: Math.round(drawn * 1000) / 1000, hidden: Math.round(hidden * 1000) / 1000 } };
};

// acceptance-5 minor 1: with the Wall tool armed, Enter alone (no arrow first) starts the wall at the crosshair; the
// hint says so; a tool letter pressed while a ribbon button has the focus runs the tool and focuses the drawing.
FLOWS['wall-enter-start'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'drawing by keyboard is a desktop flow' };
  const ws = await startTemplate(page, base, 'one-room');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(1000);
  // a fresh load: no "Project created" result over the tool hint in the status bar
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(1000);
  // W with the focus on a ribbon button → the Wall tool, focus on the drawing
  await page.focus('[data-testid="rcmd-room"]'); await page.keyboard.press('w'); await sleep(300);
  if ((await page.$eval('[data-testid="rcmd-wall"]', b => b.getAttribute('aria-pressed'))) !== 'true') throw new Error('W on a focused ribbon button did not arm the Wall tool');
  if (!(await page.evaluate(() => document.activeElement?.hasAttribute('data-canvas-focus')))) throw new Error('the tool letter did not move the focus to the drawing');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-wall-armed-focus.png` });
  const hint = await page.evaluate(() => document.querySelector('.ev2-status')?.textContent ?? '');
  if (!/press Enter to start at the crosshair/i.test(hint)) throw new Error(`the Wall hint does not explain the keyboard start: ${hint.slice(0, 160)}`);
  // Enter only: the first point at the crosshair, then typed sides
  await page.keyboard.press('Enter'); await sleep(250);
  for (const [len, ang] of [['3000', '0'], ['2000', '90']]) {
    await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
  }
  await page.keyboard.press('Escape'); await sleep(600);
  const walls = await countOf(page, 'fp-count-walls');
  if (walls < 2) throw new Error(`Enter-only start drew ${walls} walls`);
  // the skip button in Properties returns to the drawing in one step
  const skip = await page.$('[data-testid="skip-to-canvas"]');
  if (skip) { await skip.focus(); await page.keyboard.press('Enter'); await sleep(500); const at = await page.evaluate(() => { const a = document.activeElement; return a?.closest('.ev2-canvas') ? '' : `${a?.tagName}.${a?.className} ${a?.getAttribute('data-testid') ?? ''} vis=${!!skip}`; }); if (at) throw new Error(`"Back to the drawing" did not focus the drawing: ${at}`); }
  return { ws, walls };
};

// acceptance-5 C: one swing definition – a door placed on the plan, its side flipped; the plan's door facts (drawn from
// the same symbol as the printed plan) and the bathroom editor's swing sector agree in both states.
FLOWS['door-swing'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'placing doors is a desktop flow' };
  const until = async (fn, what, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(150); } };
  const { ws, plan } = await drawRoom(page, base);
  const planUrl = `${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`;
  const doors = () => page.evaluate(() => document.querySelector('[data-testid="fp-doors"]')?.textContent ?? '');
  // Door tool, keyboard crosshair from the view centre downwards until a door lands on a wall
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('0'); await sleep(300);
  await page.keyboard.press('d'); await sleep(300);
  for (let i = 0; i < 40 && !(await doors()); i++) { await page.keyboard.press('ArrowDown'); await sleep(40); await page.keyboard.press('Enter'); await sleep(250); }
  const placed = await doors();
  if (!/^D\d+ hinged, hinge (left|right), opens/.test(placed)) throw new Error(`no hinged door with a swing was placed: "${placed}"`);
  const id = placed.split(' ')[0];
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-door-placed.png` });
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(300);
  const intoRoom = s => /opens into R/.test(s);
  const states = [intoRoom(placed)];
  // flip the side from the on-object toolbar of the selected door
  await openPane(page, 'list');
  const row = await until(() => page.$(`[data-testid="editor-pane"] [data-testid="fp-row-${id}"]`), `the List row of ${id}`);
  await row.focus(); await page.keyboard.press('Enter'); await sleep(400);
  const flip = await until(() => page.$('[data-testid="ocmd-flip"]'), 'Flip side on the on-object toolbar');
  await flip.click();
  await until(async () => intoRoom(await doors()) !== states[0], 'the flipped side on the plan');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-door-flipped-toolbar.png` });
  states.push(intoRoom(await doors()));
  // the bathroom editor of the same room: a swing sector exactly when the plan says the leaf opens into the room
  await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="type-myhouse.bathroom"]', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.bathroom"]')?.click()); await sleep(800);
  await pickInputsAndCreate(page);
  await page.waitForSelector('.ik-bathroom[data-canvas-focus]', { timeout: 20000 }); await sleep(800);
  const fit = await until(() => page.$('[data-testid="ba-fitout"]'), 'the "Create the bathroom set" action');
  await fit.click();
  await until(() => page.evaluate(() => !document.querySelector('[data-testid="ba-fitout"]') && !!document.querySelector('.ik-bathroom svg.ik-svg')), 'the bathroom drawing');
  await sleep(1200);
  const bathUrl = page.url();
  const swings = () => page.evaluate(() => document.querySelectorAll('.ik-bathroom .ik-swing').length);
  const check = async (into, when) => { const n = await until(async () => { const v = await swings(); return (into ? v > 0 : v === 0) ? String(v) : null; }, `the bathroom swing (${when}: plan says ${into ? 'into the room' : 'outwards'})`, 8000); return Number(n); };
  await check(states[1], 'after the flip');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-door-bathroom-${states[1] ? 'into' : 'out'}.png` });
  // flip back on the plan → the bathroom follows
  await page.goto(planUrl, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await sleep(1000);
  await openPane(page, 'list');
  const row2 = await until(() => page.$(`[data-testid="editor-pane"] [data-testid="fp-row-${id}"]`), `the List row of ${id}`);
  await row2.focus(); await page.keyboard.press('Enter'); await sleep(400);
  await (await until(() => page.$('[data-testid="ocmd-flip"]'), 'Flip side')).click();
  await until(async () => intoRoom(await doors()) === states[0], 'the side flipped back');
  await sleep(1500);
  await page.goto(bathUrl, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.ik-bathroom svg.ik-svg', { timeout: 20000 }); await sleep(1200);
  await check(states[0], 'flipped back');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/acc5-door-bathroom-${states[0] ? 'into' : 'out'}.png` });
  return { ws, door: id, states };
};

FLOWS['host-canvas'] = async function hostCanvas(page, base, vp) {
  if (vp === 'phone') return { skipped: 'phones show parts read-only without the desktop frame (no ribbon, pane or rail)' };
  // owner decision 2026-12-12 (Office / Fabric two-row ribbon: tabs over commands): 58 % / 76 % (was 60 / 80 with one row)
  const MIN_OPEN = 0.58, MIN_CLOSED = 0.76;
  const ws = await startTemplate(page, base, 'new-house');
  await page.waitForSelector('.ev2-canvas', { timeout: 20000 }); await sleep(1000);
  const plan = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split('?')[0]));
  const create = async type => {
    await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}&type=${type}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="new-create-open"]', { timeout: 15000 }); await sleep(400);
    await pickInputsAndCreate(page);
    await page.waitForFunction(() => /\/c\//.test(location.hash), { timeout: 15000 });
    await page.waitForSelector('.ev2-canvas', { timeout: 15000 }); await sleep(800);
    return page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1].split('?')[0]));
  };
  await openParts(page, base, ws, 'deps');
  const model = (await componentIds(page)).find(n => /model/i.test(n));
  const parts = { floorplan: plan, model, site: await create('myhouse.site'), cladding: await create('myhouse.cladding'), sheet: await create('myhouse.sheet') };
  await sleep(3000);                                                        // autosave before the reloads
  const share = () => page.evaluate(() => {
    const r = document.querySelector('.ev2-canvas').getBoundingClientRect();
    return { share: (r.width * r.height) / (innerWidth * innerHeight), ribbon: Math.round(document.querySelector('.ev2-ribbon').getBoundingClientRect().height) };
  });
  const setMode = m => page.evaluate(m => { const k = 'myhouse.shell.prefs'; const p = JSON.parse(localStorage.getItem(k) || '{}'); p.mode = m; localStorage.setItem(k, JSON.stringify(p)); }, m);
  const rows = [], low = [];
  for (const mode of ['basic', 'pro']) {
    await setMode(mode);
    for (const [ed, id] of Object.entries(parts)) {
      if (!id) throw new Error(`no ${ed} part in the project`);
      await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="pane-props"]', { timeout: 20000 }); await sleep(1200);
      for (const open of [true, false]) {
        if ((await page.$eval('[data-testid="pane-props"]', e => e.getAttribute('aria-expanded') === 'true')) !== open) { await page.click('[data-testid="pane-props"]'); await sleep(400); }
        const m = await share();
        rows.push(`${ed}/${mode}/${open ? 'open' : 'closed'} ${Math.round(m.share * 1000) / 10} %`);
        if (m.share < (open ? MIN_OPEN : MIN_CLOSED)) low.push(`${ed} ${mode} pane ${open ? 'open' : 'closed'}: ${Math.round(m.share * 1000) / 10} % (ribbon ${m.ribbon} px)`);
      }
    }
  }
  if (low.length) throw new Error(`canvas share below ${MIN_OPEN * 100} % (pane open) / ${MIN_CLOSED * 100} % (closed) at 1440×900: ${low.join('; ')}`);
  // the splitter: keyboard resize (End = widest), remembered across a reload, Enter = back to the default width
  await setMode('basic');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await openPane(page, 'props');
  const paneW = () => page.$eval('[data-testid="editor-pane"]', e => Math.round(e.getBoundingClientRect().width));
  const w0 = await paneW();
  await page.focus('.ev2-pane__resize'); await page.keyboard.press('End'); await sleep(300);
  if ((await paneW()) !== 640) throw new Error(`End on the pane splitter: ${await paneW()} px (expected 640)`);
  await page.keyboard.press('ArrowRight'); await sleep(200);
  if ((await paneW()) !== 620) throw new Error(`ArrowRight on the pane splitter: ${await paneW()} px (expected 620)`);
  await sleep(1500); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="editor-pane"]', { timeout: 20000 }); await sleep(800);
  if ((await paneW()) !== 620) throw new Error(`the pane width was not remembered: ${await paneW()} px after a reload`);
  await page.focus('.ev2-pane__resize'); await page.keyboard.press('Enter'); await sleep(300);
  if ((await paneW()) !== w0) throw new Error(`Enter on the splitter did not restore the default width ${w0} px: ${await paneW()} px`);
  return { ws, shares: rows, paneDefault: w0 };
};

// View / Edit mode (owner request 2026-12-12, Power BI style). Runs WITHOUT the suite's automation switch
// (myhouse.itemMode = 'edit'), as a person uses the app.
FLOWS['view-edit'] = async (page, base, vp) => {
  if (vp === 'phone') return { skipped: 'the phone views items only (S6p): no Edit mode there' };
  const ws = await startTemplate(page, base, 'new-house');
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-node]', { timeout: 15000 });
  const plan = (await componentIds(page)).find(n => /plan|rzut/i.test(n));
  if (!plan) throw new Error('the new-house template has no floor plan');
  const planHash = `#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`;
  const ctrl = async k => { await page.keyboard.down('Control'); await page.keyboard.press(k); await page.keyboard.up('Control'); };
  const has = sel => page.$(sel).then(Boolean);
  const walls = () => countOf(page, 'fp-count-walls');
  const draw = async segs => {
    await page.focus('[data-canvas-focus]'); await page.keyboard.press('w'); await sleep(200);
    await page.keyboard.press('Enter'); await sleep(200);
    for (const [len, ang] of segs) { await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60); await ctrl('a'); await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250); }
    await page.keyboard.press('Escape'); await sleep(900);
  };
  const ask = () => page.waitForSelector('[data-testid="unsaved-save"]', { timeout: 5000 });
  const openPlan = async () => {
    await page.goto(`${base}${planHash}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-canvas-focus]', { timeout: 20000 }); await page.waitForSelector('[data-testid="fp-count-walls"]', { timeout: 10000 }); await sleep(800);
  };
  // 1. an empty item opens straight in Edit (a new item)
  await openPlan();
  if (!(await has('[data-testid="mode-save"]'))) throw new Error('an empty floor plan did not open in Edit mode');
  if (await page.$eval('[data-testid="mode-save"]', b => b.getAttribute('aria-disabled')) !== 'true') throw new Error('Save is offered with nothing to save');
  await draw([['4000', '0'], ['3000', '90']]);
  const w1 = await walls();
  if (w1 < 2) throw new Error(`drawing in Edit made ${w1} walls`);
  if (!/unsaved/i.test(await page.$eval('[data-testid="save-state"]', e => e.textContent))) throw new Error('the save state does not say "Unsaved changes" in Edit');
  // 2. View with unsaved changes asks; Cancel stays in Edit with the walls
  await page.click('[data-testid="mode-view"]'); await ask();
  await page.click('[data-testid="unsaved-cancel"]'); await sleep(300);
  if (!(await has('[data-testid="mode-save"]')) || (await walls()) !== w1) throw new Error('Cancel did not keep the item in Edit with its changes');
  // 3. Don't save puts the plan back and switches to View: no editing tabs, the Edit button
  await page.click('[data-testid="mode-view"]'); await ask();
  await page.click('[data-testid="unsaved-discard"]'); await sleep(900);
  if ((await walls()) !== 0) throw new Error(`Don't save kept ${await walls()} walls`);
  if (!(await has('[data-testid="mode-edit"]'))) throw new Error('no Edit button in View mode');
  if (await has('[data-testid="rtab-insert"]') || await has('[data-testid="rtab-home"]')) throw new Error('View mode shows editing tabs');
  // 4. Edit → draw → Ctrl S saves; Undo works inside the session
  await page.click('[data-testid="mode-edit"]'); await sleep(400);
  await draw([['5000', '0'], ['4000', '90'], ['5000', '180']]);
  const w2 = await walls();
  await page.click('[data-testid="rcmd-undo"]'); await sleep(700);
  if ((await walls()) !== w2 - 1) throw new Error(`Undo in Edit: ${w2} → ${await walls()} walls`);
  await page.focus('[data-canvas-focus]'); await ctrl('s'); await sleep(1500);
  if (/unsaved/i.test(await page.$eval('[data-testid="save-state"]', e => e.textContent))) throw new Error('Ctrl S did not save');
  const saved = await walls();
  // 5. leaving with unsaved changes asks; Save then goes where the user was going
  await draw([['2000', '0']]);
  await page.evaluate(w => { location.hash = `#/w/${w}/deps`; }, encodeURIComponent(ws)); await ask();
  if (!decodeURIComponent(await page.evaluate(() => location.hash)).includes(`/c/${plan}`)) throw new Error('the address left the item before the question was answered');
  await page.click('[data-testid="unsaved-save"]');
  await page.waitForFunction(() => /\/deps/.test(location.hash), { timeout: 5000 });
  // 6. back on the plan: it opens in View with every saved wall, also after a reload
  await openPlan();
  if (!(await has('[data-testid="mode-edit"]'))) throw new Error('a drawn item did not open in View mode');
  if ((await walls()) !== saved + 1) throw new Error(`saved walls: ${await walls()} (expected ${saved + 1})`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="fp-count-walls"]', { timeout: 20000 }); await sleep(800);
  if ((await walls()) !== saved + 1) throw new Error(`after a reload: ${await walls()} walls (expected ${saved + 1})`);
  // 7. View changes nothing: Ctrl Z is ignored, the canvas has no drawing tool
  await page.focus('[data-canvas-focus]'); await ctrl('z'); await sleep(600);
  if ((await walls()) !== saved + 1) throw new Error('Ctrl Z changed the item in View mode');
  // 8. an edit attempt in View says why and offers Edit (#845), never the past-version text (a reload within two
  //    minutes of creating the item reopens it in Edit, so switch to View first; nothing is unsaved, so no question)
  if (await has('[data-testid="mode-view"]')) { await page.click('[data-testid="mode-view"]'); await sleep(400); }
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('ArrowRight'); await sleep(200); await page.keyboard.press('ArrowRight');   // select, then try to move
  const said = await page.waitForSelector('[data-testid="notice-message"]', { timeout: 5000 }).then(e => e.evaluate(n => n.textContent)).catch(() => '');
  if (!/You are in View mode\. Select Edit to change this item\./.test(said)) throw new Error(`an edit attempt in View said: "${said}"`);
  if (/past version/i.test(said)) throw new Error('View mode reported a past version');
  await page.click('[data-testid="notice-message"] .sh-message__action'); await sleep(400);
  if (!(await has('[data-testid="mode-save"]'))) throw new Error('the Edit action of the View-mode message did not switch to Edit');
  // 9. #926: arrows, tool letters and a dimension click in View each say why, once per attempt
  await page.click('[data-testid="mode-view"]'); await sleep(500);
  if (await has('[data-testid="unsaved-discard"]')) { await page.click('[data-testid="unsaved-discard"]'); await sleep(600); }
  const notices = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="notice-message"]')].map(n => n.textContent).join(' | '));
  const attempt = async (what, act) => {
    await sleep(1200);   // past the once-per-second guard
    const before = await notices();
    await act(); await sleep(1300);   // a letter that starts a two-key shortcut waits up to 950 ms
    const after = await notices();
    // a new message, or the same message counted once more ("(×2)")
    if (after === before || !/You are in View mode/.test(after)) throw new Error(`View mode: ${what} said nothing new ("${before}" → "${after}")`);
    return after;
  };
  await page.waitForSelector('[data-canvas-focus]', { timeout: 8000 }).catch(async () => { throw new Error(`no drawing in View: ${await page.evaluate(() => location.hash + ' :: ' + document.body.innerText.slice(0, 300).replace(/\s+/g, ' '))}`); });
  await page.focus('[data-canvas-focus]'); await page.keyboard.press('ArrowRight'); await sleep(300);   // select something
  const tried = {};
  tried.arrow = await attempt('ArrowRight on a selection', () => page.keyboard.press('ArrowRight'));
  for (const k of ['w', 'd', 'm']) { if (!(await has('[data-canvas-focus]'))) throw new Error(`before ${k}, the drawing is gone: ${JSON.stringify(tried)} ${await page.evaluate(() => location.hash + ' :: ' + document.body.innerText.slice(0, 200).replace(/\s+/g, ' '))}`); await page.focus('[data-canvas-focus]'); tried[k] = await attempt(`the ${k.toUpperCase()} shortcut`, () => page.keyboard.press(k)); }
  const dim = await page.evaluate(() => { const d = document.querySelector('[data-canvas-focus] [data-dim], .fp-dim, [data-testid^="fp-dim"]'); if (!d) return null; const r = d.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  if (dim) tried.dim = await attempt('a dimension click', () => page.mouse.click(dim[0], dim[1]));
  if (await has('[data-testid="mode-save"]')) throw new Error('a blocked attempt switched to Edit by itself');
  // 10. #926 as reported: a room selected with the mouse (a click inside it), then arrows and tool letters
  {
    await startTemplate(page, base, 'new-house');
    await page.waitForSelector('[data-testid="fp-roomsize-w"]', { timeout: 20000 });
    if (!(await has('[data-testid="mode-save"]'))) { await page.click('[data-testid="mode-edit"]'); await page.waitForSelector('[data-testid="mode-save"]', { timeout: 10000 }); }
    await page.click('[data-testid="fp-roomsize-w"]'); await page.keyboard.type('4');
    await page.click('[data-testid="fp-roomsize-l"]'); await page.keyboard.type('5');
    await page.click('[data-testid="fp-roomsize-create"]'); await sleep(1200);
    await page.click('[data-testid="mode-view"]'); await sleep(500);
    if (await has('[data-testid="unsaved-save"]')) { await page.click('[data-testid="unsaved-save"]'); await sleep(1200); }
    await page.waitForSelector('[data-testid="mode-edit"]', { timeout: 8000 });
    await page.keyboard.press('Escape'); await sleep(300);
    const box = await page.$eval('[data-canvas-focus]', e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.mouse.click(box[0], box[1]); await sleep(500);
    tried.mouseSel = await page.evaluate(() => decodeURIComponent(location.hash).split('sel=')[1] ?? '');
    tried.mouseArrow = await attempt('ArrowRight on a room picked with the mouse', () => page.keyboard.press('ArrowRight'));
    tried.mouseW = await attempt('W after a mouse pick', () => page.keyboard.press('w'));
    await page.waitForFunction(() => /^Selected:/.test(document.querySelector('[data-testid="status-hint"]')?.textContent ?? ''), { timeout: 8000 }).catch(() => undefined);
    const hint = await page.$eval('[data-testid="status-hint"]', e => e.textContent);
    if (/arrows move it|Click a dimension/.test(hint) || !/Select Edit/.test(hint)) throw new Error(`View mode hint promises edits: "${hint}"`);
    tried.hint = hint;
  }
  return { ws, walls: saved + 1, tried };
};

const puppeteer = await loadPuppeteer();
const srv = await serve(dist);
const browser = await puppeteer.launch({ executablePath: chromePath(), args: CHROME_ARGS, headless: 'new' });
const report = [];
try {
  for (const vp of viewports) for (const [name, flow] of Object.entries(FLOWS)) {
    if (only.length && !only.includes(name)) continue;
    const ctx = await browser.createBrowserContext();         // fresh IndexedDB per flow
    const page = await ctx.newPage();
    await setLocale(page, LOCALE);                            // explicit UI locale (E2E_LOCALE, default 'en')
    // items open in Edit and autosave as before View / Edit modes (shell/editMode.ts); 'view-edit' runs without it
    if (name !== 'view-edit' && name !== 'use-in-new' && name !== 'land-add-discard') await page.evaluateOnNewDocument(() => { try { localStorage.setItem('myhouse.itemMode', 'edit'); } catch { /* storage blocked */ } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message ?? e)));
    if (process.env.E2E_DEBUG) { page.on("console", m => { if (m.type() === "error" || m.type() === "warning") console.log("console:", m.text().slice(0, 300)); }); page.on("pageerror", e => console.log("pageerror:", String(e.message ?? e).slice(0, 300))); }
    await page.setViewport(VP[vp]);
    // E2E_NET=slow: every request outside the local server answers after 3 s (E2E_NET_DELAY ms) (CI has real map services; locally they
    // fail at once) – flows must wait for states, never for the network
    if (process.env.E2E_NET === 'slow') {
      await page.setRequestInterception(true);
      page.on('request', r => { const u = new URL(r.url()); if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname) || u.protocol === 'data:' || u.protocol === 'blob:') r.continue(); else setTimeout(() => r.respond({ status: 200, contentType: 'application/json', body: '{}' }).catch(() => undefined), Number(process.env.E2E_NET_DELAY ?? 3000)); });
    }
    const t0 = Date.now();
    try {
      const detail = await flow(page, srv.url, vp);
      if (errors.length) throw new Error(`uncaught page errors: ${errors.slice(0, 3).join(' | ')}`);
      report.push({ flow: name, viewport: vp, ok: true, ms: Date.now() - t0, ...(detail?.skipped ? { skipped: detail.skipped } : {}), detail });
      console.log(`✓ ${name} [${vp}] ${Date.now() - t0} ms${detail?.skipped ? ` (skipped: ${detail.skipped})` : ''}`);
    } catch (e) {
      report.push({ flow: name, viewport: vp, ok: false, ms: Date.now() - t0, error: String(e.message ?? e) });
      console.log(`✗ ${name} [${vp}] ${String(e.message ?? e)}`);
      await page.screenshot({ path: `/tmp/e2e-${name}-${vp}.png` }).catch(() => undefined);
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); srv.close(); }
if (out) writeFileSync(out, JSON.stringify({ schema: 'myhouse.e2e/1', flows: report }, null, 1));
if (report.some(r => !r.ok)) process.exitCode = 1;
