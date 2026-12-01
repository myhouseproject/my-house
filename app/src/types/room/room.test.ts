import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import room from './index';
import type { RoomSheet } from './model';

describe('room sheet', () => {
  it('selects by id or URN, defaults to the first room', async () => {
    const [sel, def] = (await room.fixtures!()).cases;
    const a = computeOutput(room, sel.component, 'room', sel.inputs) as RoomSheet;
    expect(a.room).toMatchObject({ id: 'R02', area_m2: 21.603, grossWall_m2: 49.348 });
    expect(a.room!.netWall_m2).toBeCloseTo(49.348 - 1.845 - 1.8, 3);
    expect(a.walls.map(w => w.length_mm)).toEqual([5700, 3790, 5700, 3790]);
    expect(a.status).toBe('to_verify');
    const byUrn = computeOutput(room, { ...sel.component, parts: { 'room.yaml': { room: 'demo/plan-l0#R02' } } }, 'room', sel.inputs) as RoomSheet;
    expect(byUrn.room!.id).toBe('R02');
    expect((computeOutput(room, def.component, 'room', def.inputs) as RoomSheet).room!.id).toBe('R01');
  });
});
