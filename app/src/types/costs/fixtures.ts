// SYNTHETIC fixtures: two items with quantities (kitchen units with typical prices, tiles in m² + boxes) and a
// catalogue with one dated tile price.
import type { ComponentTypePlugin, FixtureSet, LoadedComponent, ResolvedInputs } from '../../sdk';
import { partRefs } from '../../sdk';
import { type CostsPart, PART, emptyPart } from './model';

export const fixtureInputs = (): ResolvedInputs => ({
  quantities: [
    { connectorId: 'c-kitchen', payload: { status: 'project', lines: [
      { id: 'U1', item: 'Base unit 600', unit: 'pcs', qty: 3, scope: ['demo/kitchen#U1'], status: 'project', derivation: '3 units', unitPrice: { amount: 650, currency: 'PLN' } },
      { id: 'WT', item: 'Worktop', unit: 'm', qty: 2.4, scope: ['demo/kitchen#WT'], status: 'project', derivation: 'run length', unitPrice: { amount: 420, currency: 'PLN' } },
    ] } },
    { connectorId: 'c-tiles', payload: { status: 'derived', lines: [
      { id: 'T1.m2', item: 'Floor tile', product: 'demo-tile', unit: 'm2', qty: 12.5, scope: ['demo/tiles#R01.F'], status: 'derived', derivation: 'area + 10 %' },
      { id: 'T1.pack', item: 'Floor tile', product: 'demo-tile', unit: 'pack', qty: 9, scope: ['demo/tiles#R01.F'], status: 'derived', derivation: 'boxes' },
      { id: 'G1', item: 'Grout', unit: 'kg', qty: 4, scope: ['demo/tiles#R01.F'], status: 'derived', derivation: 'per m²' },
    ] } },
  ],
  products: [{ connectorId: 'c-lib', payload: { products: [{ urn: 'demo/lib#demo-tile', id: 'demo-tile', name: 'Grey tile 60×60', supplier: 'Shop', prices: [{ amount: 89.9, unit: 'm2', date: '2026-11-01' }] }] } }],
});

export const costsPart = (): CostsPart => ({ vat: 0.08, prices: { 'kitchen#WT': 390 }, excluded: [], extra: [{ id: 'X1', item: 'Tiling labour', unit: 'm2', qty: 12, price: 110 }] });

const comp = (plugin: ComponentTypePlugin, part: CostsPart): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'costs', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Cost estimate',
    parts: partRefs(plugin), settings: {},
    connectors: [
      { id: 'c-kitchen', target: { port: 'quantities' }, source: { component: 'kitchen', port: 'quantities' }, policy: 'live' },
      { id: 'c-tiles', target: { port: 'quantities' }, source: { component: 'tiles', port: 'quantities' }, policy: 'live' },
      { id: 'c-lib', target: { port: 'products' }, source: { component: 'lib', port: 'products' }, policy: 'pinned' },
    ],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'kitchen and tiles, one own price and one own line', component: comp(plugin, costsPart()), inputs: fixtureInputs() },
    { name: 'empty', component: comp(plugin, emptyPart()), inputs: {} },
  ],
});
