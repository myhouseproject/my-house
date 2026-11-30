// Pliki przesłane w przeglądarce, zanim trafią do repozytorium (IndexedDB – przetrwają przeładowanie).
// Klucz = docelowa ścieżka w repo (sources/uploads/<projekt>/<element>/<plik>).
const DB = 'myhouse', STORE = 'blobs';
const mem = new Map<string, Blob>();
const urls = new Map<string, string>();
let version = 0;
const listeners = new Set<() => void>();
const bump = () => { version++; listeners.forEach(l => l()); };

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => { const r = fn(db.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export const blobs = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  version: () => version,
  async load() {
    try {
      const keys = (await tx('readonly', s => s.getAllKeys())) as string[];
      for (const k of keys) { const b = await tx<Blob>('readonly', s => s.get(k)); if (b) mem.set(k, b); }
      bump();
    } catch { /* brak IndexedDB – pliki tylko w pamięci */ }
  },
  async put(path: string, blob: Blob) { mem.set(path, blob); bump(); try { await tx('readwrite', s => s.put(blob, path)); } catch { /* */ } },
  async remove(path: string) { mem.delete(path); const u = urls.get(path); if (u) URL.revokeObjectURL(u); urls.delete(path); bump(); try { await tx('readwrite', s => s.delete(path)); } catch { /* */ } },
  has: (path: string) => mem.has(path),
  get: (path: string) => mem.get(path),
  keys: () => [...mem.keys()],
  url(path: string): string | undefined {
    const b = mem.get(path);
    if (!b) return undefined;
    let u = urls.get(path);
    if (!u) { u = URL.createObjectURL(b); urls.set(path, u); }
    return u;
  },
};

export async function base64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'plik';
