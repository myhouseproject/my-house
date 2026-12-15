// IndexedDB plumbing for the local-first browser store (one database per project space on this device).
// Object stores: objects (content-addressed text/bytes), commits, refs (branch → commit),
// blobs (staged, unsaved binaries by store path), drafts (per workspace/branch).
export const IDB_STORES = ['objects', 'commits', 'refs', 'blobs', 'drafts'] as const;
export type IdbStoreName = (typeof IDB_STORES)[number];

export const DEFAULT_DB = 'myhouse-store';

const cache = new Map<string, Promise<IDBDatabase>>();
const keyOf = new WeakMap<IDBDatabase, string>();

/** Forget a cached connection the browser closed (#911): the next openDb opens a new one. */
function forget(db: IDBDatabase) {
  const k = keyOf.get(db);
  if (k === undefined) return;
  const p = cache.get(k);
  if (p) void p.then(d => { if (d === db && cache.get(k) === p) cache.delete(k); }, () => undefined);
}

export function openDb(name = DEFAULT_DB, factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const key = name;
  let p = cache.get(key);
  if (!p) {
    p = new Promise<IDBDatabase>((res, rej) => {
      const r = factory.open(name, 1);
      r.onupgradeneeded = () => { for (const s of IDB_STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => {
        const db = r.result;
        keyOf.set(db, key);
        // the browser may close a connection (storage pressure, another tab deleting or upgrading the database):
        // forget it, so the next call opens a new one instead of failing with "the database connection is closing"
        db.onclose = () => forget(db);
        db.onversionchange = () => { db.close(); forget(db); };
        res(db);
      };
      r.onerror = () => rej(r.error);
    });
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

/** Close and forget a cached connection (tests, deleteDatabase). */
export async function closeDb(name = DEFAULT_DB) {
  const p = cache.get(name);
  cache.delete(name);
  if (p) (await p.catch(() => undefined))?.close();
}

/** "The database connection is closing" (InvalidStateError on db.transaction) – the connection is gone. */
export const isClosedConnection = (e: unknown) => {
  const x = e as { name?: string; message?: string } | null;
  return !!x && (x.name === 'InvalidStateError' || /connection is closing|database connection/i.test(x.message ?? ''));
};

/** Browser storage could not be reached even after reopening it: a plain-language reason, the raw one in `cause`. */
export class StorageUnavailableError extends Error {
  constructor(readonly cause: unknown) {
    super('The browser storage on this device was not available, so nothing was written. Your changes are still here: try Save again, or reload the page if it keeps failing.');
    this.name = 'StorageUnavailableError';
  }
}

/** Run `fn` on a connection; when the browser has closed it, reopen and retry ONCE (#911). A transaction that failed
 *  on a closed connection wrote nothing, so the retry cannot apply anything twice. */
export async function withDb<T>(open: () => Promise<IDBDatabase>, fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await open();
  try { return await fn(db); }
  catch (e) {
    if (!isClosedConnection(e)) throw e;
    forget(db);
    try { return await fn(await open()); }
    catch (e2) { throw isClosedConnection(e2) ? new StorageUnavailableError(e2) : e2; }
  }
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function idbGet<T>(db: IDBDatabase, store: IdbStoreName, key: string): Promise<T | undefined> {
  return (await req(db.transaction(store, 'readonly').objectStore(store).get(key))) as T | undefined;
}
export async function idbPut(db: IDBDatabase, store: IdbStoreName, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  await done(tx);
}
export async function idbDelete(db: IDBDatabase, store: IdbStoreName, key: string): Promise<void> {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}
export async function idbKeys(db: IDBDatabase, store: IdbStoreName): Promise<string[]> {
  return (await req(db.transaction(store, 'readonly').objectStore(store).getAllKeys())) as string[];
}
export function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error ?? new Error('IndexedDB transaction aborted')); });
}
export { req as idbRequest };
