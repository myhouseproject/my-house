import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { snapCut } from './compute';
import type { Drawing } from '../../sdk/drawing';
import section from './index';
import { SectionPart, migrateSectionV1 } from './model';
import { building, buildingAxis, effectiveCut, ownNorthIgnored, sectionDrawing, elevationBearing, elevationDrawing, lineIntervals, markText, minus, projectNorth, viewDir } from './compute';
import { applyCommand } from '../../sdk';

describe('section (E17-F01-S01)', () => {
  it('intersects a line with a polygon', () => {
    expect(lineIntervals([[0, 0], [10, 0], [10, 10], [0, 10]], [-10, 5], [20, 5])).toEqual([[10 / 30, 20 / 30]]);
  });
  it('cuts walls (hatched), slabs, the gable roof; levels and height chain', async () => {
    const [c] = (await section.fixtures!()).cases;
    const d = computeOutput(section, c.component, 'view', c.inputs) as Drawing;
    const cut = d.items.filter(i => i.layer === 'cut');
    expect(cut.some(i => i.hatch === 'masonry')).toBe(true);
    expect(cut.some(i => i.hatch === 'rc')).toBe(true);           // slabs
    expect(cut.some(i => i.hatch === 'wood')).toBe(true);         // roof
    const marks = d.items.filter(i => i.kind === 'text' && /±0\.00|\+2\.95/.test(i.text ?? '')).map(i => i.text);
    expect(marks.length).toBe(2);
    expect(d.items.some(i => i.kind === 'dimension')).toBe(true);
    expect(d.yUp).toBe(true);
    expect(d.assumed?.some(a => a.urn.endsWith('#RF1'))).toBe(true);   // roof pitch is assumed in the fixture
  });
  it('façade elevations from the model with openings and roof (E17-F01-S02)', async () => {
    const [c, e] = (await section.fixtures!()).cases;
    const all = computeOutput(section, c.component, 'elevations', c.inputs) as Drawing;
    const titles = all.items.filter(i => i.layer === 'title').map(i => i.text);
    expect(titles).toEqual(['NORTH ELEVATION', 'EAST ELEVATION', 'SOUTH ELEVATION', 'WEST ELEVATION']);
    expect(all.items.some(i => i.layer === 'roof')).toBe(true);
    const s = computeOutput(section, e.component, 'elevationS', e.inputs) as Drawing;
    expect(s.items.some(i => i.layer === 'openings')).toBe(true);
    // acceptance-5 B: the section stays the section; the added elevation is its own drawing
    expect((computeOutput(section, e.component, 'view', e.inputs) as Drawing).items.filter(i => i.layer === 'title').map(i => i.text)[0]).toMatch(/^SECTION/);
    expect((computeOutput(section, e.component, 'elevationN', e.inputs) as Drawing).items.every(i => i.kind === 'text')).toBe(true);
    expect(viewDir('N')).toEqual([-0, 1]);
  });
  it('one project north: elevations follow the floor plan north (Geometry.Level@1.4 northDeg in the building levels), not a section setting', async () => {
    const [c] = (await section.fixtures!()).cases;
    const B = (c.inputs.building as { payload: { levels: { northDeg?: number }[] } }[] | { payload: { levels: { northDeg?: number }[] } })
    const pl = Array.isArray(B) ? B[0].payload : B.payload;
    expect(projectNorth(pl as never)).toBe(0);
    const turned = { ...pl, levels: pl.levels.map(l => ({ ...l, northDeg: 90 })) };
    expect(projectNorth(turned as never)).toBe(90);
    expect(projectNorth({ levels: [{ level: { elevation_mm: 2800 }, northDeg: 45 }, { level: { elevation_mm: 0 }, northDeg: -90 }] } as never)).toBe(270);
    // north 90° (north = plan right): the north façade is the plan's right side – the viewer looks along −x
    const v = viewDir('N', projectNorth(turned as never));
    expect(v[0]).toBeCloseTo(-1, 9); expect(v[1]).toBeCloseTo(0, 9);
    const inp = Array.isArray(c.inputs.building) ? { ...c.inputs, building: [{ ...c.inputs.building[0], payload: turned }] } : { ...c.inputs, building: { ...(c.inputs.building as object), payload: turned } };
    const a = computeOutput(section, c.component, 'elevations', c.inputs) as Drawing, b = computeOutput(section, c.component, 'elevations', inp as never) as Drawing;
    expect(JSON.stringify(a.items)).not.toBe(JSON.stringify(b.items));
    // the section's own (deprecated) northDeg no longer turns anything
    const own = { ...c.component, parts: { ...c.component.parts, 'section.yaml': { ...(c.component.parts['section.yaml'] as object), northDeg: 90 } } };
    expect(JSON.stringify((computeOutput(section, own, 'elevations', c.inputs) as Drawing).items)).toBe(JSON.stringify(a.items));
  });
  it('elevations are square to the building, never oblique, when north is not a multiple of 90° (rebuild bug 2)', async () => {
    const [c] = (await section.fixtures!()).cases;
    const B = (c.inputs.building as { payload: { levels: { northDeg?: number }[] } }[] | { payload: { levels: { northDeg?: number }[] } });
    const pl = Array.isArray(B) ? B[0].payload : B.payload;
    const withNorth = (n: number) => { const t = { ...pl, levels: pl.levels.map(l => ({ ...l, northDeg: n })) }; return Array.isArray(c.inputs.building) ? { ...c.inputs, building: [{ ...c.inputs.building[0], payload: t }] } : { ...c.inputs, building: { ...(c.inputs.building as object), payload: t } }; };
    expect(buildingAxis(pl as never)).toBe(0);
    // 79.7° snaps to 90°: identical drawings (all four elevations)
    const at = (n: number) => JSON.stringify((computeOutput(section, c.component, 'elevations', withNorth(n) as never) as Drawing).items);
    expect(at(79.7)).toBe(at(90));
    expect(at(-44)).toBe(at(0));
    // the four bearings stay four different façades
    expect((['N', 'E', 'S', 'W'] as const).map(d => elevationBearing(d, 79.7, 0))).toEqual([90, 180, 270, 0]);
    // a building turned 30° on the plan: the view is square to its walls
    expect(elevationBearing('N', 0, 30)).toBe(30);
    expect(elevationBearing('N', 50, 30)).toBe(30);
    expect(elevationBearing('E', 50, 30)).toBe(120);
    const sq = (cx: number, cy: number, deg: number, h: number): [number, number][] => { const r = (deg * Math.PI) / 180, c2 = Math.cos(r), s2 = Math.sin(r); return [[-h, -100], [h, -100], [h, 100], [-h, 100]].map(([x, y]) => [cx + x * c2 - y * s2, cy + x * s2 + y * c2]); };
    expect(buildingAxis({ levels: [{ level: { elevation_mm: 0 }, walls: [{ kind: 'exterior', footprint: sq(0, 0, 30, 5000) }, { kind: 'exterior', footprint: sq(0, 0, 120, 3000) }] }] } as never)).toBeCloseTo(30, 2);
  });
  it('a small skewed wing does not tilt the main axis; a 45° offset still gives four façades (review of rebuild bug 2)', () => {
    const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const rot = (pts: [number, number][], deg: number, c: [number, number]): [number, number][] => { const r = (deg * Math.PI) / 180; return pts.map(([x, y]) => [c[0] + (x - c[0]) * Math.cos(r) - (y - c[1]) * Math.sin(r), c[1] + (x - c[0]) * Math.sin(r) + (y - c[1]) * Math.cos(r)]); };
    const box = [rect(0, 0, 12000, 300), rect(11700, 0, 12000, 10000), rect(0, 9700, 12000, 10000), rect(0, 0, 300, 10000)];
    const wing = [rect(12000, 2000, 18000, 2300), rect(12000, 4700, 18000, 5000)].map(w => rot(w, 30, [12000, 3500]));
    const lv = (ws: [number, number][][]) => ({ levels: [{ level: { elevation_mm: 0 }, walls: ws.map(footprint => ({ kind: 'exterior', footprint })) }] }) as never;
    expect(buildingAxis(lv(box))).toBe(0);
    expect(buildingAxis(lv([...box, ...wing]))).toBe(0);
    for (const [axis, north] of [[0.003, 315.003], [0, 45], [10, 55], [0, -45]]) {
      expect(new Set((['N', 'E', 'S', 'W'] as const).map(d => Math.round(elevationBearing(d, north, axis))) ).size).toBe(4);
    }
  });
  it("says when the section's own (deprecated) north is ignored (rebuild bug 10)", () => {
    expect(ownNorthIgnored(0, 79.7)).toBe(false);
    expect(ownNorthIgnored(79.7, 79.7)).toBe(false);
    expect(ownNorthIgnored(-280.3, 79.7)).toBe(false);
    expect(ownNorthIgnored(90, 79.7)).toBe(true);
  });
  it('Flip view direction mirrors the section (rebuild bug 8)', async () => {
    const [c] = (await section.fixtures!()).cases;
    const part = SectionPart.parse(c.component.parts['section.yaml']);
    const B = building(c.inputs as never);
    const cutX = (flip: boolean) => {
      const d = sectionDrawing({ ...part, flip }, B);
      return d.items.filter(i => i.layer === 'cut' && i.pick).map(i => { const xs = i.points.map(p => p[0]); return [Math.round(Math.min(...xs)), Math.round(Math.max(...xs))] as const; });
    };
    const a = cutX(false), f = cutX(true);
    expect(a.length).toBeGreaterThan(0);
    const cut = (part.cut ?? effectiveCut(part, B))!, L = Math.round(Math.hypot(cut.b[0] - cut.a[0], cut.b[1] - cut.a[1]));
    const mirrored = a.map(([x0, x1]) => `${L - x1},${L - x0}`).sort(), flipped = f.map(([x0, x1]) => `${x0},${x1}`).sort();
    expect(flipped).toEqual(mirrored);
  });
  it('level labels stay left of everything drawn when the cut line runs past the building (rebuild bug 15)', async () => {
    const [c] = (await section.fixtures!()).cases;
    const part = SectionPart.parse(c.component.parts['section.yaml']);
    const B = building(c.inputs as never);
    const cut = effectiveCut(part, B)!;
    const L = Math.hypot(cut.b[0] - cut.a[0], cut.b[1] - cut.a[1]), u = [(cut.b[0] - cut.a[0]) / L, (cut.b[1] - cut.a[1]) / L];
    const long = { a: [cut.a[0] - u[0] * 6000, cut.a[1] - u[1] * 6000] as [number, number], b: [cut.b[0] + u[0] * 6000, cut.b[1] + u[1] * 6000] as [number, number] };
    const d = sectionDrawing({ ...part, cut: long }, B);
    const drawnMin = Math.min(...d.items.filter(i => i.layer === 'beyond' || i.layer === 'cut').flatMap(i => i.points.map(p => p[0])));
    const marks = d.items.filter(i => i.layer === 'levels' && i.kind === 'text');
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) expect(m.points[0][0]).toBeLessThan(drawnMin);
  });
  it('view templates change categories, weights and scale (E17-F01-S03)', async () => {
    const [, e] = (await section.fixtures!()).cases;
    const client = computeOutput(section, e.component, 'view', e.inputs) as Drawing;
    expect(client.items.some(i => i.cat === 'dimensions')).toBe(false);
    const permit = computeOutput(section, { ...e.component, parts: { 'section.yaml': { ...(e.component.parts['section.yaml'] as object), template: 'permit' } } }, 'view', e.inputs) as Drawing;
    expect(permit.items.some(i => i.cat === 'dimensions')).toBe(true);
    expect(permit.scale).toBe(100);
  });
});

describe('section content for permit drawings (architect review B4)', () => {
  const texts = (d: Drawing, layer?: string) => d.items.filter(i => i.kind === 'text' && (!layer || i.layer === layer)).map(i => (i.text ?? '').trim());
  it('cuts the ceiling slab over the storey, the foundations, terrain and the roof build-up; marks on the left', async () => {
    const [, , one] = (await section.fixtures!()).cases;
    const d = computeOutput(section, one.component, 'view', one.inputs) as Drawing;
    const rects = (pred: (i: Drawing['items'][number]) => boolean) => d.items.filter(i => i.kind === 'polygon' && pred(i)).map(i => { const ys = i.points.map(p => p[1]), xs = i.points.map(p => p[0]); return { y0: Math.min(...ys), y1: Math.max(...ys), w: Math.max(...xs) - Math.min(...xs) }; });
    // ceiling slab over the ground floor (published by the model): 2600 → 2850
    expect(rects(i => i.layer === 'cut' && i.pick === 'demo/model#SL-L0-top')).toEqual([expect.objectContaining({ y0: 2600, y1: 2850 })]);
    // foundations: two footings 600 wide, bottom 1.0 m below the terrain (−0.30) → −1.30; foundation walls above them
    const footings = rects(i => i.layer === 'foundation' && i.hatch === 'rc');
    expect(footings).toHaveLength(2);
    for (const f of footings) { expect(f.y0).toBe(-1300); expect(f.y1).toBe(-1000); expect(f.w).toBe(600); }
    expect(rects(i => i.layer === 'foundation' && i.hatch === 'concrete').length).toBeGreaterThanOrEqual(2);
    // terrain line at −0.30 outside the building
    expect(d.items.filter(i => i.layer === 'ground' && i.kind === 'line').every(i => i.points.every(p => p[1] === -300))).toBe(true);
    // roof build-up: covering band, rafters (wood), insulation; legend of the layers
    const roof = d.items.filter(i => i.layer === 'cut' && i.pick === 'demo/model#RF1');
    expect(new Set(roof.map(i => i.hatch ?? 'none'))).toEqual(new Set(['none', 'wood', 'insulation']));
    expect(texts(d, 'roofLayers')[1]).toMatch(/^Rafters 18 cm/);
    // level marks: FFL, terrain, footing bottom, top of the ceiling slab, eaves, ridge
    const marks = texts(d, 'levels').filter(t => t !== '▼');
    expect(marks).toEqual(expect.arrayContaining(['±0.00  Parter', '−0.30  ground', '−1.30  footing bottom']));
    expect(marks.some(t => /top of slab/.test(t))).toBe(true);
    expect(marks.some(t => /ridge/.test(t)) && marks.some(t => /eaves/.test(t))).toBe(true);
    // clear height of the cut room; Polish label with the scale
    expect(d.items.some(i => i.kind === 'dimension' && i.layer === 'rooms' && i.text === 'h=260')).toBe(true);
    expect(texts(d, 'title')).toEqual(['SECTION A-A']);
    expect(texts(d, 'scale')).toEqual([]);              // no baked caption: sheets and the editor state the real scale
  });
  it('foundation, terrain and ±0,00 above sea level are section settings (setProps)', async () => {
    const [, , one] = (await section.fixtures!()).cases;
    const parts = applyCommand(section, one.component, 'section.setProps', { terrain_mm: -450, absolute_m: 215.3, foundation: { depth_mm: 1200, width_mm: 700 } });
    const d = computeOutput(section, { ...one.component, parts }, 'view', one.inputs) as Drawing;
    const f = d.items.filter(i => i.layer === 'foundation' && i.hatch === 'rc');
    expect(f.every(i => Math.min(...i.points.map(p => p[1])) === -1650)).toBe(true);
    expect(texts(d, 'levels')).toEqual(expect.arrayContaining(['±0.00 (215.30)  Parter', '−0.45 (214.85)  ground', '−1.65 (213.65)  footing bottom']));
    expect(d.datum).toBe('±0.00 = finished ground floor level = 215.30 m above sea level');
    expect(markText(2850, { absolute_m: null })).toBe('+2.85');
    expect(minus(0, 10, [[2, 4], [8, 12]])).toEqual([[0, 2], [4, 8]]);
  });
  it('elevations: plinth down to the terrain, terrain / eaves / ridge marks, title and scale', async () => {
    const [, , one] = (await section.fixtures!()).cases;
    const d = computeOutput(section, { ...one.component, parts: { 'section.yaml': { ...(one.component.parts['section.yaml'] as object), elevations: ['S'] } } }, 'elevationS', one.inputs) as Drawing;
    expect(d.items.some(i => i.layer === 'walls' && i.points.some(p => p[1] === -300) && i.points.some(p => p[1] === 0))).toBe(true);
    const marks = texts(d, 'levels').filter(t => t !== '▼');
    expect(marks.some(t => /ground/.test(t)) && marks.some(t => /ridge/.test(t)) && marks.some(t => /eaves/.test(t))).toBe(true);
    expect(texts(d, 'title')).toEqual(['SOUTH ELEVATION']);
    expect(texts(d, 'scale')).toEqual([]);              // no baked caption: sheets and the editor state the real scale
  });
});

describe('section SVG snapshot', () => {
  it('is stable', async () => {
    const { drawingPage, pageToSvg } = await import('../../sdk/drawing');
    const [c] = (await section.fixtures!()).cases;
    const d = computeOutput(section, c.component, 'view', c.inputs) as Drawing;
    expect(pageToSvg(drawingPage(d, 50))).toMatchSnapshot();
  });
});

describe('section line snapping (UX batch 3)', () => {
  it('snaps to horizontal / vertical within 7°, keeps steeper angles and the Alt free angle', () => {
    expect(snapCut([0, 0], [5000, 300])).toEqual([5000, 0]);          // ~3.4° → horizontal
    expect(snapCut([0, 0], [-5000, 400])).toEqual([-5000, 0]);        // leftwards too
    expect(snapCut([1000, 0], [1200, 4000])).toEqual([1000, 4000]);   // ~2.9° off vertical
    expect(snapCut([0, 0], [5000, 1000])).toEqual([5000, 1000]);      // ~11° → kept
    expect(snapCut([0, 0], [5000, 300], true)).toEqual([5000, 300]);  // Alt
  });
});

describe('part v2 migration (acceptance-5 B + review)', () => {
  const v1 = { mode: 'elevation', direction: 'S', name: 'A-A', cut: { a: [0, 0], b: [1000, 0] } };
  it('a v1 part turned into an elevation keeps that elevation on `view` (viewAs); its section is the `section` output', () => {
    expect(migrateSectionV1(v1)).toEqual({ ...v1, mode: 'section', viewAs: 'S', direction: 'S' });
    expect(migrateSectionV1({ mode: 'section', name: 'B-B' })).toEqual({ mode: 'section', name: 'B-B', viewAs: 'section' });
  });
  it('a sheet that placed a v1 elevation part prints exactly the same drawing after the migration', async () => {
    const [c] = (await section.fixtures!()).cases;
    const before = elevationDrawing(SectionPart.parse({ ...(c.component.parts['section.yaml'] as object) }), building(c.inputs), 'S');   // what v1 `view` computed
    const migrated = { ...c.component, parts: { 'section.yaml': SectionPart.parse(migrateSectionV1({ ...(c.component.parts['section.yaml'] as object), mode: 'elevation', direction: 'S' })) as never } };
    const after = computeOutput(section, migrated, 'view', c.inputs) as Drawing;
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    expect((after.items.filter(i => i.layer === 'title').map(i => i.text))).toEqual(['SOUTH ELEVATION']);
    expect((computeOutput(section, migrated, 'section', c.inputs) as Drawing).items.filter(i => i.layer === 'title').map(i => i.text)[0]).toMatch(/^SECTION/);
  });
  it('replaying v1 commands gives the same part as migrating the v1 result: [{mode: elevation, N}, {direction: W}]', async () => {
    const [c] = (await section.fixtures!()).cases;
    const p1 = applyCommand(section, c.component, 'section.setProps', { mode: 'elevation', direction: 'N' });
    const p2 = applyCommand(section, { ...c.component, parts: p1 }, 'section.setProps', { direction: 'W' }) as Record<string, SectionPart>;
    // v1: the same two commands leave { mode: 'elevation', direction: 'W' }, then the load migration runs
    const v1State = { ...(c.component.parts['section.yaml'] as object), mode: 'elevation', direction: 'W' };
    expect(p2['section.yaml']).toEqual(SectionPart.parse(migrateSectionV1(v1State)));
    expect(p2['section.yaml']).toMatchObject({ mode: 'section', viewAs: 'W', elevations: [] });
  });
});

describe('acceptance test B5: extents, scales, marks, elevation dimensions, label collisions', () => {
  const texts = (d: Drawing, layer?: string) => d.items.filter(i => i.kind === 'text' && (!layer || i.layer === layer)).map(i => (i.text ?? '').trim());
  const one = async (extra: object = {}) => {
    const [, , c] = (await section.fixtures!()).cases;
    const port = (extra as { elevations?: string[] }).elevations ? `elevation${(extra as { elevations: string[] }).elevations[0]}` : 'view';
    return computeOutput(section, { ...c.component, parts: { 'section.yaml': { ...(c.component.parts['section.yaml'] as object), ...extra } } }, port, c.inputs) as Drawing;
  };
  it('the full extents hold the level-mark labels, the title and the bottom dimension row (nothing cropped)', async () => {
    const { drawingExtents, drawingBounds, composeView, primsBounds } = await import('../../sdk/drawing');
    for (const d of [await one(), await one({ elevations: ['S'] })]) {
      for (const scale of [50, 100, 150]) {
        const e = drawingExtents(d, scale), g = drawingBounds(d);
        expect(e[0]).toBeLessThan(g[0]);   // labels reach left of the geometry
        // every primitive lies inside a viewport sized to the extents
        const w = (e[2] - e[0]) / scale, h = (e[3] - e[1]) / scale;
        const pb = primsBounds(composeView(d, { x: 0, y: 0, w, h, scale, clip: false }, { hatches: false }));
        expect(pb[0]).toBeGreaterThanOrEqual(-0.01); expect(pb[1]).toBeGreaterThanOrEqual(-0.01);
        expect(pb[2]).toBeLessThanOrEqual(w + 0.01); expect(pb[3]).toBeLessThanOrEqual(h + 0.01);
      }
    }
  });
  it('the scale caption states the scale the drawing is shown at', async () => {
    const { composeView, scaleCaption } = await import('../../sdk/drawing');
    expect(scaleCaption('skala 1:100', 50)).toBe('skala 1:50');
    expect(scaleCaption('Pokój 1:100 m', 50)).toBe('Pokój 1:100 m');
    const d = await one();
    const strs = (scale: number) => composeView(d, { x: 0, y: 0, w: 400, h: 300, scale }).flatMap(p => (p.t === 'clip' ? p.prims : [p])).filter(p => p.t === 'text').map(p => (p as { str: string }).str);
    expect(strs(50).some(t => /^skala|^scale/.test(t))).toBe(false);   // ux-v2 S6d: no baked caption at all
  });
  it('separate marks for top of the ceiling slab, top of the walls and the eaves – each at its own height', async () => {
    const d = await one();
    const marks = texts(d, 'levels').filter(t => t !== '▼');
    expect(marks).toContain('+2.85  top of slab');
    expect(marks).toContain('+2.70  top of wall');
    expect(marks.some(t => /^\+2\.7\d  eaves$/.test(t))).toBe(true);
    expect(marks.some(t => t.includes(' / '))).toBe(false);
    // each ▼ sits at its true height, labels of close marks are moved apart (readable)
    const tri = d.items.filter(i => i.layer === 'levels' && i.text === '▼').map(i => i.points[0][1]);
    for (const z of [2850, 2700, -300, 0, -1300]) expect(tri).toContain(z);
    const ys = d.items.filter(i => i.layer === 'levels' && i.kind === 'text' && i.text !== '▼').map(i => i.points[0][1]).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(279);
  });
  it('elevation: overall dimension wall corner to wall corner, roof overhangs dimensioned separately', async () => {
    const d = await one({ elevations: ['S'] });
    const dims = d.items.filter(i => i.kind === 'dimension' && i.layer === 'dims' && i.points[0][1] === i.points[1][1]);
    const len = (i: Drawing['items'][number]) => Math.abs(i.points[1][0] - i.points[0][0]);
    const walls = d.items.filter(i => i.layer === 'walls' && i.pen === 'outline').flatMap(i => i.points.map(p => p[0]));
    const width = Math.max(...walls) - Math.min(...walls);
    const roof = d.items.filter(i => i.layer === 'roof').flatMap(i => i.points.map(p => p[0]));
    const eaves = Math.max(...roof) - Math.min(...roof);
    expect(eaves).toBeGreaterThan(width);
    expect(dims.some(i => Math.abs(len(i) - width) < 1)).toBe(true);
    expect(dims.some(i => Math.abs(len(i) - eaves) < 1)).toBe(false);
    expect(dims.filter(i => Math.abs(len(i) - (eaves - width) / 2) < 1)).toHaveLength(2);
  });
  it('opening names that would collide with other texts are lifted or dropped', async () => {
    const { DrawingBuilder, declutterTexts } = await import('../../sdk/drawing');
    const b = new DrawingBuilder('t');
    b.dim('dims', [0, 0], [2000, 0], 0, 'cm');
    b.text('openings', [1000, 150], 'O1', { size: 2 });           // on the dimension text → lifted one line
    b.text('openings', [1000, 150], 'O2', { size: 2 });           // same spot → lifted onto O1? no: dropped or lifted elsewhere
    b.text('openings', [5000, 150], 'O3', { size: 2 });           // free → stays
    const d = declutterTexts(b.drawing({ yUp: true }), 100, i => i.layer === 'openings');
    const o = Object.fromEntries(d.items.filter(i => i.layer === 'openings').map(i => [i.text, i.points[0]]));
    expect(o.O3).toEqual([5000, 150]);
    expect(o.O1[1]).toBeGreaterThan(150);
    expect(o.O2).toBeUndefined();
  });
});
