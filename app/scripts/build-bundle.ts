// One-off: convert a legacy my-house checkout (myhouse.document/2 + sources/manifest.yaml) into a project bundle.
// Usage: npx vite-node scripts/build-bundle.ts <legacy-repo-root> <out.myhouse.json> [--all-sources] [--force]
// The bundle holds house data: it is written OUTSIDE any git repository (refused otherwise unless --force) and is
// handed to the owner, who imports it in the app (Start → Import project bundle).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fromFiles } from '../src/doc/yaml';
import type { Doc } from '../src/doc/schema';
import { legacyFreshIds, rehashAccepted, toDocument } from '../src/migrate/legacy';
import { serializeState as ser } from '../src/store/layout';
import { deepEqual } from '../src/commands/patch';
import { MemoryStore } from '../src/store/versioned';
import { exportBundle, stringifyBundle } from '../src/store/bundle';
import { BLOB_MANIFEST, listWorkspaceIds, loadWorkspace, serializeState } from '../src/store/layout';
import { BlobManifestSchema } from '../src/store/schema';
import { parseYaml } from '../src/store/yaml';
import { gitRoot, migrateCheckout, readLegacy } from './legacy-io';

const args = process.argv.slice(2).filter(a => a !== '--');
const flags = new Set(args.filter(a => a.startsWith('--')));
const [root, out] = args.filter(a => !a.startsWith('--'));
if (!root || !out) { console.error('usage: build-bundle.ts <legacy-repo-root> <out.myhouse.json> [--all-sources] [--force]'); process.exit(2); }
const outAbs = resolve(out);
const repo = gitRoot(dirname(outAbs));
if (repo && !flags.has('--force')) { console.error(`Refusing to write house data into the git repository ${repo}. Choose a path outside any repository.`); process.exit(2); }

const m = await migrateCheckout(root, { includeUnreferenced: flags.has('--all-sources') });

// losslessness is checked on the pure migration (before legacy stamps are replaced by engine hashes)
const legacyPaths = new Map(m.report.blobs.map(b => [b.path, b.legacyPath]));
const norm = (d: Doc) => ({ ...d, items: [...d.items].sort((a, b) => a.id.localeCompare(b.id)), specs: [...d.specs].sort((a, b) => a.id.localeCompare(b.id)) });
const lossless = deepEqual(norm(toDocument(m.states, p => legacyPaths.get(p))), norm(fromFiles(readLegacy(root).projectFiles)));

// Replace legacy FNV stamps with real engine input hashes where the legacy app said 'fresh' (needs engine + plugins).
let rehash: string;
try {
  const load = (p: string) => import(/* @vite-ignore */ new URL(p, import.meta.url).href);
  const registry = (await load('../src/sdk/catalog.ts')).createBuiltinRegistry();
  const engine = (await load('../src/engine/index.ts')).createEngine();
  const legacy = readLegacy(root);
  const fresh = await legacyFreshIds(legacy.projectFiles, legacy.manifestYaml);
  const restamped: string[] = [];
  m.states = await Promise.all(m.states.map(async st => { const r = await rehashAccepted(st, fresh, engine, registry); restamped.push(...r.restamped); return r.state; }));
  for (const st of m.states) Object.assign(m.files, ser(st));
  rehash = `engine input hashes recorded for ${restamped.length} component(s)`;
} catch (e) {
  rehash = `skipped (${(e as Error).message.split('\n')[0]}) – connectors keep 'legacy-fnv1a:' markers; rerun after the engine and plugins are merged`;
}

// commit into a store, then verify byte-stable round trip and losslessness before writing anything
const store = new MemoryStore({ label: 'build-bundle' });
const commit = await store.commit('main', await store.head('main'), { ...m.files, ...Object.fromEntries(Object.entries(m.binaries).map(([p, b]) => [p, b.bytes])) }, 'Migrated from myhouse.document/2');
const problems: string[] = [];
if (!lossless) problems.push('component layout does not map back to the same myhouse.document/2');
for (const ws of await listWorkspaceIds(store, commit)) {
  const files = serializeState(await loadWorkspace(store, commit, ws));
  for (const [p, t] of Object.entries(files)) if (m.files[p] !== t) problems.push(`round trip differs: ${p}`);
}
const manifest = BlobManifestSchema.parse(parseYaml(m.files[BLOB_MANIFEST]));
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

const bundle = await exportBundle(store, commit);
mkdirSync(dirname(outAbs), { recursive: true });
writeFileSync(outAbs, stringifyBundle(bundle));
const bytes = m.report.blobs.reduce((s, b) => s + b.size, 0);
console.log(JSON.stringify({
  out: outAbs, workspaces: m.report.workspaces, components: m.report.components.length, connectors: m.report.connectors.length,
  textFiles: Object.keys(bundle.files).length, blobs: Object.keys(bundle.blobs).length, blobMB: +(bytes / 1e6).toFixed(1),
  manifestSources: Object.keys(manifest.sources).length, notBundled: m.report.notBundled.length,
  missingSources: m.report.missingSources, warnings: m.report.warnings, roundTrip: 'byte-identical', lossless: true, rehash,
}, null, 1));
