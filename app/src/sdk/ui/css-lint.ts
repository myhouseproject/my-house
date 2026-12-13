// CSS lint (ux-v2 plan S7), dependency-free; run by sdk/ui/css-lint.test.ts over every stylesheet in src/.
// Rules (each counted per file):
//   colour     – no hex / rgb() / hsl() literal outside sdk/ui/kit/tokens.css: use a token (var(--…))
//   important  – no !important
//   heightPx   – no fixed px height / min-height / max-height: use the layout tokens (--control-h, --topbar-h,
//                --status-bar-h …) or let the content size the box
//   fontPx     – no px font-size: use the type scale (font: var(--…) or inherit)
//   radiusPx   – no px border-radius: use --radius-control / --radius-card
//   prefix     – types/<name>/**.css: every selector starts (after an optional .mh-editor) with that type's own
//                prefix class; shell/css/*.css: every selector starts with .sh-, .ev2-, .pj-, .ds-, .is- or html / :root
//   legacy     – no legacy chrome class in types/** (.btn, .icon-btn, .toolbar, .inspector, .statusbar, .status-bar);
//                also counted in the className strings of types/** and sdk/ui/*.tsx
// The test holds a budget per file and rule and requires the count to EQUAL it: going up fails (use the tokens), going
// down fails too until the budget is lowered (a ratchet), and a new stylesheet starts at zero.
export type CssRule = 'colour' | 'important' | 'heightPx' | 'fontPx' | 'radiusPx' | 'prefix' | 'legacy';
export type CssCounts = Partial<Record<CssRule, number>>;

/** Own prefix classes of each component type's stylesheets (first class of every selector). */
export const TYPE_PREFIXES: Record<string, string[]> = {
  cladding: ['cl'], costs: ['co'], documents: ['docs'], floorplan: ['fp'], library: ['lib'], model: ['me'], photos: ['ph'], render: ['rd'],
  room: ['rm'], schedule: ['sc'], section: ['se'], sheet: ['mh-sheet2', 'sh2'], site: ['st'], survey: ['sv', 'cap'], underlay: ['ul', 'uv'],
};
const SHELL_PREFIX = /^(?:\.(?:sh|ev2|pj|ds)-|\.is-|html\b|:root\b|\*)/;
const LEGACY_CLASS = /\.(?:btn|icon-btn|toolbar|inspector|statusbar|status-bar)(?![\w-])/;

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Selectors of every style rule (not of @-rules or keyframe steps). */
export function selectorsOf(css: string): string[] {
  const out: string[] = [];
  for (const m of stripComments(css).matchAll(/([^{}]+)\{/g)) {
    const head = m[1].trim();
    if (!head || head.startsWith('@') || /^(?:from|to|\d+(?:\.\d+)?%)(?:\s*,\s*(?:from|to|\d+(?:\.\d+)?%))*$/.test(head)) continue;
    out.push(...splitSelectors(head));
  }
  return out;
}

/** Split a selector list on top-level commas only (not inside :is() / :not() / :where() / :has() or [attr="a,b"]). */
export function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = '', cur = '';
  for (const ch of list) {
    if (quote) { if (ch === quote) quote = ''; cur += ch; continue; }
    if (ch === '"' || ch === '\'') quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/** `file` is the path relative to app/src with forward slashes (e.g. 'types/site/site.css'). */
export function lintCss(file: string, css: string): CssCounts {
  const s = stripComments(css);
  const n = (re: RegExp) => (s.match(re) ?? []).length;
  const counts: CssCounts = {
    colour: file === 'sdk/ui/kit/tokens.css' ? 0 : n(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g),
    important: n(/!important/g),
    heightPx: n(/(?:^|[;{\s])(?:min-|max-)?height\s*:\s*\d+(?:\.\d+)?px/g),
    fontPx: n(/font-size\s*:\s*\d+(?:\.\d+)?px|font\s*:[^;{}]*?\b\d+(?:\.\d+)?px/g),
    radiusPx: n(/border(?:-[a-z]+)?-radius\s*:\s*[^;{}]*?\b[1-9]\d*(?:\.\d+)?px/g),
  };
  const sels = selectorsOf(css);
  const type = /^types\/([^/]+)\//.exec(file)?.[1];
  if (type) {
    const own = TYPE_PREFIXES[type] ?? [type];
    const first = (sel: string) => sel.replace(/^\.mh-editor(?=[.\s>])\s*>?\s*/, '');
    counts.prefix = sels.filter(sel => { const m = /^[a-z]*\.([a-zA-Z0-9-]+)/.exec(first(sel)); return !m || !own.some(p => m[1] === p || m[1].startsWith(p + '-') || m[1].startsWith(p + '_')); }).length;
    counts.legacy = sels.filter(sel => LEGACY_CLASS.test(sel)).length;
  } else if (/^shell\/css\//.test(file)) {
    counts.prefix = sels.filter(sel => !SHELL_PREFIX.test(sel)).length;
  }
  return counts;
}

/** Legacy chrome class names used in className strings (types/**, sdk/ui/*.tsx). */
export function legacyClassNames(tsx: string): number {
  let k = 0;
  for (const m of tsx.matchAll(/className=(?:"([^"]*)"|\{[`'"]([^`'"]*)[`'"])/g)) {
    const v = m[1] ?? m[2] ?? '';
    if (/(?:^|\s)(?:btn|icon-btn|toolbar|inspector|statusbar|status-bar)(?=\s|$|\$)/.test(v)) k++;
  }
  return k;
}
