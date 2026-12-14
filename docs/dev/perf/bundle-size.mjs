// Bundle budgets (E38-F02-S01), from the Vite manifest (dist/.vite/manifest.json):
//  • shell – index.html entry + its static imports (react, shell UI, design system): paints the loading screen and
//    the shell chrome. Budget 300 KB gz.
//  • boot  – the dynamically imported boot chunk (runtime, engine, built-in component types: compute + commands)
//    + its static imports not already in the shell. Loaded in parallel right after the shell. Budget 320 KB gz
//    (310 until 2026-12-14, raised by the owner to keep building; the 5–10 KB trim pass is issue #839;
//    350 until boot-budget v2, which brought it from 347.5 to ~311 KB: lazy fixtures, one shared interiors kit;
//    330 until boot-trim2, which brought it from 327.9 to ~304 KB: editor-only exports out of boot modules, split
//    string tables, build target = the runtime browser floor).
//  • per type – no single types/<name> folder may put more than TYPE_BOOT_BUDGET_KB (boot-cost.mjs) into boot
//    (docs/dev/editor-contract.md "Boot budget"); the ranked table: node docs/dev/perf/boot-cost.mjs app/dist.
// Lazily loaded editor chunks are excluded from both.
// Usage: node docs/dev/perf/bundle-size.mjs [app/dist] [out.json]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { bootCost, overBudgetTypes, TYPE_BOOT_BUDGET_KB } from './boot-cost.mjs';

const BOOT_BUDGET = 320;
const dist = process.argv[2] ?? 'app/dist', out = process.argv[3];
const mpath = join(dist, '.vite/manifest.json');
if (!existsSync(mpath)) { console.error('no Vite manifest – build with build.manifest = true'); process.exit(1); }
const man = JSON.parse(readFileSync(mpath, 'utf8'));
const gz = f => gzipSync(readFileSync(join(dist, f))).length;
function closure(key, seen = new Set()) {
  if (seen.has(key)) return seen; seen.add(key);
  for (const i of man[key]?.imports ?? []) closure(i, seen);
  return seen;
}
const files = keys => { const s = new Set(); for (const k of keys) { const e = man[k]; if (!e) continue; s.add(e.file); for (const c of e.css ?? []) s.add(c); } return s; };
const entryKey = Object.keys(man).find(k => man[k].isEntry && k.endsWith('index.html'));
const shellKeys = closure(entryKey);
const bootKey = Object.keys(man).find(k => /(^|\/|_)boot[.-]/.test(k) && man[k].isDynamicEntry);
const bootKeys = bootKey ? [...closure(bootKey)].filter(k => !shellKeys.has(k)) : [];
const sum = set => { let t = 0; for (const f of set) { const n = gz(f); t += n; console.log(`${(n / 1024).toFixed(1).padStart(8)} KB gz  ${f}`); } return Math.round(t / 102.4) / 10; };
console.log('shell:'); const shell = sum(files(shellKeys));
console.log('boot:'); const bootKb = sum(files(bootKeys));
console.log(`shell total: ${shell} KB gz – budget 300 KB`);
console.log(`boot total: ${bootKb} KB gz – budget ${BOOT_BUDGET} KB`);
const types = bootCost(dist, [...files(bootKeys)]).filter(r => r.group.startsWith('types/'));
const over = overBudgetTypes(types), maxType = types[0] ?? { group: '-', kb: 0 };
console.log(`boot per type: largest ${maxType.group} ${maxType.kb} KB gz – budget ${TYPE_BOOT_BUDGET_KB} KB per type (${types.slice(0, 5).map(r => `${r.group.slice(6)} ${r.kb}`).join(', ')})`);
for (const r of over) console.error(`✗ ${r.group} puts ${r.kb} KB gz into boot (budget ${TYPE_BOOT_BUDGET_KB} KB) – see docs/dev/editor-contract.md "Boot budget"`);
if (out) writeFileSync(out, JSON.stringify({ results: { shellBundle_kb: { value: shell, unit: 'KB gz', budget: 300 }, bootBundle_kb: { value: bootKb, unit: 'KB gz', budget: BOOT_BUDGET }, bootTypeMax_kb: { value: maxType.kb, unit: 'KB gz', budget: TYPE_BOOT_BUDGET_KB } } }, null, 1));
if (shell > 300 || bootKb > BOOT_BUDGET || over.length) process.exitCode = 1;
