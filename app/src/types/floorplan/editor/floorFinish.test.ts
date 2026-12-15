// INT-FIN-009 / #929: the room's floor finish read from the Finishes items (active option only) – connected to the
// plan or, as usual, only to the building model.
import { describe, expect, it } from 'vitest';
import { floorFinishOf } from './floorFinish';

const layout = (finishes: unknown[], active = 'A') => ({ options: [{ id: 'A', name: 'A', active: active === 'A' }, { id: 'B', name: 'B', active: active === 'B' }], finishes });
const fl = (surface: string, option: string, bands: unknown[]) => ({ surface, room: surface.replace(/\.F$/, ''), option, bands });

describe('INT-FIN-009 floor finish of a room', () => {
  const p = layout([
    fl('w/plan#R01.F', 'A', [{ kind: 'tiles' }]),
    fl('w/plan#R01.F', 'B', [{ kind: 'boards', finish: 'laminate' }]),
    fl('w/plan#R01.S1', 'A', [{ kind: 'paint' }]),
    fl('w/other#R02.F', 'A', [{ kind: 'carpet' }]),
  ]);
  it('reads the active option of this plan\'s room floor, with the Finishes item it comes from', () => {
    expect(floorFinishOf([{ source: 'finishes', payload: p }], 'w/plan', 'R01')).toEqual({ source: 'finishes', text: 'Tiles' });
    expect(floorFinishOf([{ source: 'finishes', payload: { ...p, options: [{ id: 'A', name: 'A', active: false }, { id: 'B', name: 'B', active: true }] } }], 'w/plan', 'R01'))
      .toEqual({ source: 'finishes', text: 'Boards – laminate' });
  });
  it('#929: a Finishes item wired only to the building model (not to the plan) still gives the finish', () => {
    const other = { source: 'empty-finishes', payload: layout([]) };
    expect(floorFinishOf([other, { source: 'kitchen-finishes', payload: p }], 'w/plan', 'R01')).toEqual({ source: 'kitchen-finishes', text: 'Tiles' });
  });
  it('a room no Finishes item covers: the first Finishes item, no text; no Finishes item: undefined', () => {
    expect(floorFinishOf([{ source: 'finishes', payload: p }], 'w/plan', 'R02')).toEqual({ source: 'finishes' });
    expect(floorFinishOf([], 'w/plan', 'R01')).toBeUndefined();
  });
});
