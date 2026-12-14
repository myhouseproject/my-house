// OUT-SECT-006 (usability round 8b): a second section item in a workspace is born B-B, not A-A again.
import { describe, expect, it } from 'vitest';
import { nextSectionName } from './model';

describe('section names (OUT-SECT-006)', () => {
  it('picks the first free letter', () => {
    expect(nextSectionName([])).toBe('A-A');
    expect(nextSectionName(['A-A'])).toBe('B-B');
    expect(nextSectionName(['A-A', 'c-c', 'B-B'])).toBe('D-D');
    expect(nextSectionName(Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}-${String.fromCharCode(65 + i)}`))).toBe('A1-A1');
  });
});
