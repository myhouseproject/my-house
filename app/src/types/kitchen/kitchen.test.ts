import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import { formatReport, runConformance } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import plugin from './index';
import { DEFAULT_RATES } from './price';
import { kitchenChip, kitchenPrice } from './priceView';
import { analyze } from './compute';
import { kitchenPart } from './fixtures';
import { fixtureInputs } from './fixture-house';
import { type KitchenPart, PART } from './model';

const lc = (part: KitchenPart) => ({ component: { id: 'kitchen', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });
const P = (parts: Record<string, unknown>) => parts[PART] as KitchenPart;

describe('kitchen', () => {
  const a = analyze(kitchenPart(), fixtureInputs());
  it('lays out modules along the wall and generates the worktop between tall units', () => {
    const r = a.runs[0];
    expect(r.wall!.id).toBe('S2');
    expect(r.end).toBe(3000);
    expect(r.worktops.map(w => [w.u0, w.u1])).toEqual([[600, 3000]]);
  });
  it('flags the tall unit over the clear height red (D-CEILING) and keeps others clean', () => {
    const f = a.findings.filter(x => x.code === 'D-CEILING');
    expect(f.map(x => x.item)).toEqual(['D1']);
    expect(f[0].value_mm).toBe(50);
    expect(a.findings.some(x => x.code === 'run-too-long')).toBe(false);
  });
  it('detects a run longer than the wall', () => {
    const parts = applyCommand(plugin, lc(kitchenPart()), 'kitchen.insertUnit', { run: 'C1', type: 'base', width: 600 });
    expect(analyze(P(parts), fixtureInputs()).findings.some(x => x.code === 'run-too-long')).toBe(true);
  });
  it('front elevation is a Drawing2D with dimension chains and a red unit', () => {
    const out = computeAll(plugin, lc(kitchenPart()), fixtureInputs()) as { elevation: { items: { layer: string; kind: string; text?: string }[] }; requests: { points: { kind: string }[] } };
    const dims = out.elevation.items.filter(i => i.kind === 'dimension').map(i => i.text);
    expect(dims).toEqual(expect.arrayContaining(['600', '400', '800', '3000', '2850', '2900']));
    expect(out.elevation.items.filter(i => i.layer === 'warn').length).toBe(1);
    expect(out.requests.points.map(p => p.kind).sort()).toEqual(['socket', 'socket', 'socket', 'waste', 'water_cold', 'water_cold', 'water_hot']);
  });
  it('commands: add run, insert after, reorder, remove', () => {
    let parts = plugin.definition.create({} as never, {});
    parts = applyCommand(plugin, lc(P(parts)), 'kitchen.addRun', { room: 'R02', wall: 'S2' });
    parts = applyCommand(plugin, lc(P(parts)), 'kitchen.insertUnit', { run: 'C1', type: 'sink', width: 800 });
    parts = applyCommand(plugin, lc(P(parts)), 'kitchen.insertUnit', { run: 'C1', type: 'base', width: 600, index: 0 });
    expect(P(parts).runs[0].base.map(u => u.type)).toEqual(['base', 'sink']);
    parts = applyCommand(plugin, lc(P(parts)), 'kitchen.moveUnit', { run: 'C1', unit: 'D2', index: 1 });
    expect(P(parts).runs[0].base.map(u => u.type)).toEqual(['sink', 'base']);
    expect(() => applyCommand(plugin, lc(P(parts)), 'kitchen.insertUnit', { run: 'C1', type: 'wall', width: 600, row: 'base' })).toThrow();
  });
  it('conformance', { timeout: 60_000 }, async () => { const r = await runConformance(plugin); expect(r.ok, formatReport(r)).toBe(true); });
  it('300-step fuzz', { timeout: 120_000 }, async () => { const fx = await plugin.fixtures!(); const rep = runFuzz(plugin, { fixture: fx.cases[0], steps: 300, seed: 9 }); expect(rep.ok, formatFuzzReport(rep)).toBe(true); });
});

// Live price total (feature 6)
describe('kitchen price estimate', () => {
  it('rates per metre by unit type plus the worktop; own rates replace defaults', () => {
    const a = { s: { prices: { sink: 2000 } }, runs: [{ placed: true, room: { id: 'R1' }, units: [{ unit: { type: 'base', width: 600 } }, { unit: { type: 'sink', width: 800 } }], worktops: [{ u0: 0, u1: 1400 }] }] } as never;
    const p = kitchenPrice(a);
    expect(p.total).toBe(Math.round(0.6 * DEFAULT_RATES.base) + 1600 + Math.round(1.4 * DEFAULT_RATES.worktop));
    expect(kitchenChip(p)).toBe(`About ${p.total.toLocaleString('pl-PL').replace(/ /g, ' ')} zł · 2 units · 1,4 m worktop`);
    expect(kitchenPrice(a, 'R9').units).toBe(0);
  });
});
describe('kitchen style', () => {
  it('the style price level scales the default rates', () => {
    const k = { s: { style: 'classic' }, runs: [{ placed: true, room: { id: 'R' }, units: [{ unit: { type: 'base', width: 1000 } }], worktops: [] }] } as never;
    expect(kitchenPrice(k).total).toBe(Math.round(DEFAULT_RATES.base * 1.4));
  });
});

describe('#863: the order list and the kitchen estimate agree', () => {
  it('every priced line is on the Quantities with its price, the plinth too; a wall-row gap costs nothing in either', () => {
    const out = computeAll(plugin, lc(kitchenPart()) as never, fixtureInputs()) as { quantities: { lines: { id: string; qty: number; unitPrice?: { amount: number } }[] } };
    const lines = out.quantities.lines;
    expect(lines.every(l => l.unitPrice !== undefined)).toBe(true);
    const plinth = lines.find(l => l.id === 'kit.plinth')!;
    expect(plinth.unitPrice!.amount).toBe(DEFAULT_RATES.plinth);
    expect(lines.some(l => l.id.startsWith('kit.filler'))).toBe(false);   // G0 is a gap in the wall row
    const sum = lines.reduce((t, l) => t + l.qty * l.unitPrice!.amount, 0);
    const est = kitchenPrice(analyze(kitchenPart(), fixtureInputs()));
    expect(est.byType.some(x => x.key === 'filler')).toBe(false);
    expect(Math.abs(est.total - sum)).toBeLessThanOrEqual(lines.length);   // rounding to whole złoty per line only
  });
});
