// SVG snapshot tests of display lists (E38-F03-S03): the plan display list of the synthetic demo plan, the trace
// overlay and the compare-view marks are rendered to SVG files next to this test; a PR diff shows any drawing change.
// Update deliberately with `npx vitest run -u`.
import { describe, expect, it } from 'vitest';
import { renderSvg } from '../../../sdk/ui';
import { demoParts } from '../fixtures';
import { buildPlanDisplay } from './display';
import { solvePlanView } from './fromLegacy';
import { mergeCollinear, mmSegments } from './trace';

const sol = () => solvePlanView(demoParts(), { level: 'L0' });
const urn = (id: string) => `demo/plan#${id}`;

describe('display list SVG snapshots', () => {
  it('floor plan (synthetic demo, PL labels)', async () => {
    const list = buildPlanDisplay(sol(), { urn, locale: 'pl' });
    await expect(renderSvg(list, { width: 1200 })).toMatchFileSnapshot('./__snapshots__/plan-demo.svg');
  });
  it('floor plan, EN labels, narrower output', async () => {
    const list = buildPlanDisplay(sol(), { urn, locale: 'en' });
    await expect(renderSvg(list, { width: 800 })).toMatchFileSnapshot('./__snapshots__/plan-demo-en.svg');
  });
  it('merged underlay trace lines', async () => {
    const lines = mergeCollinear(mmSegments([{ a: [0, 0], b: [1990, 0] }, { a: [2000, 0], b: [4000, 1] }, { a: [0, 240], b: [4000, 240] }, { a: [4000, 0], b: [4000, 3000] }]));
    const list = { layers: [{ id: 'trace', items: lines.map(l => ({ k: 'path' as const, pts: [l.a, l.b], style: { stroke: '#C2410C', width: 2 } })) }] };
    await expect(renderSvg(list as never, { width: 400 })).toMatchFileSnapshot('./__snapshots__/trace-lines.svg');
  });
});
