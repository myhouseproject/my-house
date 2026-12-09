// myhouse CLI – same semantics as the app, over a local folder in the project layout (LocalFsStore).
// Usage: npm run cli -- <command> [options]          (root: --root <dir> | $MYHOUSE_ROOT | current directory)
//   validate [--ws id] [--json]          envelopes, parts (plugin schemas), connectors, blob references
//   compute  [--ws id] [--json]          engine evaluation: statuses and problems
//   impact   --ws id --commands <file>   dry-run of commands (JSON array of {type,target,payload}) → impact report
//   migrate  <legacy-repo-root> [--all-sources]   legacy myhouse.document/2 checkout → component layout in --root
//   export   [--out file.myhouse.json]   bundle of the folder
//   import   <file.myhouse.json>         import a bundle into the folder
// Exit codes: 0 ok, 1 validation/compute errors, 2 usage, 3 engine or plugin registry not available.
// The folder holds house data: keep it outside the code repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ProjectState } from '../src/core/model';
import type { Engine } from '../src/core/engine';
import type { TypeRegistry } from '../src/sdk/plugin';
import { LocalFsStore } from '../src/store/localfs';
import { BLOB_MANIFEST, listWorkspaceIds, loadWorkspace, workspaceDir } from '../src/store/layout';
import { BlobManifestSchema } from '../src/store/schema';
import { parseYaml } from '../src/store/yaml';
import { bundleFileName, exportBundle, importBundle, parseBundle, stringifyBundle } from '../src/store/bundle';
import { applyChangeset, createEnvelopes, type CommandInput } from '../src/commands/bus';
import { gitRoot, isInside, migrateCheckout } from './legacy-io';

const argv = process.argv.slice(2).filter(a => a !== '--');
const cmd = argv[0];
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const has = (name: string) => argv.includes(`--${name}`);
const VALUED = new Set(['--root', '--ws', '--commands', '--out']);
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && !VALUED.has(all[i - 1] ?? ''));
const root = resolve(opt('root') ?? process.env.MYHOUSE_ROOT ?? process.cwd());
const json = has('json');
const store = new LocalFsStore(root);

const out = (data: unknown, human: () => string) => console.log(json ? JSON.stringify(data, null, 1) : human());
function usage(msg?: string): never {
  if (msg) console.error(msg);
  console.error('usage: myhouse <validate|compute|impact|migrate|export|import> [--root dir] [--ws id] [--json]');
  process.exit(2);
}

/** Engine and plugin registry are built by other modules; loaded lazily so the CLI works (validate) without them. */
async function platform(): Promise<{ registry?: TypeRegistry; engine?: Engine; missing: string[] }> {
  const missing: string[] = [];
  let registry: TypeRegistry | undefined, engine: Engine | undefined;
  const load = async (path: string) => import(/* @vite-ignore */ new URL(path, import.meta.url).href);
  try {
    registry = (await load('../src/sdk/catalog.ts')).createBuiltinRegistry();
    await (await load('../src/sdk/define.ts')).loadCommandBodies(registry);   // lazy command bodies (impact applies commands)
  } catch { missing.push('plugin registry (src/sdk/catalog.ts createBuiltinRegistry)'); }
  try { engine = (await load('../src/engine/index.ts')).createEngine(); } catch { missing.push('engine (src/engine/index.ts createEngine)'); }
  return { registry, engine, missing };
}

async function workspaces(): Promise<ProjectState[]> {
  const head = await store.head('main');
  const ids = opt('ws') ? [opt('ws')!] : await listWorkspaceIds(store, head);
  const states: ProjectState[] = [];
  for (const id of ids) states.push(await loadWorkspace(store, head, id));
  return states;
}

interface Finding { severity: 'error' | 'warning'; workspace?: string; component?: string; message: string }

async function validate(): Promise<number> {
  const findings: Finding[] = [];
  const { registry, missing } = await platform();
  const head = await store.head('main');
  const ids = opt('ws') ? [opt('ws')!] : await listWorkspaceIds(store, head);
  if (!ids.length) findings.push({ severity: 'warning', message: `no workspaces under ${root}/workspaces` });
  const allFiles = new Set(await store.list(head, ''));
  for (const ws of ids) {
    let st: ProjectState;
    try { st = await loadWorkspace(store, head, ws); } catch (e) { findings.push({ severity: 'error', workspace: ws, message: (e as Error).message }); continue; }
    for (const { component: c, parts } of Object.values(st.components)) {
      const f = (severity: Finding['severity'], message: string) => findings.push({ severity, workspace: ws, component: c.id, message });
      for (const k of c.connectors) {
        const src = String(k.source.component);
        if (src.includes('/') && !src.startsWith(`${ws}/`)) continue;
        const s = st.components[src.split('/').pop()!];
        if (!s) f('error', `connector ${k.id}: source ${src} does not exist`);
        else if (s.component.lifecycle.deleted) f('warning', `connector ${k.id}: source ${src} is in the recycle bin`);
      }
      const plugin = registry?.get(c.type.id);
      if (registry && !plugin) { f('warning', `type ${c.type.id} is not installed (read-only)`); continue; }
      if (!plugin) continue;
      for (const ref of c.parts) {
        const decl = plugin.definition.parts[ref.path];
        if (!decl) { f('warning', `part ${ref.path} is not declared by ${c.type.id}`); continue; }
        const r = decl.schema.safeParse(parts[ref.path]);
        if (!r.success) f('error', `part ${ref.path}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      }
      for (const p of plugin.definition.validate?.(parts) ?? []) f(p.severity === 'error' ? 'error' : 'warning', p.message);
      for (const k of c.connectors) if (!plugin.manifest.ports.inputs.some(p => p.name === k.target.port)) f('error', `connector ${k.id}: ${c.type.id} has no input '${k.target.port}'`);
    }
    // blob references
    const walk = (v: unknown, where: string) => {
      if (typeof v === 'string') { if (/^blobs\/[0-9a-f]{64}$/.test(v) && !allFiles.has(v)) findings.push({ severity: 'error', workspace: ws, component: where, message: `missing blob ${v}` }); }
      else if (Array.isArray(v)) v.forEach(x => walk(x, where));
      else if (v && typeof v === 'object') Object.values(v).forEach(x => walk(x, where));
    };
    for (const c of Object.values(st.components)) walk(c.parts, c.component.id);
  }
  const manifestText = (await store.read(head, [BLOB_MANIFEST]))[BLOB_MANIFEST];
  if (manifestText) {
    const m = BlobManifestSchema.safeParse(parseYaml(manifestText));
    if (!m.success) findings.push({ severity: 'error', message: `${BLOB_MANIFEST}: ${m.error.issues[0]?.message}` });
  }
  const errors = findings.filter(f => f.severity === 'error').length;
  out({ ok: errors === 0, root, workspaces: ids, errors, findings, skipped: missing }, () => [
    ...findings.map(f => `${f.severity.toUpperCase()} ${[f.workspace, f.component].filter(Boolean).join('/')}: ${f.message}`),
    ...missing.filter(m => m.startsWith('plugin')).map(m => `note: ${m} not available – part schemas not checked`),
    `${errors ? 'FAILED' : 'OK'}: ${ids.length} workspace(s), ${errors} error(s), ${findings.length - errors} warning(s)`,
  ].join('\n'));
  return errors ? 1 : 0;
}

async function compute(): Promise<number> {
  const { registry, engine, missing } = await platform();
  if (!registry || !engine) { console.error(`compute needs ${missing.join(' and ')}`); return 3; }
  let errors = 0;
  const report: unknown[] = [];
  for (const st of await workspaces()) {
    const r = await engine.evaluate(st, registry);
    errors += r.problems.filter(p => p.severity === 'error').length;
    report.push({ workspace: st.workspace.id, statuses: Object.fromEntries(Object.entries(r.statuses).map(([id, s]) => [id, s.freshness])), problems: r.problems });
    if (!json) {
      console.log(`# ${st.workspace.id}`);
      for (const [id, s] of Object.entries(r.statuses)) console.log(`  ${s.freshness.padEnd(14)} ${id}`);
      for (const p of r.problems) console.log(`  ${p.severity.toUpperCase()} ${p.component}: ${p.message}`);
    }
  }
  if (json) console.log(JSON.stringify(report, null, 1));
  return errors ? 1 : 0;
}

async function impact(): Promise<number> {
  const { registry, engine, missing } = await platform();
  if (!registry || !engine) { console.error(`impact needs ${missing.join(' and ')}`); return 3; }
  const ws = opt('ws'), file = opt('commands');
  if (!ws || !file) usage('impact needs --ws <id> and --commands <file.json>');
  const st = await loadWorkspace(store, await store.head('main'), ws);
  const inputs = JSON.parse(readFileSync(file, 'utf8')) as CommandInput[];
  const cs = createEnvelopes({ author: 'agent:cli' }).changeset('impact', inputs.map(i => ({ ...i, target: i.target ?? `${ws}/` })));
  const after = applyChangeset(st, cs, { registry }).state;
  const rep = await engine.impact(st, after, registry);
  out(rep, () => [...rep.items.map(i => `${i.change.padEnd(14)} ${i.component}${i.port ? '.' + i.port : ''}: ${i.summary}`),
    ...rep.problemsAdded.map(p => `+ ${p.severity} ${p.component}: ${p.message}`), ...rep.problemsRemoved.map(p => `- ${p.severity} ${p.component}: ${p.message}`)].join('\n') || 'no impact');
  return 0;
}

async function migrate(): Promise<number> {
  const legacy = positional[0];
  if (!legacy) usage('migrate needs <legacy-repo-root>');
  const repo = gitRoot(root);
  if (repo && !has('force')) { console.error(`Refusing to write house data into the git repository ${repo} (use --root outside any repository).`); return 2; }
  if (isInside(root, legacy) && !has('force')) { console.error('--root must not be inside the legacy checkout'); return 2; }
  const m = await migrateCheckout(legacy, { includeUnreferenced: has('all-sources') });
  const head = await store.head('main');
  const files: Record<string, string | Uint8Array | null> = { ...m.files };
  for (const ws of m.report.workspaces) for (const p of await store.list(head, workspaceDir(ws))) if (!(p in files)) files[p] = null;
  for (const [p, b] of Object.entries(m.binaries)) files[p] = b.bytes;
  const version = await store.commit('main', head, files, 'Migrated from myhouse.document/2');
  out({ version, ...m.report }, () => `migrated ${m.report.components.length} components, ${m.report.connectors.length} connectors, ${m.report.blobs.length} blobs into ${root} (${version})\n`
    + [...m.report.missingSources.map(s => `missing source ${s.source}: ${s.reason}`), ...m.report.warnings.map(w => `warning: ${w}`)].join('\n'));
  return 0;
}

async function exportCmd(): Promise<number> {
  const head = await store.head('main');
  const ids = await listWorkspaceIds(store, head);
  const target = resolve(opt('out') ?? bundleFileName(ids[0] ?? 'project'));
  const repo = gitRoot(resolve(target, '..'));
  if (repo && !has('force')) { console.error(`Refusing to write house data into the git repository ${repo}.`); return 2; }
  writeFileSync(target, stringifyBundle(await exportBundle(store, head)));
  out({ out: target, workspaces: ids }, () => `exported ${ids.join(', ')} → ${target}`);
  return 0;
}

async function importCmd(): Promise<number> {
  const file = positional[0];
  if (!file) usage('import needs <file.myhouse.json>');
  const r = await importBundle(store, 'main', parseBundle(readFileSync(file, 'utf8')), { message: `Import ${file}` });
  out(r, () => `imported ${r.workspaces.join(', ')} into ${root} (${r.commit})`);
  return 0;
}

const commands: Record<string, () => Promise<number>> = { validate, compute, impact, migrate, export: exportCmd, import: importCmd };
if (!cmd || !commands[cmd]) usage(cmd ? `unknown command ${cmd}` : undefined);
try { process.exit(await commands[cmd]()); }
catch (e) { console.error((e as Error).message); process.exit(1); }
