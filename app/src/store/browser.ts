// BrowserStore: local-first ProjectStore + BlobStore over IndexedDB, with branch 'main' and version history.
// House data stays on the device (owner decision 2026-12-01); export/import as a bundle moves it between devices.
import type { BlobRef, BlobStore, CommitId } from './types';
import { DEFAULT_DB, closeDb, done, idbDelete, idbGet, idbKeys, idbPut, idbRequest, openDb, withDb } from './idb';
import { StoreConflictError, VersionedStore, type CommitRecord, type KvBackend, type StoredObject } from './versioned';
import { sha256Hex } from './bytes';

export class IdbKv implements KvBackend {
  constructor(private db: () => Promise<IDBDatabase>) {}
  private run<T>(fn: (db: IDBDatabase) => Promise<T>) { return withDb(this.db, fn); }
  async getObject(id: string) { return this.run(db => idbGet<StoredObject>(db, 'objects', id)); }
  async getCommit(id: CommitId) { return this.run(db => idbGet<CommitRecord>(db, 'commits', id)); }
  async getRef(branch: string) { return this.run(db => idbGet<CommitId>(db, 'refs', branch)); }
  async writeCommit(objects: Record<string, StoredObject>, commit: CommitRecord, expectRef: CommitId | undefined) {
    return this.run(db => this.write(db, objects, commit, expectRef));
  }
  private async write(db: IDBDatabase, objects: Record<string, StoredObject>, commit: CommitRecord, expectRef: CommitId | undefined) {
    const tx = db.transaction(['objects', 'commits', 'refs'], 'readwrite');
    const refs = tx.objectStore('refs');
    const current = await idbRequest(refs.get(commit.branch)) as CommitId | undefined;
    if (current !== expectRef) { tx.abort(); throw new StoreConflictError(commit.branch, String(expectRef), String(current)); }
    for (const [k, v] of Object.entries(objects)) tx.objectStore('objects').put(v, k);
    tx.objectStore('commits').put(commit, commit.id);
    refs.put(commit.id, commit.branch);
    await done(tx);
  }
}

export interface BrowserStoreOptions { dbName?: string; factory?: IDBFactory; clock?: () => string }

export class BrowserStore extends VersionedStore {
  readonly dbName: string;
  constructor(opts: BrowserStoreOptions = {}) {
    const name = opts.dbName ?? DEFAULT_DB;
    super(new IdbKv(() => openDb(name, opts.factory)), { label: 'This device (browser storage)', clock: opts.clock });
    this.dbName = name;
  }
}

/** Reads a committed binary (used when a blob is not staged locally). */
export type BlobFallback = (path: string) => Promise<Uint8Array | undefined>;

interface StagedBlob { bytes: Blob; ref: BlobRef }

/**
 * BlobStore for the browser: staged (unsaved) files persisted in IndexedDB 'blobs' keyed by store path;
 * committed files are read through `fallback` (the ProjectStore at head). url() is synchronous: it returns an
 * object URL when the bytes are in memory and otherwise starts loading them and notifies subscribers.
 */
export class BrowserBlobStore implements BlobStore {
  private mem = new Map<string, Blob>();
  private staged = new Map<string, BlobRef>();
  private urls = new Map<string, string>();
  private loading = new Set<string>();
  private listeners = new Set<() => void>();
  fallback?: BlobFallback;
  constructor(private opts: { dbName?: string; factory?: IDBFactory } = {}) {}

  private db() { return openDb(this.opts.dbName ?? DEFAULT_DB, this.opts.factory); }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach(l => l()); }

  /** Load staged blobs from IndexedDB (call once at startup). */
  async load(): Promise<void> {
    await withDb(() => this.db(), async db => {
      for (const k of await idbKeys(db, 'blobs')) {
        const s = await idbGet<StagedBlob>(db, 'blobs', k);
        if (s) { this.mem.set(k, s.bytes); this.staged.set(k, s.ref); }
      }
    });
    this.emit();
  }

  async put(bytes: Blob, path: string): Promise<BlobRef> {
    const buf = new Uint8Array(await bytes.arrayBuffer());
    const ref: BlobRef = { sha256: await sha256Hex(buf), size: buf.length, mime: bytes.type || undefined, path };
    this.mem.set(path, bytes); this.staged.set(path, ref);
    await withDb(() => this.db(), db => idbPut(db, 'blobs', path, { bytes, ref } satisfies StagedBlob));
    this.emit();
    return ref;
  }

  async get(path: string): Promise<Blob | undefined> {
    const m = this.mem.get(path);
    if (m) return m;
    const bytes = await this.fallback?.(path);
    if (!bytes) return undefined;
    const b = new Blob([bytes as unknown as ArrayBuffer]);
    this.mem.set(path, b);
    return b;
  }

  url(path: string): string {
    const b = this.mem.get(path);
    if (b) {
      let u = this.urls.get(path);
      if (!u) { u = URL.createObjectURL(b); this.urls.set(path, u); }
      return u;
    }
    if (this.fallback && !this.loading.has(path)) {
      this.loading.add(path);
      void this.get(path).then(x => { if (x) this.emit(); }).finally(() => this.loading.delete(path));
    }
    return '';
  }

  pending(): string[] { return [...this.staged.keys()].sort(); }
  ref(path: string): BlobRef | undefined { return this.staged.get(path); }

  async clear(paths: string[]): Promise<void> {
    for (const p of paths) { this.staged.delete(p); await withDb(() => this.db(), db => idbDelete(db, 'blobs', p)); }
    this.emit();
  }
}

/** In-memory BlobStore for tests and Node scripts. */
export class MemoryBlobStore implements BlobStore {
  private mem = new Map<string, Blob>();
  private staged = new Set<string>();
  fallback?: BlobFallback;
  async put(bytes: Blob, path: string): Promise<BlobRef> {
    const buf = new Uint8Array(await bytes.arrayBuffer());
    this.mem.set(path, bytes); this.staged.add(path);
    return { sha256: await sha256Hex(buf), size: buf.length, mime: bytes.type || undefined, path };
  }
  async get(path: string) {
    const m = this.mem.get(path);
    if (m) return m;
    const bytes = await this.fallback?.(path);
    return bytes ? new Blob([bytes as unknown as ArrayBuffer]) : undefined;
  }
  url(path: string) { return `memory:${path}`; }
  pending() { return [...this.staged].sort(); }
  async clear(paths: string[]) { for (const p of paths) this.staged.delete(p); }
}

/** Remove the whole local database (danger zone in settings; tests). */
export async function deleteBrowserDatabase(name = DEFAULT_DB, factory: IDBFactory = indexedDB) {
  await closeDb(name);
  await new Promise<void>((res, rej) => { const r = factory.deleteDatabase(name); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
}
