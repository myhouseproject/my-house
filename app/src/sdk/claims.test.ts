import { describe, expect, it } from 'vitest';
import { addClaim, claimForIntent, param, resists, weakest } from './claims';
import { parseLength } from './parseLength';
import { parseUrn, urnOf } from './urn';

const on = { on: '2026-01-01', by: 'owner' as const };

describe('dimension expressions', () => {
  it.each([['2650', 2650, false], ['265cm', 2650, false], ['2,65m', 2650, false], ['75+100+90cm', 2650, false], ['+52,6', 52.6, true], ['-5cm', -50, true], ['10cm+5mm', 105, false]] as const)('%s', (s, v, rel) => {
    expect(parseLength(s)).toMatchObject({ value: v, relative: rel, expression: s });
  });
  it('rejects garbage', () => { expect(parseLength('abc')).toBeNull(); expect(parseLength('')).toBeNull(); expect(parseLength('2x3')).toBeNull(); });
});

describe('claim stacks', () => {
  it('a weaker claim on a measured value is recorded but does not win', () => {
    const p = addClaim(param(1000, 'measured'), 1100, { status: 'assumed' }, on);
    expect(p).toMatchObject({ value: 1000, status: 'measured' });
    expect(p.claims).toHaveLength(2);
  });
  it('deliberate intents win; corrections replace measurements', () => {
    expect(addClaim(param(1000, 'measured'), 1100, claimForIntent('change'), on)).toMatchObject({ value: 1100, status: 'assumed' });
    expect(addClaim(param(1000, 'measured'), 1100, claimForIntent('unlock'), on)).toMatchObject({ value: 1100, status: 'assumed' });
    expect(addClaim(param(1000, 'measured'), 1100, claimForIntent('correction', '110cm'), on).claims.at(-1)).toMatchObject({ value: 1100, status: 'measured', intent: 'correction', expression: '110cm' });
  });
  it('resistance and weakest status', () => {
    expect(resists(param(1, 'ordered'), { status: 'assumed' })).toBe('ordered');
    expect(resists(param(1, 'project'), { status: 'assumed' })).toBeNull();
    expect(weakest(['measured', 'assumed', 'to_verify', undefined])).toBe('to_verify');
    expect(weakest([])).toBeUndefined();
  });
});

describe('urns', () => {
  it('round-trips', () => {
    expect(parseUrn(urnOf('demo', 'plan-l0', 'P12.1'))).toEqual({ workspace: 'demo', component: 'plan-l0', element: 'P12.1' });
    expect(parseUrn('R07')).toEqual({ element: 'R07' });
  });
});
