import { describe, expect, it } from 'vitest';
import { applyCommand, computeContext, computeOutput, type LoadedComponent } from '../../sdk';
import underlay from './index';
import { alignAngle, apply, axisResidualDeg, invert, paperOf, payloadOf, solve, transformOf, MM_PER_PT } from './calibrate';
import { CALIBRATED } from './fixtures';
import type { ScaledUnderlayOut, UnderlayPart } from './model';
import { ScaledUnderlaySchema } from '../../contracts';

const cases = async () => (await underlay.fixtures!()).cases;
const pages = (parts: Record<string, unknown>) => (parts['underlay.yaml'] as UnderlayPart).pages;
const withParts = (c: LoadedComponent, parts: LoadedComponent['parts']): LoadedComponent => ({ ...c, parts });

describe('calibration math (E14-F01-S02/S03)', () => {
  it('two points + distance → scale; declared 1:100 vs measured ≈ 1:98.7 → −1.3 %', () => {
    const s = solve(CALIBRATED.pages[0]);
    expect(s.calibrated).toBe(true);
    expect(s.measuredScale).toBeCloseTo(98.7, 1);
    expect(s.declared).toBe(100);
    expect(s.deviationPct).toBeCloseTo(-1.3, 1);
  });
  it('a check pair reports the residual; the synthetic sheet calibrates under 5 mm over 10 m', () => {
    const s = solve(CALIBRATED.pages[0]);
    expect(s.residual_mm).toBeLessThan(5 * 7000 / 10000);
    expect(s.residualPct).toBeLessThan(0.05);
    expect(s.rotationResidualDeg).toBe(0);
  });
  it('declared mode uses the page in points; images cannot be declared', async () => {
    expect(solve(CALIBRATED.pages[1]).mmPerPx).toBeCloseTo(100 * MM_PER_PT, 9);
    expect(paperOf([1190.6, 841.9])).toBe('A3');
    const c = (await cases())[1].component;
    expect(() => applyCommand(underlay, c, 'underlay.calibrate', { page: 'p1', calibration: { mode: 'declared', scale: 100 } })).toThrow(/needs a PDF page/);
  });
  it('transform px → mm maps A to the anchor and B to the typed distance; inverse round-trips', () => {
    const p = CALIBRATED.pages[0], m = transformOf(p);
    const a0 = apply(m, [150, 200]);
    expect(a0[0]).toBeCloseTo(0, 4); expect(a0[1]).toBeCloseTo(0, 4);
    const b = apply(m, [421.4, 200]);
    expect(b[0]).toBeCloseTo(9450, 2); expect(b[1]).toBeCloseTo(0, 6);
    const back = apply(invert(m), b);
    expect(back[0]).toBeCloseTo(421.4, 6);
  });
  it('align a line to horizontal: rotation, then the line has zero residual angle', () => {
    const a: [number, number] = [100, 100], b: [number, number] = [400, 110];
    const deg = alignAngle(a, b);
    expect(deg).toBeCloseTo(-1.909, 3);
    expect(axisResidualDeg(a, b, deg)).toBe(0);
    expect(alignAngle([400, 110], [100, 100])).toBeCloseTo(deg, 6);    // direction does not flip the page
    const m = transformOf({ ...CALIBRATED.pages[0], rotationDeg: deg, anchor: { px: a, mm: [0, 0] } });
    expect(apply(m, b)[1]).toBeCloseTo(0, 3);
  });
});

describe('commands: lock, crop, opacity, rotation (E14-F01-S04)', () => {
  it('calibration locks the page; a locked page refuses edits until unlocked; opacity stays allowed', async () => {
    const c = (await cases())[1].component;
    const p1 = applyCommand(underlay, c, 'underlay.calibrate', { page: 'p1', calibration: { mode: 'scale-bar', pair: { a: [100, 1400], b: [600, 1400], distance_mm: 10000, expression: '10 m' } } });
    expect(pages(p1)[0]).toMatchObject({ locked: true, calibration: { mode: 'scale-bar' } });
    const c1 = withParts(c, p1);
    expect(() => applyCommand(underlay, c1, 'underlay.setCrop', { page: 'p1', crop: [0, 0, 100, 100] })).toThrow(/locked/);
    expect(pages(applyCommand(underlay, c1, 'underlay.setOpacity', { page: 'p1', opacity: 0.25 }))[0].opacity).toBe(0.25);
    const c2 = withParts(c, applyCommand(underlay, c1, 'underlay.setLocked', { page: 'p1', locked: false }));
    expect(pages(applyCommand(underlay, c2, 'underlay.setCrop', { page: 'p1', crop: [10.004, 0, 100, 100] }))[0].crop).toEqual([10, 0, 100, 100]);
    expect(pages(applyCommand(underlay, c2, 'underlay.setRotation', { page: 'p1', align: { a: [0, 0], b: [100, 100] } }))[0]).toMatchObject({ rotationDeg: -45, align: { a: [0, 0], b: [100, 100] } });
  });
  it('pages get deterministic ids and can be renamed even when locked', async () => {
    const c = (await cases())[0].component;
    const p = applyCommand(underlay, c, 'underlay.addPage', { name: 'PZT', source: { kind: 'pdf', blob: 'blobs/demo/projekt.pdf', page: 2, size: [841.9, 595.3] } });
    expect(pages(p).map(x => x.id)).toEqual(['p1', 'p2', 'p3']);
    expect(pages(applyCommand(underlay, c, 'underlay.renamePage', { page: 'p1', name: 'Parter' }))[0].name).toBe('Parter');
  });
});

describe('output ScaledUnderlay@1 with pages and provenance (E14-F01-S05/S06)', () => {
  it('publishes every page; the first at the top level matches the 1.0 contract', async () => {
    const c = (await cases())[0];
    const out = computeOutput(underlay, c.component, 'underlay', c.inputs) as ScaledUnderlayOut;
    expect(ScaledUnderlaySchema.safeParse(out).success).toBe(true);
    expect(out.pages.map(p => [p.id, p.name, p.page, p.status])).toEqual([['p1', 'Rzut parteru', 7, 'project'], ['p2', 'Rzut piętra', 8, 'project']]);
    for (const p of out.pages) expect(ScaledUnderlaySchema.safeParse(p).success).toBe(true);
    expect(out.provenance).toMatchObject({ status: 'project', source_id: 'demo/underlay-demo#p1', note: 'z rysunku (PDF s.7, skala 1:98,7)', label: { en: 'from drawing (PDF p.7, scale 1:98.7)' } });
    expect(out.calibration.residual_mm).toBeLessThan(3.5);
  });
  it('a new underlay shows the first connected PDF page as assumed 1:100', async () => {
    const c = (await cases())[2];
    const out = computeOutput(underlay, c.component, 'underlay', c.inputs) as ScaledUnderlayOut;
    expect(out).toMatchObject({ status: 'assumed', calibrated: false, page: 7, scale: { measured: 100 } });
  });
  it('image pages calibrate the same way (mm per px)', async () => {
    const p = payloadOf(pages((await cases())[1].component.parts)[0], 'demo/x#p1');
    expect(p.scale.mmPerPx).toBe(20);
    expect(p.provenance.note).toBe('z rysunku (obraz dzialka.jpg, 20 mm/px)');
  });
  it('checks flag declared ≠ measured, missing calibration and large residuals', async () => {
    const c = (await cases())[0].component;
    const ps = underlay.checks![0].run(computeContext(underlay, c), c.parts, {});
    expect(ps.map(p => p.id)).toEqual(['underlay.scale.underlay-demo.p1']);
    expect(ps[0].message).toContain('1:98,7');
    expect(ps[0].message).toContain('1,3%');
  });
});
