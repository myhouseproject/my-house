// INT-FIN-008: the model's surfaces carry their room's name (SurfaceSet@1.3 `roomName`).
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { computeOutput } from '../../sdk';
import model from './index';
import type { SurfaceSet } from './model';

describe('INT-FIN-008 surfaces name their room', async () => {
  const c = (await model.fixtures!()).cases[0];
  it('every surface of a named room carries the name, and the payload is a valid SurfaceSet (1.3 name, 1.4 code)', () => {
    const s = computeOutput(model, c.component, 'surfaces', c.inputs) as SurfaceSet;
    const names = new Set(s.surfaces.map(x => x.roomName));
    expect(names).toEqual(new Set(['Pokój dzienny', 'Sypialnia']));
    expect(s.surfaces.filter(x => x.room.endsWith('#R01')).every(x => x.roomName === s.surfaces.find(y => y.room.endsWith('#R01'))!.roomName)).toBe(true);
    const latest = contracts.get('SurfaceSet')!;
    expect(latest.version).toBe('1.4.0');
    const parsed = latest.schema.safeParse(s);
    expect(parsed.success).toBe(true);
    expect((parsed as { data: SurfaceSet }).data.surfaces[0].roomName).toBeDefined();
    expect(s.surfaces.every(x => /^R\d+$/.test(x.roomCode ?? ''))).toBe(true);   // SurfaceSet@1.4: the code the plan shows
  });
});
