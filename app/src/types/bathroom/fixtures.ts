// SYNTHETIC fixtures: the bathroom R01 of fixture-house.ts with member outputs (placements, points, requests)
// shaped like the Furniture / Plumbing / Lighting outputs.
import type { ComponentTypePlugin, FixtureSet, LoadedComponent, ResolvedInputs } from '../../sdk';
import { partRefs } from '../../sdk';
import { fixtureInputs } from './fixture-house';
import { type BathroomPart, PART, emptyPart } from './model';

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export const PLACEMENTS = { placements: [
  { urn: 'demo/furniture#F1', product: 'generic:wc', room: 'demo/plan-l0#R01', transform: { x_mm: 600, y_mm: 2580, z_mm: 0, rotDeg: 180 }, clearance_mm: 600, status: 'project', label: 'WC', footprint: rect(420, 2310, 780, 2850), host: { surface: 'R01.S2', u_mm: 450, from: 'end' } },
  { urn: 'demo/furniture#F2', product: 'generic:basin', room: 'demo/plan-l0#R01', transform: { x_mm: 1450, y_mm: 2625, z_mm: 670, rotDeg: 180 }, clearance_mm: 700, status: 'project', label: 'Umywalka 60', footprint: rect(1150, 2400, 1750, 2850), host: { surface: 'R01.S2', u_mm: 1300, from: 'end' } },
  { urn: 'demo/furniture#F3', product: 'generic:shower', room: 'demo/plan-l0#R01', transform: { x_mm: 2040, y_mm: 600, z_mm: 0, rotDeg: 0 }, clearance_mm: 700, status: 'project', label: 'Brodzik 90×90', footprint: rect(1590, 150, 2490, 1050) },
], status: 'project' };
export const POINTS_PLUMBING = { points: [
  { urn: 'demo/plumbing#WC1', kind: 'waste', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [600, 2850], height_mm: 220, status: 'project', subtype: 'wc', label: 'Odpływ WC', u_mm: 1940, corner: 'N2', resolves: 'demo/furniture#F1.req.waste' },
  { urn: 'demo/plumbing#CW1', kind: 'water_hot', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [1530, 2850], height_mm: 550, status: 'project', label: 'Ciepła woda', u_mm: 1010, corner: 'N2' },
], status: 'project' };
export const POINTS_LIGHTING = { points: [
  { urn: 'demo/lighting#L1', kind: 'light', room: 'demo/plan-l0#R01', position: [1345, 1500], height_mm: 2850, status: 'project', label: 'Punkt świetlny' },
  { urn: 'demo/lighting#W1', kind: 'switch', room: 'demo/plan-l0#R01', surface: 'R01.S1', position: [2540, 2600], height_mm: 1100, status: 'project', label: 'Łącznik', u_mm: 2450, corner: 'N1' },
], status: 'project' };
export const REQUESTS = { points: [
  { urn: 'demo/furniture#F1.req.waste', kind: 'waste', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [600, 2850], height_mm: 220, status: 'to_verify', request: true, label: 'odpływ – WC', u_mm: 1940 },
  { urn: 'demo/furniture#F2.req.water_cold', kind: 'water_cold', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [1370, 2850], height_mm: 550, status: 'to_verify', request: true, label: 'woda zimna – Umywalka', u_mm: 1170 },
], status: 'to_verify' };

export const bathroomInputs = (): ResolvedInputs => ({
  ...fixtureInputs(),
  placements: [{ connectorId: 'c-placements', payload: PLACEMENTS }],
  points: [{ connectorId: 'c-points', payload: POINTS_PLUMBING }, { connectorId: 'c-points-2', payload: POINTS_LIGHTING }],
  requests: [{ connectorId: 'c-requests', payload: REQUESTS }],
});
export const scopedPart = (): BathroomPart => ({ room: 'R01', members: { furnishing: 'furniture', plumbing: 'plumbing', lighting: 'lighting' } });

const comp = (plugin: ComponentTypePlugin, part: BathroomPart): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'bathroom', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Łazienka R01',
    parts: partRefs(plugin), settings: {},
    connectors: [
      { id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'model', port: 'rooms' }, policy: 'live', filter: { kind: 'elements', urns: ['demo/plan-l0#R01'] } },
      { id: 'c-level', target: { port: 'level' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' },
      { id: 'c-placements', target: { port: 'placements' }, source: { component: 'furniture', port: 'placements' }, policy: 'live' },
      { id: 'c-points', target: { port: 'points' }, source: { component: 'plumbing', port: 'points' }, policy: 'live' },
      { id: 'c-points-2', target: { port: 'points' }, source: { component: 'lighting', port: 'points' }, policy: 'live' },
      { id: 'c-requests', target: { port: 'requests' }, source: { component: 'furniture', port: 'requests' }, policy: 'live' },
    ],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'bathroom R01 with members', component: comp(plugin, scopedPart()), inputs: bathroomInputs() },
    { name: 'bathroom without members (fit-out offered)', component: comp(plugin, emptyPart()), inputs: fixtureInputs() },
  ],
});
