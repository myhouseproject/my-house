// Tile engine: unit, property and performance tests on synthetic surfaces.
import { describe, expect, it } from 'vitest';
import type { P, Ring, Shape } from './geom';
import { difference, inShape, keyhole, rect, shapeArea, shapesArea, signedArea, union } from './geom';
import { BUILTIN_PATTERNS, latticeCovers, latticeFor } from './patterns';
import type { BandSpec, Piece } from './layout';
import { cutList, layoutBand, layoutSurface, minCutFor, surfaceRegion, visibleTile } from './layout';
import { assignReuse, groutRate, paintQuantity, skirtingQuantity, tileQuantity } from './quantities';
import { optimiseOrigin, scoreBand } from './optimise';

const band = (over: Partial<BandSpec> = {}): BandSpec => ({ id: 'B1', kind: 'tiles', product: 't', from_mm: -1e9, to_mm: 1e9, tile: { length_mm: 598, width_mm: 298 }, joint_mm: 2, pattern: 'grid', origin: [0, 0], ...over });
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sumArea = (ps: readonly Piece[]) => ps.reduce((a, p) => a + p.area_mm2, 0);

/** No two pieces overlap: every sampled point lies in at most one piece; points of the region lie in exactly one. */
function coverCheck(region: Shape[], pieces: Piece[], r: () => number, samples = 400) {
  const b = region.flatMap(s => s.outer).reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < samples; i++) {
    const p: P = [b[0] + r() * (b[2] - b[0]), b[1] + r() * (b[3] - b[1])];
    const n = pieces.filter(q => inShape(p, q.shape)).length;
    const inside = region.some(s => inShape(p, s));
    expect(n, `point ${p} in ${n} pieces`).toBe(inside ? 1 : 0);
  }
}

describe('geometry', () => {
  it('difference handles an opening that touches the outline (door at the floor edge)', () => {
    const r = difference(rect(0, 0, 2680, 2865), [rect(700, 0, 1700, 2100)]);
    expect(r).toHaveLength(1);
    expect(r[0].holes).toHaveLength(0);
    expect(shapesArea(r)).toBeCloseTo(2680 * 2865 - 1000 * 2100, 6);
  });
  it('difference keeps an inner opening as a hole and merges overlapping openings', () => {
    const r = difference(rect(0, 0, 3000, 2500), [rect(500, 1000, 1500, 2000), rect(1400, 1200, 2000, 1800)]);
    expect(r[0].holes).toHaveLength(1);
    expect(shapesArea(r)).toBeCloseTo(3000 * 2500 - 1000 * 1000 - 500 * 600, 6);
  });
  it('union merges abutting rectangles (legacy sub-surfaces of one wall)', () => {
    const u = union([{ outer: rect(15, 0, 2319.2, 1200), holes: [] }, { outer: rect(15, 1200, 2319.2, 2865), holes: [] }, { outer: rect(2319.2, 0, 4250, 2865), holes: [] }]);
    expect(u).toHaveLength(1);
    expect(u[0].outer).toHaveLength(4);
  });
  it('keyhole keeps the area of a shape with holes', () => {
    const s: Shape = { outer: rect(0, 0, 1000, 1000), holes: [[[200, 200], [200, 400], [400, 400], [400, 200]], [[600, 600], [600, 700], [700, 700], [700, 600]]] };
    expect(Math.abs(signedArea(keyhole(s)))).toBeCloseTo(shapeArea(s), 6);
  });
});

describe('patterns', () => {
  it('every built-in pattern tiles the plane (motif area = unit cell area)', () => {
    for (const p of BUILTIN_PATTERNS) for (const [L, W] of [[1200, 600], [600, 300], [600, 600], [900, 300]]) {
      if (p.id === 'basketweave' && L !== 2 * W) continue;     // basketweave needs L = 2W
      expect(latticeCovers(latticeFor(p, L, W)), `${p.id} ${L}x${W}`).toBe(true);
    }
  });
  it('minimum cut: ⅓ tile or 200 mm, whichever is smaller (configurable)', () => {
    expect(minCutFor(1200)).toBe(200);
    expect(minCutFor(300)).toBe(100);
    expect(minCutFor(1200, { mm: 150 })).toBe(150);
    expect(minCutFor(600, { fraction: 0.5 })).toBe(300);
  });
});

describe('layout – exact cases', () => {
  it('grid on a 2400 × 1200 wall with 598 × 298 tiles + 2 mm joint: 4 × 4 full tiles', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 2400, 1200) }), band());
    expect(l.fullCells).toBe(16);
    expect(l.cutCells).toBe(0);
    expect(l.pieces.map(p => p.id)).toContain('r0c0');
  });
  it('a 150 mm strip on the right is a small cut (net 149 mm < 200 mm and < ⅓ × 598)', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 1350, 600) }), band());
    const cuts = l.pieces.filter(p => !p.full);
    expect(cuts).toHaveLength(2);
    expect(cuts.every(p => p.small && p.kind === 'straight' && p.cutAxes[0] && !p.cutAxes[1])).toBe(true);
    expect(cuts[0].cellDims[0]).toBeCloseTo(150, 6);
    expect(cuts[0].cutDims[0]).toBeCloseTo(149, 6);           // the tiler cuts 149 mm (half a joint on the inner side)
  });
  it('a cell straddling a narrow pier between two openings gives two parts of one tile', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 1200, 600), holes: [rect(100, 0, 500, 600), rect(560, 0, 1100, 600)] }), band({ tile: { length_mm: 1198, width_mm: 598 } }));
    const parts = l.pieces.filter(p => p.cell === 'r0c0');
    expect(parts).toHaveLength(3);
    expect(parts[1].reuseOf).toBe('r0c0');
    expect(l.cutCells).toBe(1);
  });
  it('an L-shaped and a notched piece are classified', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 600, 300), holes: [rect(400, 150, 700, 400), rect(100, 100, 150, 150)] }), band());
    expect(l.pieces[0].kind).toBe('notch');
    const l2 = layoutBand(surfaceRegion({ outline: rect(0, 0, 600, 300), holes: [rect(400, 150, 700, 400)] }), band());
    expect(l2.pieces[0].kind).toBe('L');
  });
  it('vertical orientation stands the tiles (rows stay horizontal, legacy meaning)', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 900, 1200) }), band({ orientation: 'vertical' }));
    expect(l.fullCells).toBe(6);
    expect(l.pieces[0].rotated).toBe(true);
  });
  it('bands: tiles to 2400, paint above', () => {
    const s = layoutSurface({ id: 'S1', outline: rect(0, 0, 2400, 2800) }, [band({ to_mm: 2400 }), { id: 'B2', kind: 'paint', from_mm: 2400, to_mm: 1e9 }]);
    expect(s.bands[0].area_mm2).toBeCloseTo(2400 * 2400, 3);
    expect(s.bands[1].area_mm2).toBeCloseTo(2400 * 400, 3);
    expect(s.bands[1].pieces).toEqual([]);
    expect(s.bands[0].fullCells).toBe(32);
  });
  it('visible tile is the cell shrunk by half a joint', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 1200, 1200) }), band({ tile: { length_mm: 596, width_mm: 596 }, joint_mm: 4 }));
    const v = visibleTile(l.pieces[0], 4, [600, 600]);
    expect(shapesArea(v)).toBeCloseTo(596 * 596, 3);
  });
  it('cut labels run in reading order from the bottom row', () => {
    const s = layoutSurface({ id: 'S', outline: rect(0, 0, 1350, 900) }, [band()]);
    const cuts = s.bands[0].pieces.filter(p => !p.full);
    expect(cuts.map(p => p.label)).toEqual(['C1', 'C2', 'C3']);
    expect(cuts[0].id).toBe('r0c2');
  });
  it('legacy-style grouped cut list', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 1350, 900) }), band());
    expect(cutList(l.pieces)).toEqual([{ size: [150, 300], count: 3 }]);
  });
});

describe('layout – properties (seeded)', () => {
  const outlines: { name: string; outline: Ring; holes: Ring[] }[] = [
    { name: 'wall + door', outline: rect(0, 0, 2680, 2865), holes: [rect(700, 0, 1700, 2100)] },
    { name: 'L floor + column', outline: [[0, 0], [4000, 0], [4000, 2000], [2500, 2000], [2500, 3500], [0, 3500]], holes: [rect(1000, 1000, 1300, 1300)] },
    { name: 'gable', outline: [[0, 0], [5000, 0], [5000, 2400], [2500, 4200], [0, 2400]], holes: [rect(2000, 900, 3000, 2100)] },
    { name: 'window niche', outline: rect(0, 0, 1900, 2865), holes: [rect(400, 900, 1300, 2600), rect(1500, 300, 1700, 500)] },
  ];
  const pats = ['grid', 'brick-1/2', 'brick-1/3', 'herringbone', 'chevron', 'diagonal', 'basketweave'];
  it('pieces sum to the net area and never overlap, for every pattern, format, origin and rotation', () => {
    const r = rng(7);
    for (const o of outlines) for (const pattern of pats) {
      const region = surfaceRegion(o);
      const net = shapesArea(region);
      for (let k = 0; k < 3; k++) {
        const W = [198, 298, 598][Math.floor(r() * 3)], L = pattern === 'basketweave' ? 2 * W + 2 : [598, 1198, 898][Math.floor(r() * 3)];
        const b = band({ pattern, tile: { length_mm: L, width_mm: W }, origin: [Math.round(r() * 2000) / 10, Math.round(r() * 2000) / 10], rotationDeg: r() < 0.3 ? Math.round(r() * 90) : 0, orientation: r() < 0.5 ? 'vertical' : 'horizontal' });
        const l = layoutBand(region, b);
        expect(Math.abs(sumArea(l.pieces) - net), `${o.name} ${pattern} ${JSON.stringify(b)}`).toBeLessThan(1);
        if (k === 0) coverCheck(region, l.pieces, r, 150);
      }
    }
  });
  it('is deterministic (identical output for identical input)', () => {
    const run = () => JSON.stringify(layoutSurface({ id: 'S', ...outlines[2] }, [band({ pattern: 'herringbone', origin: [137, 23] }), band({ id: 'B2', pattern: 'chevron', from_mm: 2000 })]));
    expect(run()).toBe(run());
  });
});

describe('quantities and reuse', () => {
  it('brick ½ edge pieces are cut from the offcuts of their neighbours', () => {
    const l = layoutBand(surfaceRegion({ outline: rect(0, 0, 2000, 1200) }), band({ pattern: 'brick-1/2' }));
    const pieces = l.pieces.map(p => ({ ...p }));
    const saved = assignReuse(pieces, { tileOf: () => [598, 298] });
    expect(saved).toBeGreaterThan(0);
    const q = tileQuantity({ id: 't', kind: 'tile', length_mm: 598, width_mm: 298, pack: { pcs: 8 } }, pieces, shapesArea(l.region), { joint_mm: 2, wastePct: 10 });
    expect(q.pieces).toBe(q.fullPieces + q.cutPieces - q.reused);
    expect(q.order).toBeGreaterThanOrEqual(q.pieces);
    expect(q.boxes).toBe(Math.ceil(q.order / 8));
    expect(q.derivation).toMatch(/zamówienie/);
  });
  it('grout, paint and skirting formulas', () => {
    expect(groutRate(600, 300, 2, 8)).toBeCloseTo((900 / 180000) * 2 * 8 * 1.6, 9);
    expect(paintQuantity(10e6, 2, 10, 0).litres).toBe(2);
    expect(skirtingQuantity(10000, [800], 2500, 0)).toMatchObject({ length_m: 9.2, pieces: 4 });
  });
});

describe('optimise start point', () => {
  it('removes small cuts on a wall where the default origin leaves slivers', () => {
    const region = surfaceRegion({ outline: rect(0, 0, 2500, 1350) });
    const b = band({ tile: { length_mm: 598, width_mm: 298 } });
    const before = scoreBand(region, b);
    expect(before.small).toBeGreaterThan(0);
    const r = optimiseOrigin(region, b);
    expect(r.after.small).toBe(0);
    expect(r.before).toEqual(before);
  });
});

describe('performance', () => {
  it('10 m² wall with 300 × 600 tiles < 20 ms; a whole bathroom < 150 ms', () => {
    const wall = surfaceRegion({ outline: rect(0, 0, 4000, 2500), holes: [rect(1200, 900, 2100, 2100)] });
    layoutBand(wall, band({ origin: [137, 23] }));            // warm-up (JIT)
    let t = performance.now();
    for (let i = 0; i < 5; i++) layoutBand(wall, band({ origin: [137 + i, 23] }));
    const wallMs = (performance.now() - t) / 5;
    expect(wallMs).toBeLessThan(20);
    const surfaces = [
      { id: 'F', outline: rect(0, 0, 2680, 4250) }, { id: 'S1', outline: rect(0, 0, 2650, 2865), holes: [rect(750, 0, 1750, 2100)] },
      { id: 'S2', outline: rect(0, 0, 4220, 2865) }, { id: 'S3', outline: rect(0, 0, 2650, 2865), holes: [rect(0, 0, 900, 2600)] },
      { id: 'S4', outline: rect(0, 0, 4235, 2865), holes: [rect(3335, 0, 4235, 2600)] },
    ];
    t = performance.now();
    for (const s of surfaces) layoutSurface(s, [band({ pattern: s.id === 'F' ? 'herringbone' : 'brick-1/2', origin: [15, 0], to_mm: s.id === 'F' ? 1e9 : 2400 }), { id: 'B2', kind: 'paint', from_mm: 2400, to_mm: 1e9 }]);
    const roomMs = performance.now() - t;
    expect(roomMs).toBeLessThan(150);
  });
  it('5k tiles in < 1 s', () => {
    const big = surfaceRegion({ outline: rect(0, 0, 20000, 15000), holes: [rect(5000, 5000, 6000, 6000)] });
    const t = performance.now();
    const l = layoutBand(big, band({ origin: [33, 17], pattern: 'herringbone', tile: { length_mm: 298, width_mm: 148 } }));
    expect(l.pieces.length).toBeGreaterThan(5000);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('tile order (acceptance-5 m5)', () => {
  it('the waste allowance on the laid tiles rounds UP: 24 in the layout × 1.10 = 26.4 → 27', () => {
    const pieces = Array.from({ length: 24 }, (_, i) => ({ band: 'b', cell: `c${i}`, part: 1, full: true, small: false } as unknown as Piece));
    const q = tileQuantity({ id: 't', kind: 'tile', length_mm: 750, width_mm: 600 }, pieces, 1e6, { joint_mm: 2, wastePct: 10 });
    expect(q.pieces).toBe(24);
    expect(q.order).toBe(27);
  });
});
