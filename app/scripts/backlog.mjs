// Feature backlog: validates docs/backlog/*.yaml and generates docs/backlog/backlog.csv and docs/backlog/OVERVIEW.md.
// Usage (from app/): node scripts/backlog.mjs           – validate, then write the CSV and the overview
//                    node scripts/backlog.mjs --check   – validate and fail if the generated files are out of date
// The rules are in docs/backlog/README.md. src/backlog.test.ts runs the same checks in CI.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '../..');
export const DIR = join(ROOT, 'docs/backlog');
export const STATUSES = ['done', 'partial', 'in-progress', 'planned'];
const ID = /^[A-Z]{3}-[A-Z0-9]{2,6}-\d{3}$/;
const KEYS = new Set(['id', 'title', 'area', 'status', 'behaviour', 'acceptance', 'evidence', 'gaps', 'depends', 'open', 'sources', 'notes', 'priority', 'suggestions']);
export const PRIORITIES = ['P1', 'P2', 'P3'];

/** Every module file (*.yaml) in docs/backlog, sorted by its `order`. */
export function loadModules(dir = DIR) {
  return readdirSync(dir).filter(f => f.endsWith('.yaml')).map(f => ({ file: f, ...yaml.load(readFileSync(join(dir, f), 'utf8')) }))
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.file.localeCompare(b.file));
}

/** Flat item list with module/area names filled in. */
export function flatten(mods) {
  return mods.flatMap(m => (m.items ?? []).map(it => ({ ...it, module: m.module, file: m.file, areaName: m.areas?.[it.area] ?? it.area })));
}

/** Returns a list of problems; empty = valid. Evidence paths are relative to the repo root; "path › text" also
 *  requires the text to appear in that file (a test name, a function, a key). */
export function validate(mods, root = ROOT) {
  const errs = [], seen = new Map(), prefixes = new Map();
  for (const m of mods) {
    const where = m.file;
    if (!m.module || !m.prefix || !m.areas) { errs.push(`${where}: needs module, prefix and areas`); continue; }
    if (prefixes.has(m.prefix)) errs.push(`${where}: prefix ${m.prefix} also used by ${prefixes.get(m.prefix)}`);
    prefixes.set(m.prefix, where);
    for (const it of m.items ?? []) {
      const at = `${where} ${it.id ?? '(no id)'}`;
      for (const k of Object.keys(it)) if (!KEYS.has(k)) errs.push(`${at}: unknown field "${k}"`);
      if (!ID.test(it.id ?? '')) { errs.push(`${at}: id must look like ${m.prefix}-AREA-001`); continue; }
      const [pre, area] = it.id.split('-');
      if (pre !== m.prefix) errs.push(`${at}: id prefix must be ${m.prefix}`);
      if (area !== it.area) errs.push(`${at}: id area ${area} differs from area ${it.area}`);
      if (!m.areas[it.area]) errs.push(`${at}: area ${it.area} is not listed in areas`);
      if (seen.has(it.id)) errs.push(`${at}: duplicate id (also in ${seen.get(it.id)})`);
      seen.set(it.id, where);
      if (!it.title || typeof it.title !== 'string') errs.push(`${at}: needs a title`);
      if (!STATUSES.includes(it.status)) errs.push(`${at}: status must be one of ${STATUSES.join(', ')}`);
      if (!Array.isArray(it.acceptance) || it.acceptance.length === 0) errs.push(`${at}: needs at least one acceptance criterion`);
      if (it.status === 'done' || it.status === 'partial') {
        if (!Array.isArray(it.evidence) || it.evidence.length === 0) errs.push(`${at}: ${it.status} needs evidence (a file in the repo)`);
      }
      if (it.status === 'partial' && !(Array.isArray(it.gaps) && it.gaps.length)) errs.push(`${at}: partial needs gaps (what is missing)`);
      for (const ev of (it.evidence ?? []).filter(e => typeof e === 'string')) {
        const [path, needle] = String(ev).split(' › ');
        const abs = join(root, path.trim());
        if (!existsSync(abs)) { errs.push(`${at}: evidence file not found: ${path}`); continue; }
        if (needle && !readFileSync(abs, 'utf8').includes(needle.trim())) errs.push(`${at}: "${needle.trim()}" not found in ${path}`);
      }
      if (it.priority !== undefined && !PRIORITIES.includes(it.priority)) errs.push(`${at}: priority must be one of ${PRIORITIES.join(', ')}`);
      for (const k of ['acceptance', 'evidence', 'gaps', 'depends', 'open', 'sources', 'suggestions']) {
        if (it[k] !== undefined && !Array.isArray(it[k])) errs.push(`${at}: ${k} must be a list`);
        else for (const v of it[k] ?? []) if (typeof v !== 'string') errs.push(`${at}: every ${k} entry must be text (quote entries that contain ": ")`);
      }
    }
  }
  for (const m of mods) for (const it of m.items ?? []) for (const d of it.depends ?? []) {
    if (!seen.has(d)) errs.push(`${m.file} ${it.id}: depends on unknown id ${d}`);
    if (d === it.id) errs.push(`${m.file} ${it.id}: depends on itself`);
  }
  return errs;
}

/** Ready = can be built now without asking anyone: planned or partial, no open questions, every dependency done.
 *  (README › "How work is picked"). */
export function readiness(items) {
  const byId = new Map(items.map(i => [i.id, i]));
  return items.map(i => {
    const blockers = [];
    if (i.status === 'done' || i.status === 'in-progress') return { ...i, ready: false, blockers: [i.status] };
    if (i.open?.length) blockers.push(`${i.open.length} open question(s)`);
    for (const d of i.depends ?? []) if (byId.get(d)?.status !== 'done') blockers.push(`needs ${d}`);
    return { ...i, ready: blockers.length === 0, blockers };
  });
}
const prioRank = p => (p ? PRIORITIES.indexOf(p) : PRIORITIES.length);

const csvCell = v => { const s = Array.isArray(v) ? v.join(' | ') : String(v ?? ''); return '"' + s.replace(/\r?\n/g, ' ').replace(/"/g, '""') + '"'; };

export function toCsv(items) {
  const cols = ['id', 'module', 'area', 'title', 'status', 'ready', 'priority', 'blockers', 'behaviour', 'acceptance', 'gaps', 'depends', 'open_questions', 'open_count', 'evidence', 'sources', 'file'];
  const rows = readiness(items).map(it => [it.id, it.module, it.areaName, it.title, it.status, it.ready ? 'yes' : 'no', it.priority ?? '', it.blockers, it.behaviour, it.acceptance, it.gaps, it.depends, it.open, (it.open ?? []).length, it.evidence, it.sources, it.file]);
  return [cols, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function toOverview(mods) {
  const items = flatten(mods);
  const count = (xs, s) => xs.filter(i => i.status === s).length;
  const row = (name, xs) => `| ${name} | ${xs.length} | ${STATUSES.map(s => count(xs, s)).join(' | ')} | ${xs.reduce((n, i) => n + (i.open?.length ?? 0), 0)} |`;
  const head = `| | Items | ${STATUSES.join(' | ')} | Open questions |\n|---|---|${STATUSES.map(() => '---').join('|')}|---|`;
  const out = ['# Feature backlog – overview', '',
    'GENERATED by `app/scripts/backlog.mjs` from the module files in this folder. Do not edit by hand; edit the YAML and run',
    '`node scripts/backlog.mjs` in `app/`. Rules and fields: [README.md](README.md). Flat export for Power BI / Excel: [backlog.csv](backlog.csv).', '',
    '## By module', '', head, ...mods.map(m => row(`[${m.module}](${m.file})`, items.filter(i => i.file === m.file))), row('**All**', items), ''];
  for (const m of mods) {
    const xs = items.filter(i => i.file === m.file);
    out.push(`## ${m.module}`, '', m.scope ? m.scope.trim() + '\n' : '', head);
    for (const [code, name] of Object.entries(m.areas)) out.push(row(`${name} (${code})`, xs.filter(i => i.area === code)));
    out.push('');
  }
  const ready = readiness(items).filter(i => i.ready).sort((a, b) => prioRank(a.priority) - prioRank(b.priority));
  out.push('## Ready to build', '', 'Planned or partial, no open questions, every dependency done – in priority order (unprioritised last). The next job takes the first one.', '');
  for (const i of ready) out.push(`- ${i.priority ?? '–'} **${i.id}** ${i.title} (${i.module})`);
  if (!ready.length) out.push('None.');
  out.push('');
  const open = items.filter(i => i.open?.length);
  out.push('## Open questions', '', 'Recorded as open: nobody has decided them. An item with an open question is built only after the owner answers.', '');
  for (const i of open) for (const q of i.open) out.push(`- **${i.id}** ${i.title}: ${q}`);
  if (!open.length) out.push('None.');
  return out.join('\n') + '\n';
}

export function generated(mods) {
  return { 'backlog.csv': toCsv(flatten(mods)), 'OVERVIEW.md': toOverview(mods) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mods = loadModules();
  const errs = validate(mods);
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  const files = generated(mods);
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([f, s]) => !existsSync(join(DIR, f)) || readFileSync(join(DIR, f), 'utf8') !== s).map(([f]) => f);
    if (stale.length) { console.error(`out of date: ${stale.join(', ')} – run node scripts/backlog.mjs in app/`); process.exit(1); }
    console.log('backlog ok');
  } else {
    for (const [f, s] of Object.entries(files)) writeFileSync(join(DIR, f), s);
    console.log(`${flatten(mods).length} items in ${mods.length} modules`);
  }
}
