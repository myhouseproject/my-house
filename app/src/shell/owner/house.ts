// The owner's house in this browser: fetch the sealed copy published with the app, keep the key after the first
// unlock, and import each newer published version once (one commit: the state before it stays in History).
import { deriveKey, fromB64, isSealed, openSealed, toB64, type Sealed } from './seal';

export const SEALED_FILE = 'house.sealed.json';
const KEY = 'mh.ownerHouse.key', REV = 'mh.ownerHouse.rev';

export type HouseState =
  | { kind: 'none' } | { kind: 'locked'; sealed: Sealed } | { kind: 'current'; rev: string }
  | { kind: 'updated'; rev: string; workspaces: string[] }
  /** a newer version is published but the house has unsaved edits here: loaded only when the owner asks */
  | { kind: 'waiting'; sealed: Sealed }
  | { kind: 'failed'; error: string };
export interface HouseRuntime {
  importBundle(file: File): Promise<{ workspaces: string[] }>;
  /** true when a project with unsaved edits would be replaced */
  busy?(): boolean;
}
interface Stored { salt: string; key: string }

const read = (): Stored | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null; return v && typeof v.key === 'string' && typeof v.salt === 'string' ? v : null; } catch { return null; } };
const keyOf = (s: Sealed) => { const k = read(); return k && k.salt === s.kdf.salt ? fromB64(k.key) : null; };

export async function fetchSealed(base = import.meta.env.BASE_URL ?? './'): Promise<Sealed | null> {
  try {
    const r = await fetch(`${base}${SEALED_FILE}`, { cache: 'no-cache' });
    if (!r.ok) return null;
    const v: unknown = await r.json();
    return isSealed(v) ? v : null;
  } catch { return null; }
}

/** Decrypt (a wrong key clears it and asks again), then import unless this rev is already here. Import errors are
 *  their own state: the key stays. REV is written as soon as the import committed. */
async function apply(s: Sealed, key: Uint8Array<ArrayBuffer>, rt: HouseRuntime, force: boolean): Promise<HouseState> {
  let text: string;
  try { text = await openSealed(s, key); } catch { localStorage.removeItem(KEY); return { kind: 'locked', sealed: s }; }
  if (localStorage.getItem(REV) === s.rev) return { kind: 'current', rev: s.rev };
  if (!force && rt.busy?.()) return { kind: 'waiting', sealed: s };
  try {
    const r = await rt.importBundle(new File([text], 'my-house.myhouse.json', { type: 'application/json' }));
    localStorage.setItem(REV, s.rev);
    return { kind: 'updated', rev: s.rev, workspaces: r.workspaces };
  } catch (err) {
    return { kind: 'failed', error: err instanceof Error ? err.message : String(err) };
  }
}

// one check or unlock at a time per page, whatever mounts the host (phone/desktop switch, StrictMode)
let inflight: Promise<HouseState> | null = null;
const once = (f: () => Promise<HouseState>) => { const p = (inflight ?? Promise.resolve(null)).then(f, f); inflight = p.finally(() => { if (inflight === p) inflight = null; }); return p; };

/** On start: nothing published → none; no key kept (or a new passphrase) → locked; else import when newer. */
export function checkHouse(rt: HouseRuntime, sealed?: Sealed | null): Promise<HouseState> {
  return once(async () => {
    const s = sealed === undefined ? await fetchSealed() : sealed;
    if (!s) return { kind: 'none' };
    const key = keyOf(s);
    return key ? apply(s, key, rt, false) : { kind: 'locked', sealed: s };
  });
}

/** Load a version that waited for unsaved edits (the owner asked). */
export function loadWaiting(rt: HouseRuntime, s: Sealed): Promise<HouseState> {
  return once(async () => { const key = keyOf(s); return key ? apply(s, key, rt, true) : { kind: 'locked', sealed: s }; });
}

/** First unlock on this device: false when the passphrase is wrong (nothing is kept then). */
export function unlockHouse(rt: HouseRuntime, s: Sealed, passphrase: string): Promise<HouseState | false> {
  let wrong = false;
  return once(async () => {
    const key = await deriveKey(passphrase, s.kdf);
    try { await openSealed(s, key); } catch { wrong = true; return { kind: 'locked', sealed: s }; }
    localStorage.setItem(KEY, JSON.stringify({ salt: s.kdf.salt, key: toB64(key) } satisfies Stored));
    localStorage.removeItem(REV);
    return apply(s, key, rt, true);
  }).then(r => (wrong ? false : r));
}
