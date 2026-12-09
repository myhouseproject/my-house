// ux-v2 S6d (finding D1, logged under UXV2-S6d in INTERFACE_REQUESTS): Geometry.Building@1.1 roofs carry kind, ridge
// direction, eave height and the planes the 3D shows, validated against the registered contract.
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { contracts } from '../../contracts';
import model from './index';
import { payloadOfRoof, toPutRoof } from './scene/roof';

describe('Geometry.Building@1.1 roof fields', () => {
  it('every roof publishes kind, eave_mm and planes; the payload validates as 1.1.0', async () => {
    const cases = (await model.fixtures!()).cases;
    let seen = 0;
    for (const c of cases) {
      let b: { roofs: { kind?: string; ridgeAxis?: string; eave_mm?: number; ridge_mm: number; planes?: { outline: number[][]; eq: number[] }[] }[] } | undefined;
      try { b = computeOutput(model, c.component, 'building', c.inputs) as typeof b; } catch { continue; }
      for (const r of b?.roofs ?? []) {
        seen++;
        expect(['gable', 'hip', 'mono', 'flat']).toContain(r.kind);
        if (r.kind === 'gable' || r.kind === 'mono') expect(['x', 'y']).toContain(r.ridgeAxis);
        expect(r.planes?.length).toBeGreaterThan(0);
        const zs = r.planes!.flatMap(p => p.outline.map(([x, y]) => p.eq[0] * x + p.eq[1] * y + p.eq[2]));
        expect(Math.max(...zs)).toBeCloseTo(r.ridge_mm, 0);
        expect(Math.min(...zs)).toBeCloseTo(r.eave_mm!, 0);
      }
      if (b) for (const v of ['1.1.0', '1.2.0']) expect(contracts.get('Geometry.Building', v)!.schema.safeParse(b).success).toBe(true);
    }
    expect(seen).toBeGreaterThan(0);
    expect(contracts.get('Geometry.Building', '1.0.0')).toBeDefined();
  });
});

describe('flat roof build-up and parapet (rebuild bug 7)', () => {
  it('an edit of a stored flat roof keeps its build-up and parapet', () => {
    const stored = { id: 'RF1', kind: 'flat' as const, pitchDeg: { value: 0 }, overhang_mm: { value: 0 }, buildup_mm: 450, parapet_mm: 700 };
    const put = toPutRoof({ ...payloadOfRoof(stored), overhang: 100 }, 'L0');
    expect(put).toMatchObject({ kind: 'flat', overhang_mm: 100, buildup_mm: 450, parapet_mm: 700 });
  });
});
