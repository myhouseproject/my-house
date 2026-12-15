// Muse's kitchen findings after round 10: the Worktop command does something visible (#844), the Runs list says
// where each run starts (#859), a second hood never pushes the first one out of the room (#862).
import { describe, expect, it, vi } from 'vitest';
import type { EditorProps } from '../../sdk';
import { applyCommand, computeOutput } from '../../sdk';
import { captureChrome } from '../../sdk/conformance';
import { chromeCommands } from '../../sdk/chrome';
import plugin from './index';
import Editor from './editor';
import { analyze } from './compute';
import { kitchenPart } from './fixtures';
import { fixtureInputs } from './fixture-house';
import { hoodAt, hoodPlan } from './hood';
import { runGroup, worktopPieces, worktopSummary } from './listing';
import { type KitchenPart, PART, type Unit } from './model';

const lc = (part: KitchenPart) => ({ component: { id: 'kitchen', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });
const apply = (p: KitchenPart, cmds: { type: string; payload: Record<string, unknown> }[]) =>
  cmds.reduce((acc, c) => applyCommand(plugin, lc(acc), c.type, c.payload as never)[PART] as KitchenPart, p);
const withUpper = (upper: Unit[]): KitchenPart => ({ ...kitchenPart(), runs: [{ ...kitchenPart().runs[0], upper }] });
const lr = (p: KitchenPart) => analyze(p, fixtureInputs()).runs[0];
const at = (p: KitchenPart, id: string) => lr(p).units.find(x => x.unit.id === id)!;

describe('#862 a second hood never moves the first one', () => {
  // the first hood is over the hob (a filler pads the wall from the run start), as after Muse's step 2
  const first = () => { const p = withUpper([{ id: 'G2', type: 'hood', width: 600 }]); const h = lr(p).units.find(x => x.unit.type === 'hob')!;
    return apply(p, hoodPlan(p, lr(p), (h.u0 + h.u1) / 2, { id: 'G2', width: 600, exists: true })!); };
  it('repro: a second hood dropped next to the hob is not pulled over it (that pushed the first hood along)', () => {
    const p = first(), h = lr(p).units.find(x => x.unit.type === 'hob')!;
    expect(hoodPlan(p, lr(p), h.u0 - 100, { id: 'G4', width: 600, exists: false })).toBeNull();
  });
  it('dropped between wall units it takes its width out of the filler there; the first hood stays put', () => {
    const p = first(), before = at(p, 'G2').u0;
    const plan = hoodAt(lr(p), 0, { id: 'G4', width: 600 });
    expect(Array.isArray(plan)).toBe(true);
    const after = apply(p, plan as never);
    expect(at(after, 'G2').u0).toBe(before);
    expect(at(after, 'G4').u1).toBeLessThanOrEqual(before);
    expect(lr(after).end).toBeLessThanOrEqual(lr(after).wall!.length + 0.5);
  });
  it('no filler wide enough, or no wall left at the end: refused with a message, nothing moves', () => {
    const p = withUpper([{ id: 'G1', type: 'wall', width: 600 }, { id: 'G2', type: 'hood', width: 600 }]);
    expect(hoodAt(lr(p), 1, { id: 'G4', width: 600 })).toMatch(/does not fit between the wall units/);
    const full = withUpper([{ id: 'G1', type: 'wall', width: Math.round(lr(p).wall!.length) - 300 }]);
    expect(hoodAt(lr(full), 1, { id: 'G4', width: 600 })).toMatch(/no room for a 600 mm hood/);
  });
});

describe('#859 the Runs list says where each run starts', () => {
  it('group headers carry the corner and the millimetres', () => {
    const p = applyCommand(plugin, lc(kitchenPart()), 'kitchen.setRun', { id: 'C1', start: 250 })[PART] as KitchenPart;
    const r = lr(p);
    expect(runGroup(r, false)).toBe(`Run C1 · wall ${r.run.wall} · starts 250 mm from ${r.wall!.corners[0]}`);
    expect(runGroup(r, true)).toMatch(/starts 250 mm from .* · wall units$/);
  });
});

describe('#844 Worktop command', () => {
  it('pieces and the summary come from the base units under the worktop', () => {
    const a = analyze(kitchenPart(), fixtureInputs());
    expect(worktopPieces(a).length).toBeGreaterThan(0);
    expect(worktopSummary(a)).toMatch(/^Worktop \d+ mm thick, \d+ pieces?, \d+ mm in all/);
  });
  it('every kitchen ribbon command does something visible, Worktop included, and Worktop keeps the selection', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const c = (await plugin.fixtures!()).cases[0];
    const calls: string[] = [];
    const spy = (name: string) => () => { calls.push(name); };
    const outputs = Object.fromEntries(Object.keys(plugin.outputs).map(p => [p, computeOutput(plugin, c.component, p, c.inputs)]));
    const props = { component: c.component, inputs: c.inputs, outputs, locale: 'en', dispatch: spy('dispatch'), selection: ['demo/kitchen#D1'], select: spy('select'),
      openComponent: spy('openComponent'), transact: spy('transact'), project: { workspace: { id: 'demo' } as never, components: { kitchen: c.component } }, blobUrl: (p: string) => p } as unknown as EditorProps;
    const { chrome } = await captureChrome(Editor, props, 'basic', { openPane: spy('openPane'), report: spy('report'), dispatchGrouped: spy('dispatchGrouped'), notify: spy('notify') });
    const silent: string[] = [];
    for (const x of chromeCommands(chrome!)) {
      if (!x.run || x.disabled) continue;
      calls.length = 0;
      x.run();
      if (!calls.length && x.active === undefined && !/zoom/i.test(x.id)) silent.push(x.id);   // toggles show their own state; zoom moves the view
      if (x.id === 'kitchen.worktop') { expect(calls).toContain('report'); expect(calls).toContain('openPane'); expect(calls).not.toContain('select'); }
    }
    vi.unstubAllGlobals();
    expect(silent).toEqual([]);
  });
});
