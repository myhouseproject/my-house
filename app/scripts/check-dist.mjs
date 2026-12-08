// Build guard (E37-F01-S01): fail when house data would be published with the app.
// Usage: node scripts/check-dist.mjs [dir]   (default: dist)
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL(`../${process.argv[2] ?? 'dist'}/`, import.meta.url).pathname;
if (!existsSync(root)) { console.error(`check-dist: ${root} does not exist`); process.exit(2); }
const FORBIDDEN = [
  [/(^|\/)project\//, 'project folder'],
  [/(^|\/)sources\//, 'sources folder'],
  [/_manifest\.ya?ml$|(^|\/)manifest\.ya?ml$/, 'source manifest'],
  [/\.ya?ml$/i, 'YAML data file'],
  [/\.myhouse\.json$/i, 'project bundle'],
  [/house\.sealed\.json$/i, 'house copy (the owner\'s house travels in a private link, never with the app)'],
  [/\.(pdf|dwg|dxf|ifc|heic)$/i, 'document'],
  [/\.(jpe?g|png|webp|tiff?)$/i, 'image (app images must be SVG or inlined; photos are house data)'],
  [/(^|\/)blobs\//, 'blob store'],
];
const hits = [];
const walk = dir => { for (const n of readdirSync(dir)) { const f = join(dir, n); if (statSync(f).isDirectory()) walk(f); else { const rel = relative(root, f);
  for (const [re, why] of FORBIDDEN) if (re.test(rel)) { hits.push(`${rel} (${why})`); break; } } } };
walk(root);
if (hits.length) { console.error(`check-dist: house data must not be published (owner decision 2026-12-01):\n  ${hits.join('\n  ')}`); process.exit(1); }
console.log(`check-dist: ok – no house data in ${relative(process.cwd(), root) || root}`);
