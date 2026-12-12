import { describe, expect, it } from 'vitest';
import { problemLine } from './common';

describe('problemLine (round 7: no Polish remarks on an English screen)', () => {
  it('uses the localisable text in the screen language, title – body on one line', () => {
    const p = { message: 'O9 i O10 nachodzą na siebie', text: { en: 'O9 and O10 overlap\nMove one of them.', pl: 'O9 i O10 nachodzą na siebie' } };
    expect(problemLine(p, 'en')).toBe('O9 and O10 overlap – Move one of them.');
    expect(problemLine(p, 'pl')).toBe('O9 i O10 nachodzą na siebie');
    expect(problemLine({ message: 'legacy' }, 'en')).toBe('legacy');
  });
});
