import { describe, expect, it } from 'vitest';
import { whyChain } from './why';
import { createEngine } from './engine';
import { contracts } from '../contracts';
import { WS, comp, conn, plugin, project, registryOf } from './testkit';

// synthetic chain: survey readings (measured, spec) → rooms (expression w1*d1) → quantities line (scope URN)
const survey = plugin('w.survey', { outputs: [{ name: 'measurements', contract: 'Measurements@1.0.0', def: { dependsOn: {}, compute: () => ({
  spec: { id: 'spec-demo' }, readings: [{ key: 'w1', label: 'szer.', value_mm: 2000, status: 'measured' }, { key: 'd1', label: 'gł.', value_mm: 3000, status: 'measured' }, { key: 'x9', label: 'inne', value_mm: 1, status: 'assumed' }],
}) } }] });
const rooms = plugin('w.rooms', {
  inputs: [{ name: 'measurements', contract: 'Measurements@^1', cardinality: '1', required: true }],
  outputs: [{ name: 'rooms', contract: 'RoomSet@1.0.0', def: { dependsOn: {}, compute: () => ({ rooms: [{ urn: `${WS}/rooms#R1`, number: 1, name: 'Łazienka', level: 'L0', polygon: [[0, 0], [2000, 0], [2000, 3000], [0, 3000]], area_m2: 6, perimeter_mm: 10000, openings: [], status: 'measured', expression: 'w1*d1' }] }) } }],
});
const qty = plugin('w.qty', {
  inputs: [{ name: 'rooms', contract: 'RoomSet@^1', cardinality: '1', required: true }],
  outputs: [{ name: 'q', contract: 'Quantities@1.0.0', def: { dependsOn: {}, compute: () => ({ lines: [{ id: 'L1', item: 'Płytki', unit: 'm2', qty: 6.6, waste: 0.1, scope: [`${WS}/rooms#R1`], status: 'measured', derivation: 'area × 1.1' }] }) } }],
});

describe('why is this value what it is (E06-F02-S10)', () => {
  it('walks quantity line → room (scope URN) → readings (expression) down to the survey spec', async () => {
    const reg = registryOf(survey, rooms, qty);
    const s = project(comp('survey', 'w.survey'), comp('rooms', 'w.rooms', { connectors: [conn('c-m', 'measurements', 'survey', 'measurements')] }),
      comp('qty', 'w.qty', { connectors: [conn('c-r', 'rooms', 'rooms', 'rooms')] }));
    const r = await createEngine({ purityCheck: false }).evaluate(s, reg);
    const chain = whyChain({ state: s, outputs: r.outputs, registry: reg, contracts }, { urn: `${WS}/qty#L1` });
    expect(chain.map(l => `${l.depth}:${l.component}#${l.record}`)).toEqual(['0:qty#L1', '1:rooms#R1', '2:survey#w1', '2:survey#d1']);
    expect(chain[0]).toMatchObject({ field: 'qty', value: 6.6, unit: 'm2', derivation: 'area × 1.1', via: 'start' });
    expect(chain[1]).toMatchObject({ field: 'area_m2', value: 6, unit: 'm²', via: 'reference' });
    expect(chain[2]).toMatchObject({ value: 2000, unit: 'mm', status: 'measured', source: 'spec-demo/w1', via: 'expression' });
    // a field path in the URN picks that field
    expect(whyChain({ state: s, outputs: r.outputs, registry: reg, contracts }, { urn: `${WS}/rooms#R1.perimeter_mm` })[0]).toMatchObject({ field: 'perimeter_mm', value: 10000 });
  });
});
