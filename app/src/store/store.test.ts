import { afterEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectState } from '../core/model';
import type { ProjectStore } from './types';
import { canonicalize, parseYaml, toCanonicalYaml } from './yaml';
import { deserializeState, diffFiles, listWorkspaceIds, loadWorkspace, serializeState } from './layout';
import { MemoryStore, StoreConflictError, EMPTY_COMMIT, canReadBinary } from './versioned';
import { BrowserStore, BrowserBlobStore, deleteBrowserDatabase } from './browser';
import { LocalFsStore, FS_WORKING } from './localfs';
import { bundleFileName, exportBundle, importBundle, parseBundle, stringifyBundle } from './bundle';

const stamp = { at: '2026-01-02T10:00:00.000Z', by: 'owner' };
export function tinyState(): ProjectState {
  return {
    workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo house', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [{ user: 'owner', role: 'owner' }] },
    components: {
      'spec-a': {
        component: { schema: 'myhouse.component/1', id: 'spec-a', workspace: 'demo', type: { id: 'myhouse.survey', version: '1.0.0' }, name: 'Survey A', parts: [{ path: 'readings.yaml', schema: 'readings/1' }], settings: {}, connectors: [], lifecycle: { created: stamp, modified: stamp } },
        parts: { 'readings.yaml': { readings: [{ key: 'w_mm', label: 'Width: door', value: 1000.04, status: 'measured', expression: '100cm' }] } },
      },
      'plan': {
        component: { schema: 'myhouse.component/1', id: 'plan', workspace: 'demo', type: { id: 'myhouse.floorplan', version: '1.0.0' }, name: 'Plan', parts: [], settings: { scale: 0.02, level: 'L0' }, connectors: [{ id: 'c-measurements', target: { port: 'measurements' }, source: { component: 'spec-a', port: 'measurements' }, policy: 'review' }], lifecycle: { created: stamp, modified: stamp } },
        parts: {},
      },
    },
  };
}

describe('canonical YAML', () => {
  it('is byte-stable and quantises mm numbers', () => {
    const v = { b: 1.23456789, a_mm: 12.345, list: [1, 'x', true], nested: [{ id: 'P1', on: '2026-11-30', value: 3 }], empty: [], o: {}, 'weird key': 'yes' };
    const text = toCanonicalYaml(v);
    expect(toCanonicalYaml(parseYaml(text))).toBe(text);
    expect(text).toContain('a_mm: 12.3');
    expect(text).toContain('b: 1.234568');
    expect(text).toContain('on: "2026-11-30"');
    expect(text).toContain('"weird key": "yes"');
    expect(toCanonicalYaml({ v: 2.345 }, { quantize: 'all' })).toBe('v: 2.3\n');
    expect(canonicalize({ x: undefined, y: -0 })).toEqual({ y: 0 });
  });
  it('quotes strings that would change type', () => {
    for (const s of ['true', 'no', '1.5', '2026-01-01', 'a: b', '#x', ' pad', '0x1f', 'null', '', '-a', 'multi\nline'])
      expect(parseYaml(toCanonicalYaml({ s })), s).toEqual({ s });
  });
});

describe('layout', () => {
  it('serialize → deserialize → serialize is byte-identical', () => {
    const files = serializeState(tinyState());
    const back = deserializeState('demo', files);
    expect(serializeState(back)).toEqual(files);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['workspaces/demo/workspace.yaml', 'workspaces/demo/components/plan/component.yaml', 'workspaces/demo/components/spec-a/readings.yaml']));
  });
  it('soft-deleted components live in .recycle', () => {
    const s = tinyState();
    s.components.plan.component.lifecycle.deleted = stamp;
    const files = serializeState(s);
    expect(files['workspaces/demo/.recycle/plan/component.yaml']).toBeTruthy();
    expect(deserializeState('demo', files).components.plan.component.lifecycle.deleted).toEqual(stamp);
    expect(diffFiles(serializeState(tinyState()), files)).toMatchObject({ 'workspaces/demo/components/plan/component.yaml': null });
  });
  it('rejects invalid envelopes', () => {
    const files = serializeState(tinyState());
    files['workspaces/demo/components/plan/component.yaml'] = files['workspaces/demo/components/plan/component.yaml'].replace('policy: review', 'policy: sometimes');
    expect(() => deserializeState('demo', files)).toThrow(/policy/);
  });
});

// ---------- one contract suite for every ProjectStore ----------
const tmp: string[] = [];
afterEach(() => { while (tmp.length) rmSync(tmp.pop()!, { recursive: true, force: true }); });
let dbN = 0;
const stores: [string, () => ProjectStore][] = [
  ['MemoryStore', () => new MemoryStore()],
  ['BrowserStore', () => new BrowserStore({ dbName: `test-${++dbN}` })],
  ['LocalFsStore', () => { const d = mkdtempSync(join(tmpdir(), 'mh-')); tmp.push(d); return new LocalFsStore(d); }],
];

describe.each(stores)('%s contract', (_name, make) => {
  it('commits, reads, lists, deletes and logs', async () => {
    const s = make();
    const h0 = await s.head('main');
    expect([EMPTY_COMMIT, FS_WORKING]).toContain(h0);
    const c1 = await s.commit('main', h0, { 'a/x.yaml': 'x: 1\n', 'a/y.yaml': 'y: 2\n', ['blobs/' + 'ab'.repeat(32)]: new Uint8Array([0, 255, 7]) }, 'first');
    expect(await s.head('main')).toBe(c1);
    expect(await s.read(c1, ['a/x.yaml', 'missing.yaml'])).toEqual({ 'a/x.yaml': 'x: 1\n' });
    expect(await s.list(c1, 'a/')).toEqual(['a/x.yaml', 'a/y.yaml']);
    if (canReadBinary(s)) expect([...(await s.readBinary(c1, 'blobs/' + 'ab'.repeat(32)))!]).toEqual([0, 255, 7]);
    const c2 = await s.commit('main', c1, { 'a/x.yaml': null, 'a/z.yaml': 'z: 3\n' }, 'second');
    expect(await s.list(c2, 'a/')).toEqual(['a/y.yaml', 'a/z.yaml']);
    expect((await s.log('main')).map(l => l.message)).toEqual(['second', 'first']);
    await expect(s.commit('main', c1, { 'b.yaml': 'b: 1\n' }, 'stale')).rejects.toBeInstanceOf(StoreConflictError);
    expect(await s.commit('main', c2, { 'a/y.yaml': 'y: 2\n' }, 'noop')).toBe(c2);
    await expect(s.commit('main', c2, { '../evil': 'x' }, 'bad')).rejects.toThrow();
  });
  it('round-trips a workspace and a bundle', async () => {
    const s = make();
    const files = serializeState(tinyState());
    const c = await s.commit('main', await s.head('main'), files, 'seed');
    expect(await listWorkspaceIds(s, c)).toEqual(['demo']);
    expect(serializeState(await loadWorkspace(s, c, 'demo'))).toEqual(files);
    const b = parseBundle(stringifyBundle(await exportBundle(s, c, '2026-01-01T00:00:00Z')));
    const t = new MemoryStore();
    const r = await importBundle(t, 'main', b);
    expect(r.workspaces).toEqual(['demo']);
    expect(serializeState(await loadWorkspace(t, r.commit, 'demo'))).toEqual(files);
  });
});

describe('versioned history', () => {
  it('reads old versions after later commits (MemoryStore / BrowserStore)', async () => {
    for (const s of [new MemoryStore(), new BrowserStore({ dbName: 'hist' })]) {
      const c1 = await s.commit('main', EMPTY_COMMIT, { 'f.yaml': 'v: 1\n' }, 'one');
      const c2 = await s.commit('main', c1, { 'f.yaml': 'v: 2\n' }, 'two');
      expect(await s.read(c1, ['f.yaml'])).toEqual({ 'f.yaml': 'v: 1\n' });
      expect(await s.read(c2, ['f.yaml'])).toEqual({ 'f.yaml': 'v: 2\n' });
      expect(await s.changes(c2)).toEqual(['f.yaml']);
      const draft = await s.commit('draft/x', c1, { 'g.yaml': 'g: 1\n' }, 'branch');
      expect(await s.list(draft, '')).toEqual(['f.yaml', 'g.yaml']);
      expect(await s.head('main')).toBe(c2);
    }
    await deleteBrowserDatabase('hist');
  });
  it('browser data survives a new store instance', async () => {
    const a = new BrowserStore({ dbName: 'persist' });
    const c = await a.commit('main', EMPTY_COMMIT, { 'f.yaml': 'v: 1\n' }, 'one');
    const b = new BrowserStore({ dbName: 'persist' });
    expect(await b.head('main')).toBe(c);
  });
});

describe('BrowserBlobStore', () => {
  it('stages blobs in IndexedDB until cleared, falls back to committed bytes', async () => {
    const blobs = new BrowserBlobStore({ dbName: 'blobs-test' });
    const ref = await blobs.put(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), 'blobs/x');
    expect(ref).toMatchObject({ size: 3, mime: 'image/png', path: 'blobs/x' });
    expect(ref.sha256).toMatch(/^[0-9a-f]{64}$/);
    const again = new BrowserBlobStore({ dbName: 'blobs-test' });
    await again.load();
    expect(again.pending()).toEqual(['blobs/x']);
    await again.clear(['blobs/x']);
    expect(again.pending()).toEqual([]);
    again.fallback = async p => (p === 'blobs/y' ? new Uint8Array([9]) : undefined);
    expect((await again.get('blobs/y'))?.size).toBe(1);
  });
});

describe('bundle', () => {
  it('names files and rejects foreign JSON and unsafe paths', () => {
    expect(bundleFileName('Dom – Łąka 7')).toBe('dom-laka-7.myhouse.json');
    expect(() => parseBundle('{"a":1}')).toThrow(/bundle/);
    expect(() => parseBundle(JSON.stringify({ format: 'myhouse.bundle/1', exportedAt: 'x', files: { '../x': 'a' }, blobs: {} }))).toThrow();
    expect(() => parseBundle(JSON.stringify({ format: 'myhouse.bundle/1', exportedAt: 'x', files: {}, blobs: { 'workspaces/a.yaml': { base64: '' } } }))).toThrow(/blobs/);
  });
});
