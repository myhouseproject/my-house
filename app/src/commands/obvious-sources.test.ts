// Interiors and deliverables inputs connect from their obvious sources (architect walkthrough: "bathroom ← plan" and
// "schedule table → sheet" looked like silent failures). Every pair below must pass the structural connect check;
// a refusal must carry a Polish message.
import { describe, expect, it } from 'vitest';
import type { ProjectState } from '../core/model';
import { createRegistry } from '../sdk';
import { BUILTIN_TYPES } from '../sdk/catalog';
import { checkConnect } from './core';

const registry = createRegistry(BUILTIN_TYPES);
const comp = (id: string, type: string, connectors: unknown[] = []) => ({ component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1' }, name: id, parts: [], settings: {}, connectors, lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'u' }, modified: { at: '2026-01-01T00:00:00Z', by: 'u' } } }, parts: {} });
const TYPES: Record<string, string> = { plan: 'myhouse.floorplan', model: 'myhouse.model', section: 'myhouse.section', schedule: 'myhouse.schedule', lib: 'myhouse.library', bath: 'myhouse.bathroom', kitchen: 'myhouse.kitchen', room: 'myhouse.room', clad: 'myhouse.cladding', sheet: 'myhouse.sheet' };
const state = (extra: Record<string, ReturnType<typeof comp>> = {}) => ({
  workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] },
  components: { ...Object.fromEntries(Object.entries(TYPES).map(([id, t]) => [id, comp(id, t)])), ...extra },
}) as unknown as ProjectState;

const PAIRS: [string, string, string, string][] = [
  ['bath', 'rooms', 'plan', 'rooms'], ['bath', 'rooms', 'model', 'rooms'], ['bath', 'level', 'plan', 'level'], ['bath', 'surfaces', 'model', 'surfaces'], ['bath', 'layout', 'clad', 'layout'],
  ['kitchen', 'rooms', 'plan', 'rooms'], ['kitchen', 'rooms', 'model', 'rooms'],
  ['room', 'rooms', 'plan', 'rooms'], ['room', 'surfaces', 'model', 'surfaces'],
  ['clad', 'surfaces', 'model', 'surfaces'], ['clad', 'products', 'lib', 'products'],
  ['sheet', 'view', 'section', 'view'], ['sheet', 'view', 'section', 'elevations'], ['sheet', 'table', 'schedule', 'table'], ['sheet', 'finishes', 'clad', 'layout'], ['sheet', 'surfaces', 'model', 'surfaces'],
  ['plan', 'wallTypes', 'lib', 'types'],
];

describe('obvious sources connect (interiors, sheets, library)', () => {
  for (const [t, tp, s, sp] of PAIRS) it(`${t}.${tp} ← ${s}.${sp}`, () => {
    const r = checkConnect(state(), t, { id: 'k', target: { port: tp }, source: { component: s, port: sp }, policy: 'live' }, { registry } as never);
    expect(r.reason ?? 'ok').toBe('ok');
  });
  it('a second room source for the bathroom is refused with a Polish message (not silently)', () => {
    const st = state({ bath: comp('bath', 'myhouse.bathroom', [{ id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'model', port: 'rooms' }, policy: 'live' }]) });
    const r = checkConnect(st, 'bath', { id: 'k', target: { port: 'rooms' }, source: { component: 'plan', port: 'rooms' }, policy: 'live' }, { registry } as never);
    expect(r.ok).toBe(false);
    expect(r.reasonPl).toMatch(/tylko jedno połączenie/);
  });
});
