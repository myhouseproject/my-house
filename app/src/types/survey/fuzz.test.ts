// 300-step command fuzz (R1 rule 3): random valid survey commands with undo/redo; invariants hold, round trip byte-stable.
import { describe, expect, it } from 'vitest';
import { applyCommand, stableStringify, validateParts, type Json, type LoadedComponent, type Parts } from '../../sdk';
import survey from './index';
import { surveyFindings } from './checks';
import { measurements } from './compute';
import type { ReadingsPart } from './model';

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

describe('survey fuzz', () => {
  it('300 random commands with undo/redo keep the part valid and stable', async () => {
    const r = rng(42), pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    const base = (await survey.fixtures!()).cases[2].component;
    let c: LoadedComponent = { ...base, parts: JSON.parse(JSON.stringify(base.parts)) };
    const undo: Parts[] = [], redo: Parts[] = [];
    const methods = ['laser', 'tape', 'drawing', 'lidar'] as const, statuses = ['measured', 'to_verify', 'assumed', 'project'] as const;
    let applied = 0;
    for (let step = 0; step < 300; step++) {
      const rs = (c.parts['readings.yaml'] as ReadingsPart).readings, key = rs.length ? pick(rs).key : 'none';
      const roll = r();
      if (roll < 0.08 && undo.length) { redo.push(c.parts); c = { ...c, parts: undo.pop()! }; continue; }
      if (roll < 0.12 && redo.length) { undo.push(c.parts); c = { ...c, parts: redo.pop()! }; continue; }
      const status = pick([...statuses]);
      const cmd = pick<[string, Json]>([
        ['survey.addReading', { label: `L${step}`, value_mm: Math.round(r() * 50000) / 10, status, ...(status === 'measured' || r() < 0.5 ? { method: pick([...methods]) } : {}), ...(r() < 0.5 ? { room: 'R0' + (1 + Math.floor(r() * 3)), target: { element: `R0${1 + Math.floor(r() * 3)}.S${1 + Math.floor(r() * 4)}`, quantity: 'length' } } : {}) }],
        ['survey.updateReading', { key, value_mm: Math.round(r() * 50000) / 10, expression: '1+2' }],
        ['survey.removeReading', { key }],
        ['survey.setPin', { key, pin: r() < 0.3 ? null : [Math.round(r() * 1000) / 10, Math.round(r() * 1000) / 10] }],
        ['survey.approve', { key, method: pick([...methods]) }],
        ['survey.setSketch', { key, line: [[0, 0], [Math.round(r() * 5000), Math.round(r() * 5000)]] }],
        ['survey.clearMeta', { key, fields: ['room'] }],
        ['survey.captureBatch', { readings: [{ label: 'B', value_mm: 1000 + step, status: 'measured', method: 'laser', room: 'R01', target: { element: 'R01', quantity: 'diagonal', from: 'R01.N1', to: 'R01.N3' } }] }],
      ]);
      let next: Parts;
      try { next = applyCommand(survey, c, cmd[0], cmd[1]); } catch { continue; }   // domain rejection (unknown key, method rule…)
      expect(validateParts(survey, next)).toEqual([]);
      undo.push(c.parts); redo.length = 0; c = { ...c, parts: next }; applied++;
      const p = next['readings.yaml'] as ReadingsPart;
      expect(new Set(p.readings.map(x => x.key)).size).toBe(p.readings.length);
      for (const x of p.readings) if (x.status === 'measured' && x.method === undefined) expect(rs.some(o => o.key === x.key && o.status === 'measured')).toBe(true);
      surveyFindings(p.readings);
      measurements(p, 'spec');
    }
    expect(applied).toBeGreaterThan(150);
    while (undo.length) c = { ...c, parts: undo.pop()! };
    expect(stableStringify(c.parts)).toBe(stableStringify(base.parts));
    expect(stableStringify(JSON.parse(stableStringify(c.parts)))).toBe(stableStringify(c.parts));
  });
});
