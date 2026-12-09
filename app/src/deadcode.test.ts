// Dead-code guards (ux-v2 S7), no dependencies – run in CI with the rest of vitest.
//  1. Import graph: every module under src/ is reachable from a real entry – index.html, shell-demo.html, the dev
//     harness pages src/**/*.html, the CLI scripts in scripts/, node dev scripts src/**/*.mjs. A module reached only
//     from tests is reported too, unless it is a test helper by name (fixture(s), test-helpers, test-utils, testkit,
//     fuzz, __tests__/). Anything else is deleted, or listed in KEPT with the reason.
//  2. i18n: every key of the shell string catalog (shell/i18n/*.ts) is referenced by non-test code (literally, or
//     through a template prefix such as t(`state.${s}`)). Delete a key together with the last screen that used it.
// Imports: comments are stripped first (strings, template literals and regex literals are kept intact), then static /
// dynamic imports, export … from, `new URL('./x', import.meta.url)` workers and CSS @import are matched. A dynamic
// import with a template literal (`import(\`./x/${y}.ts\`)`) counts as a glob over the matching files.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));
const APP = resolve(SRC, '..');

/** Unreachable from the app's entries on purpose – each with its reason. */
const KEPT: Record<string, string> = {
  'commands/index.ts': 'public barrel of the command bus (imports go to the modules directly today)',
  'store/index.ts': 'public barrel of the store (imports go to the modules directly today)',
  'doc/commands.ts': 'v1 document command set – data compatibility (old command replay), owner decides',
  'doc/migrate.ts': 'document/1 → document/2 migration – data compatibility (AGENTS.md rule 3), owner decides',
  'doc/expr.ts': 'v1 dimension-field grammar, kept with doc/commands.ts (tests only), owner decides',
  'kernel/measure/narrow.ts': 'connector narrowing E04-F02-S05: built and tested, not wired into the engine yet (backlog)',
  'sdk/boundaries.ts': 'import-boundary checker – run by sdk/boundaries.test.ts',
  'sdk/conformance.ts': 'plugin conformance kit – run by every type\'s tests',
  'sdk/conformance-required-inputs.ts': 'allow-list of the conformance kit',
  'sdk/ui/css-lint.ts': 'CSS lint rules – run by sdk/ui/css-lint.test.ts',
  'runtime/fakes.ts': 'fake registry / engine for store, bus and runtime tests',
  'migrate/synthetic.ts': 'synthetic workspaces for the nightly validation and CI benchmarks (via tests)',
  'shell/sources/index.ts': 'mount barrel of the data-sources page, used by its test (main.tsx imports the modules directly)',
};
const isTest = (f: string) => /\.test\.tsx?$/.test(f);
const isTestHelper = (rel: string) => /(^|\/)__tests__\//.test(rel) || /^(fixtures?([-.][\w-]+)?|test-helpers|test-utils|test-setup|testkit|fuzz)\.tsx?$/.test(basename(rel)) || /(^|\/)fixtures\//.test(rel);

// ---------- source scanning ----------
/** Removes // and /* *\/ comments; strings, template literals (with ${} nesting) and regex literals stay. */
export function stripComments(src: string): string {
  let out = '', i = 0;
  const n = src.length;
  const stack: ('tpl' | 'expr')[] = [];   // template literal / ${ expression } nesting
  let depth = 0;                          // braces inside the current ${ expression }
  const depths: number[] = [];
  let prev = '';                          // last significant code character (regex vs division)
  const startsRegex = () => !prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(?:return|typeof|case|in|of|void|delete|throw)$/.test(out.trimEnd());
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (stack.at(-1) === 'tpl') {
      if (c === '\\') { out += c + (d ?? ''); i += 2; continue; }
      if (c === '`') { stack.pop(); out += c; i++; prev = '`'; continue; }
      if (c === '$' && d === '{') { stack.push('expr'); depths.push(depth); depth = 0; out += '${'; i += 2; prev = '{'; continue; }
      out += c; i++; continue;
    }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const chunk = src.slice(i, e < 0 ? n : e + 2); out += chunk.replace(/[^\n]/g, ''); i = e < 0 ? n : e + 2; continue; }
    if (c === '\'' || c === '"') {
      let j = i + 1; while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1); i = j + 1; prev = c; continue;
    }
    if (c === '`') { stack.push('tpl'); out += c; i++; continue; }
    if (c === '/' && startsRegex()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') { const x = src[j]; if (x === '\\') { j += 2; continue; } if (x === '[') cls = true; else if (x === ']') cls = false; else if (x === '/' && !cls) break; j++; }
      if (src[j] === '/') { j++; while (/[a-z]/i.test(src[j] ?? '')) j++; out += src.slice(i, j); i = j; prev = '/'; continue; }
    }
    if (stack.at(-1) === 'expr') {
      if (c === '{') depth++;
      else if (c === '}') { if (depth === 0) { stack.pop(); depth = depths.pop() ?? 0; out += c; i++; continue; } depth--; }
    }
    out += c; i++;
    if (!/\s/.test(c)) prev = c;
  }
  return out;
}

const EXTS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
const SPEC = /(?:^|[^.\w$])(?:import|export)\s*(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s*)?(['"])([^'"]+)\1|import\(\s*(['"])([^'"]+)\3\s*\)|import\(\s*`([^`]+)`\s*\)|new URL\(\s*(['"])(\.[^'"]+)\6\s*,\s*import\.meta\.url/g;

function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('/src/')) return null;
  const base = spec.startsWith('/src/') ? join(APP, spec) : resolve(dirname(from), spec.replace(/\?.*$/, ''));
  for (const e of EXTS) { const f = base + e; if (existsSync(f) && statSync(f).isFile()) return f; }
  if (base.endsWith('.js')) for (const e of ['.ts', '.tsx']) { const f = base.slice(0, -3) + e; if (existsSync(f)) return f; }
  return null;
}
/** `./x/${y}.ts` → every file in ./x whose name fits the literal parts. */
function globSpec(from: string, tpl: string): string[] {
  if (!tpl.startsWith('.')) return [];
  const cut = tpl.indexOf('${');
  const dir = resolve(dirname(from), tpl.slice(0, tpl.lastIndexOf('/', cut) + 1));
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  const rest = tpl.slice(tpl.lastIndexOf('/', cut) + 1);
  const re = new RegExp('^' + rest.split(/\$\{[^}]*\}/).map(s => s.replace(/[.*+?^()|[\]\\]/g, '\\$&')).join('[^/]*') + '(\\.tsx?|\\.mjs|\\.js)?$');
  return readdirSync(dir).filter(n => re.test(n)).map(n => join(dir, n)).filter(f => statSync(f).isFile());
}
/** Specs found in a JS/TS source (exported for the parser tests). */
export function importSpecs(src: string): { spec: string; glob?: true }[] {
  return [...stripComments(src).matchAll(SPEC)].map(m => (m[5] !== undefined ? { spec: m[5], glob: true as const } : { spec: m[2] ?? m[4] ?? m[7] }));
}
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  if (file.endsWith('.html')) return [...text.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => resolveSpec(file, m[1].startsWith('/') ? m[1] : './' + m[1].replace(/^\.\//, ''))).filter((x): x is string => !!x);
  if (file.endsWith('.css')) return [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)].map(m => resolveSpec(file, m[1])).filter((x): x is string => !!x);
  return importSpecs(text).flatMap(s => (s.glob ? globSpec(file, s.spec) : [resolveSpec(file, s.spec)].filter((x): x is string => !!x)));
}
function reach(entries: string[]): Set<string> {
  const seen = new Set<string>(), stack = [...entries];
  while (stack.length) { const f = stack.pop()!; if (seen.has(f)) continue; seen.add(f); stack.push(...importsOf(f)); }
  return seen;
}
const walk = (dir: string, keep: (n: string) => boolean, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) { if (n !== '__snapshots__' && n !== 'node_modules') walk(f, keep, out); }
    else if (keep(n)) out.push(f);
  }
  return out;
};
const rel = (f: string) => relative(SRC, f).split('\\').join('/');

describe('dead code (S7 guard)', () => {
  it('every module is reachable from an app entry (test helpers and KEPT modules excepted)', () => {
    const all = walk(SRC, n => /\.(tsx?|css|mjs)$/.test(n) && !n.endsWith('.d.ts'));
    const entries = [
      join(APP, 'index.html'), join(APP, 'shell-demo.html'), ...walk(SRC, n => n.endsWith('.html')),
      ...readdirSync(join(APP, 'scripts')).filter(n => /\.(ts|mjs)$/.test(n)).map(n => join(APP, 'scripts', n)),
      ...all.filter(f => f.endsWith('.mjs')),
    ];
    const live = reach(entries);
    const dead = all.filter(f => !isTest(f) && !live.has(f)).map(rel).sort();
    if (process.env.DEADCODE_DEBUG) console.log(dead.join('\n'));
    expect(dead.filter(f => !(f in KEPT) && !isTestHelper(f)), 'modules no app entry reaches – delete them (or keep one in KEPT with a reason)').toEqual([]);
    expect(Object.keys(KEPT).filter(f => !dead.includes(f)), 'KEPT entries that are used again or gone – drop them from the list').toEqual([]);
  });

  it('every shell i18n key is referenced by non-test code', () => {
    const files = walk(SRC, n => /\.tsx?$/.test(n));
    const catalog = files.filter(f => /shell[\\/]i18n[\\/](?!index\.ts$)[^\\/]+\.ts$/.test(f));
    const code = files.filter(f => !catalog.includes(f) && !isTest(f)).map(f => readFileSync(f, 'utf8')).join('\n');
    const prefixes = [...new Set([...code.matchAll(/[`'"]([a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*\.)(?:\$\{|['"]\s*\+)/g)].map(m => m[1]))];
    const unused: string[] = [];
    for (const f of catalog) for (const m of readFileSync(f, 'utf8').matchAll(/^\s*'([^']+)':/gm)) {
      const k = m[1];
      if (!code.includes(`'${k}'`) && !code.includes(`"${k}"`) && !code.includes('`' + k + '`') && !prefixes.some(p => k.startsWith(p))) unused.push(`${rel(f)}: ${k}`);
    }
    expect(unused, 'string keys nothing uses – delete them').toEqual([]);
  });

  describe('import parser', () => {
    const specs = (src: string) => importSpecs(src).map(s => (s.glob ? `glob:${s.spec}` : s.spec));
    it('ignores imports inside // and /* */ comments', () => {
      expect(specs("// import { a } from './a';\n/* import b from './b';\n   export * from './c'; */\nimport d from './d';")).toEqual(['./d']);
      expect(specs("const x = 1; // see import('./e')\nexport { f } from './f';")).toEqual(['./f']);
    });
    it('reads multi-line imports with comments inside the braces', () => {
      expect(specs("import {\n  a, // first\n  /* second */ b,\n  type C,\n} from './multi';")).toEqual(['./multi']);
      expect(specs("export {\n  x,\n} from \"./re-export\";\nimport './side-effect.css';")).toEqual(['./re-export', './side-effect.css']);
    });
    it('keeps strings that look like comments, and regex literals', () => {
      expect(specs("const u = 'http://x/*y';\nimport a from './after-string';")).toEqual(['./after-string']);
      expect(specs("const r = /\\/\\*/g; const s = /'/;\nimport b from './after-regex';")).toEqual(['./after-regex']);
    });
    it('dynamic imports: literal, template literal (glob) and worker URLs', () => {
      expect(specs("const m = () => import('./lazy');\nconst n = (k: string) => import(`./types/${k}/index.ts`);\nnew Worker(new URL('./w.worker.ts', import.meta.url));"))
        .toEqual(['./lazy', 'glob:./types/${k}/index.ts', './w.worker.ts']);
      expect(specs('const t = `a ${`b ${c}`} // not a comment`;\nimport z from "./z";')).toEqual(['./z']);
    });
    it('a template-literal import resolves to every matching file', () => {
      const files = globSpec(join(SRC, 'shell', 'x.ts'), './i18n/${name}.ts').map(rel).sort();
      expect(files).toContain('shell/i18n/legacy.ts');
      expect(files).toContain('shell/i18n/shell.ts');
    });
  });
});
