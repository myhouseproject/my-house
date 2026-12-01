// Headless WebGL screenshots + option-switch timing on the reference phone profile (390×844, 4× CPU throttle).
// Usage: (cd app && npx vite --port 5199 &) ; node src/types/model/shots/shoot.mjs http://127.0.0.1:5199 /tmp/out
// Env: PUPPETEER_CORE (default /tmp/pt/node_modules/puppeteer-core), CHROME (default /usr/bin/google-chrome).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const puppeteer = req(process.env.PUPPETEER_CORE ?? '/tmp/pt/node_modules/puppeteer-core');
const base = process.argv[2] ?? 'http://127.0.0.1:5199', out = process.argv[3] ?? '/tmp/model-shots';
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const url = q => `${base}/src/types/model/shots/harness.html?${q}`;
const open = async (page, q) => { await page.goto(url(q), { waitUntil: 'load' }); await page.waitForFunction(() => window.__h?.ready, { timeout: 120000 }); };
const shot = async (page, name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); };
const report = {};
try {
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 300)); });
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.setViewport({ width: 1280, height: 800 });
  for (const [q, name] of [['tier=high&view=camera', 'desktop-camera-A'], ['tier=high&view=cut', 'desktop-overview-A'], ['tier=low&view=camera', 'phone-tier-camera-A']]) { await open(page, q); await shot(page, name); }
  await open(page, 'tier=high&view=camera');
  await page.evaluate(() => window.__h.switchOption('B')); await new Promise(r => setTimeout(r, 300)); await shot(page, 'desktop-camera-B');
  report.desktopStats = await page.evaluate(() => window.__h.stats());
  const still = await page.evaluate(() => window.__h.still(1600, 1000, 'B'));
  writeFileSync(`${out}/still-B-1600x1000.png`, Buffer.from(still.url.split(',')[1], 'base64'));
  report.still = { ms: still.ms, items: still.items, textures: still.textures };
  // reference phone: 390×844, touch, 4× CPU throttle – option switch A ↔ B
  const phone = await browser.newPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const cdp = await phone.createCDPSession();
  await open(phone, 'tier=low&view=camera');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = [];
  for (let i = 0; i < 6; i++) times.push(await phone.evaluate(id => window.__h.switchOption(id), i % 2 ? 'B' : 'A'));
  const redraws = [], cpu = [];
  for (let i = 0; i < 6; i++) redraws.push(await phone.evaluate(() => window.__h.redraw()));
  for (let i = 0; i < 6; i++) cpu.push(await phone.evaluate(id => window.__h.switchCpu(id), i % 2 ? 'B' : 'A'));
  await phone.evaluate(() => window.__h.switchOption('B'));
  report.phoneRedraw_ms = { samples: redraws.map(t => Math.round(t)), note: 'same wait, nothing changed: the frame cost of this (software GL) device' };
  report.phoneSwitchCpu_ms = { samples: cpu.map(t => Math.round(t * 10) / 10) };
  await shot(phone, 'phone-390x844-B');
  report.phoneOptionSwitch_ms = { samples: times.map(t => Math.round(t)), max: Math.round(Math.max(...times)), budget: 300 };
  report.phoneStats = await phone.evaluate(() => window.__h.stats());
  const mem = await cdp.send('Performance.getMetrics').catch(() => null);
  if (mem) await cdp.send('Performance.enable');
  report.phoneJsHeap_MB = await phone.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
  writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
} finally { await browser.close(); }
