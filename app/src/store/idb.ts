// IndexedDB plumbing for the local-first browser store (one database per project space on this device).
// Object stores: objects (content-addressed text/bytes), commits, refs (branch → commit),
// blobs (staged, unsaved binaries by store path), drafts (per workspace/branch).
export const IDB_STORES = ['objects', 'commits', 'refs', 'blobs', 'drafts'] as const;
export type IdbStoreName = (typeof IDB_STORES)[number];

export const DEFAULT_DB = 'myhouse-store';

const cache = new Map<string, Promise<IDBDatabase>>();

export function openDb(name = DEFAULT_DB, factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const key = name;
  let p = cache.get(key);
  if (!p) {
    p = new Promise<IDBDatabase>((res, rej) => {
      const r = factory.open(name, 1);
      r.onupgradeneeded = () => { for (const s of IDB_STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => res(r.result);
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
