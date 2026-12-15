// INT-FIN-008: finishes over several rooms label surfaces with the room's own name ("Kitchen · Wall S1").
import { describe, expect, it } from 'vitest';
import { surfaceName, surfacesOf } from './engine';
import { demoSurfaces } from './fixtures';
import { emptyCladding } from './model';

const named = (name: string | undefined, room: string) => demoSurfaces.surfaces.map(s => ({
  ...s, urn: s.urn.replace('R90', room), room: s.room.replace('R90', room), ...(name ? { roomName: name } : {}),
}));

describe('INT-FIN-008 surfaces named by room', () => {
  it('several rooms: "Kitchen · Wall S1"; an unnamed room keeps "Room N"; one room: just the surface', () => {
    const set = { surfaces: [...named('Kitchen', 'R01'), ...named(undefined, 'R02')], status: 'to_verify' as const };
    const recs = surfacesOf(emptyCladding(), { surfaces: [{ connectorId: 'c', payload: set }] });
    expect(recs.find(r => r.urn.endsWith('#R01.S1'))!.name).toBe('Kitchen · Wall S1');
    expect(recs.find(r => r.urn.endsWith('#R01.F'))!.name).toBe('Kitchen · Floor');
    expect(recs.find(r => r.urn.endsWith('#R02.S1'))!.name).toBe('Room 2 · Wall S1');
    const one = surfacesOf(emptyCladding(), { surfaces: [{ connectorId: 'c', payload: { surfaces: named('Kitchen', 'R01') } }] });
    expect(one.find(r => r.urn.endsWith('#R01.S1'))!.name).toBe('Wall S1');
    expect(surfaceName('m#R04.S2', 'wall', true, '  ')).toBe('Room 4 · Wall S2');
  });
});
