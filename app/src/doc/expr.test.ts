import { expect, it } from 'vitest';
import { parseLength } from './expr';
it.each([
  ['2650', 2650, false], ['265cm', 2650, false], ['2,65m', 2650, false], ['75+100+90cm', 2650, false],
  ['+52,6', 52.6, true], ['-5cm', -50, true], ['1m+20', 1020, false], ['abc', null, false],
])('%s', (input, value, relative) => {
  const r = parseLength(input);
  if (value === null) expect(r).toBeNull();
  else { expect(r!.value).toBeCloseTo(value, 5); expect(r!.relative).toBe(relative); }
});
