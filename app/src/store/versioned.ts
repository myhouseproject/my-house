// Versioned project store over a small key-value backend. Shared by MemoryStore and BrowserStore (IndexedDB).
// Model: content-addressed objects (text or bytes) + commits (full tree path → object id, parent, message, at)
// + refs (branch → commit). A commit stores only the objects that changed; trees are cheap maps.
import type { CommitId, ProjectStore } from './types';
import { fromUtf8, sha256Hex, utf8 } from './bytes';

export const EMPTY_COMMIT = 'empty';

export interface StoredObject { text?: string; bytes?: Uint8Array }
export interface CommitRecord {
  id: CommitId; parent: CommitId | null; branch: string; message: string; at: string;
  tree: Record<string, string>;                  // path → object id ('sha256:<hex>')
  changed: string[];                             // paths written or deleted by this commit
}

export interface KvBackend {
  getObject(id: string): Promise<StoredObject | undefined>;
  getCommit(id: CommitId): Promise<CommitRecord | undefined>;
  getRef(branch: string): Promise<CommitId | undefined>;
  /** Atomic write of new objects, one commit and the moved ref. Fails if the ref no longer equals `expectRef`. */
  writeCommit(objects: Record<string, StoredObject>, commit: CommitRecord, expectRef: CommitId | undefined): Promise<void>;
}

export class StoreConflictError extends Error {
  constructor(branch: string, base: CommitId, head: CommitId) {
    super(`Branch ${branch} moved: base ${base} is not the head ${head} – reload and rebase the draft`);
    this.name = 'StoreConflictError';
  }
}

/** Optional capability beyond the frozen ProjectStore: binary reads (INTERFACE_REQUESTS.md #1). */
export interface BinaryReadable { readBinary(commit: CommitId, path: string): Promise<Uint8Array | undefined> }
export const canReadBinary = (s: unknown): s is BinaryReadable => typeof (s as BinaryReadable)?.readBinary === 'function';

export interface VersionedStoreOptions { label: string; clock?: () => string }

export class VersionedStore implements ProjectStore, BinaryReadable {
  readonly label: string;
  private clock: () => string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private kv: KvBackend, opts: VersionedStoreOptions) {
    this.label = opts.label;
    this.clock = opts.clock ?? (() => new Date().toISOString());
  }

  async head(branch: string): Promise<CommitId> { return (await this.kv.getRef(branch)) ?? EMPTY_COMMIT; }

  private async tree(commit: CommitId): Promise<Record<string, string>> {
    if (commit === EMPTY_COMMIT) return {};
    const c = await this.kv.getCommit(commit);
    if (!c) throw new Error(`Unknown version ${commit}`);
    return c.tree;
  }

  async read(commit: CommitId, paths: string[]): Promise<Record<string, string>> {
    const tree = await this.tree(commit), out: Record<string, string> = {};
    for (const p of paths) {
      const id = tree[p];
      if (!id) continue;
      const o = await this.kv.getObject(id);
      if (o?.text !== undefined) out[p] = o.text;
    }
    return out;
  }

  async readBinary(commit: CommitId, path: string): Promise<Uint8Array | undefined> {
    const id = (await this.tree(commit))[path];
    if (!id) return undefined;
    const o = await this.kv.getObject(id);
    return o?.bytes ?? (o?.text !== undefined ? utf8(o.text) : undefined);
  }

  async list(commit: CommitId, prefix: string): Promise<string[]> {
    return Object.keys(await this.tree(commit)).filter(p => p.startsWith(prefix)).sort();
  }

  commit(branch: string, base: CommitId, files: Record<string, string | Uint8Array | null>, message: string): Promise<CommitId> {
    // serialise commits from this instance so two saves cannot interleave between ref check and write
    const run = this.queue.then(() => this.doCommit(branch, base, files, message));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async doCommit(branch: string, base: CommitId, files: Record<string, string | Uint8Array | null>, message: string): Promise<CommitId> {
    const ref = await this.kv.getRef(branch);
    if (ref !== undefined && ref !== base) throw new StoreConflictError(branch, base, ref);
    const tree = { ...(await this.tree(base)) }, objects: Record<string, StoredObject> = {}, changed: string[] = [];
    for (const path of Object.keys(files).sort()) {
      checkPath(path);
      const v = files[path];
      if (v === null) { if (path in tree) { delete tree[path]; changed.push(path); } continue; }
      const id = 'sha256:' + await sha256Hex(v);
      if (tree[path] === id) continue;
      tree[path] = id; changed.push(path);
      if (!objects[id] && !(await this.kv.getObject(id))) objects[id] = typeof v === 'string' ? { text: v } : { bytes: v };
    }
    if (!changed.length && ref !== undefined) return base;
    const at = this.clock(), parent = base === EMPTY_COMMIT ? null : base;
    const id = 'v' + (await sha256Hex(JSON.stringify({ parent, tree, message, at, branch }))).slice(0, 20);
    await this.kv.writeCommit(objects, { id, parent, branch, message, at, tree, changed }, ref);
    return id;
  }

  async log(branch: string, limit = 50): Promise<{ id: CommitId; message: string; at: string }[]> {
    const out: { id: CommitId; message: string; at: string }[] = [];
    let id: CommitId | null | undefined = await this.kv.getRef(branch);
    while (id && out.length < limit) {
      const c = await this.kv.getCommit(id);
      if (!c) break;
      out.push({ id: c.id, message: c.message, at: c.at });
      id = c.parent;
    }
    return out;
  }

  /** Paths changed by one commit (history view). */
  async changes(commit: CommitId): Promise<string[]> { return (await this.kv.getCommit(commit))?.changed ?? []; }
}

export function checkPath(path: string) {
  if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(s => s === '..' || s === '' || s === '.'))
    throw new Error(`Invalid store path '${path}'`);
}

// ---------- in-memory backend ----------

export class MemoryKv implements KvBackend {
  objects = new Map<string, StoredObject>();
  commits = new Map<CommitId, CommitRecord>();
  refs = new Map<string, CommitId>();
  async getObject(id: string) { return this.objects.get(id); }
  async getCommit(id: CommitId) { return this.commits.get(id); }
  async getRef(branch: string) { return this.refs.get(branch); }
  async writeCommit(objects: Record<string, StoredObject>, commit: CommitRecord, expectRef: CommitId | undefined) {
    if (this.refs.get(commit.branch) !== expectRef) throw new StoreConflictError(commit.branch, String(expectRef), String(this.refs.get(commit.branch)));
    for (const [k, v] of Object.entries(objects)) this.objects.set(k, v);
    this.commits.set(commit.id, structuredClone(commit));
    this.refs.set(commit.branch, commit.id);
  }
}

/** In-memory ProjectStore for tests and scripts. */
export class MemoryStore extends VersionedStore {
  constructor(opts: Partial<VersionedStoreOptions> = {}) { super(new MemoryKv(), { label: opts.label ?? 'memory', clock: opts.clock }); }
}

export const textOf = (o: StoredObject | undefined) => (o?.text ?? (o?.bytes ? fromUtf8(o.bytes) : undefined));
