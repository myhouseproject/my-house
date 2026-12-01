// Small structural diff/patch over plain JSON-like data (ProjectState). No Immer: states are immutable by convention,
// so diff(before, after) gives the forward patches and diff(after, before) the inverse (undo).
// Arrays of equal length are diffed per index; arrays whose length changed are replaced whole (simple, always correct).
import type { Patch } from '../core/model';

type Key = string | number;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function diff(a: unknown, b: unknown, path: Key[] = [], out: Patch[] = []): Patch[] {
  if (a === b) return out;
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (a[k] !== undefined && b[k] === undefined) out.push({ op: 'remove', path: [...path, k] });
    for (const k of Object.keys(b)) {
      if (b[k] === undefined) continue;
      if (a[k] === undefined) out.push({ op: 'add', path: [...path, k], value: b[k] as never });
      else diff(a[k], b[k], [...path, k], out);
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], [...path, i], out);
    return out;
  }
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return out;
  out.push({ op: 'replace', path, value: b as never });
  return out;
}

function setIn(node: unknown, path: Key[], i: number, p: Patch): unknown {
  if (i === path.length) {
    if (p.op === 'remove') return undefined;
    return p.value;
  }
  const k = path[i];
  if (Array.isArray(node)) {
    const copy = node.slice();
    const idx = Number(k);
    if (!(idx in copy) && !(i + 1 === path.length && p.op === 'add')) throw new Error(`Patch path not found: ${path.join('/')}`);
    copy[idx] = setIn(copy[idx], path, i + 1, p);
    return copy;
  }
  if (isObj(node)) {
    const copy: Record<string, unknown> = { ...node };
    if (!(k in copy) && i + 1 < path.length) throw new Error(`Patch path not found: ${path.join('/')}`);
    const v = setIn(copy[k as string], path, i + 1, p);
    if (v === undefined && i + 1 === path.length && p.op === 'remove') delete copy[k as string];
    else copy[k as string] = v;
    return copy;
  }
  throw new Error(`Patch path not found: ${path.join('/')}`);
}

/** Apply patches immutably (structural sharing for untouched subtrees). */
export function applyPatches<T>(root: T, patches: Patch[]): T {
  let out: unknown = root;
  for (const p of patches) out = setIn(out, p.path, 0, p);
  return out as T;
}

/** Deep equality for plain data (undefined-valued keys count as absent). */
export function deepEqual(a: unknown, b: unknown): boolean {
  return diff(a, b).length === 0;
}
