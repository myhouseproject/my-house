// #870: the reconcile dialog explains in plain words why a kept change does not apply.
import { describe, expect, it } from 'vitest';
import { conflictReason } from './overlays';

const t = ((k: string) => k) as never;

describe('#870: conflict reasons in plain words', () => {
  it('a change in an item missing from the saved version, or one in the bin, gets a readable reason', () => {
    expect(conflictReason('Component furniture-r01 does not exist', t)).toBe('cf.gone');
    expect(conflictReason('ws/furniture-r01 is in the recycle bin', t)).toBe('cf.binned');
    expect(conflictReason('Zmienione równolegle w zapisanej wersji: x', t)).toBe('Zmienione równolegle w zapisanej wersji: x');
  });
});
