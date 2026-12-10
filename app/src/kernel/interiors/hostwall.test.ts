// Building item 5: hosted items keep their wall when the room's surface labels shift (a wall jog adds a surface).
import { describe, expect, it } from 'vitest';
import { hostWall, type RoomGeo, type WallGeo } from './kit';

const wall = (id: string, host: string | undefined, a: [number, number], b: [number, number]): WallGeo => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { id, surface: `R01.${id}`, a, b, length: L, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n: [0, 1], corners: ['N1', 'N2'], ...(host ? { host } : {}) };
};
const room = (walls: WallGeo[]): RoomGeo => ({ id: 'R01', urn: 'w/plan#R01', number: 1, name: 'Bath', level: 'L0', polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], clearHeight: 2600, clearHeightKnown: true, corners: [], walls, openings: [], elevation: 0, source: 'solution' });

describe('hostWall – stable wall references', () => {
  const before = room([wall('S1', 'Z01', [0, 0], [4000, 0]), wall('S2', 'Z02', [4000, 0], [4000, 3000]), wall('S3', 'Z03', [4000, 3000], [0, 3000])]);
  // a jog in Z01 splits the bottom face: every label after it moves up by one
  const after = room([wall('S1', 'Z01', [0, 0], [2000, 0]), wall('S2', 'Z09', [2000, 0], [2000, 300]), wall('S3', 'Z01b', [2000, 300], [4000, 300]), wall('S4', 'Z02', [4000, 300], [4000, 3000]), wall('S5', 'Z03', [4000, 3000], [0, 3000])]);
  it('the wall id wins over a shifted label', () => {
    expect(hostWall(before, 'S2', 'Z02')?.id).toBe('S2');
    expect(hostWall(after, 'S2', 'Z02')?.id).toBe('S4');
  });
  it('without a wall id (older items) or when the wall is gone, the label decides', () => {
    expect(hostWall(after, 'S2')?.id).toBe('S2');
    expect(hostWall(after, 'S3', 'Z77')?.id).toBe('S3');
  });
  it('two faces of one wall in the room: the label picks between them', () => {
    const two = room([wall('S1', 'Z01', [0, 0], [1000, 0]), wall('S2', 'Z05', [1000, 0], [1000, 500]), wall('S3', 'Z01', [1000, 500], [4000, 500])]);
    expect(hostWall(two, 'S3', 'Z01')?.id).toBe('S3');
    expect(hostWall(two, 'S9', 'Z01')?.id).toBe('S1');
  });
});
