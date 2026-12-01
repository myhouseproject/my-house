// SYNTHETIC fixtures: the kernel-solved two-room storey (fixture-house.ts) with lights, switches, sockets and
// furniture service requests (one resolved, two open).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent, ResolvedInputs } from '../../sdk';
import { partRefs } from '../../sdk';
import { fixtureConnectors, fixtureInputs } from './fixture-house';
import { type LightingPart, PART, emptyPart } from './model';

export const FIXTURE_REQUESTS = {
  points: [
    { urn: 'demo/furniture#F5.req.socket', kind: 'socket', room: 'demo/plan-l0#R02', surface: 'R02.S2', position: [3060, 150], height_mm: 1100, status: 'to_verify', request: true, for: 'demo/furniture#F5', label: 'gniazdo – Pralka', u_mm: 400 },
    { urn: 'demo/furniture#F6.req.socket', kind: 'socket', room: 'demo/plan-l0#R02', surface: 'R02.S3', position: [5850, 650], height_mm: 300, status: 'to_verify', request: true, for: 'demo/furniture#F6', label: 'gniazdo – Łóżko', u_mm: 550 },
    { urn: 'demo/furniture#F6.req.socket2', kind: 'socket', room: 'demo/plan-l0#R02', surface: 'R02.S3', position: [5850, 2450], height_mm: 300, status: 'to_verify', request: true, for: 'demo/furniture#F6', label: 'gniazdo – Łóżko', u_mm: 2450 },
    { urn: 'demo/furniture#F1.req.waste', kind: 'waste', room: 'demo/plan-l0#R01', surface: 'R01.S2', position: [600, 2850], height_mm: 220, status: 'to_verify', request: true, for: 'demo/furniture#F1', label: 'odpływ – WC', u_mm: 1940 },
  ],
  status: 'to_verify',
};

export const lightingPart = (): LightingPart => ({
  circuits: [{ id: 'L1', name: 'Oświetlenie', kind: 'lighting', breaker_A: 10 }, { id: 'G1', name: 'Gniazda', kind: 'sockets', breaker_A: 16 }],
  points: [
    { id: 'L1', kind: 'light', room: 'R01', at: [1345, 1500], watts: 12, circuit: 'L1', ip: 'IP44', status: 'project' },
    { id: 'K1', kind: 'wall_light', room: 'R01', host: { wall: 'S2', u: 1450, from: 'end' }, height: 1900, circuit: 'L1', ip: 'IP44', status: 'project' },
    { id: 'W1', kind: 'switch', room: 'R01', host: { wall: 'S1', u: 2450, from: 'start' }, height: 1100, circuit: 'L1', controls: ['L1', 'K1'], letter: 'a', count: 2, status: 'project' },
    { id: 'L2', kind: 'light', room: 'R02', at: [4255, 1500], circuit: 'L1', status: 'project' },
    { id: 'G1', kind: 'socket', room: 'R02', host: { wall: 'S2', u: 1500, from: 'start' }, height: 300, count: 2, circuit: 'G1', status: 'project' },
    { id: 'G2', kind: 'socket', room: 'R02', host: { wall: 'S2', u: 400, from: 'start' }, height: 1100, circuit: 'G1', label: 'Pralka', resolves: 'demo/furniture#F5.req.socket', status: 'project' },
    { id: 'D1', kind: 'data', room: 'R02', host: { wall: 'S2', u: 1800, from: 'start' }, height: 300, status: 'project' },
  ],
});

const comp = (plugin: ComponentTypePlugin, part: LightingPart, withReq = true): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'lighting', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Elektryka · Parter',
    parts: partRefs(plugin), settings: {}, connectors: [...fixtureConnectors(), ...(withReq ? [{ id: 'c-req', target: { port: 'requests' }, source: { component: 'furniture', port: 'requests' }, policy: 'live' as const }] : [])],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { [PART]: part as unknown as LoadedComponent['parts'][string] },
});
export const lightingInputs = (): ResolvedInputs => ({ ...fixtureInputs(), requests: [{ connectorId: 'c-req', payload: FIXTURE_REQUESTS }] });

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'two rooms with switching, circuits and requests', component: comp(plugin, lightingPart()), inputs: lightingInputs() },
    { name: 'empty, requests waiting', component: comp(plugin, emptyPart()), inputs: lightingInputs() },
    { name: 'room set only', component: comp(plugin, lightingPart(), false), inputs: fixtureInputs(2850, { roomsOnly: true }) },
  ],
});
