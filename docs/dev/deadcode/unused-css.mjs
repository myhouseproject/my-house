// Unused CSS classes of app/src (S7 dev tool, not CI): classes a stylesheet styles that no source file names.
// Classes built at runtime are never reported: every prefix that appears in a template or a concatenation
// (`sh-ph--${screen}`, 'cl-root--' + view, `is-${tone}`) is detected automatically, and RUNTIME_PREFIXES lists the
// ones to keep even if the detection misses them. Verify each hit with grep before deleting a rule.
// Usage: node docs/dev/deadcode/unused-css.mjs [repo root]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Prefixes of classes composed at runtime (S7 review: `sh-ph--${screen}` in shell/phone/PhoneShell.tsx). */
export const RUNTIME_PREFIXES = ['sh-ph--', 'is-', 'ds-btn--', 'ds-pill--', 'ds-banner--', 'ds-state--', 'pj-state--', 'pj-stage__state--', 'fl-state--', 'sh-chg-k--', 'ev2-selremark-line--', 'cl-root--'];

const root = process.argv[2] ?? '.';
const walk = (d, o = []) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) { if (!['node_modules', 'dist', '__snapshots__'].includes(n)) walk(f, o); } else o.push(f); } return o; };
const files = walk(join(root, 'app/src'));
const code = [...files.filter(f => /\.(tsx?|mjs|html)$/.test(f)), ...walk(join(root, 'docs/dev')).filter(f => /\.(mjs|cjs|js)$/.test(f))]
  .map(f => readFileSync(f, 'utf8')).join('\n');
const detected = [...code.matchAll(/[`'" ]((?:[a-z0-9]+-)+-?)(?:\$\{|['"]\s*\+)/g)].map(m => m[1]);
const prefixes = [...new Set([...RUNTIME_PREFIXES, ...detected])];
for (const f of files.filter(x => x.endsWith('.css'))) {
  const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const classes = new Set([...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => m[1]));
  const unused = [...classes].filter(c => !prefixes.some(p => c.startsWith(p)) && !new RegExp(`(^|[^\\w-])${c.replace(/-/g, '\\-')}($|[^\\w-])`).test(code));
  if (unused.length) console.log(relative(root, f), `${unused.length}:`, unused.join(' '));
}
