import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent, type Parts } from '../../sdk';
import floorplan from './index';
import { resistanceOf } from './commands';
import { planProblems, validate } from './compute';
import { planData } from './plan-data';
import type { RoomSet, WallsPart } from './model';

const fixture = async () => (await floorplan.fixtures!()).cases[0].component;
const area = (c: LoadedComponent, id: string) => (computeOutput(floorplan, c, 'rooms') as RoomSet).rooms.find(r => r.id === id)!.area_m2;
const wall = (parts: Parts, id: string) => (parts['walls.yaml'] as WallsPart).walls.find(w => w.id === id)!;
const at = (c: LoadedComponent, parts: Parts): LoadedComponent => ({ ...c, parts });

describe('floorplan geometry and commands', () => {
  it('derives room areas from walls (rooms bound to wall faces)', async () => {
    const c = await fixture();
    expect(area(c, 'R01')).toBeCloseTo(4.79 * 5.7, 4);
    expect(area(c, 'R02')).toBeCloseTo(3.79 * 5.7, 4);
  });
  it('moving the partition changes both rooms; the door moves with it', async () => {
    const c = await fixture();
    const parts = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'P1', delta: 100 }, { claim: { status: 'assumed', expression: '+10cm' } });
    expect(wall(parts, 'P1').line).toMatchObject({ value: 5100, status: 'assumed' });
    expect(wall(parts, 'P1').line.claims.at(-1)).toMatchObject({ value: 5100, expression: '+10cm', on: '2026-01-01', by: 'owner' });
    expect(area(at(c, parts), 'R01')).toBeCloseTo(4.89 * 5.7, 4);
    expect(area(at(c, parts), 'R02')).toBeCloseTo(3.69 * 5.7, 4);
  });
  it('a measured value resists a weaker claim without intent (claim kept in the stack)', async () => {
    const c = await fixture();
    expect(resistanceOf(c.parts, 'floorplan.moveWall', { wall: 'N', delta: 50 })).toBe('measured');
    expect(resistanceOf(c.parts, 'floorplan.moveWall', { wall: 'N', delta: 50 }, { status: 'assumed', intent: 'change' })).toBeNull();
    const silent = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'N', delta: 50 });
    expect(wall(silent, 'N').line.value).toBe(0);
    expect(wall(silent, 'N').line.claims).toHaveLength(2);
    const planned = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'N', delta: 50 }, { claim: { status: 'assumed', intent: 'change' } });
    expect(wall(planned, 'N').line).toMatchObject({ value: 50, status: 'assumed' });
    const corrected = applyCommand(floorplan, c, 'floorplan.setWallLine', { wall: 'N', value: -20 }, { claim: { status: 'measured', intent: 'correction' } });
    expect(wall(corrected, 'N').line).toMatchObject({ value: -20, status: 'measured' });
  });
  it('unlock and planned change show up in the checks', async () => {
    const c = await fixture();
    const unlocked = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'N', delta: 10 }, { claim: { status: 'assumed', intent: 'unlock' } });
    const changed = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'N', delta: 10 }, { claim: { status: 'assumed', intent: 'change' } });
    const ctx = { componentId: 'plan-l0', workspace: 'demo' };
    expect(planProblems(ctx, planData(unlocked)).map(p => p.id)).toContain('unlock-N-oś');
    expect(planProblems(ctx, planData(changed)).map(p => p.id)).toContain('change-N-oś');
  });
  it('opening params and thickness', async () => {
    const c = await fixture();
    const p = applyCommand(floorplan, c, 'floorplan.setOpeningParam', { opening: 'D1', param: 'width', value: 1000 });
    const r = computeOutput(floorplan, at(c, p), 'rooms') as RoomSet;
    expect(r.rooms[0].openings.find(o => o.id === 'D1')!.width_mm).toBe(1000);
    const t = applyCommand(floorplan, c, 'floorplan.setThickness', { wall: 'P1', value: 100 });
    expect(area(at(c, t), 'R01')).toBeCloseTo(4.8 * 5.7, 4);
  });
  it('validate() reports dangling references; area check vs reported area', async () => {
    const c = await fixture();
    const broken = { ...c.parts, 'openings.yaml': { openings: [{ ...(c.parts['openings.yaml'] as { openings: object[] }).openings[0], host: 'X9' }] } } as Parts;
    expect(validate(broken).map(p => p.message)).toContain('D1: nieznana ściana X9');
    const moved = applyCommand(floorplan, c, 'floorplan.moveWall', { wall: 'P1', delta: 600 });
    expect(planProblems({ componentId: 'plan-l0', workspace: 'demo' }, planData(moved)).map(p => p.id)).toContain('area-R01');
  });
});
