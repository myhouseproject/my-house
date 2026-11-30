// Obszar roboczy: wersje elementów (łańcuch skrótów jak lineage w Fabric/Delta) i status świeżości.
// Wersja elementu = skrót jego treści + wersji wejść. Element jest „do odświeżenia”, gdy skrót wejść
// różni się od zapisanego przy ostatnim odświeżeniu (refreshed.inputs).
import type { Doc, Item, Layer } from './schema';
import { toFiles } from './yaml';

export interface ManifestEntry { kind?: string; path?: string; sha256?: string; status?: string; note?: string; original_name?: string; availability?: string }
export type Manifest = Record<string, ManifestEntry>;

export type Freshness = 'fresh' | 'stale' | 'to_verify' | 'planned' | 'never';

export function hash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const LAYERS: { id: Layer; label: string; short: string }[] = [
  { id: 'sources', label: 'Źródła', short: 'ŹRÓDŁA' },
  { id: 'bronze', label: 'Brąz · specyfikacje', short: 'BRĄZ' },
  { id: 'silver', label: 'Srebro · rzut 2D', short: 'SREBRO' },
  { id: 'gold', label: 'Złoto · model 3D', short: 'ZŁOTO' },
  { id: 'semantic', label: 'Semantyka', short: 'SEMANTYKA' },
  { id: 'visual', label: 'Wizualizacja', short: 'WIZUALIZACJA' },
];

export const TYPE_LABEL: Record<Item['type'], string> = {
  source: 'Źródło', spec: 'Specyfikacja YAML', plan2d: 'Rzut 2D', model3d: 'Model 3D',
  semantic: 'Model semantyczny', interior: 'Projekt wnętrza', site: 'Teren i ogród', pipeline: 'Potok',
};

/** Treść własna elementu (bez wejść). */
function ownContent(doc: Doc, item: Item, manifest: Manifest): string {
  const files = toFiles(doc);
  switch (item.type) {
    case 'source': return (item.sources ?? []).map(id => `${id}:${manifest[id]?.sha256 ?? '?'}`).join('|');
    case 'spec': return JSON.stringify(doc.specs.find(s => s.id === item.id) ?? null);
    case 'plan2d': return files['walls.yaml'] + files['openings.yaml'] + files['rooms.yaml'];
    case 'model3d': return files['project.yaml'];
    default: return item.id;
  }
}

export function versions(doc: Doc, manifest: Manifest): Map<string, string> {
  const out = new Map<string, string>(), byId = new Map(doc.items.map(i => [i.id, i]));
  const visit = (id: string, stack: Set<string>): string => {
    const known = out.get(id);
    if (known) return known;
    const item = byId.get(id);
    if (!item || stack.has(id)) return 'missing';
    stack.add(id);
    const v = hash(ownContent(doc, item, manifest) + '#' + (item.inputs ?? []).map(i => visit(i, stack)).join(','));
    stack.delete(id);
    out.set(id, v);
    return v;
  };
  for (const i of doc.items) visit(i.id, new Set());
  return out;
}

export function inputsHash(item: Item, v: Map<string, string>): string {
  return hash((item.inputs ?? []).map(i => v.get(i) ?? 'missing').join(','));
}

export function freshness(doc: Doc, manifest: Manifest): Map<string, Freshness> {
  const v = versions(doc, manifest), out = new Map<string, Freshness>();
  for (const item of doc.items) {
    if (item.planned) { out.set(item.id, 'planned'); continue; }
    const spec = item.type === 'spec' ? doc.specs.find(s => s.id === item.id) : undefined;
    if (spec?.measurements.some(m => m.status === 'to_verify')) { out.set(item.id, 'to_verify'); continue; }
    if (!(item.inputs ?? []).length) { out.set(item.id, 'fresh'); continue; }
    if (!item.refreshed) { out.set(item.id, 'never'); continue; }
    out.set(item.id, item.refreshed.inputs === inputsHash(item, v) ? 'fresh' : 'stale');
  }
  return out;
}

/** Element i wszystko, co od niego zależy (kolejność topologiczna). */
export function downstream(doc: Doc, id: string): string[] {
  const out: string[] = [], seen = new Set<string>();
  const walk = (x: string) => {
    for (const i of doc.items) if ((i.inputs ?? []).includes(x) && !seen.has(i.id)) { seen.add(i.id); out.push(i.id); walk(i.id); }
  };
  walk(id);
  return out;
}

export function upstream(doc: Doc, id: string): string[] {
  const item = doc.items.find(i => i.id === id);
  return (item?.inputs ?? []).flatMap(i => [...upstream(doc, i), i]).filter((x, k, a) => a.indexOf(x) === k);
}

/** Pieczątki odświeżenia dla podanych elementów – w kolejności, bo wersje zależą od wejść. */
export function stampRefresh(doc: Doc, ids: string[], manifest: Manifest, on: string): Doc {
  let items = doc.items;
  const order = doc.items.map(i => i.id).filter(id => ids.includes(id));
  for (const id of order) {
    const v = versions({ ...doc, items }, manifest);
    items = items.map(i => (i.id === id && !i.planned && (i.inputs ?? []).length ? { ...i, refreshed: { inputs: inputsHash(i, v), on } } : i));
  }
  return { ...doc, items };
}
