// Dense synthetic storey (15 rooms): height labels declutter, only selected/hovered outside the height mode, and the
// house is framed in the 3D pane of the split view on open and after the pane changes. node shoot-dense.mjs [base] [out]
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
const labels = page => page.evaluate(() => [...document.querySelectorAll('.me-dim')].map(d => { const r = d.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; }));
const overlap = ls => ls.some((a, i) => ls.some((b, j) => i < j && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b));
// fraction of the 3D pane covered by the house (projected bounding box of the visible building)
const fill = page => page.evaluate(() => {
  const v = window.__modelViewer, b = v.composer.boundsOf(); const el = v.renderer.domElement;
  const pts = []; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const p = v.toScreen([x, z, y]); if (p) pts.push(p); }
  const w = Math.max(...pts.map(p => p.x)) - Math.min(...pts.map(p => p.x)), h = Math.max(...pts.map(p => p.y)) - Math.min(...pts.map(p => p.y));
  return Math.max(w / el.clientWidth, h / el.clientHeight);
});
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${base}/src/types/model/shots/heights.html?dense`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready && window.__modelViewer, { timeout: 120000 });
  await sleep(2500);
  let ls = await labels(page), f = await fill(page);
  check(ls.length > 0 && ls.length < 15 && !overlap(ls), `cutaway: ${ls.length} of 15 labels shown, none overlapping`);
  check(f > 0.6, `house framed in the split 3D pane (fill ${f.toFixed(2)})`);
  await page.screenshot({ path: `${out}/dense-cutaway.png` }); console.log('shot dense-cutaway');
  await page.setViewport({ width: 1000, height: 800 }); await sleep(1500);
  f = await fill(page);
  check(f > 0.6, `re-framed after the pane changed (fill ${f.toFixed(2)})`);
  await page.screenshot({ path: `${out}/dense-resized.png` }); console.log('shot dense-resized');
  await page.setViewport({ width: 1440, height: 900 }); await sleep(1200);
  // cutaway off → no labels; select one room → its label only; height mode → decluttered labels
  await page.evaluate(() => { const l = [...document.querySelectorAll('label.me-check')].find(x => /Przekrój poziomy/.test(x.textContent)); l?.querySelector('input')?.click(); }); await sleep(1200);
  check((await labels(page)).length === 0, 'no labels outside the height mode without a selection');
  await page.evaluate(() => window.__select(['demo/plan-l0#R08'])); await sleep(1200);
  check((await labels(page)).length === 1, 'selected room: one label');
  await page.screenshot({ path: `${out}/dense-selected.png` }); console.log('shot dense-selected');
  await page.evaluate(() => window.__select([])); await sleep(500);
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Wysokości/.test(x.textContent) && x.hasAttribute('aria-pressed')); b?.click(); }); await sleep(1500);
  ls = await labels(page);
  check(ls.length > 0 && ls.length <= 15 && !overlap(ls), `height mode: ${ls.length} labels, none overlapping`);
  await page.screenshot({ path: `${out}/dense-heights.png` }); console.log('shot dense-heights');
} finally { await browser.close(); }
if (fail.length) { console.log(`${fail.length} check(s) failed`); process.exit(1); }
