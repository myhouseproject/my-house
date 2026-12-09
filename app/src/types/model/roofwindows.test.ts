// E12-F02-S02: roof windows – placed on the slope they face, derived from the solved roof, cut into the 3D roof, drawn
// on the roof plan, counted as windows (schedule, daylight of the room under them), kept when the roof is re-shaped.
import { describe, expect, it } from 'vitest';
import { solveRoof } from '../../kernel/building/roof';
import { attic } from '../../kernel/building/fixtures';
import type { ApplyContext, Parts } from '../../sdk';
import type { Assembly } from './compute';
import { roofWindows, semantic } from './compute';
import { putRoof, putRoofWindow, removeRoofWindow } from './commands';
import { MODEL, emptyModel, type ModelPart, type RoofWindow } from './model';
import { roofPlanDrawing } from './roofplan';
import { nextRoofWindowId, placeRoofWindows, planeForSide, roofPlanesOf, sidesOf } from './roofwindows';
import { buildScene } from './scene3d';
import type { SolvedRoofEx } from '../../kernel/building/roof';

const top = attic();
const solved = (kind: 'gable' | 'hip' | 'flat', extra = {}) =>
  solveRoof({ id: 'RF', kind, pitchDeg: { value: 30, status: 'project' }, overhang: { value: 500, status: 'project' }, ridgeAxis: 'x', ...extra }, top).roof as SolvedRoofEx;
const asm = (r: SolvedRoofEx): Assembly => ({ building: { levels: [{ ...top, roofs: [r] }], problems: [] }, urn: (_l: string, e: string) => (e.startsWith('R') ? `w/m#${e}` : `w/fp#${e}`), inputs: [], owned: new Set(['RF', 'RW1']), modelPrefix: 'w/m' }) as unknown as Assembly;
const win = (o: Partial<RoofWindow> = {}): RoofWindow => ({ id: 'RW1', side: 'S', along_mm: 0, up_mm: 1000, width_mm: 780, height_mm: 1180, ...o });
const part = (r: SolvedRoofEx, windows: RoofWindow[]): ModelPart => ({ ...emptyModel(), roofs: [{ id: 'RF', level: top.level.id, kind: r.kind, pitchDeg: { value: 30, status: 'project' }, overhang_mm: { value: 500, status: 'project' }, ridgeAxis: 'x', windows }] });

describe('roof windows: placement', () => {
  it('a gable roof (ridge left to right) has a top and a bottom slope; a window sits on the one it faces', () => {
    const planes = roofPlanesOf(solved('gable'));
    expect(sidesOf(planes).sort()).toEqual(['N', 'S']);
    const { placed, problems } = placeRoofWindows('RF', planes, [win()]);
    expect(problems).toEqual([]);
    const w = placed[0];
    expect(w.plane).toBe(planeForSide(planes, 'S'));
    // 1180 mm up a 30° slope is 1180·cos 30° in plan; the width stays 780
    const ys = w.plan.map(p => p[1]), xs = w.plan.map(p => p[0]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(1180 * Math.cos(Math.PI / 6), 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(780, 0);
    // its bottom edge is 1000 mm up the slope from the eave: lower z at the bottom, higher at the top
    expect(w.zMax - w.zMin).toBeCloseTo(1180 * Math.sin(Math.PI / 6), 0);
  });
  it('a window off the slope or on a side the roof has no slope towards is reported, not drawn', () => {
    const planes = roofPlanesOf(solved('gable'));
    const r = placeRoofWindows('RF', planes, [win({ id: 'RW1', up_mm: 40000 }), win({ id: 'RW2', side: 'E' })]);
    expect(r.placed).toEqual([]);
    expect(r.problems).toEqual([{ id: 'RW1', roof: 'RF', reason: 'outside' }, { id: 'RW2', roof: 'RF', reason: 'no-slope' }]);
  });
  it('a flat roof takes windows on its top, offset from the middle', () => {
    const planes = roofPlanesOf(solved('flat', { buildup: 300 }));
    expect(sidesOf(planes)).toEqual(['top']);
    const { placed } = placeRoofWindows('RF', planes, [win({ side: 'top', up_mm: 0, width_mm: 1000, height_mm: 1000 })]);
    expect(placed).toHaveLength(1);
    expect(placed[0].zMax).toBe(placed[0].zMin);
  });
  it('a positive sideways offset is to the right seen from outside; an overlapping window is reported', () => {
    const planes = roofPlanesOf(solved('gable'));
    // the bottom (S) slope seen from outside looks north: right is +x
    const [a, b] = placeRoofWindows('RF', planes, [win({ along_mm: 0 }), win({ id: 'RW2', along_mm: 2000 })]).placed;
    expect(b.centre[0] - a.centre[0]).toBeCloseTo(2000, 0);
    const r = placeRoofWindows('RF', planes, [win(), win({ id: 'RW2', along_mm: 300 })]);
    expect(r.placed.map(w => w.id)).toEqual(['RW1']);
    expect(r.problems).toEqual([{ id: 'RW2', roof: 'RF', reason: 'overlap' }]);
  });
  it('ids run on over all roofs', () => {
    expect(nextRoofWindowId([{ windows: [{ id: 'RW1' }] }, { windows: [{ id: 'RW2' }] }, {}])).toBe('RW3');
  });
});

describe('roof windows: outputs', () => {
  it('the 3D roof gets a hole and the window its frame and pane', () => {
    const r = solved('gable'), a = asm(r), p = part(r, [win()]);
    const scene = buildScene({ building: a.building, urn: a.urn, cut: null, roofs: p.roofs });
    const roofPlanes = scene.nodes.filter(n => n.kind === 'roof');
    expect(roofPlanes.filter(n => n.geometry.kind === 'polygon' && n.geometry.holes?.length)).toHaveLength(1);
    const own = scene.nodes.filter(n => n.element === 'w/m#RW1');
    expect(own.map(n => n.material).sort()).toEqual(['frame', 'glass']);
    expect(own.every(n => n.layer === 'roof' && n.transform)).toBe(true);
  });
  it('a flat roof window cuts the build-up and stands on a kerb', () => {
    const r = solved('flat', { buildup: 300 }), a = asm(r), p = part(r, [win({ side: 'top', up_mm: 0 })]);
    const scene = buildScene({ building: a.building, urn: a.urn, cut: null, roofs: p.roofs });
    expect(scene.nodes.some(n => n.kind === 'roof' && n.geometry.kind === 'extrusion' && n.geometry.holes?.length === 1)).toBe(true);
    expect(scene.nodes.filter(n => n.element === 'w/m#RW1').map(n => n.id).sort()).toEqual(['w/m#RW1:glass', 'w/m#RW1:kerb']);
  });
  it('it is a window in the quantities: the window schedule and the daylight of the room under it', () => {
    const r = solved('gable'), a = asm(r);
    const before = semantic(a, part(r, [])).tables.Openings.length;
    const t = semantic(a, part(r, [win()])).tables;
    expect(t.Openings).toHaveLength(before + 1);
    const row = t.Openings.find(o => o.id === 'RW1')!;
    expect(row).toMatchObject({ kind: 'window', host: 'w/m#RF', label: 'Roof window', width_mm: 780, height_mm: 1180, area_m2: 0.9204 });
    expect(row.head_mm).toBeGreaterThan(row.sill_mm);
    expect(row.rooms.length).toBeLessThanOrEqual(1);
  });
  it('the roof plan draws it with its mark and size; a misfit becomes a remark', () => {
    const r = solved('gable'), a = asm(r);
    const d = roofPlanDrawing(a, part(r, [win()]));
    expect(d.items.some(i => i.kind === 'text' && i.text === 'RW1 78×118')).toBe(true);
    expect(roofWindows(a, part(r, [win({ up_mm: 40000 })])).problems).toEqual([{ id: 'RW1', roof: 'RF', reason: 'outside' }]);
  });
});

describe('roof windows: commands', () => {
  const ctx = { at: '2026-12-09T00:00:00Z', author: 't' } as unknown as ApplyContext;
  const start: Parts = { [MODEL]: { ...emptyModel(), roofs: [{ id: 'RF', level: 'L1', kind: 'gable', pitchDeg: { value: 40, status: 'project' }, overhang_mm: { value: 500, status: 'project' } }] } } as unknown as Parts;
  const run = <P,>(c: { apply: (ctx: ApplyContext, parts: Readonly<Parts>, p: P) => { parts: Parts } }, parts: Parts, p: P) => c.apply(ctx, parts, p).parts;
  const roofOf = (p: Parts) => (p[MODEL] as ModelPart).roofs[0];
  it('adds, changes and removes a window; re-shaping the roof keeps it', () => {
    let p = run(putRoofWindow, start, { roof: 'RF', ...win() });
    p = run(putRoofWindow, p, { roof: 'RF', ...win({ up_mm: 1500.4 }) });
    expect(roofOf(p).windows).toEqual([win({ up_mm: 1500 })]);
    p = run(putRoof, p, { id: 'RF', level: 'L1', kind: 'hip', pitchDeg: 35, overhang_mm: 600 });
    expect(roofOf(p).kind).toBe('hip');
    expect(roofOf(p).windows).toHaveLength(1);
    p = run(removeRoofWindow, p, { roof: 'RF', id: 'RW1' });
    expect(roofOf(p).windows).toBeUndefined();
  });
  it('refuses a window on a missing roof or an id used on another roof', () => {
    expect(() => run(putRoofWindow, start, { roof: 'RX', ...win() })).toThrow(/no roof RX/);
    expect(() => run(putRoofWindow, start, { roof: 'RF', ...win({ id: 'RF' }) })).toThrow(/already used/);
    const two: Parts = { [MODEL]: { ...(start[MODEL] as ModelPart), roofs: [roofOf(start), { ...roofOf(start), id: 'RF2', windows: [win()] }] } } as unknown as Parts;
    expect(() => run(putRoofWindow, two, { roof: 'RF', ...win() })).toThrow(/another roof/);
  });
});
