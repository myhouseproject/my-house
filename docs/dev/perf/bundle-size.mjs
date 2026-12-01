// Shell bundle budget (E38-F02-S01): gzip size of the JS/CSS loaded for the shell (entry chunk + its static imports
// listed in index.html), excluding lazily loaded editor chunks. Budget 300 KB gz.
// Usage: node docs/dev/perf/bundle-size.mjs [app/dist] [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const files = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1]);
let total = 0;
for (const f of new Set(files)) { const n = gzipSync(readFileSync(join(dist, f))).length; total += n; console.log(`${(n / 1024).toFixed(1).padStart(8)} KB gz  ${f}`); }
const kb = Math.round(total / 102.4) / 10;
console.log(`shell total: ${kb} KB gz – budget 300 KB`);
if (out) writeFileSync(out, JSON.stringify({ results: { shellBundle_kb: { value: kb, unit: 'KB gz', budget: 300 } } }, null, 1));
if (kb > 300) process.exitCode = 1;
