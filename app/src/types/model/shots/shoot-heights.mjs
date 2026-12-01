// Screenshots + checks of height editing in 3D (owner feedback R2) and the site context (G-06), on the synthetic
// two-storey fixture with simulated owner plans (heights-harness.tsx). Usage: node shoot-heights.mjs [base] [outDir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const req = createRequire(import.meta.url);
const puppeteer = req(process.env.PUPPETEER_CORE ?? '/tmp/pt/node_modules/puppeteer-core');
const base = process.argv[2] ?? 'http://127.0.0.1:5199', out = process.argv[3] ?? '/tmp/model-shots';
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = [];
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fail.push(what); };
const typeValue = async (page, label, text) => {
  const h = await page.$('.me-heightpanel .dimbox input'); void label;
  await h.click({ clickCount: 3 }); await h.type(text); await h.press('Enter');
};
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 300)); });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${base}/src/types/model/shots/heights.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready && window.__modelViewer, { timeout: 120000 });
  await sleep(2500);
  await page.screenshot({ path: `${out}/heights-overview.png` }); console.log('shot heights-overview');
  check(await page.evaluate(() => /Wysokości kondygnacji/.test(document.body.textContent)), 'level heights listed in the overview');
  // room R01: ceiling handle + panel; type '+50' → floorplan.setRoom routed to plan-l0
  await page.evaluate(() => window.__select(['demo/plan-l0#R01'])); await sleep(1200);
  check(await page.evaluate(() => !!document.querySelector('.me-heightpanel')), 'height panel for the selected room');
  await page.screenshot({ path: `${out}/heights-room.png` }); console.log('shot heights-room');
  await typeValue(page, 'Wysokość pomieszczenia', '+50'); await sleep(800);
  let r = await page.evaluate(() => window.__routed.slice(-1)[0]);
  check(r?.type === 'floorplan.setRoom' && r.target === 'plan-l0' && r.payload.room === 'R01' && r.payload.clearHeight === 2650, `'+50' routed as floorplan.setRoom ${JSON.stringify(r)}`);
  // whole level: '2880' → floorplan.setLevel { ceiling }
  await page.evaluate(() => { const i = [...document.querySelectorAll('.me-heightpanel input[type=radio]')][1]; i.click(); }); await sleep(300);
  await typeValue(page, 'Wysokość kondygnacji', '2880'); await sleep(800);
  r = await page.evaluate(() => window.__routed.slice(-1)[0]);
  check(r?.type === 'floorplan.setLevel' && r.payload.ceiling === 2880, `'2880' (level scope) routed as floorplan.setLevel ${JSON.stringify(r)}`);
  // measured override (R02) → decision bar, nothing routed until decided
  await page.evaluate(() => { const i = [...document.querySelectorAll('.me-heightpanel input[type=radio]')][0]; i?.click(); });
  await page.evaluate(() => window.__select(['demo/plan-l0#R02'])); await sleep(1000);
  await page.evaluate(() => { const i = [...document.querySelectorAll('.me-heightpanel input[type=radio]')][0]; i?.click(); }); await sleep(200);
  const before = await page.evaluate(() => window.__routed.length);
  await typeValue(page, 'Wysokość pomieszczenia', '2500'); await sleep(800);
  check(await page.evaluate(n => window.__routed.length === n, before), 'measured value: nothing routed before the decision');
  check(await page.evaluate(() => !!document.querySelector('.me-heightpanel .decision[role="alertdialog"]')), 'decision bar shown for a measured height');
  await page.screenshot({ path: `${out}/heights-measured.png` }); console.log('shot heights-measured');
  await page.evaluate(() => { const b = [...document.querySelectorAll('.me-heightpanel .decision button')].find(x => !/Anuluj/.test(x.textContent)); b?.click(); }); await sleep(800);
  r = await page.evaluate(() => window.__routed.slice(-1)[0]);
  check(r?.type === 'floorplan.setRoom' && r.payload.room === 'R02' && r.payload.clearHeight === 2500, `after the decision the measured room is routed ${JSON.stringify(r)}`);
  // drag the ceiling handle upwards with the mouse
  await page.evaluate(() => window.__select(['demo/plan-l0#R01'])); await sleep(1000);
  const g = await page.evaluate(() => { const v = window.__modelViewer; const o = v.gizmoSpec?.origin; if (!o) return null; const s = v.toScreen(o); const r = v.renderer.domElement.getBoundingClientRect(); return s && { x: r.left + s.x, y: r.top + s.y }; });
  check(!!g, 'ceiling handle on screen');
  if (g) {
    const n0 = await page.evaluate(() => window.__routed.length);
    await page.mouse.move(g.x, g.y - 8); await page.mouse.down(); await page.mouse.move(g.x, g.y - 14, { steps: 4 }); await sleep(200);
    await page.screenshot({ path: `${out}/heights-drag.png` }); console.log('shot heights-drag');
    await page.mouse.up(); await sleep(800);
    r = await page.evaluate(n => window.__routed.slice(n), n0);
    check(r.length === 1 && r[0].type === 'floorplan.setRoom' && r[0].payload.clearHeight % 10 === 0, `drag routed, snapped to 10 mm ${JSON.stringify(r)}`);
  }
  // cutaway: height dimensions
  await page.evaluate(() => window.__select([])); await sleep(300);
  await page.evaluate(() => { const l = [...document.querySelectorAll('label.me-check')].find(x => /Przekrój poziomy/.test(x.textContent)); l?.querySelector('input')?.click(); }); await sleep(1500);
  const dims = await page.evaluate(() => [...document.querySelectorAll('.me-dim')].map(d => d.textContent));
  check(dims.length > 0, `height dimensions in the cutaway: ${JSON.stringify(dims)}`);
  await page.screenshot({ path: `${out}/heights-cutaway.png` }); console.log('shot heights-cutaway');
  console.log('levels after edits', JSON.stringify(await page.evaluate(() => window.__levels())));

  // site context
  const s = await browser.newPage();
  s.on('pageerror', e => console.log('[pageerror site]', e.message));
  await s.setViewport({ width: 1440, height: 900 });
  await s.goto(`${base}/src/types/model/shots/heights.html?site`, { waitUntil: 'load' });
  await s.waitForFunction(() => window.__ready && window.__modelViewer, { timeout: 120000 });
  await sleep(2500);
  const info = await s.evaluate(() => { const v = window.__modelViewer; let terrain = 0; v.scene.traverse(o => { if (o.name === 'terrain') terrain = o.geometry.index.count / 3; }); return { terrain, site: v.composer.items().filter(i => i.category === 'site').length, panel: /Otoczenie działki/.test(document.body.textContent) }; });
  check(info.terrain > 1000 && info.site >= 6 && info.panel, `site context drawn ${JSON.stringify(info)}`);
  await s.evaluate(() => window.__modelViewer.zoomBy(2.2)); await sleep(1500);
  await s.screenshot({ path: `${out}/site-context.png` }); console.log('shot site-context');
  await s.evaluate(() => { const l = [...document.querySelectorAll('label.me-check')].find(x => /Podkład 3D Google/.test(x.textContent)); l?.querySelector('input')?.click(); }); await sleep(800);
  check(await s.evaluate(() => /nie jest skonfigurowane/.test(document.body.textContent)), 'Google 3D backdrop degrades without a configured source');
  const phone = await browser.newPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phone.goto(`${base}/src/types/model/shots/heights.html?site`, { waitUntil: 'load' });
  await phone.waitForFunction(() => window.__ready && window.__modelViewer, { timeout: 120000 });
  await sleep(1500);
  await phone.evaluate(() => window.__select(['demo/plan-l0#R01'])); await sleep(1500);
  await phone.screenshot({ path: `${out}/heights-phone.png` }); console.log('shot heights-phone');
} finally { await browser.close(); }
if (fail.length) { console.log(`${fail.length} check(s) failed`); process.exit(1); }
