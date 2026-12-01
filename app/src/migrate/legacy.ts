// Migration: myhouse.document/2 (project/*.yaml) + sources/manifest.yaml → component layout
//   workspaces/<ws>/workspace.yaml, workspaces/<ws>/components/<id>/component.yaml + parts, blobs/manifest.yaml, blobs/<sha256>.
// One component per legacy item; inputs[] → connectors (policy 'review'); refreshed stamps → connector.accepted
// carrying the legacy FNV-1a value (prefix 'legacy-fnv1a:'), to be replaced by real output hashes by the engine.
// Nothing is guessed silently: every connector, missing source and hash mismatch is listed in the report.
import type { Component, Connector, Json, LoadedComponent, Parts, ProjectState, Workspace } from '../core/model';
import type { Doc, Item } from '../doc/schema';
import { fromFiles, PROJECT_FILES, type ProjectFiles } from '../doc/yaml';
import { blobPath, BLOB_MANIFEST, serializeState, TENANT } from '../store/layout';
import { BlobManifestSchema, SLUG, type BlobManifest } from '../store/schema';
import { mimeOf, sha256Hex } from '../store/bytes';
import { parseYaml, toCanonicalYaml } from '../store/yaml';

export const TYPE_VERSION = '1.0.0';
export const LEGACY_HASH_PREFIX = 'legacy-fnv1a:';

/** Input port of a target type for a source of a given type (agreed with the R0 plan). */
export const IN_PORTS: Record<string, Record<string, string>> = {
  survey: { documents: 'evidence' },
  floorplan: { survey: 'measurements' },
  model: { floorplan: 'levels' },
  schedule: { model: 'semantic' },
  room: { model: 'rooms', survey: 'measurements' },
  site: { documents: 'files' },             // planned type (plugins: input 'files')
  garden: { site: 'site' },                 // planned type
};
/** Output port a source type publishes towards a given target port. */
export const OUT_PORTS: Record<string, Record<string, string>> = {
  documents: { evidence: 'files', files: 'files' },
  survey: { measurements: 'measurements' },
  floorplan: { levels: 'level' },
  model: { semantic: 'semantic', rooms: 'rooms', surfaces: 'surfaces', scene: 'scene' },
  site: { site: 'site' },
};

export interface LegacyInput {
  /** project/*.yaml texts (myhouse.document/2). */
  projectFiles: Partial<ProjectFiles>;
  /** sources/manifest.yaml text (optional). */
  manifestYaml?: string;
  /** Read a file of the legacy repository by its repo-relative path (undefined = not available). */
  readFile?: (path: string) => Uint8Array | undefined | Promise<Uint8Array | undefined>;
  /** Migration timestamp (ISO) – deterministic output. */
  at: string;
  author?: string;
  /** Also bundle manifest sources no item references (default false). */
  includeUnreferenced?: boolean;
}

export interface MigrationReport {
  workspaces: string[];
  components: { id: string; type: string; parts: string[]; planned?: boolean }[];
  connectors: { component: string; id: string; source: string; sourcePort: string; targetPort: string; accepted?: string }[];
  blobs: { source?: string; path: string; legacyPath: string; size: number }[];
  missingSources: { source: string; reason: string }[];
  notBundled: string[];
  warnings: string[];
}

export interface MigrationResult {
  states: ProjectState[];
  /** Every text file to write (store paths). */
  files: Record<string, string>;
  /** Binary files to write (store paths). */
  binaries: Record<string, { bytes: Uint8Array; mime?: string }>;
  report: MigrationReport;
}

interface LegacyManifestEntry { kind?: string; availability?: string; status?: string; path?: string; sha256?: string; original_name?: string; note?: string; [k: string]: unknown }

const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'folder';

export async function migrateLegacy(input: LegacyInput): Promise<MigrationResult> {
  const doc = fromFiles(input.projectFiles);
  const at = input.at, by = input.author ?? 'owner', stamp = { at, by };
  const rawManifest = ((input.manifestYaml ? parseYaml(input.manifestYaml) : null) as { sources?: Record<string, LegacyManifestEntry> } | null)?.sources ?? {};
  // scalar fields as strings (a hex digest of only digits would otherwise parse as a number)
  const manifest = Object.fromEntries(Object.entries(rawManifest).map(([id, e]) => [id, Object.fromEntries(Object.entries(e ?? {}).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]))])) as Record<string, LegacyManifestEntry>;
  const report: MigrationReport = { workspaces: [], components: [], connectors: [], blobs: [], missingSources: [], notBundled: [], warnings: [] };
  const binaries: MigrationResult['binaries'] = {};
  const blobEntries = new Map<string, BlobManifest['blobs'][number]>();
  const byLegacyPath = new Map<string, string>();          // legacy repo path → blob path

  /** Read a legacy file into the blob set; returns the blob path or undefined (reported). */
  async function addFile(legacyPath: string, name: string | undefined, expectSha: string | undefined, source?: string): Promise<string | undefined> {
    const known = byLegacyPath.get(legacyPath);
    if (known) return known;
    const bytes = await input.readFile?.(legacyPath);
    if (!bytes) { report.missingSources.push({ source: source ?? legacyPath, reason: `file ${legacyPath} not available` }); return undefined; }
    const sha = await sha256Hex(bytes);
    if (expectSha && expectSha !== sha) report.warnings.push(`${source ?? legacyPath}: sha256 differs from sources/manifest.yaml (${expectSha.slice(0, 12)}… → ${sha.slice(0, 12)}…)`);
    const path = blobPath(sha), fileName = name ?? legacyPath.split('/').pop()!, mime = mimeOf(fileName) ?? mimeOf(legacyPath);
    binaries[path] = { bytes, ...(mime ? { mime } : {}) };
    blobEntries.set(path, { sha256: sha, path, size: bytes.length, ...(mime ? { mime } : {}), name: fileName });
    byLegacyPath.set(legacyPath, path);
    report.blobs.push({ ...(source ? { source } : {}), path, legacyPath, size: bytes.length });
    return path;
  }
  async function sourceBlob(id: string): Promise<string | undefined> {
    const e = manifest[id];
    if (!e) { report.missingSources.push({ source: id, reason: 'not in sources/manifest.yaml' }); return undefined; }
    if (!e.path) { report.missingSources.push({ source: id, reason: `availability ${e.availability ?? 'unknown'} – no file in the repository` }); return undefined; }
    return addFile(e.path, e.original_name, e.sha256, id);
  }

  // survey items carry their spec source as evidence (spec.source leaves the readings part)
  for (const it of doc.items) { const sp = doc.specs.find(x => x.id === it.id); if (it.type === 'survey' && sp?.source && !it.sources?.length) (it as Item & { _specSource?: string })._specSource = sp.source; }
  const itemsById = new Map(doc.items.map(i => [i.id, i]));
  const geometryOwner = doc.items.find(i => i.type === 'floorplan' && i.id === 'plan-ground') ?? doc.items.find(i => i.type === 'floorplan');
  const states: ProjectState[] = [];

  for (const lw of doc.workspaces) {
    if (!SLUG.test(lw.id)) throw new Error(`Workspace id ${lw.id} is not a slug`);
    const folders = (lw.folders ?? []).map(name => ({ id: slugify(name), name }));
    const workspace: Workspace = {
      schema: 'myhouse.workspace/1', id: lw.id, name: lw.name, ...(lw.description ? { description: lw.description } : {}),
      kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders,
      settings: { legacyProject: { id: doc.project.id, name: doc.project.name } },
      roles: [{ user: 'owner', role: 'owner' }],
    };
    const components: Record<string, LoadedComponent> = {};
    for (const item of doc.items.filter(i => i.workspace === lw.id)) {
      if (!SLUG.test(item.id)) throw new Error(`Item id ${item.id} is not a slug`);
      const parts: Parts = {}, partRefs: Component['parts'] = [];
      const part = (path: string, schema: string, value: Json) => { parts[path] = value; partRefs.push({ path, schema }); };

      if (item.type === 'documents') {
        // files.yaml (files/1, documents plugin): only files that exist; unavailable sources stay in
        // component.evidence and blobs/manifest.yaml (and the report), never silently dropped.
        const files: Json[] = [];
        const entry = (path: string, extra: Record<string, unknown>) => {
          const b = blobEntries.get(path)!;
          return clean({ path, name: b.name ?? path, mime: b.mime ?? 'application/octet-stream', size: b.size, sha256: b.sha256, ...extra });
        };
        for (const id of item.sources ?? []) {
          const e = manifest[id], path = await sourceBlob(id);
          if (path) files.push(entry(path, { source: id, status: e?.status }));
        }
        for (const f of item.files ?? []) {
          const path = await addFile(f.path, f.name, undefined);
          if (path) files.push(entry(path, { name: f.name, added: f.added, ...(f.mime ? { mime: f.mime } : {}) }));
          else report.warnings.push(`${item.id}: uploaded file ${f.path} not available`);
        }
        part('files.yaml', 'files/1', { files });
      } else if (item.type === 'survey') {
        const spec = doc.specs.find(s => s.id === item.id);
        if (spec) {
          // readings.yaml version 2 (survey plugin): value → value_mm; spec.source moves to component.evidence
          const evidence = spec.evidence ? await addFile(spec.evidence, undefined, undefined, spec.source) : undefined;
          if (spec.evidence && !evidence) report.warnings.push(`${item.id}: evidence ${spec.evidence} not available`);
          const readings = spec.measurements.map(m => clean({ key: m.key, label: m.label, value_mm: m.value, status: m.status, expression: m.expression, note: m.note, pin: m.pin as Json | undefined }));
          part('readings.yaml', 'readings/2', clean({ evidence, note: spec.note, readings }));
        } else report.warnings.push(`${item.id}: survey without specs.yaml entry`);
      } else if (item.type === 'floorplan' && item === geometryOwner) {
        part('levels.yaml', 'levels/1', { levels: doc.levels as unknown as Json });
        part('walls.yaml', 'walls/1', { walls: doc.walls as unknown as Json, frozen_walls: doc.frozen_walls as unknown as Json });
        part('openings.yaml', 'openings/1', { openings: doc.openings as unknown as Json });
        part('rooms.yaml', 'rooms/1', { rooms: doc.rooms as unknown as Json });
        part('issues.yaml', 'issues/1', { issues: doc.issues as unknown as Json });
      } else if (item.type === 'model') {
        part('model.yaml', 'model/1', { cut_mm: 1600, surfaceDatum: 'core' });
      } else if (item.type === 'room') {
        part('room.yaml', 'room/1', { room: typeof item.settings?.room === 'string' ? item.settings.room : null });
      } else if (item.type === 'schedule') {
        part('schedule.yaml', 'schedule/1', { sort: 'number', title: item.name });
      }

      const settings: Record<string, Json> = { ...(item.settings ?? {}) };
      if (item.type === 'room') delete settings.room;      // lives in room.yaml
      if (item === geometryOwner && settings.level === undefined) settings.level = doc.levels[0].id;

      const connectors = buildConnectors(item, itemsById, report, by);
      const folderId = item.folder ? folders.find(f => f.name === item.folder)?.id ?? slugify(item.folder) : undefined;
      if (item.folder && !folders.some(f => f.name === item.folder)) { folders.push({ id: folderId!, name: item.folder }); report.warnings.push(`${item.id}: folder '${item.folder}' added to the workspace`); }
      const component: Component = {
        schema: 'myhouse.component/1', id: item.id, workspace: lw.id, type: { id: `myhouse.${item.type}`, version: TYPE_VERSION },
        name: item.name, ...(item.description ? { description: item.description } : {}), ...(folderId ? { folder: folderId } : {}),
        parts: partRefs, settings, connectors,
        ...(evidenceIds(item).length ? { evidence: evidenceIds(item).map(id => ({ kind: 'source' as const, id })) } : {}),
        lifecycle: { created: stamp, modified: stamp, ...(item.planned ? { planned: true } : {}) },
      };
      components[item.id] = { component, parts };
      report.components.push({ id: item.id, type: component.type.id, parts: partRefs.map(p => p.path), ...(item.planned ? { planned: true } : {}) });
    }
    states.push({ workspace, components });
    report.workspaces.push(lw.id);
  }

  if (input.includeUnreferenced) for (const [id, e] of Object.entries(manifest)) if (e.path && e.availability === 'repository') await sourceBlob(id);

  // blob manifest: every legacy evidence id keeps its identity (resolvable even when not bundled)
  const sources: BlobManifest['sources'] = {};
  for (const [id, e] of Object.entries(manifest)) {
    const { path: legacyPath, ...rest } = e;
    const path = legacyPath ? byLegacyPath.get(legacyPath) : undefined;
    sources[id] = clean({ ...rest, ...(path ? { path } : {}), ...(legacyPath ? { legacy_path: legacyPath } : {}) }) as BlobManifest['sources'][string];
    if (!path) report.notBundled.push(id);
  }
  const blobManifest = BlobManifestSchema.parse({ schema: 'myhouse.blobs/1', blobs: [...blobEntries.values()].sort((a, b) => a.path.localeCompare(b.path)), sources });

  const files: Record<string, string> = {
    [TENANT]: toCanonicalYaml({ schema: 'myhouse.tenant/1', users: [{ id: 'owner' }] }),
    [BLOB_MANIFEST]: toCanonicalYaml(blobManifest, { header: 'my-house blob manifest (myhouse.blobs/1) – canonical file written by the app.' }),
  };
  for (const s of states) Object.assign(files, serializeState(s));
  return { states, files, binaries, report };
}

/** Evidence ids of an item: its sources, or the spec's source for a survey. */
function evidenceIds(item: Item & { _specSource?: string }): string[] {
  return item.sources?.length ? item.sources : item._specSource ? [item._specSource] : [];
}

function buildConnectors(item: Item, items: Map<string, Item>, report: MigrationReport, by: string): Connector[] {
  const planned: { port: string; source: string; sourcePort: string }[] = [];
  for (const src of item.inputs ?? []) {
    const s = items.get(src);
    if (!s) { report.warnings.push(`${item.id}: input ${src} does not exist – connector skipped`); continue; }
    let port = IN_PORTS[item.type]?.[s.type], sourcePort = port ? OUT_PORTS[s.type]?.[port] : undefined;
    if (!port || !sourcePort) {
      port = port ?? s.type; sourcePort = sourcePort ?? 'out';
      report.warnings.push(`${item.id}: no agreed port for ${s.type} → ${item.type}; used ${s.id}.${sourcePort} → ${port}`);
    }
    planned.push({ port, source: src, sourcePort });
  }
  const perPort = new Map<string, number>();
  for (const p of planned) perPort.set(p.port, (perPort.get(p.port) ?? 0) + 1);
  return planned.map(p => {
    const id = perPort.get(p.port)! > 1 ? `c-${p.port}-${p.source}` : `c-${p.port}`;
    // Legacy stamps hash all inputs of the item together (FNV-1a), not one source output; kept as a marker.
    const accepted = item.refreshed && !item.planned
      ? { outputHash: LEGACY_HASH_PREFIX + item.refreshed.inputs, at: item.refreshed.on, by } : undefined;
    report.connectors.push({ component: item.id, id, source: p.source, sourcePort: p.sourcePort, targetPort: p.port, ...(accepted ? { accepted: accepted.outputHash } : {}) });
    return { id, target: { port: p.port }, source: { component: p.source, port: p.sourcePort }, policy: 'review' as const, ...(accepted ? { accepted } : {}) };
  });
}

function clean<T extends Record<string, unknown>>(o: T): Json {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Json;
}

/** Reverse mapping (component layout → myhouse.document/2), used to prove the migration is lossless. */
export function toDocument(states: ProjectState[], legacyPathOf: (blobPath: string) => string | undefined = () => undefined): Doc {
  const all = states.flatMap(s => Object.values(s.components).map(c => ({ ws: s.workspace, ...c })));
  const geo = all.find(c => c.parts['walls.yaml']);
  const g = (path: string, key: string) => ((geo?.parts[path] as Record<string, Json> | undefined)?.[key] ?? []) as never;
  const levels = g('levels.yaml', 'levels') as { id: string }[];
  const items: Item[] = all.map(({ ws, component: c, parts }) => {
    const type = c.type.id.replace(/^myhouse\./, '') as Item['type'];
    const inputs = [...new Set(c.connectors.map(k => String(k.source.component)))];
    const acc = c.connectors.find(k => k.accepted)?.accepted;
    const settings = { ...c.settings } as Record<string, string | number | boolean>;
    if (parts['walls.yaml'] && settings.level === levels[0]?.id) delete settings.level;
    const room = (parts['room.yaml'] as { room?: string | null } | undefined)?.room;
    if (room) settings.room = room;
    const files = type === 'documents' ? ((parts['files.yaml'] as { files: Record<string, Json>[] }).files ?? []).filter(f => !f.source) : [];
    const sources = type === 'survey' ? [] : (c.evidence ?? []).map(e => e.id);
    return {
      id: c.id, name: c.name, type, workspace: c.workspace, ...(c.description ? { description: c.description } : {}),
      ...(c.folder ? { folder: ws.folders.find(f => f.id === c.folder)?.name ?? c.folder } : {}),
      ...(sources.length ? { sources } : {}),
      ...(files.length ? { files: files.map(f => ({ path: legacyPathOf(String(f.path)) ?? String(f.path), name: String(f.name), size: Number(f.size), ...(f.mime ? { mime: String(f.mime) } : {}), ...(f.added ? { added: String(f.added) } : {}) })) } : {}),
      ...(inputs.length ? { inputs } : {}),
      ...(Object.keys(settings).length ? { settings } : {}),
      ...(c.lifecycle.planned ? { planned: true } : {}),
      ...(acc && acc.outputHash.startsWith(LEGACY_HASH_PREFIX) ? { refreshed: { inputs: acc.outputHash.slice(LEGACY_HASH_PREFIX.length), on: acc.at } } : {}),
    } as Item;
  });
  const specs = all.filter(c => c.parts['readings.yaml']).map(({ component: c, parts }) => {
    const r = parts['readings.yaml'] as { evidence?: string; note?: string; readings: Record<string, Json>[] };
    const source = c.evidence?.[0]?.id;
    return {
      id: c.id, ...(source ? { source } : {}), ...(r.evidence ? { evidence: legacyPathOf(r.evidence) ?? r.evidence } : {}), ...(r.note ? { note: r.note } : {}),
      measurements: r.readings.map(({ value_mm, ...m }) => ({ ...m, value: value_mm })) as never,
    };
  });
  const lp = states[0]?.workspace.settings.legacyProject as { id: string; name: string } | undefined;
  return {
    schema: 'myhouse.document/2',
    project: { id: lp?.id ?? states[0]?.workspace.id, name: lp?.name ?? states[0]?.workspace.name, units: 'mm' },
    levels: levels as never, walls: g('walls.yaml', 'walls'), frozen_walls: g('walls.yaml', 'frozen_walls'),
    openings: g('openings.yaml', 'openings'), rooms: g('rooms.yaml', 'rooms'), issues: g('issues.yaml', 'issues'),
    workspaces: states.map(s => ({ id: s.workspace.id, name: s.workspace.name, ...(s.workspace.description ? { description: s.workspace.description } : {}), ...(s.workspace.folders.length ? { folders: s.workspace.folders.map(f => f.name) } : {}) })),
    items, specs,
  };
}

export { PROJECT_FILES };

/** Minimal engine surface needed to replace legacy stamps with real input hashes. */
export interface RehashEngine {
  evaluate(state: ProjectState, registry: import('../sdk/plugin').TypeRegistry): Promise<{ inputHashes?: Record<string, Record<string, string>> }>;
  inputHash?(state: ProjectState, registry: import('../sdk/plugin').TypeRegistry, target: string, connectorId: string): Promise<string>;
}

/**
 * Preserve today's freshness verdicts (E39-F01-S02): for components the legacy app considered fresh, replace the
 * 'legacy-fnv1a:' marker in connector.accepted with the engine's current input hash; stale ones keep the marker
 * (the engine then reports them stale). Returns the ids that were re-stamped.
 */
export async function rehashAccepted(state: ProjectState, fresh: Set<string>, engine: RehashEngine, registry: import('../sdk/plugin').TypeRegistry): Promise<{ state: ProjectState; restamped: string[] }> {
  const result = await engine.evaluate(state, registry);
  const components = { ...state.components }, restamped: string[] = [];
  for (const [id, c] of Object.entries(state.components)) {
    if (!fresh.has(id) || !c.component.connectors.some(k => k.accepted?.outputHash.startsWith(LEGACY_HASH_PREFIX))) continue;
    const connectors: Connector[] = [];
    for (const k of c.component.connectors) {
      if (!k.accepted?.outputHash.startsWith(LEGACY_HASH_PREFIX)) { connectors.push(k); continue; }
      const h = result.inputHashes?.[id]?.[k.id] ?? (engine.inputHash ? await engine.inputHash(state, registry, id, k.id).catch(() => undefined) : undefined);
      connectors.push(h ? { ...k, accepted: { ...k.accepted, outputHash: h } } : k);
    }
    components[id] = { ...c, component: { ...c.component, connectors } };
    if (connectors.some((k, i) => k !== c.component.connectors[i])) restamped.push(id);
  }
  return { state: { ...state, components }, restamped };
}

/** Legacy freshness verdicts of a document/2 (doc/workspace.ts), for rehashAccepted. */
export async function legacyFreshIds(projectFiles: Partial<ProjectFiles>, manifestYaml?: string): Promise<Set<string>> {
  const { freshness } = await import('../doc/workspace');
  const doc = fromFiles(projectFiles);
  const manifest = ((manifestYaml ? parseYaml(manifestYaml) : null) as { sources?: Record<string, never> } | null)?.sources ?? {};
  return new Set([...freshness(doc, manifest)].filter(([, f]) => f === 'fresh').map(([id]) => id));
}
