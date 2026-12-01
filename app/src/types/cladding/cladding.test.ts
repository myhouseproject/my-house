// Cladding plugin: conformance kit, 300-step command fuzz, outputs against the frozen contracts.
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { runConformance, formatReport } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import { computeAll } from '../../sdk';
import cladding from './index';

describe('cladding – conformance', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(cladding, { skipEditor: true });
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
