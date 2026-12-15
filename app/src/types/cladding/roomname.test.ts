// INT-FIN-008: finishes over several rooms label surfaces with the room's own name ("Kitchen · Wall S1").
import { describe, expect, it } from 'vitest';
import { surfaceName, surfacesOf } from './engine';
import { demoSurfaces } from './fixtures';
import { emptyCladding } from './model';
import { listGroups } from './editor/views';

const named = (name: string | undefined, room: string) => demoSurfaces.surfaces.map(s => ({
  ...s, urn: s.urn.replace('R90', room), room: s.room.replace('R90', room), ...(name ? { roomName: name } : {}),
}));

describe('INT-FIN-008 surfaces named by room', () => {
  it('a named room always leads (one room too, #928); an unnamed room: "Room N" among several, the bare surface alone', () => {
    const set = { surfaces: [...named('Kitchen', 'R01'), ...named(undefined, 'R02')], status: 'to_verify' as const };
    const recs = surfacesOf(emptyCladding(), { surfaces: [{ connectorId: 'c', payload: set }] });
    expect(recs.find(r => r.urn.endsWith('#R01.S1'))!.name).toBe('Kitchen · Wall S1');
    expect(recs.find(r => r.urn.endsWith('#R01.F'))!.name).toBe('Kitchen · Floor');
    expect(recs.find(r => r.urn.endsWith('#R02.S1'))!.name).toBe('Room 2 · Wall S1');
    const one = surfacesOf(emptyCladding(), { surfaces: [{ connectorId: 'c', payload: { surfaces: named('Kitchen', 'R01') } }] });
    expect(one.find(r => r.urn.endsWith('#R01.S1'))!.name).toBe('Kitchen · Wall S1');
    expect(one.find(r => r.urn.endsWith('#R01.F'))!.name).toBe('Kitchen · Floor');
    // the Finishes list (and the drawing / Properties, which show the same name) of a one-room kitchen
    const rows = listGroups({ surfaces: one.map(rec => ({ rec })) } as never, []).flatMap(g => g.rows.map(r => r.label));
    expect(rows).toEqual(expect.arrayContaining(['Kitchen · Floor', 'Kitchen · Wall S1', 'Kitchen · Ceiling']));
    const bare = surfacesOf(emptyCladding(), { surfaces: [{ connectorId: 'c', payload: { surfaces: named(undefined, 'R01') } }] });
    expect(bare.find(r => r.urn.endsWith('#R01.S1'))!.name).toBe('Wall S1');
    expect(surfaceName('m#R04.S2', 'wall', true, '  ')).toBe('Room 4 · Wall S2');
  });
});
