import { describe, expect, it } from 'vitest';
import { parseLength } from '../length';

const mm = (s: string) => { const r = parseLength(s); if (!r.ok) throw new Error(r.error.en); return r.mm; };
describe('parseLength (E11-F01-S03)', () => {
  it('parses contractor expressions with units and the Polish decimal comma', () => {
    expect(mm('2650')).toBe(2650);
    expect(mm('75+100+90cm')).toBe(2650);
    expect(mm('2,65 m')).toBe(2650);
    expect(mm('2.65m')).toBe(2650);
    expect(mm('265 cm')).toBe(2650);
    expect(mm('(75+100+90)cm')).toBe(2650);
    expect(mm('3*90cm')).toBe(2700);
    expect(mm('2650/2')).toBe(1325);
    expect(mm('1m+5cm+3mm')).toBe(1053);
    expect(mm('12,34')).toBe(12.3);              // quantised to 0.1 mm
    expect(mm('0,05')).toBe(0.1);
    expect(mm("8'6\"")).toBe(2590.8);
    expect(mm('2 650')).toBe(2650);
  });
  it('signed input is relative and keeps the expression', () => {
    expect(parseLength('+52,6')).toEqual({ ok: true, mm: 52.6, relative: true, expression: '+52,6' });
    expect(parseLength('-10')).toEqual({ ok: true, mm: -10, relative: true, expression: '-10' });
    expect(parseLength('-5cm')).toMatchObject({ ok: true, mm: -50, relative: true });
    expect(parseLength('  75+100+90cm ')).toMatchObject({ expression: '75+100+90cm', relative: false });
  });
  it('never throws; errors are readable in pl and en', () => {
    for (const bad of ['', '   ', 'abc', '12+', '2m*3m', '5/0', '(1+2', '1..2', '+', '1e3', '10/2cm']) {
      const r = parseLength(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) { expect(r.error.en.length).toBeGreaterThan(0); expect(r.error.pl.length).toBeGreaterThan(0); }
    }
    expect(parseLength(undefined as unknown as string).ok).toBe(false);
    expect(parseLength('99999999999').ok).toBe(false);
  });
});
