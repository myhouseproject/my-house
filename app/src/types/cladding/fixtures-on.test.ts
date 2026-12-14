// Fixtures on a tiled surface and grout joints close to their edges (synthetic room, no project data).
import { describe, expect, it } from 'vitest';
import { fixturesOn, type SurfaceFixture } from './engine';
import { jointsNearFixtures } from './joints';
import { boxFor, wFor } from './scene';

type Rec = Parameters<typeof fixturesOn>[0];
type Inputs = Parameters<typeof fixturesOn>[1];
const ring = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]];
const floor = { urn: 'w/p#R1.F', name: 'Floor', kind: 'floor', outline: ring(2000, 3000), frame3d: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] } } as unknown as Rec;
// wall along plan y = 0, u = +x, v = up
const wall = { urn: 'w/p#R1.S1', name: 'Wall S1', kind: 'wall', outline: ring(2000, 2600), frame3d: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] } } as unknown as Rec;
const inputs = (pls: object[]) => ({ placements: [{ payload: { placements: pls } }] }) as unknown as Inputs;

describe('fixturesOn', () => {
  const pls = [
    { urn: 'w/f#wc', label: 'WC', transform: { x_mm: 500, y_mm: 300, z_mm: 400, rotDeg: 0 }, size_mm: { w: 400, d: 540, h: 400 } },
    { urn: 'w/f#bath', label: 'Bath', transform: { x_mm: 1500, y_mm: 2000, rotDeg: 0 }, size_mm: { w: 700, d: 1700, h: 600 } },
  ];
  it('projects every footprint on the floor, hung ones dashed', () => {
    const f = fixturesOn(floor, inputs(pls));
    expect(f.map(x => x.label)).toEqual(['WC', 'Bath']);
    expect(f[0]).toMatchObject({ hung: true, u0: 300, u1: 700, v0: 30, v1: 570 });
    expect(f[1].hung).toBe(false);
  });
  it('shows on a wall only what stands against it, as width × height', () => {
    const f = fixturesOn(wall, inputs(pls));
    expect(f.map(x => x.label)).toEqual(['WC']);
    expect(f[0]).toMatchObject({ u0: 300, u1: 700, v0: 400, v1: 800 });
  });
  it('leaves out an item standing behind the wall, in the next room', () => {
    const behind = { urn: 'w/f#other', label: 'Other', transform: { x_mm: 1000, y_mm: -200, rotDeg: 0 }, size_mm: { w: 400, d: 200, h: 800 } };
    expect(fixturesOn(wall, inputs([...pls, behind])).map(x => x.label)).toEqual(['WC']);
  });
  it('shows nothing on a ceiling or without placements', () => {
    expect(fixturesOn({ ...floor, kind: 'ceiling' } as Rec, inputs(pls))).toEqual([]);
    expect(fixturesOn(floor, undefined)).toEqual([]);
  });
});

describe('jointsNearFixtures', () => {
  const piece = (u0: number, v0: number, u1: number, v1: number) => ({ full: true, shape: { outer: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] } });
  const layout = { bands: [{ pieces: [piece(0, 0, 600, 600), piece(602, 0, 1202, 600), piece(1204, 0, 1804, 600)] }] } as unknown as Parameters<typeof jointsNearFixtures>[0];
  const fx = (u0: number, u1: number, v0: number, v1: number): SurfaceFixture => ({ urn: 'w/f#x', label: 'X', outline: [], hung: false, u0, u1, v0, v1 });
  it('reports a fixture edge a few mm from a joint', () => {
    const r = jointsNearFixtures(layout, [fx(590, 900, 100, 400)]);
    expect(r).toEqual([expect.objectContaining({ edge: 'left', gap_mm: 10, at: 600 })]);
  });
  it('ignores edges that land on a joint or far from one', () => {
    expect(jointsNearFixtures(layout, [fx(600, 900, 100, 400)])).toEqual([]);
    expect(jointsNearFixtures(layout, [fx(300, 900, 100, 400)])).toEqual([]);
  });
  it('uses only the joints of the rows the fixture crosses (running bond)', () => {
    const bond = { bands: [{ pieces: [piece(0, 0, 600, 300), piece(602, 0, 1202, 300), piece(300, 302, 900, 602), piece(902, 302, 1502, 602)] }] } as unknown as Parameters<typeof jointsNearFixtures>[0];
    expect(jointsNearFixtures(bond, [fx(590, 800, 400, 500)])).toEqual([]);   // row 2 has joints at 300/900 only
    expect(jointsNearFixtures(bond, [fx(590, 800, 100, 200)])).toEqual([expect.objectContaining({ edge: 'left', at: 600 })]);
  });
  it('ignores fixture edges and joints against the surface border (finish thickness)', () => {
    const r = jointsNearFixtures(layout, [fx(15, 450, 15, 400)], 40, ring(1804, 600));
    expect(r).toEqual([]);
  });
});

describe('floor drawn from above', () => {
  it('keeps plan y for floors and flips v for walls', () => {
    expect(wFor(floor)([100, 200])).toEqual([100, 200]);
    expect(wFor(wall)([100, 200])).toEqual([100, -200]);
    expect(boxFor(floor, [0, 0, 0, 0])).toEqual([0, 0, 2000, 3000]);
    expect(boxFor(wall, [0, 0, 0, 0])).toEqual([0, -2600, 2000, 0]);
  });
});
