// Shared helpers for the browser measurements (puppeteer-core, no dependency of the app).
// PUPPETEER_CORE: path to a puppeteer-core install (default: resolve 'puppeteer-core'); CHROME: Chrome binary.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

export async function loadPuppeteer() {
  const req = createRequire(import.meta.url);
  const id = process.env.PUPPETEER_CORE ?? 'puppeteer-core';
  try { return req(id); } catch { return (await import(id)).default; }
}
export const chromePath = () => process.env.CHROME ?? '/usr/bin/google-chrome';
/** Launch flags for headless runs. CI runners have no GPU, and Chrome 159 no longer falls back to software WebGL by
 *  itself, so ask for SwiftShader; without it every 3D view shows its error state. */
export const CHROME_ARGS = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json', '.woff2': 'font/woff2' };
/** Static server for app/dist on a free port. */
export function serve(dir) {
  return new Promise(resolve => {
    const srv = createServer(async (req, res) => {
      const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '');
      const file = join(dir, path.endsWith('/') ? path + 'index.html' : path);
      try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(body); }
      catch { res.writeHead(404); res.end('not found'); }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() }));
  });
}

/** UI locale for the browser runs: E2E_LOCALE (default 'en', the product default since ux-v2 S0). */
export const LOCALE = process.env.E2E_LOCALE ?? 'en';
const PREFS_KEY = 'myhouse.shell.prefs';
/** Set the UI locale explicitly before any app script runs (merged into the stored shell prefs, so a run never
 *  depends on the product default). Idempotent per page. */
export async function setLocale(page, locale = LOCALE) {
  if (page.__mhLocale === locale) return;
  page.__mhLocale = locale;
  await page.evaluateOnNewDocument((key, loc) => {
    try { const p = JSON.parse(localStorage.getItem(key) || '{}'); if (p.locale !== loc) localStorage.setItem(key, JSON.stringify({ ...p, locale: loc })); } catch { /* storage blocked */ }
  }, PREFS_KEY, locale);
}

/** Seed a synthetic workspace through the UI (Home → Start from → "Measure on site"). Returns its workspace id. */
export async function seedSynthetic(page, base) {
  await setLocale(page);
  await page.goto(`${base}#/home`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.sh-startcard');
  // task flow cards open the workspace page (#/w/<ws>, #750); pick "measure" by id, not by position
  await page.click('.sh-startcard[data-template="measure"]');
  await page.waitForFunction(() => /^#\/w\/[^/?]+/.test(location.hash), { timeout: 15000 });
  const ws = await page.evaluate(() => decodeURIComponent(location.hash.split('/')[2].split('?')[0]));
  await new Promise(r => setTimeout(r, 3500));    // autosave
  return ws;
}

/** Id of the seeded floor plan component. Ids are slugs of the (localised) names, so read them from the
 *  workspace's own links instead of hard-coding one ("rzut-parter" in Polish, "floor-plan-ground" in R1). */
export async function floorPlanId(page, base, ws) {
  await page.goto(`${base}#/w/${encodeURIComponent(ws)}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('a[href*="/c/"]', { timeout: 15000 });
  const ids = await page.$$eval('a[href*="/c/"]', as => as.map(a => decodeURIComponent(a.getAttribute('href').split('/c/')[1].split(/[?/]/)[0])));
  return ids.find(id => /^(rzut|floor-plan)/.test(id)) ?? ids[0];
}
