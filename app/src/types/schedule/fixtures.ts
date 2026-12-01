// Synthetic, anonymised fixtures generated from the floorplan/model plugins (scripts/gen-fixtures.ts).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import rooms from './fixture-rooms.json';
import semantic from './fixture-semantic.json';
import { emptySchedule } from './model';

const comp = (plugin: ComponentTypePlugin, connectors: LoadedComponent['component']['connectors'], parts: Record<string, unknown> = { 'schedule.yaml': emptySchedule() }): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'schedule', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Zestawienie powierzchni',
    parts: partRefs(plugin), settings: {}, connectors,
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: parts as LoadedComponent['parts'],
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'from semantic model', component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }]), inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] } },
    { name: 'from room set', component: comp(plugin, [{ id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'plan-l0', port: 'rooms' }, policy: 'live' }]), inputs: { rooms: [{ connectorId: 'c-rooms', payload: rooms }] } },
    { name: 'nothing connected', component: comp(plugin, []), inputs: {} },
    {
      name: 'openings with a filter and a calculated column',
      component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }], { 'schedule.yaml': {
        ...emptySchedule(), title: 'Okna', template: 'openings', sort: { column: 'area_m2', dir: 'desc' }, filter: "kind = 'window'",
        columns: [{ id: 'glass_m2', label: { pl: 'Szyba (≈80%)', en: 'Glass (≈80%)' }, expr: 'area_m2 * 0.8', unit: 'm²', digits: 2, total: 'sum' }],
      } }),
      inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] },
    },
    {
      name: 'schedule.yaml v1 (migrated on load)',
      component: (() => { const c = comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }], { 'schedule.yaml': { sort: 'area', title: 'Stare zestawienie' } }); return { ...c, component: { ...c.component, parts: [{ path: 'schedule.yaml', schema: 'schedule.yaml/1' }] } }; })(),
      inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] },
    },
  ],
});
