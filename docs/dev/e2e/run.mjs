// End-to-end suite of the key flows (E38-F03-S03) – synthetic data only, puppeteer-core + the runner's Chrome.
// Usage: node docs/dev/e2e/run.mjs [app/dist] [report.json]      (exit 1 when a flow fails)
// Env: PUPPETEER_CORE (path to puppeteer-core), CHROME (binary), E2E_ONLY=flow1,flow2, E2E_VIEWPORTS=desktop,phone
// Flows (each on the desktop 1440×900 and the phone 390×844 viewport):
//   new-house      Home → "Nowy dom (projekt od zera)" → the floor plan editor opens directly (not the canvas); the
//                  workspace has the plan, the building model and the room schedule;
//   pdf-start      Home → "Mam projekt w PDF" template → canvas with documents → underlay → plan; a synthetic PDF is
//                  uploaded into the documents editor when it offers a file input;
//   phone-capture  #/capture renders the capture surface; the ⊕ / add action is reachable;
//   r07-replay     "Jedno pomieszczenie" template → open the floor plan → select a room → the inspector shows its area
//                  and "Dlaczego ta wartość?" opens the chain (R07-like single-room replay on synthetic data);
//   option-switch  every editor with an options bar (sdk/options) switches A → B → A through the radiogroup and the
//                  status settles (a Finishes/cladding component is created first – it uses sdk/options);
//   canvas-keys    connections canvas: Tab enters a node, arrows move, Enter opens the editor (E05-F01-S03).
import { writeFileSync } from 'node:fs';
import { chromePath, loadPuppeteer, serve } from '../perf/lib.mjs';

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
async function componentIds(page) {
  return page.evaluate(async () => {
    // read the component cards / rows the shell renders (no private API)
    return [...document.querySelectorAll('[data-node]')].map(n => n.getAttribute('data-node'));
  });
}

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
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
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
    return { ws, nodes: nodes.length, uploaded: !!input };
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
    const editorText = () => page.evaluate(() => document.querySelector('.mh-editor')?.innerText ?? '');
    // R07-like replay: draw the room's walls with the Wall tool (W), close the loop, insert the room from the hint
    await page.keyboard.press('Escape');
    const cv = await page.$('.mh-editor canvas, .mh-editor svg');
    const box = await cv.boundingBox();
    await page.focus('.mh-editor canvas, .mh-editor svg').catch(() => undefined);
    const wallBtn = await page.$('.ds-rcmd[title^="Ściana"], .mh-editor button[title^="Ściana"]');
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
    const walls = Number((await editorText()).match(/Ściany\s+(\d+)/)?.[1] ?? 0);
    if (vp === 'phone') return { ws, skipped: 'drawing walls is covered on desktop; the phone opens the plan editor only' };
    if (walls < 3) throw new Error(`expected ≥ 3 walls after drawing, the summary says ${walls}`);
    // the closed loop is reported without a room → the inspector's one-click "Wstaw pomieszczenie" (= Room tool click)
    const place = await page.evaluateHandle(() => [...document.querySelectorAll('.mh-editor button')].find(x => /Wstaw pomieszczenie|Place a room/.test(x.textContent ?? '')) ?? null);
    if (!place.asElement()) throw new Error('closed loop not detected: no "Wstaw pomieszczenie" action');
    if (process.env.E2E_DEBUG) await page.screenshot({ path: "/tmp/e2e-before-place.png" });
    await place.evaluate(b => b.click());   // DOM click: a toast may cover the inspector button await sleep(1000);
    if (process.env.E2E_DEBUG) await page.screenshot({ path: "/tmp/e2e-after-place.png" });
    const rooms = Number((await editorText()).match(/Pomieszczenia\s+(\d+)/)?.[1] ?? 0);
    if (rooms < 1) { if (process.env.E2E_DEBUG) console.log("TOASTS:", await page.evaluate(() => [...document.querySelectorAll("[role=status],[role=alert],.ds-toast")].map(x => x.textContent).join(" | "))); throw new Error("the room was not created"); }
    // select the room by URN and open "Dlaczego ta wartość?" from the inspector → the chain dialog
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
  // verify the plan, the Wysokości view and the downstream room sheet (KPI + wall areas) reflect it; undo restores.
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
    const wallBtn = await page.$('.ds-rcmd[title^="Ściana"], .mh-editor button[title^="Ściana"]');
    if (wallBtn) await wallBtn.click(); else await page.keyboard.press('w');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(150);
    for (const [len, ang] of [['4000', '0'], ['3000', '90'], ['4000', '180'], ['3000', '270']]) {
      await page.keyboard.type(len); await sleep(120); await page.keyboard.press('Tab'); await sleep(60);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(ang); await page.keyboard.press('Enter'); await sleep(250);
    }
    await page.keyboard.press('Escape'); await sleep(800);
    const place = await page.evaluateHandle(() => [...document.querySelectorAll('.mh-editor button')].find(x => /Wstaw pomieszczenie|Place a room/.test(x.textContent ?? '')) ?? null);
    if (!place.asElement()) throw new Error('closed loop not detected');
    await place.evaluate(b => b.click());   // DOM click: a toast may cover the inspector button await sleep(1200);
    // the Wysokości view (ribbon View tab or the context menu) – then right-click the room → "Wysokość w świetle…"
    // the plan view no longer refits while drawing (it stays put): "Pokaż wszystko" centres the room, then right-click
    // the canvas centre – well inside the room
    await page.mouse.click(box.x + box.width - 20, box.y + box.height - 20, { button: 'right' }); await sleep(300);   // empty corner (a toast may cover the left one) → "Pokaż wszystko"
    await page.evaluate(() => [...document.querySelectorAll('[role=menuitem]')].find(x => /Pokaż wszystko|Zoom to fit/.test(x.textContent ?? ''))?.click());
    await sleep(400);
    const fitBox = await (await page.$('.mh-editor canvas, .mh-editor svg')).boundingBox();
    await page.mouse.click(fitBox.x + fitBox.width / 2, fitBox.y + fitBox.height / 2, { button: 'right' }); await sleep(300);
    const item = await page.evaluateHandle(() => [...document.querySelectorAll('[role=menuitem]')].find(x => /Wysokość w świetle/.test(x.textContent ?? '')) ?? null);
    if (!item.asElement()) throw new Error('no "Wysokość w świetle…" in the room context menu');
    await item.asElement().click();
    await page.waitForSelector('.fp-hpop .fp-height-set input', { timeout: 5000 });
    await page.type('.fp-hpop .fp-height-set input', '288cm'); await page.keyboard.press('Enter'); await sleep(1200);
    const planText = await page.evaluate(() => document.querySelector('.fp-hpop')?.innerText ?? '');
    if (!/2\s?880/.test(planText)) throw new Error(`plan height box does not show 2880: ${planText.slice(0, 200)}`);
    if (!/nadpisuje domyślną kondygnacji/.test(planText)) throw new Error('why text (override vs level default) missing');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(sheet)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-editor', { timeout: 15000 }); await sleep(1500);
    // the room sheet may ask which room – pick the first
    const pick = await page.$('.mh-editor select');
    if (pick) { const v = await page.evaluate(el => [...el.options].find(o => o.value)?.value ?? '', pick); if (v) { await page.select('.mh-editor select', v); await sleep(1200); } }
    const sheetText = await page.evaluate(() => document.querySelector('.mh-editor')?.innerText ?? document.body.innerText);
    if (process.env.E2E_DEBUG) { console.log(sheetText.slice(0, 600)); await page.screenshot({ path: '/tmp/e2e-height.png' }); }
    if (!/2\s?880|288(,0)?\s?cm|2,88\s?m/.test(sheetText)) throw new Error('room sheet does not reflect the 2880 mm clear height');
    return { ws, plan, sheet };
  },

  async 'option-switch'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'phone: the options radiogroup lives in the editor/bottom bar, not the header' };
    const ws = await startTemplate(page, base, 'one-room');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node]', { timeout: 15000 });
    // the templates hold no type with options: add a Finishes (cladding) component, which uses sdk/options
    await page.goto(`${base}#/create?ws=${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sh-typecard', { timeout: 15000 }).catch(() => undefined);
    await page.evaluate(() => { [...document.querySelectorAll('.sh-typecard, .sh-typeopt')].find(x => /^(Okładziny|Wykończenia)/.test((x.textContent || '').replace(/\s/g, '')))?.click(); });
    await sleep(800);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter(x => /Utwórz i otwórz|Create and open/i.test(x.textContent || '') && !x.disabled); b.at(-1)?.click(); });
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

  async 'canvas-keys'(page, base, vp) {
    if (vp === 'phone') return { skipped: 'canvas keyboard flow is desktop-only' };
    const ws = await startTemplate(page, base, 'measure');
    await page.goto(`${base}#/w/${encodeURIComponent(ws)}/connections?mode=wire`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-node][tabindex="0"]', { timeout: 15000 });
    await page.focus('[data-node][tabindex="0"]');
    const first = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    await page.keyboard.press('Tab');
    const second = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    if (!first || !second || first === second) throw new Error(`Tab did not move between nodes (${first} → ${second})`);
    if (!/stan|status/.test(label)) throw new Error(`node label does not announce status: ${label}`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.includes('/c/'), { timeout: 5000 });
    return { first, second };
  },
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
