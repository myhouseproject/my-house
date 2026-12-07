import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent } from '../../sdk';
import survey from './index';
import { statusOf } from './compute';
import type { Measurements, ReadingsPart } from './model';

const fixture = async () => (await survey.fixtures!()).cases[0].component;
const readings = (parts: Record<string, unknown>) => (parts['readings.yaml'] as ReadingsPart).readings;
const withParts = (c: LoadedComponent, parts: LoadedComponent['parts']): LoadedComponent => ({ ...c, parts });

describe('survey commands', () => {
  it('adds a reading as to_verify with a deterministic key and keeps the expression', async () => {
    const c = await fixture();
    const parts = applyCommand(survey, c, 'survey.addReading', { label: 'Okno W05 szerokość', value_mm: 2650, expression: '75+100+90cm' });
    expect(readings(parts).at(-1)).toEqual({ key: 'm4', label: 'Okno W05 szerokość', value_mm: 2650, status: 'to_verify', expression: '75+100+90cm' });
  });
  it('a corrected value goes back to verification; approve makes it measured', async () => {
    const c = await fixture();
    const p1 = applyCommand(survey, c, 'survey.updateReading', { key: 'm1', value_mm: 2652, expression: '265,2cm' });
    expect(readings(p1)[0]).toMatchObject({ value_mm: 2652, status: 'to_verify', expression: '265,2cm' });
    const p2 = applyCommand(survey, withParts(c, p1), 'survey.approve', { key: 'm1' });
    expect(readings(p2)[0].status).toBe('measured');
  });
  it('label-only update keeps the status; pins are rounded to 0.1 %', async () => {
    const c = await fixture();
    expect(readings(applyCommand(survey, c, 'survey.updateReading', { key: 'm1', label: 'Nowa nazwa' }))[0]).toMatchObject({ label: 'Nowa nazwa', status: 'measured' });
    expect(readings(applyCommand(survey, c, 'survey.setPin', { key: 'm3', pin: [12.345, 67.891] }))[2].pin).toEqual([12.3, 67.9]);
    expect(readings(applyCommand(survey, c, 'survey.setPin', { key: 'm1', pin: null }))[0].pin).toBeUndefined();
  });
  it('rejects unknown keys and duplicate keys', async () => {
    const c = await fixture();
    expect(() => applyCommand(survey, c, 'survey.removeReading', { key: 'nope' })).toThrow(/No reading/);
    expect(() => applyCommand(survey, c, 'survey.addReading', { key: 'm1', label: 'x', value_mm: 1 })).toThrow(/already exists/);
  });
  it('evidence can be set and cleared', async () => {
    const c = await fixture();
    expect((applyCommand(survey, c, 'survey.setEvidence', { blob: null })['readings.yaml'] as ReadingsPart).evidence).toBeUndefined();
  });
});

describe('Measurements output', () => {
  it('summarises status as to_verify while any reading awaits verification', async () => {
    const c = await fixture();
    const m = computeOutput(survey, c, 'measurements') as Measurements;
    expect(statusOf(m)).toBe('to_verify');
    const approved = applyCommand(survey, c, 'survey.approve', { key: 'm2', method: 'tape' });
    expect(statusOf(computeOutput(survey, withParts(c, approved), 'measurements') as Measurements)).toBe('assumed');
  });
});

describe('site photo of a reading (S6c, survey 1.2.0, additive)', () => {
  it('addReading and captureBatch keep `photo`; Measurements publishes it; the phone draft carries it (no note workaround)', async () => {
    const c = await fixture();
    const p1 = applyCommand(survey, c, 'survey.addReading', { label: 'S1', value_mm: 2480, photo: 'blobs/site/p1.jpg' });
    expect(readings(p1).at(-1)).toMatchObject({ photo: 'blobs/site/p1.jpg' });
    expect(readings(p1).at(-1)!.note).toBeUndefined();
    const p2 = applyCommand(survey, c, 'survey.captureBatch', { readings: [{ label: 'S2', value_mm: 3950, status: 'measured', method: 'laser', photo: 'blobs/site/p2.jpg' }] });
    expect(readings(p2).at(-1)!.photo).toBe('blobs/site/p2.jpg');
    const m = computeOutput(survey, withParts(c, p2), 'measurements') as Measurements;
    expect(m.readings.at(-1)!.photo).toBe('blobs/site/p2.jpg');
    const { makeDraft } = await import('./capture/logic');
    const d = makeDraft({ label: 'S1', value: 1, expression: '1mm', status: 'measured', by: 'o', at: 'x', seq: 1, photo: 'blobs/site/p3.jpg' });
    expect(d.photo).toBe('blobs/site/p3.jpg');
    expect(d.note).toBeUndefined();
    expect(survey.manifest.version).toBe('1.2.0');
  });
  it('an empty photo path is refused', async () => {
    const c = await fixture();
    expect(() => applyCommand(survey, c, 'survey.addReading', { label: 'x', value_mm: 1, photo: '' })).toThrow();
  });
});
