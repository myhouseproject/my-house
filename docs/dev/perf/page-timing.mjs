// Workspace page load budget (E38-F02-S01): cold navigation to #/w/<ws> until the project Parts table has rows.
// Usage: node docs/dev/perf/page-timing.mjs [app/dist] [out.json]   (budget 1500 ms; exit 1 when exceeded)
import { writeFileSync } from 'node:fs';
import { CHROME_ARGS, chromePath, loadPuppeteer, seedSynthetic, serve } from './lib.mjs';

const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const puppeteer = await loadPuppeteer();
const srv = await serve(dist);
const browser = await puppeteer.launch({ executablePath: chromePath(), args: CHROME_ARGS, headless: 'new' });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const ws = await seedSynthetic(page, srv.url);
  const runs = [];
  for (let i = 0; i < 5; i++) {
    await page.goto('about:blank');
    const t0 = Date.now();
    await page.goto(`${srv.url}#/w/${encodeURIComponent(ws)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="parts-table"] tbody tr', { timeout: 10000 });
    runs.push(Date.now() - t0);
  }
  runs.sort((a, b) => a - b);
  const median = runs[2];
  const result = { workspacePage_ms: { value: median, unit: 'ms', budget: 1500 } };
  console.log(`workspace page: median ${median} ms (runs ${runs.join(', ')}) – budget 1500 ms`);
  if (out) writeFileSync(out, JSON.stringify({ results: result }, null, 1));
  if (median > 1500) process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
