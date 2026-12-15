import { describe, expect, it } from 'vitest';
import { faceOfWall, roomWalls, selectedRoom, stepWall, topWall, type ViewSurface } from './wallViews';

// a 4 × 3 m room R1 (plan y down, as on screen), walls S1…S4 clockwise from the top wall, each face's frame on its base line
const wall = (n: number, o: [number, number], u: [number, number], w: number): ViewSurface => ({
  urn: `ws/model#R1.S${n}`, room: 'ws/model#R1', kind: 'wall', polygon2d: [[0, 0], [w, 0], [w, 2700], [0, 2700]], frame3d: { origin: [o[0], o[1], 0], u: [u[0], u[1], 0], v: [0, 0, 1] },
});
const faces = [wall(2, [4000, 0], [0, 1], 3000), wall(1, [0, 0], [1, 0], 4000), wall(3, [4000, 3000], [-1, 0], 4000), wall(4, [0, 3000], [0, -1], 3000)];
const rooms = [{ urn: 'ws/plan#R1', name: 'Kitchen', polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]] as [number, number][] }];

describe('wall views (#826, #827)', () => {
  it('lists a room\'s walls in S order, which is clockwise on the plan', () => {
    expect(roomWalls(faces, 'ws/plan#R1').map(s => s.urn.split('.').pop())).toEqual(['S1', 'S2', 'S3', 'S4']);
  });
  it('with no wall clicked the walk starts at the top wall; ties go to the leftmost', () => {
    const w = roomWalls(faces, 'R1');
    expect(w[topWall(w)].urn).toMatch(/S1$/);
    const twoTops = [wall(1, [2000, 0], [1, 0], 1000), wall(2, [0, 0], [1, 0], 1000)];
    expect(topWall(twoTops)).toBe(1);
  });
  it('next is clockwise and previous anticlockwise, wrapping round', () => {
    expect(stepWall(4, 3, 1)).toBe(0);
    expect(stepWall(4, 0, -1)).toBe(3);
  });
  it('a clicked floor-plan wall maps to the room face on it, and the room follows the face', () => {
    const walls = [{ urn: 'ws/plan#W7', footprint: [[3990, -100], [4100, -100], [4100, 3100], [3990, 3100]] as [number, number][] }];
    const f = faceOfWall(walls, faces, ['ws/plan#W7']);
    expect(f?.urn).toMatch(/S2$/);
    expect(selectedRoom(rooms, ['ws/plan#W7'], f)?.name).toBe('Kitchen');
    expect(faceOfWall(walls, faces, ['ws/plan#W8'])).toBeUndefined();
  });
  it('a selected room is found by its id whichever item named it', () => {
    expect(selectedRoom(rooms, ['other/model#R1'])?.name).toBe('Kitchen');
    expect(selectedRoom(rooms, [])).toBeUndefined();
  });
});
