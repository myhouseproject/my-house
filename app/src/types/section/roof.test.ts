// ux-v2 S6d, architect finding D1: the section reads the roof kind / ridge direction / eaves / planes of
// Geometry.Building@1.1 – gable, hip, mono and a turned ridge draw as modelled, and the section's ridge and eaves
// marks agree with the elevations'.
import { describe, expect, it } from 'vitest';
import type { Drawing } from '../../sdk/drawing';
import { elevationDrawing, sectionDrawing } from './compute';
import { defaultCut, profileBreaks, ridgeEave, roofPlanes, roofZ } from './roof';
import { SectionPart, type BuildingIn } from './model';
import two from './fixture-building-2.json';

const B0 = two as unknown as BuildingIn;
const withRoof = (r: Partial<BuildingIn['roofs'][number]>): BuildingIn => ({ ...B0, roofs: [{ ...B0.roofs[0], ...r }] });
const marks = (d: Drawing, label: string) => d.items.filter(i => i.layer === 'levels' && i.kind === 'text' && new RegExp(`\\s${label}(\\s|$)`).test((i.text ?? '').trim() + ' '))
  .map(i => Number((i.text ?? '').trim().split(/\s+/)[0].replace('±', '').replace('−', '-').replace('+', '')) * 1000);
const part = (cut: SectionPart['cut']) => SectionPart.parse({ cut });

describe('roof planes from Geometry.Building (D1)', () => {
  it('a 1.0 payload (no kind) is a gable along the longer side; 1.1 gable with the published eaves', () => {
    const p = roofPlanes(B0.roofs[0]);
    expect(p).toHaveLength(2);
    expect(roofZ(p, [4500, 3000])).toBeCloseTo(6793.2, 1);          // ridge along x (10.3 m × 7.3 m outline)
    const re = ridgeEave(p);
    expect(re.eave).toBeCloseTo(6793.2 - Math.tan((40 * Math.PI) / 180) * 3650, 1);
  });
  it('a turned ridge (ridgeAxis y) puts the ridge across the short side', () => {
    const p = roofPlanes(withRoof({ kind: 'gable', ridgeAxis: 'y', eave_mm: 2400 }).roofs[0]);
    expect(roofZ(p, [4500, 0])).toBeCloseTo(2400 + Math.tan((40 * Math.PI) / 180) * 5150, 1);
    expect(roofZ(p, [-650, 3000])).toBeCloseTo(2400, 1);
  });
  it('hip: four planes meeting in a lower envelope; mono: one plane rising from the min-y side', () => {
    const hip = roofPlanes(withRoof({ kind: 'hip', eave_mm: 2400 }).roofs[0]);
    expect(hip).toHaveLength(4);
    expect(roofZ(hip, [-650, 3000])).toBeCloseTo(2400, 1);           // the west eave is low too (gable would be high)
    expect(ridgeEave(hip).ridge).toBeCloseTo(2400 + Math.tan((40 * Math.PI) / 180) * 3650, 1);
    const mono = roofPlanes(withRoof({ kind: 'mono', ridgeAxis: 'x', eave_mm: 2400, pitchDeg: 10 }).roofs[0]);
    expect(roofZ(mono, [0, -650])).toBeCloseTo(2400, 1);
    expect(roofZ(mono, [0, 6650])).toBeCloseTo(2400 + Math.tan((10 * Math.PI) / 180) * 7300, 1);
  });
  it('published planes win over kind', () => {
    const planes = [{ outline: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][], eq: [0, 0, 5000] as [number, number, number] }];
    expect(roofPlanes(withRoof({ kind: 'hip', planes }).roofs[0])).toEqual(planes);
  });
  it('profile breaks give the exact ridge between samples', () => {
    expect(profileBreaks(roofPlanes(B0.roofs[0]), [4500, -2000], [4500, 9000]).some(t => Math.abs(t * 11000 - 5000) < 1e-6)).toBe(true);
  });
});

describe('the section and the elevations agree (D1)', () => {
  for (const kind of ['gable', 'hip'] as const) it(`${kind}: ridge and eaves within 10 mm`, () => {
    const B = withRoof({ kind, ridgeAxis: kind === 'gable' ? 'x' : undefined, eave_mm: 2780 });
    const cut = defaultCut(B)!;
    expect(cut.a[0]).toBe(cut.b[0]);                                 // across the ridge (ridge along x → the line runs along y)
    expect(Math.min(cut.a[1], cut.b[1])).toBeLessThan(-650);          // spans the whole building, overhangs included
    expect(Math.max(cut.a[1], cut.b[1])).toBeGreaterThan(6650);
    const s = sectionDrawing(part(cut), B), e = elevationDrawing(part(null), B, 'E');
    const [sr, se, er, ee] = [marks(s, 'ridge')[0], marks(s, 'eaves')[0], marks(e, 'ridge')[0], marks(e, 'eaves')[0]];
    expect(sr).toBeGreaterThan(se);
    expect(Math.abs(sr - er)).toBeLessThanOrEqual(10);
    expect(Math.abs(se - ee)).toBeLessThanOrEqual(10);
    // the roof is cut along its slopes (hatched rafters), not a flat slab
    const roof = s.items.filter(i => i.layer === 'cut' && i.hatch === 'wood');
    const ys = roof.flatMap(i => i.points.map(p => p[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(2000);
  });
  it('a hip roof seen in a section along the ridge shows its hips beyond the cut', () => {
    const B = withRoof({ kind: 'hip', eave_mm: 2780 });
    const s = sectionDrawing(part({ a: [-2000, 2000], b: [11000, 2000] }), B);
    expect(s.items.some(i => i.layer === 'beyond' && i.pick === 'demo/model#RF1')).toBe(true);
  });
  it('all drawing text is English (no Polish captions)', () => {
    const s = sectionDrawing(part(defaultCut(B0)), B0), e = elevationDrawing(part(null), B0, 'S');
    const t = [...s.items, ...e.items].filter(i => i.kind === 'text').map(i => i.text ?? '').join(' | ');
    expect(t).not.toMatch(/kalenica|okap|teren|skala|PRZEKRÓJ|ELEWACJA|Krokwie|wierzch|ławy/);
    expect(s.datum).toMatch(/^±0\.00 = finished ground floor level/);
  });
});

describe('flat roof (rebuild bug 7)', () => {
  const W: [number, number][] = [[-650, -650], [9650, -650], [9650, 6650], [-650, 6650]];
  const inner: [number, number][] = [[-250, -250], [9250, -250], [9250, 6250], [-250, 6250]];
  const B = withRoof({ kind: 'flat', pitchDeg: 0, outline: W, ridge_mm: 3400, eave_mm: 3400, buildup_mm: 400, parapet_mm: 600, parapetThickness_mm: 400, planes: [{ outline: inner, eq: [0, 0, 3400] }] });
  const texts = (d: Drawing) => d.items.filter(i => i.kind === 'text').map(i => i.text ?? '');
  it('the section draws the build-up and the parapet – no rafters, no wool, no ridge', () => {
    const s = sectionDrawing(part({ a: [4500, -2000], b: [4500, 8000] }), B);
    expect(s.items.some(i => i.hatch === 'wood')).toBe(false);
    expect(texts(s).some(t => /rafter|wool/i.test(t))).toBe(false);
    expect(texts(s).some(t => /^Flat roof 40 cm/.test(t))).toBe(true);
    expect(marks(s, 'ridge')).toHaveLength(0);
    expect(marks(s, 'top of roof')[0]).toBeCloseTo(3400, -1);
    expect(marks(s, 'top of parapet')[0]).toBeCloseTo(4000, -1);
    // two parapets, one over each outer wall, 400 mm wide from the build-up's underside to their top
    const par = s.items.filter(i => i.layer === 'cut' && i.hatch === 'masonry' && i.pick === 'demo/model#RF1');
    expect(par).toHaveLength(2);
    for (const p of par) { const xs = p.points.map(q => q[0]), zs = p.points.map(q => q[1]); expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(400, 0); expect(Math.min(...zs)).toBeCloseTo(3000, 0); expect(Math.max(...zs)).toBeCloseTo(4000, 0); }
  });
  it('the elevation shows the parapet as the top of the façade', () => {
    const e = elevationDrawing(part(null), B, 'S');
    expect(marks(e, 'top of parapet')[0]).toBeCloseTo(4000, -1);
    expect(marks(e, 'ridge')).toHaveLength(0);
  });
});
