import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { snapCut } from './compute';
import type { Drawing } from '../../sdk/drawing';
import section from './index';
import { lineIntervals, viewDir } from './compute';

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
    expect(titles).toEqual(['Elewacja północna', 'Elewacja wschodnia', 'Elewacja południowa', 'Elewacja zachodnia']);
    expect(all.items.some(i => i.layer === 'roof')).toBe(true);
    const s = computeOutput(section, e.component, 'view', e.inputs) as Drawing;
    expect(s.items.some(i => i.layer === 'openings')).toBe(true);
    expect(viewDir('N')).toEqual([-0, 1]);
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
