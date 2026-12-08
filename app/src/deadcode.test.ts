// Dead-code guards (ux-v2 S7), no dependencies – run in CI with the rest of vitest.
//  1. Import graph: every module under src/ is reachable from a real entry (index.html, shell-demo.html, the dev
//     harness pages src/**/*.html, the CLI scripts in scripts/, node dev scripts src/**/*.mjs) or from a test. A
//     module nothing imports any more is deleted, or listed in KEPT_UNREACHABLE with the reason.
//  2. i18n: every key of the shell string catalog (shell/i18n/*.ts) is referenced somewhere in src/ (literally, or
//     through a template prefix such as t(`state.${s}`)). Delete a key together with the last screen that used it.
// Imports are found with a regex (static / dynamic import, export … from, `new URL('./x', import.meta.url)` workers,
// CSS @import); comment lines are skipped. It errs on the side of "used": it can miss dead code, never flag live code.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));
const APP = resolve(SRC, '..');

/** Unreachable on purpose – each with its reason. */
const KEPT_UNREACHABLE: Record<string, string> = {
  'commands/index.ts': 'public barrel of the command bus (imports go to the modules directly today)',
  'store/index.ts': 'public barrel of the store (imports go to the modules directly today)',
  'doc/commands.ts': 'v1 document command set – data compatibility (old command replay), owner decides',
  'doc/migrate.ts': 'document/1 → document/2 migration – data compatibility (AGENTS.md rule 3), owner decides',
};

const walk = (dir: string, keep: (n: string) => boolean, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) { if (n !== '__snapshots__' && n !== 'node_modules') walk(f, keep, out); }
    else if (keep(n)) out.push(f);
  }
  return out;
};
const isTest = (f: string) => /\.test\.tsx?$/.test(f);
const EXTS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
const SPEC = /(?:^|[^.\w])(?:import|export)\s*(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*(?:\/\*[^*]*\*\/\s*)?['"]([^'"]+)['"]\s*\)|new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url/g;

function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('/src/')) return null;
  const base = spec.startsWith('/src/') ? join(APP, spec) : resolve(dirname(from), spec.replace(/\?.*$/, ''));
  for (const e of EXTS) { const f = base + e; if (existsSync(f) && statSync(f).isFile()) return f; }
  if (base.endsWith('.js')) for (const e of ['.ts', '.tsx']) { const f = base.slice(0, -3) + e; if (existsSync(f)) return f; }
  return null;
}
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  if (file.endsWith('.html')) return [...text.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => resolveSpec(file, m[1].startsWith('/') ? m[1] : './' + m[1].replace(/^\.\//, ''))).filter((x): x is string => !!x);
  if (file.endsWith('.css')) return [...text.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)].map(m => resolveSpec(file, m[1])).filter((x): x is string => !!x);
  const code = text.split('\n').filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
  return [...code.matchAll(SPEC)].map(m => resolveSpec(file, m[1] ?? m[2] ?? m[3])).filter((x): x is string => !!x);
}
function reach(entries: string[]): Set<string> {
  const seen = new Set<string>(), stack = [...entries];
  while (stack.length) { const f = stack.pop()!; if (seen.has(f)) continue; seen.add(f); stack.push(...importsOf(f)); }
  return seen;
}

describe('dead code (S7 guard)', () => {
  it('every module is reachable from an entry or a test (or kept with a reason)', () => {
    const all = walk(SRC, n => /\.(tsx?|css|mjs)$/.test(n) && !n.endsWith('.d.ts'));
    const entries = [
      ...[join(APP, 'index.html'), join(APP, 'shell-demo.html'), ...walk(SRC, n => n.endsWith('.html'))],
      ...readdirSync(join(APP, 'scripts')).filter(n => /\.(ts|mjs)$/.test(n)).map(n => join(APP, 'scripts', n)),
      ...all.filter(f => f.endsWith('.mjs')),
      ...all.filter(isTest),
    ];
    const live = reach(entries);
    const unreachable = all.filter(f => !live.has(f)).map(f => relative(SRC, f).split('\\').join('/')).sort();
    expect(unreachable.filter(f => !(f in KEPT_UNREACHABLE)), 'modules nothing imports – delete them (or keep one in KEPT_UNREACHABLE with a reason)').toEqual([]);
    expect(Object.keys(KEPT_UNREACHABLE).filter(f => !unreachable.includes(f)), 'KEPT_UNREACHABLE entries that are used again or gone – drop them from the list').toEqual([]);
  });

  it('every shell i18n key is referenced', () => {
    const files = walk(SRC, n => /\.tsx?$/.test(n));
    const catalog = files.filter(f => /shell[\\/]i18n[\\/](?!index\.ts$)[^\\/]+\.ts$/.test(f));
    const code = files.filter(f => !catalog.includes(f)).map(f => readFileSync(f, 'utf8')).join('\n');
    const prefixes = [...new Set([...code.matchAll(/[`'"]([a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*\.)(?:\$\{|['"]\s*\+)/g)].map(m => m[1]))];
    const unused: string[] = [];
    for (const f of catalog) for (const m of readFileSync(f, 'utf8').matchAll(/^\s*'([^']+)':/gm)) {
      const k = m[1];
      if (!code.includes(`'${k}'`) && !code.includes(`"${k}"`) && !code.includes('`' + k + '`') && !prefixes.some(p => k.startsWith(p))) unused.push(`${relative(SRC, f)}: ${k}`);
    }
    expect(unused, 'string keys nothing uses – delete them').toEqual([]);
  });
});
