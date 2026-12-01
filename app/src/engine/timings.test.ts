import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { allTypes, comp, conn, project, readings, roomsDef } from './testkit';
import { engineJobsJson } from '../shell/dev/EnginePanel';

describe('engine timings for the dev panel (E38-F03-S04)', () => {
  it('reports one timing per port with memo hits on the second run and an exportable JSON', async () => {
    const reg = allTypes();
    const s = project(comp('survey', 'test.survey', { parts: { readings: readings() } }),
      comp('model', 'test.model', { parts: { rooms: roomsDef }, connectors: [conn('c-m', 'measurements', 'survey', 'measurements')] }));
    const e = createEngine({ purityCheck: false });
    const r1 = await e.evaluate(s, reg);
    expect(r1.timings!.length).toBe(r1.order.length);
    expect(r1.timings!.every(x => x.ms >= 0 && !x.memo)).toBe(true);
    expect(r1.totalMs).toBeGreaterThanOrEqual(0);
    const r2 = await e.evaluate(s, reg);
    expect(r2.timings!.filter(x => x.memo).length).toBeGreaterThan(0);
    const json = JSON.parse(engineJobsJson([{ seq: 1, at: '2026-01-01T00:00:00Z', kind: 'full', totalMs: r2.totalMs!, ports: r2.timings!.length, computed: 0, memo: 1, problems: 0, timings: r2.timings! }]));
    expect(json.schema).toBe('myhouse.engine-timings/1');
    expect(json.jobs[0].timings[0]).toHaveProperty('port');
  });
});
