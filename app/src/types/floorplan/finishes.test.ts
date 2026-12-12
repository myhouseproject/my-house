import { describe, expect, it } from 'vitest';
import { floorTilesOf } from './finishes';

const sq = (x: number, y: number): [number, number][] => [[x, y], [x + 600, y], [x + 600, y + 600], [x, y + 600]];
const layout = (room: string, surface: string, option = 'A') => ({ room, surface, option, pieces: [{ outline: sq(0, 0) }, { outline: sq(600, 0) }] });

describe('floor tiles on the floor plan', () => {
  it('draws the active option of floors in rooms of this plan only', () => {
    const inputs = { finishes: [{ payload: { options: [{ id: 'A', active: false }, { id: 'B', active: true }], finishes: [
      layout('w/plan#R1', 'w/plan#R1.F', 'B'), layout('w/plan#R1', 'w/plan#R1.F', 'A'),   // only B is active
      layout('w/plan#R1', 'w/plan#R1.S1', 'B'),                                           // a wall
      layout('w/upper#R101', 'w/upper#R101.F', 'B'),                                      // another storey
    ] } }] } as never;
    const t = floorTilesOf(inputs, 'w/plan');
    expect(t.map(x => x.surface)).toEqual(['w/plan#R1.F']);
    expect(t[0].pieces).toHaveLength(2);
  });

  it("moves the pieces from the floor's own frame (origin at N1) into the plan", () => {
    const inputs = { finishes: [{ payload: { finishes: [layout('w/plan#R1', 'w/plan#R1.F')] } }] } as never;
    const t = floorTilesOf(inputs, 'w/plan', [{ urn: 'R1.F', frame: { origin: [4940, 150, 0] } }]);
    expect(t[0].pieces[0][0]).toEqual([4940, 150]);
    expect(floorTilesOf(inputs, 'w/plan', [{ urn: 'R2.F', frame: { origin: [0, 0, 0] } }])).toEqual([]);   // not on this plan
  });
});
