// SYNTHETIC fixtures: the kernel-solved two-room storey with bathroom outlets dimensioned from named corners and
// furniture requests (WC drain resolved, basin supply open).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent, ResolvedInputs } from '../../sdk';
import { partRefs } from '../../sdk';
import { fixtureConnectors, fixtureInputs } from './fixture-house';
import { PART, type PlumbingPart, emptyPart } from './model';

export const FIXTURE_REQUESTS = {
  points: [
    { urn: 'demo/furniture#F1.req.waste', kind: 'waste', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [600, 2850], height_mm: 220, status: 'to_verify', request: true, for: 'demo/furniture#F1', label: 'odpływ – WC', u_mm: 1940 },
    { urn: 'demo/furniture#F1.req.water_cold', kind: 'water_cold', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [450, 2850], height_mm: 1000, status: 'to_verify', request: true, for: 'demo/furniture#F1', label: 'woda zimna – WC', u_mm: 2090 },
    { urn: 'demo/furniture#F2.req.water_cold', kind: 'water_cold', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [1530, 2850], height_mm: 550, status: 'to_verify', request: true, for: 'demo/furniture#F2', label: 'woda zimna – Umywalka', u_mm: 1010 },
    { urn: 'demo/furniture#F5.req.socket', kind: 'socket', room: 'demo/plan-l0#R02', surface: 'R02.S2', position: [3060, 150], height_mm: 1100, status: 'to_verify', request: true, label: 'gniazdo – Pralka', u_mm: 400 },
  ],
  status: 'to_verify',
};

export const plumbingPart = (): PlumbingPart => ({
  points: [
    { id: 'WC1', kind: 'wc', room: 'R01', host: { wall: 'S2', u: 450, from: 'end' }, height: 220, dn: 110, resolves: 'demo/furniture#F1.req.waste', status: 'project' },
    { id: 'K1', kind: 'drain', room: 'R01', host: { wall: 'S2', u: 1300, from: 'end' }, height: 500, dn: 50, label: 'Umywalka', status: 'project' },
    { id: 'CW1', kind: 'hot', room: 'R01', host: { wall: 'S2', u: 1380, from: 'end' }, height: 550, dn: 16, label: 'Umywalka', status: 'project' },
    { id: 'OP1', kind: 'shower', room: 'R01', at: [2040, 600], height: 0, dn: 50, status: 'project' },
    { id: 'PION1', kind: 'riser', room: 'R01', at: [300, 2700], medium: 'waste', dn: 110, height: 0, status: 'project' },
  ],
});

const comp = (plugin: ComponentTypePlugin, part: PlumbingPart, withReq = true): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'plumbing', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Wod-kan · Łazienka',
    parts: partRefs(plugin), settings: {}, connectors: [...fixtureConnectors(), ...(withReq ? [{ id: 'c-req', target: { port: 'requests' }, source: { component: 'furniture', port: 'requests' }, policy: 'live' as const }] : [])],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});
export const plumbingInputs = (): ResolvedInputs => ({ ...fixtureInputs(), requests: [{ connectorId: 'c-req', payload: FIXTURE_REQUESTS }] });

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'bathroom outlets with requests', component: comp(plugin, plumbingPart()), inputs: plumbingInputs() },
    { name: 'empty, requests waiting', component: comp(plugin, emptyPart()), inputs: plumbingInputs() },
    { name: 'room set only', component: comp(plugin, plumbingPart(), false), inputs: fixtureInputs(2850, { roomsOnly: true }) },
  ],
});
