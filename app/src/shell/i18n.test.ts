import { describe, expect, it } from 'vitest';
import { FORBIDDEN_UI_WORDS, STRINGS, V2_STRINGS, translate, type StringKey } from './i18n';
import { SHELL } from './i18n/shell';
import { EDITOR } from './i18n/editor';
import { PROJECT } from './i18n/project';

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
  describe('v2 keys (English-only)', () => {
    const files: Record<string, Record<string, string>> = { shell: SHELL, editor: EDITOR, project: PROJECT };
    it('no v2 key has an empty English value', () => {
      for (const [file, map] of Object.entries(files)) for (const [key, en] of Object.entries(map)) expect(typeof en === 'string' && en.trim().length > 0, `${file}: ${key}`).toBe(true);
    });
    it('each v2 key is defined in one file only', () => {
      const seen = new Map<string, string>();
      for (const [file, map] of Object.entries(files)) for (const key of Object.keys(map)) { expect(seen.get(key), `${key} in ${file} and ${seen.get(key)}`).toBeUndefined(); seen.set(key, file); }
    });
    it('never uses Fabric/data-engineering words', () => {
      for (const [key, s] of Object.entries(V2_STRINGS)) for (const w of FORBIDDEN_UI_WORDS) expect(s.toLowerCase().includes(w), `${key}: ${s}`).toBe(false);
    });
    it('falls back to the key for unknown keys and keeps legacy tuples per locale', () => {
      expect(translate('en', 'no.such.key' as StringKey)).toBe('no.such.key');
      expect(translate('pl', 'nav.settings')).toBe('Ustawienia');
      expect(translate('en', 'nav.settings')).toBe('Settings');
    });
  });
});
