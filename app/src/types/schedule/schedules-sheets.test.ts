// Backlog items OUT-SCHED-008..011: roof plane schedule, the item name follows the template, totals above the rows,
// and a schedule with no rows is flagged instead of reading "Up to date".
import { describe, expect, it } from 'vitest';
import { TableV1_3, contracts } from '../../contracts';
import { assembleBuilding } from '../../kernel/building/assemble';
import { AUTHORED, twoStoreys } from '../../kernel/building/fixtures';
import { semanticEx } from '../../kernel/semantic/semantic';
import { applyCommand, type Json } from '../../sdk';
import schedule from './index';
import { checks, displayNames, schedule as run } from './compute';
import { emptySchedule, type SchedulePart } from './model';
import { nameForTemplate } from './naming';
import semantic from './fixture-semantic.json';

const tables = semanticEx(assembleBuilding(twoStoreys(), AUTHORED), l => `demo/plan-${l.toLowerCase()}`) as unknown as Record<string, Record<string, unknown>[]>;
const live = { semantic: [{ connectorId: 'c', payload: { tables, relationships: [], measures: [] } }] };
const withTemplate = (template: SchedulePart['template']): SchedulePart => {
  const comp = { parts: { 'schedule.yaml': emptySchedule() as unknown as Json } } as never;
  return applyCommand(schedule, comp, 'schedule.setTemplate', { template })['schedule.yaml'] as unknown as SchedulePart;
};

describe('roof schedule (OUT-SCHED-008)', () => {
  it('lists every roof plane with pitch, plan and sloped area', () => {
    const t = run(withTemplate('roofs'), live).table;
    expect(t.title).toBe('Roof schedule');
    expect(t.rows).toHaveLength(tables.RoofPlanes.length);
    expect(t.rows.length).toBeGreaterThan(1);
    expect(t.columns.map(c => c.id)).toEqual(['plane', 'roof', 'kind', 'level', 'pitchDeg', 'area_m2', 'slopeArea_m2', 'buildup_mm']);
    const roofSlope = tables.Roofs.reduce((a, r) => a + Number(r.slopeArea_m2), 0);
    expect(Number(t.totals.slopeArea_m2)).toBeCloseTo(roofSlope, 1);
    for (const r of t.rows) expect(Number(r.cells.pitchDeg)).toBeGreaterThan(0);
    expect(t.groups?.length).toBeGreaterThan(0);   // grouped by roof
  });
});

describe('schedule name follows its template (OUT-SCHED-009)', () => {
  it('a default name is renamed with the template, a typed one is kept', () => {
    expect(nameForTemplate('Room schedule', 'doors')).toBe('Door schedule');
    expect(nameForTemplate('Schedule', 'windows')).toBe('Window schedule');
    expect(nameForTemplate('Schedule 2', 'doors')).toBe('Door schedule 2');
    expect(nameForTemplate('Zestawienie pomieszczeń', 'roofs')).toBe('Roof schedule');
    expect(nameForTemplate('Door schedule', 'doors')).toBeNull();
    expect(nameForTemplate('Ground floor doors for the joiner', 'windows')).toBeNull();
  });
  it('switching the template retitles the schedule itself', () => {
    expect(withTemplate('doors').title).toBe('Door schedule');
  });
});

describe('totals above the rows (OUT-SCHED-010)', () => {
  it('the toggle publishes Table@1.3 totalsAt: top', () => {
    const def = { ...emptySchedule(), totalsTop: true };
    const t = run(def, { semantic: [{ connectorId: 'x', payload: semantic }] }).table;
    expect(t.totalsAt).toBe('top');
    expect(TableV1_3.schema.safeParse(t).success).toBe(true);
    expect(contracts.get('Table')?.version).toBe('1.3.0');
    // off by default, and the bottom layout is unchanged
    const b = run(emptySchedule(), { semantic: [{ connectorId: 'x', payload: semantic }] }).table;
    expect(b.totalsAt).toBeUndefined();
  });
  it('the command toggles it (undoable like every command)', () => {
    const comp = { parts: { 'schedule.yaml': emptySchedule() as unknown as Json } } as never;
    const parts = applyCommand(schedule, comp, 'schedule.setTotalsTop', { top: true });
    expect((parts['schedule.yaml'] as unknown as SchedulePart).totalsTop).toBe(true);
  });
});

describe('a schedule with no rows is flagged (OUT-SCHED-011)', () => {
  const ctx = { componentId: 'sched', workspace: 'w', typeVersion: '1.5.0', settings: {}, log: () => {} };
  const check = checks.find(c => c.id === 'schedule.noRows')!;
  it('zero rows from a wrong source gives a warning, not "Up to date"', () => {
    // wired to a source with no rooms (a bathroom helper item): the room schedule computes 0 rows
    const parts = { 'schedule.yaml': emptySchedule() as unknown as Json };
    const t = run(emptySchedule(), { rooms: [{ connectorId: 'k', payload: { rooms: [] } }] }).table;
    expect(t.rows).toHaveLength(0);
    const ps = check.run(ctx, parts, { table: t });
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('warning');
    expect(typeof ps[0].text === 'object' && ps[0].text.en).toMatch(/no rows.*Connect the building model or the floor plans in Dependencies/s);
  });
  it('rows, or filters that leave none, are told apart', () => {
    const parts = { 'schedule.yaml': emptySchedule() as unknown as Json };
    const full = run(emptySchedule(), { semantic: [{ connectorId: 'x', payload: semantic }] }).table;
    expect(check.run(ctx, parts, { table: full })).toEqual([]);
    const filtered = { ...emptySchedule(), filters: [{ column: 'area_m2', op: '>' as const, value: 9999 }] };
    const ps = check.run(ctx, { 'schedule.yaml': filtered as unknown as Json }, { table: run(filtered, { semantic: [{ connectorId: 'x', payload: semantic }] }).table });
    expect(typeof ps[0].text === 'object' && ps[0].text.en).toMatch(/filters leave none/);
  });
  it('a new room schedule reads the rooms of every connected floor plan', () => {
    const plan = (id: string, level: string) => ({ connectorId: id, payload: { rooms: [{ urn: `w/${id}#R01`, id: 'R01', number: 1, name: `Room ${id}`, level, levelName: level, area_m2: 10, perimeter_mm: 13000, clearHeight_mm: 2600, openings: [], status: 'project' }] } });
    const t = run(emptySchedule(), { rooms: [plan('ground', 'L0'), plan('first', 'L1')] }).table;
    expect(t.rows).toHaveLength(2);
  });
});

describe('renumbered rooms in schedules (#856)', () => {
  it('a room created as R01 and renumbered to 7 reads R07 in the room schedule and "R07 Bathroom" where other tables name it', () => {
    const renumbered = { ...tables, Rooms: tables.Rooms.map((r, i) => (i === 0 ? { ...r, id: 'R01', number: 7, name: 'Bathroom' } : r)) };
    const urn = String(renumbered.Rooms[0].urn);
    const t = run(withTemplate('rooms'), { semantic: [{ connectorId: 'c', payload: { tables: renumbered, relationships: [], measures: [] } }] }).table;
    const row = t.rows.find(r => r.cells.name === 'Bathroom')!;
    expect(row.cells.room).toBe('R07');
    expect(t.rows.some(r => r.cells.room === 'R01')).toBe(false);
    // other tables (finishes, shopping, surfaces) name the room by its urn: "R07 Bathroom"
    expect(displayNames(renumbered).cell('room', urn, {}, 'Surfaces')).toBe('R07 Bathroom');
  });
});
