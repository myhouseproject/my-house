// Length entry for value boxes: the kernel's parser (kernel/length.ts – sums, products, parentheses, units, Polish
// comma, relative '+52,6') is the single implementation; parseNumber is for angles and counts.
export { parseLength, type ParseLengthResult } from '../../kernel/length';

/** Plain number entry (angles, counts): '90', '-45', '12,5'. */
export function parseNumber(input: string): number | null {
  const s = input.trim().replace(/[\s ]+/g, '').replace(',', '.').replace(/°$/, '');
  if (!/^[+-]?\d*(\.\d+)?$/.test(s) || s === '' || s === '+' || s === '-') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}
