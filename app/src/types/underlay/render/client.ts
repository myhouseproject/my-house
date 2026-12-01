// Main-thread tile source (E14-F01-S01): memory LRU of decoded tiles → IndexedDB (per page and zoom level) → render
// worker. One shared worker per app; requests are de-duplicated; tiles survive reloads (offline on site).
import { Lru, tileId } from './tiles';
import type { Kind, Req, Res } from './protocol';

export interface SourceRef { key: string; url: string; kind: Kind; page: number }
type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Pending = { resolve(r: Res & { ok: true }): void; reject(e: Error): void };

const DB = 'myhouse-underlay-tiles', STORE = 'tiles', MAX_DB_TILES = 3000;

function idb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(res => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(STORE); s.createIndex('at', 'at'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  });
}

export class TileClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private inflight = new Map<string, Promise<ImageBitmap>>();
  readonly memory = new Lru<string, ImageBitmap>(384, b => b.close());
  private db = idb();
  private puts = 0;

  constructor(private createWorker: () => Worker = () => new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module', name: 'underlay-render' })) {}

  private call(req: DistOmit<Req, 'id'>, transfer: Transferable[] = []): Promise<Res & { ok: true }> {
    if (!this.worker) {
      this.worker = this.createWorker();
      this.worker.onmessage = (e: MessageEvent<Res>) => { const p = this.pending.get(e.data.id); if (!p) return; this.pending.delete(e.data.id); if (e.data.ok) p.resolve(e.data); else p.reject(new Error(e.data.error)); };
      this.worker.onerror = e => { for (const p of this.pending.values()) p.reject(new Error(e.message || 'worker error')); this.pending.clear(); };
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.worker!.postMessage({ ...req, id }, transfer); });
  }

  open(s: SourceRef) { return this.call({ type: 'open', ...s }).then(r => ({ size: r.size!, pages: r.pages ?? 1 })); }
  vectors(s: SourceRef) { return this.call({ type: 'vectors', ...s }).then(r => ({ endpoints: r.endpoints ?? new Float32Array(0), segments: r.segments ?? new Float32Array(0), truncated: !!r.truncated })); }

  /** Cached synchronously? (for drawing fallbacks without waiting). */
  peek(s: SourceRef, z: number, tx: number, ty: number) { return this.memory.get(tileId(s.key, s.page, z, tx, ty)); }

  tile(s: SourceRef, z: number, tx: number, ty: number): Promise<ImageBitmap> {
    const id = tileId(s.key, s.page, z, tx, ty);
    const hit = this.memory.get(id);
    if (hit) return Promise.resolve(hit);
    let p = this.inflight.get(id);
    if (p) return p;
    p = (async () => {
      let blob = await this.dbGet(id);
      if (!blob) { blob = (await this.call({ type: 'tile', ...s, z, tx, ty })).blob!; void this.dbPut(id, blob); }
      const bmp = await createImageBitmap(blob);
      this.memory.set(id, bmp);
      return bmp;
    })().finally(() => this.inflight.delete(id));
    this.inflight.set(id, p);
    return p;
  }

  private async dbGet(id: string): Promise<Blob | null> {
    const db = await this.db; if (!db) return null;
    return new Promise(res => { const r = db.transaction(STORE).objectStore(STORE).get(id); r.onsuccess = () => res((r.result as { blob?: Blob } | undefined)?.blob ?? null); r.onerror = () => res(null); });
  }
  private async dbPut(id: string, blob: Blob) {
    const db = await this.db; if (!db) return;
    const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
    st.put({ blob, at: Date.now() }, id);
    if (++this.puts % 100 === 0) {           // keep the cache bounded: drop the oldest beyond MAX_DB_TILES
      const c = st.count();
      c.onsuccess = () => {
        let extra = c.result - MAX_DB_TILES; if (extra <= 0) return;
        st.index('at').openCursor().onsuccess = ev => { const cur = (ev.target as IDBRequest<IDBCursorWithValue | null>).result; if (cur && extra-- > 0) { cur.delete(); cur.continue(); } };
      };
    }
  }

  dispose() { this.worker?.terminate(); this.worker = null; this.memory.clear(); }
}

let shared: TileClient | null = null;
/** One render worker per app tab. */
export const tileClient = () => (shared ??= new TileClient());
