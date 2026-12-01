// Cladding plugin: conformance kit, 300-step command fuzz, outputs against the frozen contracts.
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { runConformance, formatReport } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import { computeAll } from '../../sdk';
import cladding from './index';

describe('cladding – conformance', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(cladding);
    expect(r.ok, formatReport(r)).toBe(true);
  });
});

describe('cladding – outputs', () => {
  it('every fixture computes outputs valid against their contracts', async () => {
    for (const c of (await cladding.fixtures!()).cases) {
      const out = computeAll(cladding, c.component, c.inputs);
      for (const o of cladding.manifest.ports.outputs) {
        const r = contracts.resolve(o.contract)!.schema.safeParse(out[o.name]);
        expect(r.success, `${c.name} ${o.name}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
      }
    }
  });
});

describe('cladding – 300-step fuzz', () => {
  it('random commands with undo/redo keep invariants', async () => {
    for (const [i, c] of (await cladding.fixtures!()).cases.slice(0, 2).entries()) {
      const r = runFuzz(cladding, { fixture: { component: c.component, inputs: c.inputs }, steps: 300, seed: 11 + i });
      expect(r.ok, formatFuzzReport(r)).toBe(true);
    }
  }, 120000);
});

describe('cladding reads a whole Library catalogue (ProductRef 1.1, R2 integration)', () => {
  it('lists every claddable product of `products[]`, skips fittings, uses the latest price', async () => {
    const { productsOf } = await import('./engine');
    const pay = { product: { urn: 'w/lib#t1', name: 'T1', prices: [], assets: [] }, products: [
      { urn: 'w/lib#t1', name: 'T1', category: 'tile', actual_mm: { w: 598, h: 1198 }, prices: [{ amount: 90, currency: 'PLN', unit: 'm2', date: '2026-01-01' }, { amount: 80, currency: 'PLN', unit: 'm2', date: '2026-03-01' }], assets: [], status: 'ordered' },
      { urn: 'w/lib#t2', name: 'T2', category: 'tile', actual_mm: { w: 600, h: 600 }, prices: [], assets: [] },
      { urn: 'w/lib#bat', name: 'Bateria', category: 'fixture', prices: [], assets: [] },
    ] };
    const list = productsOf({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] } as never, { products: [{ connectorId: 'c', payload: pay }] });
    expect(list.map(p => [p.id, p.length_mm, p.price?.amount, p.status])).toEqual([['w/lib#t1', 1198, 80, 'ordered'], ['w/lib#t2', 600, undefined, 'project']]);
  });
});
