// Boot cost per source (boot budget, docs/dev/editor-contract.md "Boot budget"): attributes every byte of the boot
// chunks to the source module it came from (via the build's source maps, dependency-free VLQ decoding) and converts
// raw bytes to KB gz with the chunk's own compression ratio. Groups: types/<name>, kernel/<dir>, sdk/<dir>, …
// Used by bundle-size.mjs for the per-type guard; run alone for the ranked table an editor author needs:
//   node docs/dev/perf/boot-cost.mjs [app/dist] [--files]      (--files: per source file instead of per folder)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** Budget for ONE component type's share of the boot chunk (KB gz). Chosen from the measurement at boot-budget (v2):
 *  the largest type (floorplan) was ~25 KB; batch-2 types were 2–15 KB. Raise it only with the tech lead. */
export const TYPE_BOOT_BUDGET_KB = 28;

const B64 = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
/** Decode one source-map `mappings` segment list: yields [generatedColumn, sourceIndex] per segment, per line. */
function* segments(mappings) {
  let src = 0;
  for (const line of mappings.split(';')) {
    let col = 0;
    const out = [];
    for (const seg of line.split(',')) {
      if (!seg) continue;
      const v = []; let shift = 0, acc = 0;
      for (const ch of seg) {
        const d = B64[ch]; acc += (d & 31) << shift;
        if (d & 32) { shift += 5; continue; }
        v.push(acc & 1 ? -(acc >>> 1) : acc >>> 1); acc = 0; shift = 0;
      }
      col += v[0];
      if (v.length > 1) { src += v[1]; out.push([col, src]); } else out.push([col, -1]);
    }
    yield out;
  }
}

/** Raw bytes per source path (relative to app/, e.g. 'src/types/floorplan/commands.ts') of one JS file in dist. */
export function bytesBySource(dist, file) {
  const code = readFileSync(join(dist, file), 'utf8');
  const mapPath = join(dist, file + '.map');
  const out = new Map();
  if (!existsSync(mapPath)) { out.set('(no source map)', code.length); return { out, raw: code.length, gz: gzipSync(code).length }; }
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  const names = map.sources.map(s => s.replace(/^(\.\.\/)+/, '').replace(/^app\//, ''));
  const lines = code.split('\n');
  let li = 0;
  for (const segs of segments(map.mappings)) {
    const text = lines[li++] ?? '';
    let start = 0, owner = '(none)';
    const add = (end) => { if (end > start) out.set(owner, (out.get(owner) ?? 0) + end - start); };
    for (const [col, s] of segs) { add(col); start = col; owner = s >= 0 ? names[s] : '(none)'; }
    add(text.length + 1);   // the rest of the line (and its newline) belongs to the last segment
  }
  return { out, raw: code.length, gz: gzipSync(code).length };
}

/** KB gz per group (default: types/<name>, kernel/<dir>, sdk/<dir>, others by file) over the given JS files. */
export function bootCost(dist, files, groupOf = defaultGroup) {
  const groups = new Map();
  for (const f of files) {
    if (!f.endsWith('.js')) continue;
    const { out, raw, gz } = bytesBySource(dist, f);
    const ratio = raw ? gz / raw : 0;
    for (const [src, n] of out) { const g = groupOf(src); groups.set(g, (groups.get(g) ?? 0) + n * ratio); }
  }
  return [...groups].map(([group, b]) => ({ group, kb: Math.round(b / 102.4) / 10 })).sort((a, b) => b.kb - a.kb);
}

export function defaultGroup(src) {
  if (src.includes('node_modules/')) return 'node_modules/' + src.split('node_modules/').pop().split('/').slice(0, src.includes('node_modules/@') ? 2 : 1).join('/');
  const p = src.replace(/^src\//, '').split('/');
  return ['types', 'kernel', 'sdk'].includes(p[0]) && p.length > 2 ? `${p[0]}/${p[1]}` : p.join('/');
}

/** Types over TYPE_BOOT_BUDGET_KB. */
export const overBudgetTypes = rows => rows.filter(r => r.group.startsWith('types/') && r.kb > TYPE_BOOT_BUDGET_KB);

/** The boot chunk's JS files not already in the shell (same closure rule as bundle-size.mjs). */
export function bootFiles(dist) {
  const man = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
  const closure = (key, seen = new Set()) => { if (seen.has(key)) return seen; seen.add(key); for (const i of man[key]?.imports ?? []) closure(i, seen); return seen; };
  const entryKey = Object.keys(man).find(k => man[k].isEntry && k.endsWith('index.html'));
  const shell = closure(entryKey);
  const bootKey = Object.keys(man).find(k => /(^|\/|_)boot[.-]/.test(k) && man[k].isDynamicEntry);
  return bootKey ? [...closure(bootKey)].filter(k => !shell.has(k)).map(k => man[k].file) : [];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), dist = args.find(a => !a.startsWith('--')) ?? join(dirname(fileURLToPath(import.meta.url)), '../../../app/dist');
  const rows = bootCost(dist, bootFiles(dist), args.includes('--files') ? (s => s) : defaultGroup);
  for (const r of rows) console.log(`${r.kb.toFixed(1).padStart(7)} KB gz  ${r.group}${r.group.startsWith('types/') && r.kb > TYPE_BOOT_BUDGET_KB ? `  ✗ over ${TYPE_BOOT_BUDGET_KB} KB` : ''}`);
  if (overBudgetTypes(rows).length) process.exitCode = 1;
}
