// Boundary distances (WT 2026 § 11–12) on synthetic plots – per wall, both ways, side roles, exceptions, the simulated
// "move away" fix (code review of S4b). Coordinates are invented; no real plots.
import { describe, expect, it } from 'vitest';
import type { XY } from '../../contracts/geo';
import { facadesOf } from './compute';
import { placementCheck, type Wall } from './boundary';
import { siteProblems } from './checks';
import { SitePartSchema, type SitePart } from './model';
import { plotBalance } from './ui/balance';

// rotation 90: plan x → east, plan y → south; PCS (x, y) mm ↔ grid (E0 + x/1000, N0 − y/1000)
const E0 = 500000, N0 = 460000;
const toGrid = (q: XY): XY => [E0 + q[0] / 1000, N0 - q[1] / 1000];
const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Wall rectangle along a line (outer face on the given side), 300 mm thick. */
const wall = (a: XY, b: XY, openings: boolean | null): Wall => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = (-dy / L) * 300, ny = (dx / L) * 300;
  return { footprint: [a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], openings };
};
const site = (plotPcs: XY[], o: { roles?: ('neighbour' | 'road' | null)[]; setbacks?: SitePart['setbacks']; zoning?: boolean } = {}): SitePart => SitePartSchema.parse({
  geo: { crs: 'EPSG:2180', origin: { e: E0, n: N0, h: 100 }, rotationDeg: 90 },
  parcels: [{ id: 'p1', crs: 'EPSG:2180', outline: plotPcs.map(toGrid), role: 'own', status: 'measured', ...(o.roles ? { edgeRoles: o.roles } : {}) }],
  setbacks: o.setbacks ?? [],
  zoning: o.zoning ? [{ id: 'z1', title: 'Local plan', text: 'synthetic', attrs: {} }] : [],
});
/** Four walls of a rectangle house (outer faces = the rectangle); openings per side [top y0, right x1, bottom y1, left x0]. */
const house = (x0: number, y0: number, x1: number, y1: number, ops: [boolean | null, boolean | null, boolean | null, boolean | null]): Wall[] => [
  wall([x0, y0], [x1, y0], ops[0]), wall([x1, y0], [x1, y1], ops[1]), wall([x1, y1], [x0, y1], ops[2]), wall([x0, y1], [x0, y0], ops[3]),
];
const edge = (c: ReturnType<typeof placementCheck>, i: number) => c.edges.find(e => e.edge === i)!;

describe('per wall, not nearest vertex', () => {
  // 40 × 40 m plot; side 0 is y = 0 (top), side 3 is x = 0 (left)
  const plot = rect(0, 0, 40000, 40000);
  it('stepped façade: a blank wall at 3.2 m and a windowed wall at 4.5 m facing the same side → no remark', () => {
    // L-shaped house: the left part steps forward (blank wall, y = 3200), the right part with windows sits at y = 4500
    const walls = [wall([10000, 3200], [16000, 3200], false), wall([16000, 4500], [26000, 4500], true), wall([16000, 3200], [16000, 4500], false),
      wall([26000, 4500], [26000, 15000], false), wall([26000, 15000], [10000, 15000], false), wall([10000, 15000], [10000, 3200], false)];
    const fp: XY[] = [[10000, 3200], [16000, 3200], [16000, 4500], [26000, 4500], [26000, 15000], [10000, 15000]];
    const c = placementCheck(site(plot, { zoning: true }), fp, walls);
    expect(edge(c, 0)).toMatchObject({ distance_mm: 3200, warn: false });
  });
  it('the windowed wall at 3.5 m is reported (worst per side), with its own distance', () => {
    const walls = house(10000, 3500, 25000, 15000, [true, false, false, false]);
    const c = placementCheck(site(plot, { zoning: true }), rect(10000, 3500, 25000, 15000), walls);
    expect(edge(c, 0)).toMatchObject({ warn: true, rule: 'openings', required_mm: 4000, wall_mm: 3500, shortfall_mm: 500, consider: null });
  });
  it('a wall with windows that does not face the side counts as blank for it (rotated / perpendicular walls)', () => {
    const walls = house(10000, 3500, 25000, 15000, [false, false, false, true]);   // windows only in the left wall (x = 10000)
    const c = placementCheck(site(plot, { zoning: true }), rect(10000, 3500, 25000, 15000), walls);
    expect(edge(c, 0)).toMatchObject({ warn: false, rule: 'blank' });
  });
});

describe('openings belong to their host wall', () => {
  it('a narrow window in a thick wall (outline wider than long) still marks its host wall', () => {
    const lv = { level: { id: 'L0' }, walls: [
      { urn: 'w/p#N', footprint: rect(0, 0, 12000, 450), z_top_mm: 2800, kind: 'wall_core' },
      { urn: 'w/p#E', footprint: rect(11550, 0, 12000, 9000), z_top_mm: 2800, kind: 'wall_core' },
    ], openings: [{ type: 'window' as const, host: 'w/p#N', footprint: rect(5000, 0, 5250, 450) }] };   // 250 wide, 450 deep
    const f = facadesOf([lv]);
    expect(f.map(x => x.openings)).toEqual([true, false]);
    expect(facadesOf([{ ...lv, openings: undefined }]).every(x => x.openings === null)).toBe(true);   // no window data
  });
});

describe('distances both ways', () => {
  it('a reflex plot corner pointing at the middle of a wall is measured (plot vertex → wall)', () => {
    // a spike rises from the top side to (20000, 15000); the house's top wall runs 2 m above the tip
    const plot: XY[] = [[0, 0], [18000, 0], [20000, 15000], [22000, 0], [40000, 0], [40000, 40000], [0, 40000]];
    const walls = house(10000, 17000, 30000, 25000, [true, true, true, true]);
    const c = placementCheck(site(plot), rect(10000, 17000, 30000, 25000), walls);
    expect(Math.min(edge(c, 1).distance_mm, edge(c, 2).distance_mm)).toBe(2000);
    expect(edge(c, 1).near[1][0]).toBeCloseTo(20000, 6); expect(edge(c, 1).near[1][1]).toBeCloseTo(15000, 6);
    expect(c.outside).toBe(false);
  });
});

describe('side roles and exceptions', () => {
  const plot = rect(0, 0, 30000, 40000);
  const walls = (y0: number) => house(8000, y0, 22000, 16000, [false, true, true, true]);
  it('a road side has no WT minimum; its setback line still counts', () => {
    expect(edge(placementCheck(site(plot, { roles: ['road', null, null, null], zoning: true }), rect(8000, 2000, 22000, 16000), walls(2000)), 0)).toMatchObject({ role: 'road', warn: false, rule: 'none' });
    const sb = placementCheck(site(plot, { roles: ['road'], zoning: true, setbacks: [{ id: 's1', parcel: 'p1', distance_mm: 6000, edges: [0] }] }), rect(8000, 2000, 22000, 16000), walls(2000));
    expect(edge(sb, 0)).toMatchObject({ warn: true, rule: 'setback', required_mm: 6000 });
  });
  it('local plan allowance: a blank wall at 1.6 m or on the boundary is fine, at 1.0 m it is not; never "outside"', () => {
    const allow = [{ id: 'a1', parcel: 'p1', distance_mm: 1500, edges: [0], kind: 'allowance' as const }];
    expect(edge(placementCheck(site(plot, { setbacks: allow, zoning: true }), rect(8000, 1600, 22000, 16000), walls(1600)), 0)).toMatchObject({ warn: false, exception: 'allowance' });
    expect(edge(placementCheck(site(plot, { setbacks: allow, zoning: true }), rect(8000, 1000, 22000, 16000), walls(1000)), 0)).toMatchObject({ warn: true, consider: null });
    const on = placementCheck(site(plot, { setbacks: [{ ...allow[0], distance_mm: 0 }], zoning: true }), rect(8000, 0, 22000, 16000), walls(0));
    expect(on.outside).toBe(false);
    expect(edge(on, 0)).toMatchObject({ warn: false, onBoundary: true });
  });
  it('without local plan data a blank wall at 2 m is "To consider", with local plan data it is "To fix"', () => {
    expect(edge(placementCheck(site(plot), rect(8000, 2000, 22000, 16000), walls(2000)), 0).consider).toMatch(/local plan/);
    expect(edge(placementCheck(site(plot, { zoning: true }), rect(8000, 2000, 22000, 16000), walls(2000)), 0)).toMatchObject({ warn: true, consider: null });
  });
  it('plot ≤ 16 m wide along the road side: a blank side wall at 1.5 m is allowed; unmarked road → only "To consider"', () => {
    const narrow = rect(0, 0, 15000, 40000);   // road along the top side (15 m)
    const side = [wall([1500, 20000], [1500, 8000], false), wall([1500, 8000], [11000, 8000], true), wall([11000, 8000], [11000, 20000], false), wall([11000, 20000], [1500, 20000], true)];
    const fp = rect(1500, 8000, 11000, 20000);
    const marked = placementCheck(site(narrow, { roles: ['road', null, null, null], zoning: true }), fp, side);
    expect(marked.frontWidth_mm).toBe(15000);
    expect(edge(marked, 3)).toMatchObject({ warn: false, exception: 'narrow' });
    expect(edge(placementCheck(site(narrow, { zoning: true }), fp, side), 3)).toMatchObject({ warn: true, consider: expect.stringMatching(/16 m wide/) });
  });
  it('no 16 × 16 m square on the plot: a blank wall at 2 m is "To consider", a windowed wall below 4 m stays "To fix"', () => {
    // 17 × 15 m, road along the 17 m top side (not ≤ 16 m wide, local plan known): only (c) could excuse the blank wall
    const small = rect(0, 0, 17000, 15000), fp = rect(2000, 6000, 13000, 12000), o = { zoning: true, roles: ['road', null, null, null] as ('road' | null)[] };
    const blank = placementCheck(site(small, o), fp, house(2000, 6000, 13000, 12000, [false, false, false, false]));
    expect(blank.noSquare16).toBe(true);
    expect(edge(blank, 3)).toMatchObject({ warn: true, rule: 'blank', consider: expect.stringMatching(/16 × 16/) });
    const windowed = placementCheck(site(small, o), fp, house(2000, 6000, 13000, 12000, [true, true, true, true]));
    expect(edge(windowed, 3)).toMatchObject({ warn: true, rule: 'openings', consider: null });
    // the e2e plot (13 × 30 m, house 10 m wide → 1.5 m and less to the side boundaries): below 1.5 m no exception at all
    const tiny = rect(0, 0, 13000, 30000);
    const e2e = placementCheck(site(tiny, { zoning: true }), rect(1300, 8000, 11700, 16000), house(1300, 8000, 11700, 16000, [false, false, false, false]));
    expect(edge(e2e, 3)).toMatchObject({ warn: true, consider: null });
  });
});

describe('remarks and the simulated "move away" fix', () => {
  it('fix offered only when it clears the side without a new warning', () => {
    const plot = rect(0, 0, 40000, 40000), fp = rect(10000, 3000, 25000, 15000), w = house(10000, 3000, 25000, 15000, [true, true, true, true]);
    const ps = siteProblems(site(plot, { zoning: true }), 'site', fp, { ws: 'w', walls: w });
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ id: 'site.boundary.p1.0', severity: 'warning', basis: { kind: 'regulation' } });
    // moving south in PCS (+y) = moving south in the grid (dn < 0)
    expect(ps[0].fix?.command.payload).toMatchObject({ de: 0, dn: -1.004 });
  });
  it('a plot too narrow for both minimum distances: no fix, the remark says so', () => {
    const plot = rect(0, 0, 18000, 40000), fp = rect(1500, 8000, 16500, 20000), w = house(1500, 8000, 16500, 20000, [true, true, true, true]);
    const ps = siteProblems(site(plot, { zoning: true, roles: ['road', null, null, null] }), 'site', fp, { ws: 'w', walls: w });
    const left = ps.find(p => p.id === 'site.boundary.p1.3')!;
    expect(left.fix).toBeUndefined();
    expect(typeof left.text === 'object' && left.text.en).toMatch(/too narrow for both minimum distances/);
  });
  it('plot balance: the state follows any failing side and shows the worst violation', () => {
    const plot = rect(0, 0, 40000, 40000), fp = rect(10000, 3500, 37000, 15000);
    const c = placementCheck(site(plot, { zoning: true }), fp, house(10000, 3500, 37000, 15000, [false, true, false, false]));
    const row = plotBalance(plot, fp, c.edges).find(r => r.id === 'nearest')!;
    expect(row).toMatchObject({ label: 'Too close: boundary 2', value: '3.00 m', tone: 'warn' });   // windowed right wall 3 m < 4 m
  });
});

describe('acceptance-5 minors 2–3: labels state the rule applied, rotation and rounding', () => {
  it('a windowed wall facing the side governs the label even when a blank wall is as near', () => {
    // south wall (facing side 1) has windows, the side walls have none
    const plot = rect(0, 0, 40000, 40000), fp = rect(10000, 5000, 25000, 15000), w = house(10000, 5000, 25000, 15000, [true, false, false, false]);
    const c = placementCheck(site(plot, { zoning: true }), fp, w);
    expect(c.edges[0]).toMatchObject({ rule: 'openings', required_mm: 4000, warn: false, wall_mm: 5000 });
  });
  it('Basic rotation: an unrotated building (x-axis east) reads 0°; distances that meet the minimum round down', async () => {
    const { basicRotation, distM } = await import('./ui/PropsPane');
    expect(basicRotation(90)).toBe(0);
    expect(basicRotation(100)).toBe(10);
    expect(basicRotation(80)).toBe(-10);
    expect(distM(4004, 4000)).toBe('4.00');
    expect(distM(3996, 4000)).toBe('3.99');
    expect(distM(3990, 4000)).toBe('3.99');
    expect(distM(5237, 4000)).toBe('5.23');
  });
});

describe('Check and Properties round distances the same way (acceptance-5 review)', () => {
  it('3.996 m reads 3.99 m in the Check title, as in the Properties pane', async () => {
    const { distM } = await import('./ui/PropsPane');
    const plot = rect(0, 0, 40000, 40000), fp = rect(10000, 3996, 25000, 15000), w = house(10000, 3996, 25000, 15000, [true, true, true, true]);
    const ps = siteProblems(site(plot, { zoning: true }), 'site', fp, { ws: 'w', walls: w });
    expect(ps[0].message).toContain(`Building ${distM(3996, 4000)} m from boundary 1`);
    expect(distM(3996, 4000)).toBe('3.99');
  });
});
