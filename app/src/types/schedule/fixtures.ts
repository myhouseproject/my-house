// Synthetic, anonymised fixtures generated from the floorplan/model plugins (scripts/gen-fixtures.ts).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import rooms from './fixture-rooms.json';
import semantic from './fixture-semantic.json';

const comp = (plugin: ComponentTypePlugin, connectors: LoadedComponent['component']['connectors']): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'schedule', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Zestawienie powierzchni',
    parts: partRefs(plugin), settings: {}, connectors,
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { 'schedule.yaml': { sort: 'number', title: 'Zestawienie powierzchni' } },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'from semantic model', component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }]), inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] } },
    { name: 'from room set', component: comp(plugin, [{ id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'plan-l0', port: 'rooms' }, policy: 'live' }]), inputs: { rooms: [{ connectorId: 'c-rooms', payload: rooms }] } },
    { name: 'nothing connected', component: comp(plugin, []), inputs: {} },
  ],
});
