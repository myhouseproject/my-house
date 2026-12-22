// Reference-phone profile (E38-F02-S02): 390×844 viewport, touch, 4× CPU throttling (Chrome DevTools Protocol),
// a synthetic workspace seeded through the UI, then a wall drag in the floor plan editor while counting animation
// frames. Prints fps (budget ≥ 50) and the time from pointer-up to updated areas in the status / outputs.
// Usage: node docs/dev/perf/phone-profile.mjs [app/dist] [out.json]
// It looks for the first draggable wall in the plan editor ([data-urn*="#"] or svg [data-kind=wall]); if the editor
// exposes none, it reports fps for a pan gesture on the editor canvas instead (still a useful frame-rate signal).
import { writeFileSync } from 'node:fs';
import { CHROME_ARGS, chromePath, floorPlanId, loadPuppeteer, seedSynthetic, serve } from './lib.mjs';

const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const puppeteer = await loadPuppeteer();
const srv = await serve(dist);
const browser = await puppeteer.launch({ executablePath: chromePath(), args: CHROME_ARGS, headless: 'new' });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const ws = await seedSynthetic(page, srv.url);
  const plan = await floorPlanId(page, srv.url, ws);
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now();
  await page.goto(`${srv.url}#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(plan)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mh-editor', { timeout: 20000 });
  const interactive = Date.now() - t0;
  await new Promise(r => setTimeout(r, 1500));
  const target = await page.evaluateHandle(() =>
    document.querySelector('.mh-editor [data-urn*="#W"], .mh-editor [data-kind="wall"], .mh-editor [data-urn*="#"]') ?? document.querySelector('.mh-editor svg, .mh-editor canvas'));
  const box = await target.asElement()?.boundingBox();
  if (!box) throw new Error('no editor canvas found');
  const kind = await page.evaluate(el => (el.getAttribute?.('data-urn') ? 'wall drag' : 'canvas pan'), target);
  await page.evaluate(() => { window.__frames = 0; const tick = () => { window.__frames++; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  const start = Date.now();
  for (let i = 1; i <= 60; i++) { await page.mouse.move(x + i * 2, y); }
  const dragMs = Date.now() - start;
  const frames = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__frames; });
  const up0 = Date.now();
  await page.mouse.up();
  // Settle = the main thread has rendered two frames and gone idle after the pointer-up work. Network idle is not
  // used: a preloaded chunk request that never reports finished made it time out at 30 s (flaky, not app work).
  await page.evaluate(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() =>
    ('requestIdleCallback' in window ? requestIdleCallback(() => res(), { timeout: 2000 }) : setTimeout(res, 0))))));
  const pointerUp = Date.now() - up0;
  const fps = Math.round((frames / dragMs) * 1000);
  const results = {
    phoneDragFps: { value: fps, unit: 'fps', budget: 50 },
    phoneInteractive_ms: { value: interactive, unit: 'ms', budget: 2500 },
    phonePointerUp_ms: { value: pointerUp, unit: 'ms', budget: 300 },
  };
  console.log(`reference phone (390×844, 4× CPU): ${kind} ${fps} fps (≥ 50), interactive ${interactive} ms (< 2500), pointer-up settle ${pointerUp} ms`);
  if (out) writeFileSync(out, JSON.stringify({ results }, null, 1));
  if (fps < 50) process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
