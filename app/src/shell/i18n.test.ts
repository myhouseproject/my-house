import { describe, expect, it } from 'vitest';
import { FORBIDDEN_UI_WORDS, STRINGS, translate } from './i18n';

describe('i18n', () => {
  it('has Polish and English for every key with the same placeholders', () => {
    for (const [key, [pl, en]] of Object.entries(STRINGS)) {
      expect(pl, key).toBeTruthy(); expect(en, key).toBeTruthy();
      const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      expect(ph(pl), key).toEqual(ph(en));
    }
  });
  it('never uses Fabric/data-engineering words in UI strings (native vocabulary)', () => {
    for (const [key, pair] of Object.entries(STRINGS)) for (const s of pair) for (const w of FORBIDDEN_UI_WORDS) expect(s.toLowerCase().includes(w), `${key}: ${s}`).toBe(false);
  });
  it('uses the agreed Polish vocabulary', () => {
    expect(translate('pl', 'nav.workspaces')).toBe('Obszary robocze');
    expect(translate('pl', 'wsp.components')).toBe('Składniki');
    expect(translate('pl', 'wsp.connections')).toBe('Połączenia');
    expect(translate('pl', 'c.inputs')).toBe('Wejścia');
    expect(translate('pl', 'c.outputs')).toBe('Wyjścia');
    const all = Object.values(STRINGS).map(p => p[0]).join(' ').toLowerCase();
    expect(all.includes('komponent')).toBe(false);
  });
  it('interpolates variables', () => {
    expect(translate('en', 'v.deleted', { name: 'X' })).toBe('Moved "X" to the recycle bin');
  });
});
