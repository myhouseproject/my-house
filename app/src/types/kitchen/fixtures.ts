// SYNTHETIC fixtures: a kitchen run on the north wall of the bedroom room of fixture-house.ts (R02.S2,
// 3190 mm, ceiling 2850): sink, dishwasher, hob, drawers and a 2900 mm tall unit (D-CEILING), wall units.
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import { fixtureConnectors, fixtureInputs } from './fixture-house';
import { DEFAULT_SETTINGS, type KitchenPart, PART, emptyPart } from './model';

export const kitchenPart = (): KitchenPart => ({
  settings: { ...DEFAULT_SETTINGS },
  runs: [{
    id: 'C1', room: 'R02', wall: 'S2', start: 0, label: 'Ciąg główny',
    base: [
      { id: 'D1', type: 'tall', width: 600, height: 2750, label: 'Słupek 2900' },
      { id: 'D2', type: 'drawers', width: 400 },
      { id: 'D3', type: 'hob', width: 600 },
      { id: 'D4', type: 'dishwasher', width: 600 },
      { id: 'D5', type: 'sink', width: 800 },
    ],
    upper: [{ id: 'G0', type: 'filler', width: 600 }, { id: 'G1', type: 'wall', width: 400 }, { id: 'G2', type: 'hood', width: 600 }, { id: 'G3', type: 'wall', width: 600 }, { id: 'G4', type: 'wall', width: 800 }],
  }],
});

const comp = (plugin: ComponentTypePlugin, part: KitchenPart, roomsOnly = false): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'kitchen', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Kuchnia',
    parts: partRefs(plugin), settings: {}, connectors: fixtureConnectors(roomsOnly),
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'kitchen run with a 2900 mm tall unit under a 2850 mm ceiling', component: comp(plugin, kitchenPart()), inputs: fixtureInputs() },
    { name: 'room set only', component: comp(plugin, kitchenPart(), true), inputs: fixtureInputs(2850, { roomsOnly: true }) },
    { name: 'empty', component: comp(plugin, emptyPart()), inputs: fixtureInputs() },
  ],
});
