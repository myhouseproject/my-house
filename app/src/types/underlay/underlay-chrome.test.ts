// ux-v2 S6c: the underlay editor declares v2 chrome (no legacy ribbon) with the commands of the plan, the same in Basic
// and Pro, and conforms to the contract limits.
import { describe, expect, it } from 'vitest';
import type { EditorProps, ResolvedInputs } from '../../sdk';
import { chromeCommandIds, chromeProblems } from '../../sdk/chrome';
import { captureChrome } from '../../sdk/conformance';
import { computeContext } from '../../sdk/compute';
import underlay from './index';
import { humanError, offeredPages, scaleText, PICKS } from './editor';
import { CALIBRATED } from './fixtures';

const project = (lc: { component: { workspace: string; id: string } }) => ({ workspace: { id: lc.component.workspace, name: 'Demo', settings: {} }, components: { [lc.component.id]: lc } });

async function chromeOf(plugin: typeof underlay, mode: 'basic' | 'pro' = 'basic', caseIdx = 0) {
  const c = (await plugin.fixtures!()).cases[caseIdx];
  const outputs: Record<string, unknown> = {};
  for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, c.component), c.component.parts, c.inputs as ResolvedInputs); } catch { /* optional */ } }
  const props = { component: c.component, inputs: c.inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined, project: project(c.component), blobUrl: (p: string) => p } as unknown as EditorProps;
  return captureChrome((await plugin.ui.editor()).default, props, mode);
}

describe('underlay on the v2 contract (S6c)', () => {
  it(`${underlay.manifest.id}: v2 chrome, plan commands, Basic = Pro, conforms`, async () => {
    const basic = await chromeOf(underlay, 'basic'), pro = await chromeOf(underlay, 'pro');
    expect(basic.legacy).toBe(false);
    expect(basic.chrome).not.toBeNull();
    expect(chromeCommandIds(basic.chrome!)).toEqual(expect.arrayContaining(['underlay.select', 'underlay.scale', 'underlay.crop', 'underlay.rotate', 'underlay.addPage', 'underlay.lines', 'underlay.trace', 'underlay.check', 'underlay.removePage', 'underlay.checkCalibration']));
    expect(chromeCommandIds(pro.chrome!)).toEqual(chromeCommandIds(basic.chrome!));
    expect(chromeProblems(basic.chrome!)).toEqual([]);
    expect(String(basic.chrome!.canvasSummary).length).toBeGreaterThan(10);
  }, 30_000);
});

describe('underlay editor helpers', () => {
  it('every pick tool has its points; Set scale places A then B', () => {
    expect(PICKS.scale).toEqual(['a', 'b']);
    expect(PICKS.check).toEqual(['c', 'd']);
  });
  it('rejections become human sentences (technical text stays in Details)', () => {
    expect(humanError(new Error('Page p1 is locked – unlock it first (Podkład zablokowany)'))).toMatch(/locked after calibration/);
    expect(humanError(new Error('the two points must differ'))).toMatch(/same point/);
    expect(humanError(new Error('ZodError: something'))).toBe('This change could not be made. Your project is safe.');
  });
  it('scale text: measured 1:n for calibrated PDF pages, "Not calibrated" otherwise', () => {
    expect(scaleText(CALIBRATED.pages[0])).toMatch(/^1:98[.,]\d$/);
    expect(scaleText({ ...CALIBRATED.pages[0], calibration: undefined })).toBe('Not calibrated');
  });
  it('offers connected pages that are not in the underlay yet (images from FileSet, unlisted PDFs)', () => {
    const inputs = {
      source: [{ connectorId: 'c', payload: { pages: [{ blob: 'b/a.pdf', page: 7, sizePt: [1190.6, 841.9] }, { blob: 'b/a.pdf', page: 9, sizePt: [1190.6, 841.9] }] } }],
      files: [{ connectorId: 'f', payload: { files: [{ blob: 'b/p.jpg', name: 'p.jpg', mime: 'image/jpeg', size: 1, sha256: 'x' }, { blob: 'b/z.pdf', name: 'z.pdf', mime: 'application/pdf', size: 1, sha256: 'y' }] } }],
    } as unknown as EditorProps['inputs'];
    const offers = offeredPages(inputs, { pages: [{ ...CALIBRATED.pages[0], source: { ...CALIBRATED.pages[0].source, blob: 'b/a.pdf', page: 7 } }] });
    expect(offers.map(o => `${o.kind}:${o.blob}#${o.page}`)).toEqual(['pdf:b/a.pdf#9', 'pdf:b/z.pdf#0', 'image:b/p.jpg#1']);
  });
});
