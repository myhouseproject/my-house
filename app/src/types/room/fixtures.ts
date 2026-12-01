// Synthetic, anonymised fixtures generated from the floorplan plugin (scripts/gen-fixtures.ts).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import rooms from './fixture-rooms.json';

const readings = { readings: [{ key: 'm1', label: 'Szerokość w świetle', value_mm: 3790, status: 'to_verify', datum: 'finished', expression: '379cm' }], status: 'to_verify' };

const comp = (plugin: ComponentTypePlugin, room: string | null): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'room-r02', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Karta pomieszczenia',
    parts: partRefs(plugin), settings: {},
    connectors: [
      { id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'model', port: 'rooms' }, policy: 'live', filter: { kind: 'elements', urns: ['demo/plan-l0#R02'] } },
      { id: 'c-spec', target: { port: 'measurements' }, source: { component: 'spec-demo', port: 'measurements' }, policy: 'review' },
    ],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { 'room.yaml': { room } },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'selected R02 with a reading', component: comp(plugin, 'R02'), inputs: { rooms: [{ connectorId: 'c-rooms', payload: rooms }], measurements: [{ connectorId: 'c-spec', payload: readings }] } },
    { name: 'default room', component: comp(plugin, null), inputs: { rooms: [{ connectorId: 'c-rooms', payload: rooms }] } },
    { name: 'no input', component: comp(plugin, null), inputs: {}, expected: { room: { room: null, walls: [], openings: [], readings: [] } } },
  ],
});
