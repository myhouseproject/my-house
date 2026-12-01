// Screenshots of the real ModelEditor (synthetic bathroom): desktop split view and the phone 3D view with the
// option switch; saves a view through the UI and checks it lands in model.yaml (model.saveView).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const req = createRequire(import.meta.url);
const puppeteer = req(process.env.PUPPETEER_CORE ?? '/tmp/pt/node_modules/puppeteer-core');
const base = process.argv[2] ?? 'http://127.0.0.1:5199', out = process.argv[3] ?? '/tmp/model-shots';
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 300)); });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${base}/src/types/model/shots/editor.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready && document.querySelector('.me-options'), { timeout: 120000 });
  await sleep(2500);
  await page.screenshot({ path: `${out}/editor-desktop.png` }); console.log('shot editor-desktop');
  // saved view via the panel
  const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Zapisane widoki/.test(x.textContent ?? '')); b?.click(); return !!b; });
  await sleep(300);
  await page.type('input[aria-label="Nazwa widoku"]', 'Test ujęcia');
  await page.evaluate(() => { const b = [...document.querySelectorAll('form.me-row button')].find(x => /Zapisz/.test(x.textContent ?? '')); b?.click(); });
  await sleep(300);
  const views = await page.evaluate(() => window.__parts()['model.yaml'].views.map(v => v.name));
  console.log('views panel opened', clicked, 'views', JSON.stringify(views));
  await page.screenshot({ path: `${out}/editor-views.png` });
  const phone = await browser.newPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phone.goto(`${base}/src/types/model/shots/editor.html`, { waitUntil: 'load' });
  await phone.waitForFunction(() => window.__ready && document.querySelector('.me-options'), { timeout: 120000 });
  await sleep(2000);
  await phone.evaluate(() => { const b = [...document.querySelectorAll('.me-options__btn')].find(x => x.textContent?.startsWith('B')); b?.click(); });
  await sleep(1500);
  await phone.screenshot({ path: `${out}/editor-phone-B.png` }); console.log('shot editor-phone-B');
} finally { await browser.close(); }
