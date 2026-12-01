import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, runChecks, type LoadedComponent } from './test-helpers';
import survey from './index';
import { surveyFindings } from './checks';
import { R01 } from './fixtures';
import type { Measurements, Reading, ReadingsPart } from './model';

const fixture = async (i = 0) => (await survey.fixtures!()).cases[i].component;
const readings = (parts: Record<string, unknown>) => (parts['readings.yaml'] as ReadingsPart).readings;
const withParts = (c: LoadedComponent, parts: LoadedComponent['parts']): LoadedComponent => ({ ...c, parts });

describe('E13-F01-S03 method, who, when, device, room', () => {
  it('status measured requires a method; approve can supply it and stamps who/when from the envelope', async () => {
    const c = await fixture();
    expect(() => applyCommand(survey, c, 'survey.approve', { key: 'm2' })).toThrow(/requires a method/);
    expect(() => applyCommand(survey, c, 'survey.addReading', { label: 'x', value_mm: 10, status: 'measured' })).toThrow(/requires a method/);
    const p = applyCommand(survey, c, 'survey.approve', { key: 'm2', method: 'laser' }, { at: '2026-02-03T08:00:00Z', author: 'owner' });
    expect(readings(p)[1]).toMatchObject({ status: 'measured', method: 'laser', by: 'owner', at: '2026-02-03T08:00:00Z' });
  });
  it('keeps metadata in Measurements and refuses to clear the method of a measured reading', async () => {
    const c = await fixture(2);
    const m = computeOutput(survey, c, 'measurements') as Measurements;
    expect(m.readings[0]).toMatchObject({ method: 'laser', by: 'owner', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } });
    expect(m.spec).toEqual({ id: 'spec-r01', note: 'Pomiary syntetyczne do testów.' });
    expect(() => applyCommand(survey, c, 'survey.clearMeta', { key: 'm1', fields: ['method'] })).toThrow(/keeps its method/);
    expect(readings(applyCommand(survey, c, 'survey.clearMeta', { key: 'm1', fields: ['room', 'device'] }))[0].room).toBeUndefined();
  });
});

describe('E13-F02 phone capture batch', () => {
  it('adds all readings as one command with deterministic keys', async () => {
    const c = await fixture(2);
    const p = applyCommand(survey, c, 'survey.captureBatch', { readings: [
      { label: 'R01 wysokość', value_mm: 2600, status: 'measured', method: 'laser', datum: 'floor', room: 'R01', target: { element: 'R01', quantity: 'height' } },
      { label: 'R01 S3', value_mm: 2482, expression: '248,2cm', status: 'measured', method: 'tape', room: 'R01', target: { element: 'R01.S3', quantity: 'length' } },
    ] });
    expect(readings(p).slice(-2).map(r => [r.key, r.value_mm])).toEqual([['m7', 2600], ['m8', 2482]]);
    expect(() => applyCommand(survey, c, 'survey.captureBatch', { readings: [{ label: 'x', value_mm: 1, status: 'measured' }] })).toThrow(/method/);
  });
  it('free sketch line is stored rounded and removable', async () => {
    const c = await fixture(2);
    const p = applyCommand(survey, c, 'survey.setSketch', { key: 'm1', line: [[0.04, 0], [2480.06, 0]] });
    expect(readings(p)[0].sketch).toEqual([[0, 0], [2480.1, 0]]);
    expect(readings(applyCommand(survey, withParts(c, p), 'survey.setSketch', { key: 'm1', line: null }))[0].sketch).toBeUndefined();
  });
});

describe('E13-F01-S04 survey checks', () => {
  it('flags the 18 mm diagonal deviation of the synthetic R01 as a warning', () => {
    const f = surveyFindings(R01.readings);
    const d = f.find(x => x.kind === 'diagonal')!;
    expect(d).toMatchObject({ level: 'warning', room: 'R01', keys: ['m6'] });
    expect(d.deviation_mm).toBeCloseTo(18, 0);
  });
  it('accepts a diagonal within tolerance as OK (shown in the footer, not in Problems)', () => {
    const rs = R01.readings.map(r => (r.key === 'm6' ? { ...r, value_mm: 4668 } : r));
    expect(surveyFindings(rs).find(x => x.kind === 'diagonal')).toMatchObject({ level: 'ok' });
  });
  it('sum of segments vs overall, repeated readings, outliers, duplicates', () => {
    const base = { status: 'measured' as const, method: 'tape' as const };
    const rs: Reading[] = [
      { key: 'a', label: 'S1 całość', value_mm: 2650, ...base, target: { element: 'R02.S1', quantity: 'length' } },
      { key: 'b', label: 'S1 do okna', value_mm: 750, ...base, segmentOf: 'a' },
      { key: 'c', label: 'S1 okno', value_mm: 1000, ...base, segmentOf: 'a' },
      { key: 'd', label: 'S1 za oknem', value_mm: 912, ...base, segmentOf: 'a' },
      { key: 'e', label: 'S1 drugi raz', value_mm: 2660, ...base, target: { element: 'R02.S1', quantity: 'length' } },
      { key: 'f', label: 'P1 grubość', value_mm: 12, ...base, target: { element: 'P1', quantity: 'thickness' } },
      { key: 'g', label: 'P2 grubość', value_mm: 120, ...base, target: { element: 'P2', quantity: 'thickness' } },
      { key: 'h', label: 'P2 grubość', value_mm: 120, ...base, target: { element: 'P2', quantity: 'thickness' } },
    ];
    const f = surveyFindings(rs);
    expect(f.find(x => x.kind === 'segments')).toMatchObject({ level: 'warning', deviation_mm: 12 });
    expect(f.find(x => x.kind === 'repeat')).toMatchObject({ level: 'warning', keys: ['a', 'e'], deviation_mm: 10 });
    expect(f.find(x => x.kind === 'outlier')).toMatchObject({ keys: ['f'] });
    expect(f.find(x => x.kind === 'duplicate')).toMatchObject({ keys: ['h', 'g'] });
  });
  it('checks reach Problems (warnings only, no OK rows)', async () => {
    const c = await fixture(2);
    const problems = runChecks(survey, c);
    expect(problems.some(p => p.id.startsWith('survey.diagonal.R01') && p.severity === 'warning')).toBe(true);
    expect(problems.every(p => !/OK$/.test(p.message))).toBe(true);
  });
});
