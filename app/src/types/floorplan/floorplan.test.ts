import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, loadParts, runConformanceLite, type LoadedComponent, type Parts } from './test-utils';
import floorplan from './index';
import { resistanceOf } from './resistance';
import { planProblems, validate } from './compute';
import { demoComponent, legacyParts, legacyRefs } from './fixtures';
import { planParts, solveParts } from './plan-model';
import { planData } from './plan-data';
import type { GeometryLevel, RoomSet } from './model';

const fixture = async (i = 0) => (await floorplan.fixtures!()).cases[i].component;
const loaded = (c: LoadedComponent): LoadedComponent => ({ ...c, parts: loadParts(floorplan, c).parts });
const rooms = (c: LoadedComponent) => computeOutput(floorplan, c, 'rooms') as RoomSet;
const area = (c: LoadedComponent, id: string) => rooms(c).rooms.find(r => r.id === id)!.area_m2;
const wall = (parts: Parts, id: string) => planParts(parts).walls.walls.find(w => w.id === id)!;
const at = (c: LoadedComponent, parts: Parts): LoadedComponent => ({ ...c, parts });
const run = (c: LoadedComponent, type: string, payload: unknown, claim?: Parameters<typeof applyCommand>[4]) => at(c, applyCommand(floorplan, c, type, payload as never, claim));

describe('floorplan on the kernel (E15-F02-S01)', () => {
  it('document/2 parts migrate on load and give the legacy areas', async () => {
    const c = loaded(await fixture(1));
    const r = loadParts(floorplan, await fixture(1));
    expect(r.errors).toEqual([]);
    expect(r.migrated).toEqual(['walls.yaml: 1 → 2', 'openings.yaml: 1 → 2', 'rooms.yaml: 1 → 2']);
    expect(area(c, 'R01')).toBe(27.303);
    expect(area(c, 'R02')).toBe(21.603);
    // kinds: outer walls exterior, partition kept; thickness kept as a core override with its claim stack
    const w = planParts(c.parts).walls;
    expect(w.walls.map(x => [x.id, x.kind])).toEqual([['N', 'exterior'], ['S', 'exterior'], ['W', 'exterior'], ['E', 'exterior'], ['P1', 'partition']]);
    expect(w.walls[0].line!.status).toBe('measured');
    expect(w.walls[4].layers!.core.value).toBe(120);
    // openings keep their absolute position (datum world) and resolve to the same gap
    const g = computeOutput(floorplan, c, 'level') as GeometryLevel;
    expect(g.openings.find(o => o.id === 'D1')!.rect).toEqual([4940, 2500, 5060, 3400]);
    expect(g.openings.find(o => o.id === 'D1')!.rooms).toEqual([1, 2]);
    // rooms: seeds inside, evidence kept, no unbound edges → no separators
    const rp = planParts(c.parts).rooms;
    expect(rp.separators).toEqual([]);
    expect(rp.rooms[0].evidence).toEqual({ polygon_mm: [[150, 5850], [150, 150], [4940, 150], [4940, 5850]], area_m2: 27.3 });
  });
  it('migration is idempotent', async () => {
    const c = loaded(await fixture(1));
    for (const [path, decl] of Object.entries(floorplan.definition.parts)) if (decl.migrate?.[1]) expect(decl.migrate[1](c.parts[path])).toEqual(c.parts[path]);
  });
  it('v2 fixture: measured plaster moves R01 finish face; Geometry.Level carries the solution', async () => {
    const c0 = await fixture(0);
    expect(area(c0, 'R01')).toBe(27.303);
    const c = run(c0, 'floorplan.setLayer', { wall: 'P1', key: 'finish:-1', value: 15, expression: '1,5cm' }, { claim: { status: 'measured' } });
    // the measured clear width (driving dimension WYM1 = 4790) moves P1 by +15 – the room keeps its width
    expect(area(c, 'R01')).toBe(27.303);
    const g = computeOutput(floorplan, c, 'level') as GeometryLevel;
    expect(g.walls.find(w => w.id === 'P1')!.thickness_mm).toBe(135);
    expect(area(c, 'R02')).toBe(21.518);             // (8850 − 5075) × 5700
    expect(g.slabs).toEqual([]);
    expect((g.solution as { surfaces: unknown[] }).surfaces.length).toBeGreaterThan(8);
    expect(g.level).toMatchObject({ id: 'L0', ceiling_mm: 2600 });
  });
  it('L-shaped fixture solves without errors', async () => {
    const c = await fixture(2);
    expect(rooms(c).rooms.map(r => r.id)).toEqual(['R01', 'R02', 'R03']);
    expect(planProblems({ componentId: 'plan-l', workspace: 'demo' }, c.parts).filter(p => p.severity === 'error')).toEqual([]);
  });
});

describe('commands keep R0 behaviour', () => {
  it('moving the partition changes both rooms; claims carry the expression', async () => {
    const c = loaded(await fixture(1));
    const m = run(c, 'floorplan.moveWall', { wall: 'P1', delta: 100 }, { claim: { status: 'assumed', expression: '+10cm' } });
    expect(wall(m.parts, 'P1').line).toMatchObject({ value: 5100, status: 'assumed' });
    expect(wall(m.parts, 'P1').line!.claims.at(-1)).toMatchObject({ value: 5100, expression: '+10cm', on: '2026-01-01', by: 'owner' });
    expect(area(m, 'R01')).toBeCloseTo(4.89 * 5.7, 4);
    expect(area(m, 'R02')).toBeCloseTo(3.69 * 5.7, 4);
    // the door moves with its host (rooms on both sides kept)
    expect((computeOutput(floorplan, m, 'level') as GeometryLevel).openings.find(o => o.id === 'D1')!.rect[0]).toBe(5040);
  });
  it('a measured value resists a weaker claim without intent (claim kept in the stack)', async () => {
    const c = loaded(await fixture(1));
    expect(resistanceOf(c.parts, 'floorplan.moveWall', { wall: 'N', delta: 50 })).toBe('measured');
    expect(resistanceOf(c.parts, 'floorplan.moveWall', { wall: 'N', delta: 50 }, { status: 'assumed', intent: 'change' })).toBeNull();
    const silent = run(c, 'floorplan.moveWall', { wall: 'N', delta: 50 });
    expect(wall(silent.parts, 'N').line!.value).toBe(0);
    expect(wall(silent.parts, 'N').line!.claims).toHaveLength(2);
    const planned = run(c, 'floorplan.moveWall', { wall: 'N', delta: 50 }, { claim: { status: 'assumed', intent: 'change' } });
    expect(wall(planned.parts, 'N').line).toMatchObject({ value: 50, status: 'assumed' });
    const corrected = run(c, 'floorplan.setWallLine', { wall: 'N', value: -20 }, { claim: { status: 'measured', intent: 'correction' } });
    expect(wall(corrected.parts, 'N').line).toMatchObject({ value: -20, status: 'measured' });
  });
  it('unlock and planned change show up in the checks', async () => {
    const c = loaded(await fixture(1));
    const ctx = { componentId: 'plan-l0', workspace: 'demo' };
    expect(planProblems(ctx, run(c, 'floorplan.moveWall', { wall: 'N', delta: 10 }, { claim: { status: 'assumed', intent: 'unlock' } }).parts).map(p => p.id)).toContain('unlock-N-oś');
    expect(planProblems(ctx, run(c, 'floorplan.moveWall', { wall: 'N', delta: 10 }, { claim: { status: 'assumed', intent: 'change' } }).parts).map(p => p.id)).toContain('change-N-oś');
  });
  it('opening params and thickness', async () => {
    const c = loaded(await fixture(1));
    const p = run(c, 'floorplan.setOpeningParam', { opening: 'D1', param: 'width', value: 1000 });
    expect(rooms(p).rooms[0].openings.find(o => o.id === 'D1')!.width_mm).toBe(1000);
    const t = run(c, 'floorplan.setThickness', { wall: 'P1', value: 100 });
    expect(area(t, 'R01')).toBeCloseTo(4.8 * 5.7, 4);
  });
  it('validate() reports dangling references; area check vs reported area', async () => {
    const c = loaded(await fixture(1));
    const op = planParts(c.parts).openings;
    const broken = { ...c.parts, 'openings.yaml': { openings: [{ ...op.openings[0], host: 'X9' }] } } as Parts;
    expect(validate(broken).map(p => p.message)).toContain('D1: nieznana ściana X9');
    const moved = run(c, 'floorplan.moveWall', { wall: 'P1', delta: 600 });
    expect(planProblems({ componentId: 'plan-l0', workspace: 'demo' }, moved.parts).map(p => p.id)).toContain('area-R01');
  });
  it('the legacy view keeps the R0 editor working', async () => {
    const c = loaded(await fixture(1));
    const v = planData(c.parts, { level: 'L0' });
    expect(v.walls.map(w => w.id)).toEqual(['N', 'S', 'W', 'E', 'P1']);
    expect(v.openings.find(o => o.id === 'D1')!.along.value).toBe(2500);
    expect(v.rooms[0].vertices_mm).toEqual([[4940, 150], [4940, 5850], [150, 5850], [150, 150]]);
  });
});

describe('conformance', () => {
  it('passes the plugin conformance kit', async () => {
    const r = await runConformanceLite(floorplan);
    expect(r.ok, r.text).toBe(true);
  });
  it('legacy component (v1 PartRefs) is a fixture case', async () => {
    const c = demoComponent(floorplan, 'x', legacyParts(), legacyRefs(floorplan));
    expect(c.component.parts.find(p => p.path === 'walls.yaml')!.schema).toBe('walls.yaml/1');
    void solveParts;
  });
});
