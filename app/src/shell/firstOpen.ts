// First open of a dependent item (#751, owner 2026-12-14): an item that needs another item as input can always be
// created. Until its required input is linked it offers three choices – use an existing item, start blank, build new.
// "Build new" opens the item that provides the input (rooms or space → the floor plan that draws them, a building →
// the floor plan / model) already linked, and the editor offers the way back to the dependent item.
// Links are only ever made by these explicit choices (#752).
import type { TypeRegistry } from '../sdk/plugin';
import { contractsCompatible } from './canvas/graph';

/** The item types that can provide an input, best first: the floor plan draws walls and rooms, the 3D model gives
 *  surfaces; any other type whose output fits comes after them. Planned (not yet built) types are left out. */
const PREFERRED = ['myhouse.floorplan', 'myhouse.model'];
export function builderFor(registry: TypeRegistry, contract: string): { type: string; port: string } | undefined {
  const fits = registry.list()
    .filter(p => p.manifest.maturity !== 'planned')
    .flatMap(p => p.manifest.ports.outputs.filter(o => contractsCompatible(o.contract, contract)).map(o => ({ type: p.manifest.id, port: o.name })));
  const rank = (t: string) => { const i = PREFERRED.indexOf(t); return i < 0 ? PREFERRED.length : i; };
  return fits.sort((a, b) => rank(a.type) - rank(b.type))[0];
}

/** "Start blank" is remembered per item on this device (a view preference, not a change to the item). */
const KEY = 'myhouse.firstOpen.blank';
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const startedBlank = (ws: string, id: string) => read().includes(`${ws}/${id}`);
export function markStartedBlank(ws: string, id: string): void {
  try { localStorage.setItem(KEY, JSON.stringify([...read().filter(k => k !== `${ws}/${id}`), `${ws}/${id}`].slice(-500))); } catch { /* storage blocked */ }
}
