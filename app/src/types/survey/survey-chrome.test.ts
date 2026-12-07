// ux-v2 S6c: the survey editor declares v2 chrome (no legacy ribbon) with the commands of the plan, the same in Basic
// and Pro, and conforms to the contract limits.
import { describe, expect, it } from 'vitest';
import type { EditorProps, ResolvedInputs } from '../../sdk';
import { chromeCommandIds, chromeProblems } from '../../sdk/chrome';
import { captureChrome } from '../../sdk/conformance';
import { computeContext } from '../../sdk/compute';
import survey from './index';

const project = (lc: { component: { workspace: string; id: string } }) => ({ workspace: { id: lc.component.workspace, name: 'Demo', settings: {} }, components: { [lc.component.id]: lc } });

async function chromeOf(plugin: typeof survey, mode: 'basic' | 'pro' = 'basic', caseIdx = 0) {
  const c = (await plugin.fixtures!()).cases[caseIdx];
  const outputs: Record<string, unknown> = {};
  for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, c.component), c.component.parts, c.inputs as ResolvedInputs); } catch { /* optional */ } }
  const props = { component: c.component, inputs: c.inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined, project: project(c.component), blobUrl: (p: string) => p } as unknown as EditorProps;
  return captureChrome((await plugin.ui.editor()).default, props, mode);
}

describe('survey on the v2 contract (S6c)', () => {
  it(`${survey.manifest.id}: v2 chrome, plan commands, Basic = Pro, conforms`, async () => {
    const basic = await chromeOf(survey, 'basic'), pro = await chromeOf(survey, 'pro');
    expect(basic.legacy).toBe(false);
    expect(basic.chrome).not.toBeNull();
    expect(chromeCommandIds(basic.chrome!)).toEqual(expect.arrayContaining(['survey.add', 'survey.approve', 'survey.toVerify', 'survey.pin', 'survey.remove', 'survey.check', 'survey.unmapped']));
    expect(chromeCommandIds(pro.chrome!)).toEqual(chromeCommandIds(basic.chrome!));
    expect(chromeProblems(basic.chrome!)).toEqual([]);
    expect(String(basic.chrome!.canvasSummary).length).toBeGreaterThan(10);
  }, 30_000);
});

describe('Pin on photo by keyboard (S6c review)', () => {
  it('arrows move the crosshair by 1 % (Shift 10 %), clamped to the photo; other keys are not taken', async () => {
    const { moveCross } = await import('./editor');
    expect(moveCross([50, 50], 'ArrowRight')).toEqual([51, 50]);
    expect(moveCross([50, 50], 'ArrowUp', true)).toEqual([50, 40]);
    expect(moveCross([95, 2], 'ArrowRight', true)).toEqual([100, 2]);
    expect(moveCross([0, 0], 'ArrowLeft')).toEqual([0, 0]);
    expect(moveCross([10, 10], 'Enter')).toBeNull();
  });
});
