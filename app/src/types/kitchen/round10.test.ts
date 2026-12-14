// Round 10 kitchen findings: a base unit under a window is fine (INT-KITCH-008), a hood dropped over the hob stays
// there (INT-KITCH-007).
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import plugin from './index';
import { analyze } from './compute';
import { kitchenPart } from './fixtures';
import { fixtureInputs } from './fixture-house';
import { hoodPlan } from './hood';
import { DEFAULT_SETTINGS, type KitchenPart, PART, type Unit } from './model';

const lc = (part: KitchenPart) => ({ component: { id: 'kitchen', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });

describe('INT-KITCH-008 window check', () => {
  // a run on the room's wall with window W1 (the east exterior wall), units across the whole wall
  const windowWall = () => analyze(kitchenPart(), fixtureInputs()).ctx.rooms.find(r => r.id === 'R02')!.walls.find(w => w.host === 'E')!;
  // body 800: the worktop height reaches above the 900 mm sill of W1, as in the tester's kitchen
  const part = (base: Unit[], upper: Unit[] = []): KitchenPart => ({ settings: { ...DEFAULT_SETTINGS, body: 800 }, runs: [{ id: 'C1', room: 'R02', wall: windowWall().id, start: 0, base, upper }] });
  const across = (type: Unit['type']) => [0, 1, 2, 3].map(i => ({ id: `D${i}`, type, width: 600 }) as Unit);
  it('a base sink unit under a window raises nothing', () => {
    const a = analyze(part([{ id: 'D0', type: 'base', width: 600 }, { id: 'D1', type: 'sink', width: 800 }, { id: 'D2', type: 'base', width: 600 }, { id: 'D3', type: 'base', width: 600 }]), fixtureInputs());
    expect(a.findings.filter(f => f.code === 'opening')).toEqual([]);
  });
  it('tall units and wall units in front of the window are still flagged', () => {
    const a = analyze(part(across('tall'), [{ id: 'G0', type: 'wall', width: 600 }, { id: 'G1', type: 'wall', width: 600 }, { id: 'G2', type: 'wall', width: 600 }, { id: 'G3', type: 'wall', width: 600 }]), fixtureInputs());
    const items = new Set(a.findings.filter(f => f.code === 'opening').map(f => f.item));
    expect([...items].some(i => i.startsWith('D'))).toBe(true);
    expect([...items].some(i => i.startsWith('G'))).toBe(true);
  });
});

describe('INT-KITCH-007 hood over the hob', () => {
  const run = (upper: Unit[]): KitchenPart => ({ ...kitchenPart(), runs: [{ ...kitchenPart().runs[0], upper }] });
  const apply = (p: KitchenPart, cmds: { type: string; payload: Record<string, unknown> }[]) =>
    cmds.reduce((acc, c) => applyCommand(plugin, lc(acc), c.type, c.payload as never)[PART] as KitchenPart, p);
  const hob = (p: KitchenPart) => analyze(p, fixtureInputs()).runs[0].units.find(x => x.unit.type === 'hob')!;
  const at = (p: KitchenPart, id: string) => analyze(p, fixtureInputs()).runs[0].units.find(x => x.unit.id === id)!;
  const lr = (p: KitchenPart) => analyze(p, fixtureInputs()).runs[0];
  it('a hood dropped over the hob stays there (a filler pads the gap from the run start)', () => {
    const p = run([{ id: 'G2', type: 'hood', width: 600 }]);
    const h = hob(p);
    const after = apply(p, hoodPlan(p, lr(p), (h.u0 + h.u1) / 2, { id: 'G2', width: 600, exists: true })!);
    expect(at(after, 'G2').u0).toBe(h.u0);
    expect(after.runs[0].upper.map(u => u.type)).toEqual(['filler', 'hood']);
  });
  it('a new hood goes over the hob between the wall units already there', () => {
    const p = run([{ id: 'G1', type: 'wall', width: 400 }, { id: 'G3', type: 'wall', width: 600 }]);
    const h = hob(p);
    const after = apply(p, hoodPlan(p, lr(p), h.u0 + 10, { id: 'G9', width: 600, exists: false })!);
    expect(at(after, 'G9').u0).toBe(h.u0);
  });
  it('a narrower hood is centred and a filler right before it grows instead of a second filler', () => {
    const p = run([{ id: 'G0', type: 'filler', width: 300 }, { id: 'G2', type: 'hood', width: 500 }]);
    const h = hob(p);
    const after = apply(p, hoodPlan(p, lr(p), h.u0, { id: 'G2', width: 500, exists: true })!);
    expect(at(after, 'G2').u0).toBe(h.u0 + 50);
    expect(after.runs[0].upper.filter(u => u.type === 'filler')).toHaveLength(1);
  });
  it('no hob near the drop point: no plan', () => {
    const p = run([{ id: 'G2', type: 'hood', width: 600 }]);
    expect(hoodPlan(p, lr(p), 2900, { id: 'G2', width: 600, exists: true })).toBeNull();
  });
});

describe('INT-KITCH-010 run start offset', () => {
  it('the typed start offset moves the run and nothing else slides', () => {
    const p = applyCommand(plugin, lc(kitchenPart()), 'kitchen.setRun', { id: 'C1', start: 250 })[PART] as KitchenPart;
    const units = analyze(p, fixtureInputs()).runs[0].units.filter(x => x.row === 'base');
    expect(units[0].u0).toBe(250);
    expect(units.map(x => x.u1 - x.u0)).toEqual(kitchenPart().runs[0].base.map(u => u.width));
  });
});
