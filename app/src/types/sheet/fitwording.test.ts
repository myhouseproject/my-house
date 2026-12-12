// Round 8: "Does not fit at 1:100 … At 1:100 it fits" – a view only off the paper says so, and no fix that does not fit.
import { describe, expect, it } from 'vitest';
import { sheetProblems } from './compute';
type SheetOutput = Parameters<typeof sheetProblems>[2];

describe('sheet fit wording', () => {
  const out = (fix?: { scale: number; x: number; y: number }) => ({ views: [{ sheet: 'A-01', id: 'v1', title: 'Ground floor', scale: 100, fits: false, standard: true, ...(fix ? { fix } : {}) }], review: [], stale: [] }) as unknown as SheetOutput;
  it('off the paper at a scale that fits: move it, no contradiction', () => {
    const [p] = sheetProblems('ws', 'sheets', out({ scale: 100, x: 200, y: 150 }));
    expect(p.text).toMatch(/^Partly off the sheet/); expect(p.text).not.toMatch(/Does not fit/);
    expect(p.fix?.label).toMatch(/^Move it onto/);
  });
  it('too big: a smaller scale, or a larger sheet when nothing fits', () => {
    expect(sheetProblems('ws', 'sheets', out({ scale: 200, x: 200, y: 150 }))[0].text).toMatch(/At 1:200 it fits/);
    expect(sheetProblems('ws', 'sheets', out())[0].text).toMatch(/Choose a larger sheet/);
  });
});
