import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { snapCut } from './compute';
import type { Drawing } from '../../sdk/drawing';
import section from './index';
import { lineIntervals, markText, minus, projectNorth, viewDir } from './compute';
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
    const marks = d.items.filter(i => i.kind === 'text' && /±0,00|\+2,95/.test(i.text ?? '')).map(i => i.text);
    expect(marks.length).toBe(2);
    expect(d.items.some(i => i.kind === 'dimension')).toBe(true);
    expect(d.yUp).toBe(true);
    expect(d.assumed?.some(a => a.urn.endsWith('#RF1'))).toBe(true);   // roof pitch is assumed in the fixture
  });
  it('façade elevations from the model with openings and roof (E17-F01-S02)', async () => {
    const [c, e] = (await section.fixtures!()).cases;
    const all = computeOutput(section, c.component, 'elevations', c.inputs) as Drawing;
    const titles = all.items.filter(i => i.layer === 'title').map(i => i.text);
    expect(titles).toEqual(['ELEWACJA PÓŁNOCNA', 'ELEWACJA WSCHODNIA', 'ELEWACJA POŁUDNIOWA', 'ELEWACJA ZACHODNIA']);
    expect(all.items.some(i => i.layer === 'roof')).toBe(true);
    const s = computeOutput(section, e.component, 'view', e.inputs) as Drawing;
    expect(s.items.some(i => i.layer === 'openings')).toBe(true);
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
    expect(texts(d, 'roofLayers')[1]).toMatch(/^Krokwie 18 cm/);
    // level marks: FFL, terrain, footing bottom, top of the ceiling slab, eaves, ridge
    const marks = texts(d, 'levels').filter(t => t !== '▼');
    expect(marks).toEqual(expect.arrayContaining(['±0,00  Parter', '−0,30  teren', '−1,30  spód ławy']));
    expect(marks.some(t => /wierzch stropu/.test(t))).toBe(true);
    expect(marks.some(t => /kalenica/.test(t)) && marks.some(t => /okap/.test(t))).toBe(true);
    // clear height of the cut room; Polish label with the scale
    expect(d.items.some(i => i.kind === 'dimension' && i.layer === 'rooms' && i.text === 'h=260')).toBe(true);
    expect(texts(d, 'title')).toEqual(['PRZEKRÓJ A-A']);
    expect(texts(d, 'scale')).toEqual(['skala 1:100']);
  });
  it('foundation, terrain and ±0,00 above sea level are section settings (setProps)', async () => {
    const [, , one] = (await section.fixtures!()).cases;
    const parts = applyCommand(section, one.component, 'section.setProps', { terrain_mm: -450, absolute_m: 215.3, foundation: { depth_mm: 1200, width_mm: 700 } });
    const d = computeOutput(section, { ...one.component, parts }, 'view', one.inputs) as Drawing;
    const f = d.items.filter(i => i.layer === 'foundation' && i.hatch === 'rc');
    expect(f.every(i => Math.min(...i.points.map(p => p[1])) === -1650)).toBe(true);
    expect(texts(d, 'levels')).toEqual(expect.arrayContaining(['±0,00 (215,30)  Parter', '−0,45 (214,85)  teren', '−1,65 (213,65)  spód ławy']));
    expect(d.datum).toBe('±0,00 = poziom posadzki parteru = 215,30 m n.p.m.');
    expect(markText(2850, { absolute_m: null })).toBe('+2,85');
    expect(minus(0, 10, [[2, 4], [8, 12]])).toEqual([[0, 2], [4, 8]]);
  });
  it('elevations: plinth down to the terrain, terrain / eaves / ridge marks, title and scale', async () => {
    const [, , one] = (await section.fixtures!()).cases;
    const d = computeOutput(section, { ...one.component, parts: { 'section.yaml': { ...(one.component.parts['section.yaml'] as object), mode: 'elevation', direction: 'S' } } }, 'view', one.inputs) as Drawing;
    expect(d.items.some(i => i.layer === 'walls' && i.points.some(p => p[1] === -300) && i.points.some(p => p[1] === 0))).toBe(true);
    const marks = texts(d, 'levels').filter(t => t !== '▼');
    expect(marks.some(t => /teren/.test(t)) && marks.some(t => /kalenica/.test(t)) && marks.some(t => /okap/.test(t))).toBe(true);
    expect(texts(d, 'title')).toEqual(['ELEWACJA POŁUDNIOWA']);
    expect(texts(d, 'scale')).toEqual(['skala 1:100']);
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
