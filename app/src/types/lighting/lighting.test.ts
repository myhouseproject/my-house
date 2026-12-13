import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import { formatReport, runConformance } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import plugin from './index';
import { analyze } from './compute';
import { lightingInputs, lightingPart } from './fixtures';
import { type LightingPart, PART } from './model';

const lc = (part: LightingPart) => ({ component: { id: 'lighting', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });
const P = (parts: Record<string, unknown>) => parts[PART] as LightingPart;

describe('lighting', () => {
  const a = analyze(lightingPart(), lightingInputs());
  it('resolves wall points from named corners and heights', () => {
    const w1 = a.points.find(x => x.p.id === 'W1')!;
    expect(w1.placed).toBe(true);
    expect(w1.pos).toEqual([2540, 2600]);
    expect(w1.corner).toBe('N1');
    const g2 = a.points.find(x => x.p.id === 'G2')!;
    expect(g2.pos).toEqual([3060, 150]);
    expect(a.points.find(x => x.p.id === 'L1')!.height).toBe(2850);
  });
  it('sums circuit load from wattage', () => {
    const l1 = a.circuits.find(c => c.c.id === 'L1')!;
    expect(l1.watts).toBe(12 + 8 + 0 + 10);
    const g1 = a.circuits.find(c => c.c.id === 'G1')!;
    expect(g1.watts).toBe(200 * 2 + 200);
  });
  it('shows open requests and links the resolved one', () => {
    expect(a.requests.find(r => r.r.urn.endsWith('F5.req.socket'))!.resolvedBy).toBe('G2');
    expect(a.requests.filter(r => !r.resolvedBy).length).toBe(2);
    expect(a.requests.some(r => r.r.kind === 'waste')).toBe(false);
    const m = plugin.measures![0].evaluate(computeAll(plugin, lc(lightingPart()), lightingInputs()).checks);
    expect(m).toBe(2);
  });
  it('switching: dragging a switch onto a light creates L1 automatically', () => {
    let parts = plugin.definition.create({} as never, {});
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.addPoint', { kind: 'light', room: 'R01', at: [1000, 1000] });
    expect(P(parts).circuits.map(c => c.id)).toEqual(['L1']);
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.removeCircuit', { id: 'L1' });
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.addPoint', { kind: 'switch', room: 'R01', host: { wall: 'S1', u: 2450, from: 'start' } });
    const sw = P(parts).points.find(p => p.kind === 'switch')!;
    expect(sw.circuit).toBe('L1');
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.removeCircuit', { id: 'L1' });
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.connectSwitch', { switch: sw.id, light: 'L1' });
    const p = P(parts);
    expect(p.circuits.map(c => c.id)).toEqual(['L1']);
    expect(p.points.find(x => x.id === 'L1')!.circuit).toBe('L1');
    expect(p.points.find(x => x.id === sw.id)!.controls).toEqual(['L1']);
    expect(p.points.find(x => x.id === sw.id)!.letter).toBe('a');
  });
  it('resolving a request places a real point linked to it (and only once)', () => {
    const part = lightingPart();
    const parts = applyCommand(plugin, lc(part), 'lighting.resolveRequest', { kind: 'socket', room: 'R02', host: { wall: 'S3', u: 550, from: 'start' }, height: 300, resolves: 'demo/furniture#F6.req.socket' });
    expect(analyze(P(parts), lightingInputs()).requests.filter(r => !r.resolvedBy).length).toBe(1);
    expect(() => applyCommand(plugin, lc(P(parts)), 'lighting.resolveRequest', { kind: 'socket', room: 'R02', at: [1, 1], resolves: 'demo/furniture#F6.req.socket' })).toThrow(/already resolved/);
  });
  it('electrical plan: symbols, dashed switching arcs, hollow requests, legend', () => {
    const out = computeAll(plugin, lc(lightingPart()), lightingInputs()) as { plan: { items: { layer: string; kind: string; text?: string }[] } };
    const it = out.plan.items;
    expect(it.filter(i => i.layer === 'switching').length).toBe(2);
    expect(it.filter(i => i.layer === 'requests' && i.text === '?').length).toBe(2);
    expect(it.some(i => i.layer === 'legend' && i.text?.startsWith('Gniazdo wtyczkowe'))).toBe(true);
  });
  it('electrical scheme: board, circuits and points with no walls, placed in a room later', () => {
    let parts = plugin.definition.create({} as never, {});
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.setBoard', { name: 'RG', main_A: 25 });
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.addSchemePoint', { kind: 'socket' });
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.addSchemePoint', { kind: 'light' });
    const p = P(parts);
    expect(p.board).toEqual({ name: 'RG', main_A: 25 });
    expect(p.points.map(x => [x.id, x.room, x.circuit])).toEqual([['G1', undefined, 'G1'], ['L1', undefined, 'L1']]);
    // no rooms at all: the scheme still analyses, the points are on the scheme only and are not service points
    const out = computeAll(plugin, lc(p), {});
    expect((out.points as { points: unknown[] }).points).toEqual([]);
    expect((out.circuits as { rows: { cells: { points: number } }[] }).rows.map(r => r.cells.points)).toEqual([1, 1]);
    expect(analyze(p, {}).findings.find(f => f.item === 'G1')?.code).toBe('scheme-only');
    expect(() => applyCommand(plugin, lc(p), 'lighting.movePoint', { id: 'G1', at: [0, 0] })).toThrow(/not in a room/);
    parts = applyCommand(plugin, lc(p), 'lighting.movePoint', { id: 'G1', room: 'R01', at: [1000, 1000] });
    expect(P(parts).points.find(x => x.id === 'G1')!.room).toBe('R01');
    parts = applyCommand(plugin, lc(P(parts)), 'lighting.setBoard', { main_A: null });
    expect(P(parts).board).toEqual({ name: 'RG' });
  });
  it('conformance', { timeout: 60_000 }, async () => { const r = await runConformance(plugin); expect(r.ok, formatReport(r)).toBe(true); });
  it('300-step fuzz', { timeout: 120_000 }, async () => {
    const fx = await plugin.fixtures!();
    for (const c of [fx.cases[0], fx.cases[1]]) { const rep = runFuzz(plugin, { fixture: c, steps: 300, seed: 3 }); expect(rep.ok, formatFuzzReport(rep)).toBe(true); }
  });
});
