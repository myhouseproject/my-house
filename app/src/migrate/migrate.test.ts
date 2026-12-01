import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { fromFiles } from '../doc/yaml';
import type { Doc } from '../doc/schema';
import { migrateLegacy, toDocument, LEGACY_HASH_PREFIX } from './legacy';
import { SYNTHETIC_FILES, syntheticManifest, syntheticProjectFiles } from './fixture';
import { deserializeState, serializeState, BLOB_MANIFEST } from '../store/layout';
import { BlobManifestSchema } from '../store/schema';
import { parseYaml } from '../store/yaml';
import { MemoryStore } from '../store/versioned';
import { exportBundle, importBundle } from '../store/bundle';
import { listWorkspaceIds, loadWorkspace } from '../store/layout';

const sha = (p: string) => createHash('sha256').update(SYNTHETIC_FILES[p]).digest('hex');
const run = () => migrateLegacy({ projectFiles: syntheticProjectFiles(), manifestYaml: syntheticManifest(sha), readFile: p => SYNTHETIC_FILES[p], at: '2026-03-01T00:00:00.000Z' });
const norm = (d: Doc) => ({ ...d, items: [...d.items].sort((a, b) => a.id.localeCompare(b.id)), specs: [...d.specs].sort((a, b) => a.id.localeCompare(b.id)) });

describe('migration document/2 → component layout', () => {
  it('creates one component per item with the agreed types, parts and ports', async () => {
    const { states, files, report } = await run();
    expect(states).toHaveLength(1);
    const c = states[0].components;
    expect(Object.keys(c).sort()).toEqual(['garden', 'model-house', 'plan-ground', 'room-r1', 'semantic', 'site', 'spec-base', 'spec-room', 'src-plans', 'src-sketch']);
    expect(c['plan-ground'].component.type).toEqual({ id: 'myhouse.floorplan', version: '1.0.0' });
    expect(c['plan-ground'].component.parts.map(p => p.path)).toEqual(['levels.yaml', 'walls.yaml', 'openings.yaml', 'rooms.yaml', 'issues.yaml']);
    expect(c['plan-ground'].component.settings).toEqual({ level: 'L0' });
    expect(c['spec-room'].component.parts).toEqual([{ path: 'readings.yaml', schema: 'readings/2' }]);
    expect(c['spec-room'].component.evidence).toEqual([{ kind: 'source', id: 'sketch-1' }]);
    expect((c['spec-room'].parts['readings.yaml'] as { readings: { value_mm: number }[] }).readings[0].value_mm).toBe(5800);
    expect(c['room-r1'].parts['room.yaml']).toEqual({ room: 'R1' });
    expect(c['room-r1'].component.settings).toEqual({});
    expect(c['model-house'].component.parts.map(p => p.path)).toEqual(['model.yaml']);
    expect(c['src-plans'].component.folder).toBe('evidence');
    expect(c.site.component.lifecycle.planned).toBe(true);
    const ports = (id: string) => c[id].component.connectors.map(k => `${k.source.component}.${k.source.port}→${k.target.port}:${k.id}`);
    expect(ports('spec-base')).toEqual(['src-plans.files→evidence:c-evidence']);
    expect(ports('plan-ground')).toEqual(['spec-base.measurements→measurements:c-measurements-spec-base', 'spec-room.measurements→measurements:c-measurements-spec-room']);
    expect(ports('model-house')).toEqual(['plan-ground.level→levels:c-levels']);
    expect(ports('semantic')).toEqual(['model-house.semantic→semantic:c-semantic']);
    expect(ports('room-r1')).toEqual(['model-house.rooms→rooms:c-rooms', 'spec-room.measurements→measurements:c-measurements']);
    expect(c['model-house'].component.connectors[0]).toMatchObject({ policy: 'review', accepted: { outputHash: LEGACY_HASH_PREFIX + 'aaaa0004', at: '2026-02-02', by: 'owner' } });
    expect(c.site.component.connectors[0].accepted).toBeUndefined();
    expect(report.connectors).toHaveLength(10);
    expect(files['workspaces/sample/components/plan-ground/walls.yaml']).toContain('W1.1');
  });

  it('turns sources into blobs, keeps every manifest id and reports gaps', async () => {
    const { files, binaries, report, states } = await run();
    const m = BlobManifestSchema.parse(parseYaml(files[BLOB_MANIFEST]));
    expect(Object.keys(m.sources).sort()).toEqual(['note-1', 'plan-a', 'plan-gone', 'sketch-1', 'statement-1']);
    const planPath = `blobs/${sha('sources/documents/plan-a.pdf')}`;
    expect(m.sources['plan-a']).toMatchObject({ path: planPath, legacy_path: 'sources/documents/plan-a.pdf' });
    expect(binaries[planPath].mime).toBe('application/pdf');
    expect(report.missingSources.map(s => s.source)).toEqual(['plan-gone']);
    expect(report.notBundled.sort()).toEqual(['plan-gone', 'statement-1']);
    expect(report.warnings.some(w => w.startsWith('note-1: sha256 differs'))).toBe(true);
    const docs = (states[0].components['src-plans'].parts['files.yaml'] as { files: { source?: string; path: string; mime: string; sha256: string }[] }).files;
    expect(docs.map(f => [f.source, f.mime])).toEqual([['plan-a', 'application/pdf'], ['note-1', 'text/markdown'], [undefined, 'image/png']]);
    expect(docs.every(f => /^[0-9a-f]{64}$/.test(f.sha256) && f.path === `blobs/${f.sha256}`)).toBe(true);
    expect(states[0].components['src-plans'].component.evidence?.map(e => e.id)).toEqual(['plan-a', 'plan-gone', 'note-1']);
    expect((states[0].components['spec-room'].parts['readings.yaml'] as { evidence: string }).evidence).toBe(`blobs/${sha('sources/photos/sketch.jpg')}`);
  });

  it('is lossless: the component layout maps back to the same document/2', async () => {
    const { states, files } = await run();
    const m = BlobManifestSchema.parse(parseYaml(files[BLOB_MANIFEST]));
    const legacy = new Map<string, string>();
    for (const s of Object.values(m.sources)) if (s.path && s.legacy_path) legacy.set(s.path, s.legacy_path);
    legacy.set(`blobs/${sha('sources/photos/sketch.jpg')}`, 'sources/photos/sketch.jpg');
    legacy.set(`blobs/${createHash('sha256').update(SYNTHETIC_FILES['sources/uploads/sample/src-plans/extra.png']).digest('hex')}`, 'sources/uploads/sample/src-plans/extra.png');
    const back = toDocument(states, p => legacy.get(p));
    expect(norm(back)).toEqual(norm(fromFiles(syntheticProjectFiles())));
  });

  it('is byte-stable: load → serialize gives identical files; deterministic across runs', async () => {
    const a = await run(), b = await run();
    expect(a.files).toEqual(b.files);
    const wsFiles = Object.fromEntries(Object.entries(a.files).filter(([p]) => p.startsWith('workspaces/')));
    expect(serializeState(deserializeState('sample', wsFiles))).toEqual(wsFiles);
  });

  it('survives a store commit + bundle export/import byte-for-byte', async () => {
    const { files, binaries } = await run();
    const s = new MemoryStore();
    const c = await s.commit('main', await s.head('main'), { ...files, ...Object.fromEntries(Object.entries(binaries).map(([p, b]) => [p, b.bytes])) }, 'migrate');
    const bundle = await exportBundle(s, c, '2026-03-01T00:00:00Z');
    expect(Object.keys(bundle.blobs)).toHaveLength(Object.keys(binaries).length);
    const t = new MemoryStore();
    const { commit } = await importBundle(t, 'main', bundle);
    expect(await listWorkspaceIds(t, commit)).toEqual(['sample']);
    expect(serializeState(await loadWorkspace(t, commit, 'sample'))).toEqual(Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith('workspaces/'))));
    expect(await t.readBinary(commit, Object.keys(binaries)[0])).toEqual(Object.values(binaries)[0].bytes);
  });
});

describe('legacy stamps → engine input hashes', () => {
  it('re-stamps components the legacy app saw as fresh, keeps the marker on stale ones', async () => {
    const { FakeEngineEx, fakeRegistry } = await import('../runtime/fakes');
    const { rehashAccepted } = await import('./legacy');
    const { states } = await run();
    const r = await rehashAccepted(states[0], new Set(['plan-ground']), new FakeEngineEx(), fakeRegistry());
    expect(r.restamped).toEqual(['plan-ground']);
    expect(r.state.components['plan-ground'].component.connectors.every(k => k.accepted!.outputHash.startsWith('in:'))).toBe(true);
    expect(r.state.components['model-house'].component.connectors[0].accepted!.outputHash).toBe(LEGACY_HASH_PREFIX + 'aaaa0004');
  });
});
