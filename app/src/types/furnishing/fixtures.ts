// SYNTHETIC fixtures (no real house data): the kernel-solved two-room storey of fixture-house.ts, furnished so that
// both R2 exit-criterion checks fire – D-CEILING (2900 mm unit under a 2850 mm ceiling) and D-ART-DR11 (a picture
// 420 mm in front of the clear opening of door DR11).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import { fixtureConnectors, fixtureInputs } from './fixture-house';
import { type FurnishingPart, type Item, PART, emptyPart } from './model';

export const FIXTURE_ITEMS: Item[] = [
  { id: 'F1', product: 'generic:wc', label: 'WC', room: 'R01', host: { wall: 'S2', u: 450, from: 'end', gap: 0 }, rot: 0, status: 'project' },
  { id: 'F2', product: 'generic:basin', room: 'R01', host: { wall: 'S2', u: 1300, from: 'end', gap: 0 }, rot: 0, status: 'project' },
  { id: 'F3', product: 'generic:shower', room: 'R01', host: { wall: 'S4', u: 500, from: 'end', gap: 0 }, rot: 0, status: 'project' },
  { id: 'F4', product: 'generic:tall-unit', label: 'Zabudowa 2900', room: 'R01', host: { wall: 'S3', u: 600, from: 'end', gap: 0 }, rot: 0, size: { w: 1000, d: 600, h: 2900 }, status: 'project' },
  { id: 'ART', product: 'generic:picture', label: 'Obraz ART', room: 'R01', host: { wall: 'S1', u: 1420, from: 'start', gap: 0 }, rot: 0, status: 'project' },
  { id: 'F5', product: 'generic:washer', room: 'R02', host: { wall: 'S2', u: 400, from: 'start', gap: 0 }, rot: 0, status: 'project' },
  { id: 'F6', product: 'generic:bed-160', room: 'R02', host: { wall: 'S3', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project' },
];

/** Built-in joinery: a wardrobe fitted wall to wall, up to the ceiling, with fronts and a plinth; a TV wall with a niche. */
export const builtinPart = (): FurnishingPart => ({ ...emptyPart(), items: [
  { id: 'W1', product: 'generic:builtin-wardrobe', label: 'Szafa', room: 'R02', host: { wall: 'S4', u: 1595, from: 'start', gap: 0 }, rot: 0, size: { w: 3190, d: 600, h: 2600 }, builtin: { sections: [{ kind: 'doors' }, { kind: 'doors' }, { kind: 'drawers' }, { kind: 'doors' }], fronts: 'Czarny mat', carcass: 'Dąb', plinth: 80, toCeiling: true }, status: 'project' },
  { id: 'TV', product: 'generic:builtin-tv-wall', room: 'R01', host: { wall: 'S3', u: 1350, from: 'start', gap: 0 }, rot: 0, status: 'project' },
] });

export const furnishedPart = (): FurnishingPart => ({ ...emptyPart(), items: FIXTURE_ITEMS });

const comp = (plugin: ComponentTypePlugin, part: FurnishingPart, roomsOnly = false, name = 'Wyposażenie'): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'furniture', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name,
    parts: partRefs(plugin), settings: {}, connectors: fixtureConnectors(roomsOnly),
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'furnished bathroom and bedroom (kernel solution)', component: comp(plugin, furnishedPart()), inputs: fixtureInputs() },
    { name: 'room set only (polygon walls)', component: comp(plugin, furnishedPart(), true), inputs: fixtureInputs(2850, { roomsOnly: true }) },
    { name: 'built-in joinery', component: comp(plugin, builtinPart()), inputs: fixtureInputs() },
    { name: 'empty, rooms connected', component: comp(plugin, emptyPart()), inputs: fixtureInputs() },
  ],
});
