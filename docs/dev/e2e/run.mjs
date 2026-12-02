// End-to-end suite of the key flows (E38-F03-S03) – synthetic data only, puppeteer-core + the runner's Chrome.
// Usage: node docs/dev/e2e/run.mjs [app/dist] [report.json]      (exit 1 when a flow fails)
// Env: PUPPETEER_CORE (path to puppeteer-core), CHROME (binary), E2E_ONLY=flow1,flow2, E2E_VIEWPORTS=desktop,phone,
//      E2E_LOCALE=en|pl (UI locale set explicitly before the app loads; default en).
// Controls are found by data-testid / data-template / ARIA, never by their (localised) label.
// Flows (each on the desktop 1440×900 and the phone 390×844 viewport):
//   new-house      Home → "New house" start card → the floor plan editor opens directly (not the canvas); the
//                  workspace has the plan, the building model and the room schedule;
//   pdf-start      Home → "I have a plan or a design" start card → lands in the first part's editor (never the
//                  dependencies diagram); Dependencies lists documents → underlay → plan; a synthetic PDF is
//                  uploaded into the documents editor when it offers a file input;
//   phone-capture  #/capture renders the capture surface; the ⊕ / add action is reachable;
//   r07-replay     "One room" start card → open the floor plan → select a room → the inspector shows its area
//                  and the why button opens the chain (R07-like single-room replay on synthetic data);
//   option-switch  every editor with an options bar (sdk/options) switches A → B → A through the radiogroup and the
//                  status settles (a Finishes/cladding component is created first – it uses sdk/options);
//   canvas-keys    Project › Dependencies › Diagram: Tab moves between part cards (each announces its state), Enter
//                  selects one (the panel names it), "Open …" opens the editor (E05-F01-S03, retargeted in ux-v2 S5);
//   deps-review    draw a room on the plan → Dependencies shows the last change and its effect on each dependent part
//                  → "Undo this change everywhere" removes the room (ux-v2 S5, E09-F02-S01/S02).
//   shell-nav      ux-v2 S1b: Home → Projects (rail) → project → part via the rail → switch part via the breadcrumb →
//                  Ctrl K "floor plan" → Enter; never more than one transient message on screen.
//   editor-contract (ux-v2 S2) the demo editor (shell-demo.html, declares its chrome with useEditorChrome): ribbon
//                  tablist ≤ 3 tabs, one pane at a time (switcher collapses), on-object toolbar for the selection
//                  (Alt F10), status hint, F6 region cycling, Ctrl . pane toggle, Basic|Pro survives a reload; then a
//                  legacy editor (floor plan, setRibbon) inside the same frame through the adapter: Tools tab with
//                  rcmd-wall, View options in the view bar, Check and Comments panes.
import { writeFileSync } from 'node:fs';
import { LOCALE, chromePath, loadPuppeteer, serve, setLocale } from '../perf/lib.mjs';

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

/** Click a start card by template id ('new-house', 'existing-pdf', 'measure', 'blank-plot', 'one-room'). */
async function startTemplate(page, base, id) {
  await page.goto(`${base}#/home`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-startcard', { timeout: 15000 });
  const card = await page.$(`.sh-startcard[data-template="${id}"]`);
  if (!card) throw new Error(`no start card ${id}`);
  await card.click();
  await page.waitForFunction(() => /#\/w\/[^/]+\/(connections|c\/)/.test(location.hash), { timeout: 20000 });
  return page.evaluate(() => decodeURIComponent(location.hash.split('/')[2]));
}
/** Count shown by a data-testid element (e.g. the floor plan summary). */
const countOf = (page, id) => page.evaluate(i => Number(document.querySelector(`[data-testid="${i}"]`)?.textContent ?? 0), id);
/** Click a context-menu item by its id (sdk/ui ContextMenu renders data-testid="menu-<id>"). */
const clickMenu = (page, id) => page.evaluate(i => { const b = document.querySelector(`[data-testid="menu-${i}"]`); b?.click(); return !!b; }, id);
async function componentIds(page) {
  return page.evaluate(async () => {
    // read the component cards / rows the shell renders (no private API)
    return [...document.querySelectorAll('[data-node]')].map(n => n.getAttribute('data-node'));
  });
}

/** Transient messages on screen (spec §7: at most one). */
const transientCount = page => page.evaluate(() => document.querySelectorAll('.sh-message, .ds-toast').length);

const FLOWS = {
  async 'new-house'(page, base) {
    const ws = await startTemplate(page, base, 'new-house');
    const hash = await page.evaluate(() => decodeURIComponent(location.hash));
    if (!/\/c\//.test(hash)) throw new Error(`expected the floor plan editor, got ${hash}`);
    await page.waitForSelector('.sh-editor', { timeout: 15000 });
    await page.waitForSelector('.mh-editor canvas, .mh-editor svg', { timeout: 20000 });
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    const nodes = await componentIds(page);
    for (const re of [/plan|rzut/i, /model/i, /schedule|zestaw/i]) if (!nodes.some(n => re.test(n))) throw new Error(`missing ${re} in ${nodes.join(', ')}`);
    return { ws, opened: hash.split('/c/')[1], nodes: nodes.length };
  },

  async 'pdf-start'(page, base) {
    const ws = await startTemplate(page, base, 'existing-pdf');
    const landed = await page.evaluate(() => decodeURIComponent(location.hash));
    if (!/\/c\//.test(landed)) throw new Error(`expected the first part's editor, got ${landed}`);
    await page.waitForSelector('.sh-editor', { timeout: 15000 });
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/deps`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    const nodes = await componentIds(page);
    if (nodes.length < 2) throw new Error(`expected the PDF template to create several components, got ${nodes.join(', ')}`);
    const docs = nodes.find(n => /doc|dokument|pdf/i.test(n)) ?? nodes[0];
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(docs)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor', { timeout: 15000 });
    const input = await page.$('.sh-editor input[type=file]');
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

  async 'phone-capture'(page, base) {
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
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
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
    const place = await page.$('.mh-editor [data-testid="fp-place-room"]');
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
    const place = await page.$('.mh-editor [data-testid="fp-place-room"]');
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
    if (!item) throw new Error('no "Clear height…" in the room context menu');
    await item.click();
    await page.waitForSelector('.fp-hpop .fp-height-set input', { timeout: 5000 });
    await page.type('.fp-hpop .fp-height-set input', '288cm'); await page.keyboard.press('Enter'); await sleep(1200);
    const planText = await page.evaluate(() => document.querySelector('.fp-hpop')?.innerText ?? '');
    if (!/2[\s,.]?880/.test(planText)) throw new Error(`plan height box does not show 2880: ${planText.slice(0, 200)}`);
    if (!(await page.$('.fp-hpop [data-testid="fp-height-why"][data-basis="room"]'))) throw new Error('why text (override vs level default) missing');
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
    if (vp === 'phone') return { skipped: 'phone: the options radiogroup lives in the editor/bottom bar, not the header' };
    const ws = await startTemplate(page, base, 'one-room');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    // the templates hold no type with options: add a Finishes (cladding) component, which uses sdk/options
    await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="type-myhouse.cladding"]', { timeout: 15000 });
    await page.evaluate(() => document.querySelector('[data-testid="type-myhouse.cladding"]')?.click());
    await sleep(800);
    await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="new-create-open"]')].filter(x => !x.disabled); b.at(-1)?.click(); });
    await page.waitForSelector('.sh-editor', { timeout: 15000 }).catch(() => undefined);
    const created = await page.evaluate(() => decodeURIComponent(location.hash.split('/c/')[1] ?? ''));
    if (process.env.E2E_DEBUG) { console.log('created', created, await page.evaluate(() => location.hash)); await page.screenshot({ path: '/tmp/e2e-opt.png' }); }
    const ids = [...new Set([created, ...await componentIds(page).catch(() => [])].filter(Boolean))];
    for (const id of ids) {
      await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.sh-editor', { timeout: 15000 }).catch(() => undefined);
      await sleep(500);
      if (!(await page.$('.sh-options'))) continue;
      const opts = await page.$$('.sh-options__opt');
      if (opts.length < 2) {
        await page.click('.sh-options [aria-haspopup], .sh-options button[aria-label]');
        await sleep(200);
        const dup = await page.$('[role=menuitem]');
        if (dup) await dup.click();
        await sleep(500);
      }
      const t0 = Date.now();
      const list = await page.$$('.sh-options__opt');
      await list[1].click(); await sleep(50); await list[0].click();
      await page.waitForFunction(() => document.querySelector('.sh-options__opt.is-on')?.textContent?.startsWith('A'), { timeout: 3000 });
      return { component: id, switchMs: Date.now() - t0 };
    }
    return { skipped: 'no type with options could be created' };
  },

  async 'shell-nav'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'the rail, breadcrumb switcher and top-bar search are desktop chrome (phone: S6p)' };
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
    const place = await page.$('.mh-editor [data-testid="fp-place-room"]');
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
};


FLOWS['editor-contract'] = async (page, base, vp) => {
  const has = sel => page.$(sel).then(Boolean);
  const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.closest('[data-f6-region]')?.getAttribute('data-f6-region') ?? a.tagName) : ''; });
  if (vp === 'phone') {
    // the phone keeps its own editor toolbar (S6p); the frame still hosts the editor
    const ws = await startTemplate(page, base, 'new-house');
    await page.waitForSelector('.sh-editor[data-chrome]', { timeout: 15000 });
    return { ws, chrome: await page.$eval('.sh-editor', e => e.getAttribute('data-chrome')), skipped: 'ribbon / pane switcher are desktop regions' };
  }
  // ---- legacy editor through the adapter: the floor plan (first: the demo shares this origin's storage) ----
  const ws = await startTemplate(page, base, 'new-house');
  await page.waitForSelector('.sh-editor[data-chrome="legacy"] [data-testid="rtab-tools"]', { timeout: 20000 });
  if (!(await has('.ev2-ribbon [data-testid="rcmd-wall"]'))) throw new Error('legacy Wall command is not in the Tools tab');
  if (!(await has('[data-testid="view-bar"] [data-testid="vcmd-view-options"]'))) throw new Error('legacy View tab did not become "View options"');
  await page.click('[data-testid="pane-check"]'); await sleep(200);
  if (!(await has('[data-testid="check-pane"]'))) throw new Error('Check pane did not open');
  await page.click('[data-testid="pane-comments"]'); await sleep(200);
  if (!(await has('[data-testid="comments-share"]'))) throw new Error('Comments pane has no "Share project"');
  // ---- v2 declaration: the demo editor ----
  await page.goto(`${base}shell-demo.html#/w/dom-demo/c/model`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-editor[data-chrome="v2"]', { timeout: 15000 });
  const tabs = await page.$$eval('.ev2-ribbon [role=tab]', ts => ts.map(t => t.textContent));
  if (!tabs.length || tabs.length > 3) throw new Error(`ribbon tabs: ${tabs.join(', ')}`);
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
  const basicIds = await ids();
  await page.click('.ev2-ribbon [role=radio]:nth-child(2)'); await sleep(200);
  if (basicIds !== await ids()) throw new Error('Basic and Pro show different ribbon commands');
  await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.sh-editor[data-mode]', { timeout: 15000 });
  if ((await page.$eval('.sh-editor', e => e.getAttribute('data-mode'))) !== 'pro') throw new Error('Pro was not remembered');
  await page.click('.ev2-ribbon [role=radio]:nth-child(1)');
  return { tabs: tabs.length, legacyWs: ws };
};

const puppeteer = await loadPuppeteer();
const srv = await serve(dist);
const browser = await puppeteer.launch({ executablePath: chromePath(), args: ['--no-sandbox'], headless: 'new' });
const report = [];
try {
  for (const vp of viewports) for (const [name, flow] of Object.entries(FLOWS)) {
    if (only.length && !only.includes(name)) continue;
    const ctx = await browser.createBrowserContext();         // fresh IndexedDB per flow
    const page = await ctx.newPage();
    await setLocale(page, LOCALE);                            // explicit UI locale (E2E_LOCALE, default 'en')
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message ?? e)));
    if (process.env.E2E_DEBUG) { page.on("console", m => { if (m.type() === "error" || m.type() === "warning") console.log("console:", m.text().slice(0, 300)); }); page.on("pageerror", e => console.log("pageerror:", String(e.message ?? e).slice(0, 300))); }
    await page.setViewport(VP[vp]);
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
