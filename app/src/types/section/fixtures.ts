// Synthetic fixtures: Geometry.Building payloads produced by the model plugin from its synthetic levels
// (one storey; two storeys with a gable roof). Never real house data.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import one from './fixture-building.json';
import two from './fixture-building-2.json';
import { SectionPart } from './model';

const comp = (plugin: ComponentTypePlugin, part: Partial<SectionPart>): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'section-aa', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Przekrój A-A',
    parts: partRefs(plugin), settings: {},
    connectors: [{ id: 'c-building', target: { port: 'building' }, source: { component: 'model', port: 'building' }, policy: 'live' }],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { 'section.yaml': SectionPart.parse(part) as unknown as Json },
});

export const BUILDING_ONE = one, BUILDING_TWO = two;
export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'section A-A through two storeys and the gable roof', component: comp(plugin, { cut: { a: [2500, -1500], b: [2500, 7500] }, notes: [{ id: 'n1', at: [500, 3500], text: 'Poddasze użytkowe' }] }), inputs: { building: [{ connectorId: 'c-building', payload: two }] } },
    { name: 'elevation S, client template', component: comp(plugin, { mode: 'elevation', direction: 'S', template: 'client' }), inputs: { building: [{ connectorId: 'c-building', payload: two }] } },
    { name: 'one storey, cross section looking east', component: comp(plugin, { cut: { a: [4500, -1000], b: [4500, 7000] }, flip: true }), inputs: { building: [{ connectorId: 'c-building', payload: one }] } },
    { name: 'no cut, no building', component: comp(plugin, {}), inputs: {} },
  ],
});
