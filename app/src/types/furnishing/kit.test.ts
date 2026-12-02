// kit.ts (a re-export of kernel/interiors/kit.ts), kitview.tsx and fixture-house.ts are copied verbatim into lighting,
// plumbing, kitchen and bathroom (types never import each other). This test fails when a copy drifts – edit furnishing/, then copy.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze } from './compute';
import { fixtureInputs } from './fixture-house';
import { furnishedPart } from './fixtures';
import { BUILTIN } from './model';
import { EDGE_SNAP, snapPlacement } from './snap';

const here = dirname(fileURLToPath(import.meta.url));
describe('interiors kit copies', () => {
  for (const f of ['kit.ts', 'kitview.tsx', 'fixture-house.ts']) for (const t of ['lighting', 'plumbing', 'kitchen', 'bathroom'])
    it(`${t}/${f} equals furnishing/${f}`, () => expect(readFileSync(join(here, '..', t, f), 'utf8')).toBe(readFileSync(join(here, f), 'utf8')));
});

describe('snaps', () => {
  const a = analyze(furnishedPart(), fixtureInputs());
  const wc = BUILTIN.find(c => c.key === 'generic:wc')!, basin = BUILTIN.find(c => c.key === 'generic:basin')!;
  it('back-to-wall: a drop near wall S2 hosts the item on it with its axis where dropped', () => {
    const s = snapPlacement(a.ctx, basin, [1000, 2500], { resolved: a.resolved })!;
    expect(s.host).toMatchObject({ wall: 'S2', gap: 0 });
    expect(s.snapped).not.toBe('free');
  });
  it('edge-to-edge: lands flush against the WC on the same wall', () => {
    const wcR = a.resolved.find(r => r.item.id === 'F1')!;   // axis 450 from N3 = u 1940 from N2
    const target = 1940 - 180 - 300 - EDGE_SNAP / 2;           // basin axis that leaves a small gap to the WC
    const p: [number, number] = [2540 - target, 2600];
    const s = snapPlacement(a.ctx, basin, p, { resolved: a.resolved.filter(r => r.item.id === 'F1') })!;
    expect(s.snapped).toBe('edge');
    expect(s.host!.u).toBe(wcR.uCenter! - 180 - 300);
  });
  it('corner: snaps the edge into the corner; far from walls stays free', () => {
    expect(snapPlacement(a.ctx, wc, [400, 2700], {})!.host).toMatchObject({ wall: 'S2', u: 2390 - 180 });
    expect(snapPlacement(a.ctx, wc, [1300, 1500], {})!.snapped).toBe('free');
  });
});
