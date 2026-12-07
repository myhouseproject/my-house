// Catalog page model (ux-v2 S6e) on synthetic data: entries from ProductRef / TypeLibrary payloads, filters, where
// used (downstream parts naming the id), parts that can use the catalog.
import { describe, expect, it } from 'vitest';
import type { LoadedComponent, ProjectState } from '../../../sdk';
import { consumersOf, createCatalogCommands, entriesOf, facets, filterEntries, newId, usesOf } from './model';

const products = {
  product: { urn: 'w/lib#t1', name: 'Tile A' },
  products: [
    { urn: 'w/lib#t1', id: 't1', name: 'Tile A', category: 'tile', nominal: '60×60', supplier: 'Shop 1', prices: [{ amount: 80, unit: 'm2', date: '2025-01-01', source: 'old' }, { amount: 90, unit: 'm2', date: '2026-01-01', source: 'new' }] },
    { urn: 'w/lib#p1', id: 'p1', name: 'White paint', category: 'paint', manufacturer: 'Maker', prices: [], source: { kind: 'library', provider: 'Basic catalog' } },
    { urn: 'w/lib#d1', id: 'd1', name: 'Door 80', category: 'door', nominal: '80×200', prices: [], source: { kind: 'external', provider: 'Doors feed', fetchedAt: '2026-11-30' } },
  ],
};
const types = { wallTypes: [{ id: 'w24', name: 'Wall 24', layers: [{ material: 'plaster', thickness_mm: 15 }, { material: 'block', thickness_mm: 240 }] }], slabTypes: [], openingTypes: [{ id: 'o1', kind: 'window', name: 'Window 150', width_mm: 1500, height_mm: 1500 }] };

const comp = (id: string, type: string, parts: Record<string, unknown> = {}, sources: [string, string, string][] = []): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id, workspace: 'w', type: { id: type, version: '1.0.0' }, name: id.toUpperCase(), parts: [], settings: {},
    connectors: sources.map(([src, port, target], i) => ({ id: `k${i}`, target: { port: target }, source: { component: src, port }, policy: 'live' })),
    lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'o' }, modified: { at: '2026-01-01T00:00:00Z', by: 'o' } } } as never,
  parts,
} as LoadedComponent);
const state = (cs: LoadedComponent[]): ProjectState => ({ workspace: { id: 'w' } as never, components: Object.fromEntries(cs.map(c => [c.component.id, c])) });

describe('catalog page model', () => {
  const entries = entriesOf('lib', { products, types });
  it('builds entries for products, wall types and opening types with groups and the latest price', () => {
    expect(entries.map(e => e.key)).toEqual(['lib:product:t1', 'lib:product:p1', 'lib:product:d1', 'lib:wallType:w24', 'lib:openingType:o1']);
    const t1 = entries[0];
    expect(t1).toMatchObject({ group: 'tiles', size: '60×60', supplier: 'Shop 1', price: { amount: 90, date: '2026-01-01' } });
    expect(entries.find(e => e.id === 'w24')).toMatchObject({ group: 'wallTypes', size: '255 mm' });
    expect(entries.find(e => e.id === 'o1')).toMatchObject({ group: 'windows', size: '1500×1500' });
    expect(entriesOf('lib', undefined)).toEqual([]);
  });
  it('filters by words, group, size, supplier and price presence', () => {
    expect(filterEntries(entries, { q: 'tile' }).map(e => e.id)).toEqual(['t1']);
    expect(filterEntries(entries, { q: 'wall type' }).map(e => e.id)).toEqual(['w24']);
    expect(filterEntries(entries, { group: 'doors' }).map(e => e.id)).toEqual(['d1']);
    expect(filterEntries(entries, { size: '60×60' }).map(e => e.id)).toEqual(['t1']);
    expect(filterEntries(entries, { supplier: 'Maker' }).map(e => e.id)).toEqual(['p1']);
    expect(filterEntries(entries, { price: 'with' }).map(e => e.id)).toEqual(['t1']);
    expect(filterEntries(entries, { price: 'without' }).length).toBe(4);
    expect(facets(entries).suppliers).toEqual(['Maker', 'Shop 1']);
  });
  it('finds where an entry is used: downstream parts naming its id, directly or through another part', () => {
    const s = state([
      comp('lib', 'myhouse.library'),
      comp('fin', 'myhouse.cladding', { 'finishes.yaml': { bands: [{ product: 'w/lib#t1' }] } }, [['lib', 'products', 'products']]),
      comp('costs', 'myhouse.costs', { 'x.yaml': { note: 'uses t1 too' } }, [['fin', 'quantities', 'q']]),
      comp('other', 'myhouse.plan', { 'p.yaml': { t1: true } }),          // not connected: never counted
      comp('fin2', 'myhouse.cladding', { 'f.yaml': { product: 'w/lib#t10' } }, [['lib', 'products', 'products']]),   // t10 ≠ t1
    ]);
    const u = usesOf(s, 'lib', ['t1', 'p1']);
    expect(u.get('t1')).toEqual([{ part: 'fin', name: 'FIN', type: 'myhouse.cladding', direct: true }, { part: 'costs', name: 'COSTS', type: 'myhouse.costs', direct: false }]);
    expect(u.get('p1')).toEqual([]);
  });
  it('lists the parts that can use the catalog, connected ones first', () => {
    const s = state([comp('lib', 'myhouse.library'), comp('a', 'myhouse.cladding'), comp('b', 'myhouse.cladding', {}, [['w/lib', 'products', 'products']]), comp('c', 'myhouse.plan')]);
    const cs = consumersOf(s, 'lib', t => (t === 'myhouse.cladding' ? ['products'] : []));
    expect(cs.map(c => [c.part, c.connected])).toEqual([['b', true], ['a', false]]);
  });
  it('carries the source of each entry (local by default; external with its fetch date – E35) and filters by it', () => {
    expect(entries.map(e => e.source.kind)).toEqual(['local', 'library', 'external', 'library', 'library']);
    expect(entries[2].source).toMatchObject({ provider: 'Doors feed', fetchedAt: '2026-11-30' });
    expect(filterEntries(entries, { source: 'local' }).map(e => e.id)).toEqual(['t1']);
    expect(facets(entries).sources).toEqual(['local', 'library', 'external']);
  });
  it('a product with no recorded source and an id of the basic catalog shows as from the basic catalog (display only)', () => {
    const e = entriesOf('lib', { products }, { ids: new Set(['t1']), provider: 'Basic catalog' });
    expect(e[0].source).toEqual({ kind: 'library', provider: 'Basic catalog' });
    expect(e[0].product?.source).toBeUndefined();                    // the payload is not rewritten
    expect(e[2].source.kind).toBe('external');                       // a recorded source always wins
  });
  it('"Start empty" is one changeset: create the catalog part and clear it', () => {
    expect(createCatalogCommands('w', 'catalog', 'Catalog', 'myhouse.library', true)).toEqual([
      { type: 'core.createComponent', target: 'w/', payload: { id: 'catalog', type: 'myhouse.library', name: 'Catalog' } },
      { type: 'library.clear', target: 'w/catalog', payload: {} },
    ]);
    expect(createCatalogCommands('w', 'catalog', 'Catalog', 'myhouse.library', false)).toHaveLength(1);
  });
  it('makes a free product id from a name', () => {
    expect(newId('Płytka 30×60', [])).toBe('plytka-30-60');
    expect(newId('Test', ['test', 'test-2'])).toBe('test-3');
  });
});
