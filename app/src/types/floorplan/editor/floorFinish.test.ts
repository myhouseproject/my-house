// INT-FIN-009: the room's floor finish read from the connected Finishes item (active option only).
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
  it('reads the active option of this plan\'s room floor, with the Finishes connector', () => {
    expect(floorFinishOf({ finishes: [{ connectorId: 'c-fin', payload: p }] }, 'w/plan', 'R01')).toEqual({ connectorId: 'c-fin', text: 'Tiles' });
    expect(floorFinishOf({ finishes: [{ connectorId: 'c-fin', payload: { ...p, options: [{ id: 'A', name: 'A', active: false }, { id: 'B', name: 'B', active: true }] } }] }, 'w/plan', 'R01'))
      .toEqual({ connectorId: 'c-fin', text: 'Boards – laminate' });
  });
  it('a room no Finishes item covers: the first connected Finishes item, no text; nothing connected: undefined', () => {
    expect(floorFinishOf({ finishes: [{ connectorId: 'c-fin', payload: p }] }, 'w/plan', 'R02')).toEqual({ connectorId: 'c-fin' });
    expect(floorFinishOf({}, 'w/plan', 'R01')).toBeUndefined();
  });
});
