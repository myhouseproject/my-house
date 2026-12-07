import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import { formatReport, runConformance } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import plugin from './index';
import { analyze } from './compute';
import { plumbingInputs, plumbingPart } from './fixtures';
import { PART, tagOf, type PlumbingPart } from './model';

const lc = (part: PlumbingPart) => ({ component: { id: 'plumbing', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });

describe('plumbing', () => {
  const a = analyze(plumbingPart(), plumbingInputs());
  it('positions outlets from named corners on the finished face', () => {
    const wc = a.points.find(x => x.p.id === 'WC1')!;
    expect(wc.pos).toEqual([600, 2850]);
    expect(wc.corner).toBe('N3');
  });
  it('handles only water/drain requests; WC drain resolved, supply open', () => {
    expect(a.requests.length).toBe(3);
    expect(a.requests.find(r => r.r.urn.endsWith('F1.req.waste'))!.resolvedBy).toBe('WC1');
    expect(a.requests.find(r => r.r.urn.endsWith('F1.req.waste'))!.kind).toBe('wc');
    expect(a.requests.filter(r => !r.resolvedBy).length).toBe(2);
  });
  it('resolving places a real outlet', () => {
    const parts = applyCommand(plugin, lc(plumbingPart()), 'plumbing.resolveRequest', { kind: 'cold', room: 'R01', host: { wall: 'S2', u: 1010, from: 'start' }, height: 550, resolves: 'demo/furniture#F2.req.water_cold' });
    const p = parts[PART] as unknown as PlumbingPart;
    expect(p.points.at(-1)).toMatchObject({ id: 'CW2', kind: 'cold', resolves: 'demo/furniture#F2.req.water_cold' });
    // acceptance-5: English tags, also for points stored with the older Polish ids
    expect([tagOf({ id: 'ZW1', kind: 'cold' }), tagOf({ id: 'CW1', kind: 'hot' }), tagOf({ id: 'K3', kind: 'drain' }), tagOf({ id: 'CW2', kind: 'cold' })]).toEqual(['CW1', 'HW1', 'W3', 'CW2']);
  });
  it("plumber's sheet: elevations with dimensions from corner and floor; point list with heights", () => {
    const out = computeAll(plugin, lc(plumbingPart()), plumbingInputs()) as { sheet: { items: { layer: string; kind: string; text?: string }[] }; table: { rows: { cells: Record<string, unknown> }[] } };
    const dims = out.sheet.items.filter(i => i.kind === 'dimension').map(i => i.text);
    expect(dims).toEqual(expect.arrayContaining(['450 from N3', '450', '220']));
    expect(out.sheet.items.some(i => i.layer === 'elev' && i.text?.startsWith('R01.S2'))).toBe(true);
    expect(out.table.rows.find(r => r.cells.point === 'WC1')!.cells).toMatchObject({ corner: 'N3', offset_mm: 450, height_mm: 220 });
  });
  it('conformance', { timeout: 60_000 }, async () => { const r = await runConformance(plugin); expect(r.ok, formatReport(r)).toBe(true); });
  it('300-step fuzz', { timeout: 120_000 }, async () => { const fx = await plugin.fixtures!(); const rep = runFuzz(plugin, { fixture: fx.cases[0], steps: 300, seed: 5 }); expect(rep.ok, formatFuzzReport(rep)).toBe(true); });
});
