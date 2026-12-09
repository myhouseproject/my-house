// Rebuild bug 3: the roof plan reaches sheets – edges, hips and ridges, falls with the pitch; flat roofs with their build-up.
import { describe, expect, it } from 'vitest';
import { solveRoof } from '../../kernel/building/roof';
import { attic } from '../../kernel/building/fixtures';
import { roofPlanDrawing } from './roofplan';
import type { Assembly } from './compute';

const asm = (kind: 'hip' | 'flat', extra = {}): Assembly => {
  const top = attic();
  const r = solveRoof({ id: 'RF', kind, pitchDeg: { value: 30, status: 'project' }, overhang: { value: 500, status: 'project' }, ...extra }, top).roof;
  return { building: { levels: [{ ...top, roofs: [r] }] }, urn: (l: string, e: string) => `w/m#${l}.${e}`, inputs: [], owned: new Set(), modelPrefix: '' } as unknown as Assembly;
};

describe('roof plan drawing (rebuild bug 3)', () => {
  it('a hip roof: the edge, four slopes with a fall arrow and the pitch each, the walls under the overhang dashed', () => {
    const d = roofPlanDrawing(asm('hip'));
    expect(d.title).toBe('Roof plan');
    expect(d.items.filter(i => i.layer === 'roof' && i.pen === 'thin')).toHaveLength(4);
    expect(d.items.filter(i => i.kind === 'text' && i.text === '30°')).toHaveLength(4);
    expect(d.items.some(i => i.layer === 'walls' && i.pen === 'hidden')).toBe(true);
  });
  it('a flat roof with a parapet: its inner face and the build-up, no fall pitch', () => {
    const d = roofPlanDrawing(asm('flat', { buildup: 330, parapet: 500 }));
    expect(d.items.filter(i => i.layer === 'roof' && i.pen === 'outline')).toHaveLength(2);
    expect(d.items.some(i => i.kind === 'text' && /Flat roof, build-up 33 cm/.test(i.text ?? ''))).toBe(true);
    expect(d.items.some(i => i.kind === 'text' && /°$/.test(i.text ?? ''))).toBe(false);
  });
  it('a per-side roof: the exact slopes and pitches, not the kernel\'s closest single kind', () => {
    const edges = [{ side: 'N' as const, slope: true, pitchDeg: 30, overhang_mm: 500 }, { side: 'E' as const, slope: false, pitchDeg: 0, overhang_mm: 300 },
      { side: 'S' as const, slope: true, pitchDeg: 45, overhang_mm: 500 }, { side: 'W' as const, slope: false, pitchDeg: 0, overhang_mm: 300 }];
    const d = roofPlanDrawing(asm('hip'), { roofs: [{ id: 'RF', edges }] } as never);
    expect(d.items.filter(i => i.layer === 'roof' && i.pen === 'thin')).toHaveLength(2);
    expect(d.items.filter(i => i.kind === 'text').map(i => i.text).sort()).toEqual(['30°', '45°']);
  });
});
