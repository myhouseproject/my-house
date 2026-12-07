// Cross-type check (ux-v2 S6d review #1): a turned ridge stored in the building model is published on
// Geometry.Building@1.1 with the exact axis, and the section's default line crosses it.
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../sdk';
import model from '../types/model/index';
import { defaultCut, roofPlanes } from '../types/section/compute';
import { sectionDrawing } from '../types/section/compute';
import { SectionPart, type BuildingIn } from '../types/section/model';

async function building(ridgeAxis: 'x' | 'y') {
  const c = (await model.fixtures!()).cases.find(x => /gable/.test(x.name))!;
  const m = c.component.parts['model.yaml'] as { roofs: { ridgeAxis?: string }[] };
  const parts = { ...c.component.parts, 'model.yaml': { ...m, roofs: m.roofs.map(r => ({ ...r, ridgeAxis })) } };
  return computeOutput(model, { ...c.component, parts } as never, 'building', c.inputs) as unknown as BuildingIn;
}

describe('turned ridge: model → Geometry.Building → section', () => {
  for (const axis of ['x', 'y'] as const) it(`ridge along ${axis}`, async () => {
    const B = await building(axis);
    const r = B.roofs[0];
    expect(r.kind).toBe('gable');
    expect(r.ridgeAxis).toBe(axis);
    // the published planes rise across the ridge only
    for (const p of r.planes!) expect(Math.abs(p.eq[axis === 'x' ? 0 : 1])).toBeLessThan(1e-9);
    const cut = defaultCut(B)!;
    if (axis === 'x') expect(cut.a[0]).toBe(cut.b[0]); else expect(cut.a[1]).toBe(cut.b[1]);    // the line crosses the ridge
    const d = sectionDrawing(SectionPart.parse({ cut }), B);
    const ridge = d.items.filter(i => i.layer === 'levels' && /ridge/.test(i.text ?? '')).map(i => Number((i.text ?? '').trim().split(/\s+/)[0].replace('+', '')) * 1000);
    const RL = SectionPart.parse({}).roofLayers, lift = (RL.rafters_mm + RL.covering_mm) / Math.cos((r.pitchDeg * Math.PI) / 180);
    expect(Math.abs(ridge[0] - (r.ridge_mm + lift))).toBeLessThanOrEqual(10);
    expect(roofPlanes(r)).toHaveLength(2);
  });
});
