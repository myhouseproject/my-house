// #856: the room picker in Templates names a renumbered room by the number the plan shows.
import { describe, expect, it } from 'vitest';
import { roomsOf } from './typeTemplates';

describe('roomsOf (#856)', () => {
  it('a room created as R01 and renumbered to 7 reads R07; the id stays the value', () => {
    const state = { components: { plan: { component: { id: 'plan', type: { id: 'myhouse.floorplan' }, lifecycle: {} } } } } as never;
    const registry = { get: () => ({ manifest: { ports: { outputs: [{ name: 'rooms', contract: 'RoomSet@1.3.0' }] } } }) } as never;
    const outputs = { plan: { rooms: { rooms: [{ urn: 'w/plan#R01', id: 'R01', number: 7, name: 'Bathroom' }, { urn: 'w/plan#R02', id: 'R02', name: 'Hall' }] } } };
    expect(roomsOf(state, outputs, registry).map(r => [r.id, r.code, r.name])).toEqual([['R01', 'R07', 'Bathroom'], ['R02', 'R02', 'Hall']]);
  });
});
