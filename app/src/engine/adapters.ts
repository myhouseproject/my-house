// Contract adapters (E04-F01-S03): bridge MINOR versions between a producer and a consumer; a MAJOR mismatch is a
// hard error that names both versions (the connector is shown as broken).
//
//  - producer newer than the consumer's range within the same major (SurfaceSet@1.4.0 → SurfaceSet@^1): additive
//    minors are supersets, the payload passes unchanged (no adapter needed);
//  - producer OLDER than the consumer needs (Table@1.0.0 → Table@^1.1): chain registered upgrade adapters
//    1.0 → 1.1 (→ 1.2 …) – each fills the fields the newer minor added;
//  - different major (SurfaceSet@2.0.0 → SurfaceSet@^1): broken, "major version mismatch: produces 2.0.0, needs ^1".
import { parseContractRef, satisfies } from '../contracts/types';

export interface ContractAdapter {
  contract: string;                                // 'Table'
  from: string;                                    // exact minor it upgrades from: '1.0' (patch ignored)
  to: string;                                      // next minor: '1.1'
  adapt(payload: unknown): unknown;                // pure
}

const minorOf = (v: string) => { const [a = '0', b = '0'] = v.replace(/^[\^~]/, '').split('.'); return `${Number(a)}.${Number(b)}`; };
const majorOf = (v: string) => Number(v.replace(/^[\^~]/, '').split('.')[0] || 0);

export interface AdapterRegistry {
  register(a: ContractAdapter): void;
  list(): ContractAdapter[];
}

export function createAdapterRegistry(initial: ContractAdapter[] = []): AdapterRegistry {
  const all: ContractAdapter[] = [];
  const reg = {
    register(a: ContractAdapter) {
      if (majorOf(a.from) !== majorOf(a.to)) throw new Error(`adapter ${a.contract} ${a.from}→${a.to}: adapters bridge minors only; a major change needs a migration`);
      if (all.some(x => x.contract === a.contract && minorOf(x.from) === minorOf(a.from))) throw new Error(`adapter ${a.contract} from ${a.from} registered twice`);
      all.push(a);
    },
    list: () => [...all],
  };
  initial.forEach(reg.register);
  return reg;
}

/**
 * Built-in adapters. Every R0/R1 minor bump was additive with OPTIONAL fields, so the 1.0 payloads already satisfy
 * 1.1 consumers; the identity adapters document the bridge and keep the plan explicit for future minors that add
 * required fields (those must register a real upgrade here).
 */
export const BUILTIN_ADAPTERS: ContractAdapter[] = ['Geometry.Level', 'RoomSet', 'SurfaceSet', 'Table', 'Scene3D']
  .map(contract => ({ contract, from: '1.0', to: '1.1', adapt: (p: unknown) => p }));

export const defaultAdapters = createAdapterRegistry(BUILTIN_ADAPTERS);

export type Bridge =
  | { ok: true; adapters: ContractAdapter[] }                                // [] = no adaptation needed
  | { ok: false; reason: string; kind: 'contract' | 'major' | 'no-adapter' };

/** How to bring a payload of `produced` ('Table@1.0.0') to the consumer's `needed` ('Table@^1.1'). */
export function bridge(produced: string, needed: string, registry: AdapterRegistry = defaultAdapters): Bridge {
  const have = parseContractRef(produced), want = parseContractRef(needed);
  if (have.id !== want.id) return { ok: false, kind: 'contract', reason: `produces ${produced}, needs ${needed} (different contracts)` };
  const hv = have.range.replace(/^[\^~]/, '') || '0.0.0';
  const full = hv === '*' ? '0.0.0' : hv.split('.').concat(['0', '0']).slice(0, 3).join('.');
  if (want.range === '*' || satisfies(full, want.range)) return { ok: true, adapters: [] };
  if (want.range !== '*' && majorOf(want.range) !== majorOf(full)) {
    return { ok: false, kind: 'major', reason: `major version mismatch: ${have.id} produces ${full}, needs ${want.range} – update the producer or the consumer` };
  }
  // same major, producer older than needed → chain upgrades minor by minor
  const chain: ContractAdapter[] = [];
  let cur = minorOf(full);
  for (let guard = 0; guard < 100; guard++) {
    if (satisfies(`${cur}.0`, want.range) || satisfies(`${cur}.999`, want.range)) return { ok: true, adapters: chain };
    const next = registry.list().find(a => a.contract === have.id && minorOf(a.from) === cur);
    if (!next) break;
    chain.push(next); cur = minorOf(next.to);
  }
  return { ok: false, kind: 'no-adapter', reason: `${have.id} ${full} is older than needed (${want.range}) and no adapter from ${cur} is registered` };
}

/** Apply a bridge's adapters to a payload. */
export const adapt = (payload: unknown, adapters: ContractAdapter[]): unknown => adapters.reduce((p, a) => a.adapt(p), payload);
