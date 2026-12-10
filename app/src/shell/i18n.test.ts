import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FORBIDDEN_EN_TERMS, FORBIDDEN_UI_WORDS, STRINGS, V2_PL, V2_STRINGS, translate, type StringKey } from './i18n';
import { SHELL } from './i18n/shell';
import { EDITOR } from './i18n/editor';
import { PROJECT } from './i18n/project';
import { PHONE } from './i18n/phone';
import { CATALOG } from './i18n/catalog';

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
  it('never uses data-platform phrases in English UI text (catalog + shell screens + listed seams)', () => {
    const hits: string[] = [];
    const check = (where: string, s: string) => { const l = s.toLowerCase(); for (const w of FORBIDDEN_EN_TERMS) if (l.includes(w)) hits.push(`${where}: "${s}" (${w})`); };
    for (const [key, [, en]] of Object.entries(STRINGS)) check(key, en);
    for (const [key, en] of Object.entries(V2_STRINGS)) check(key, en);
    // English literals of the shell screens: the second argument of t('pl', 'en') / L('pl', 'en') pairs and
    // `pl ? '…' : '…'` choices (phone screens belong to S6p; dev tools are not user screens)
    const dir = join(__dirname);
    const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    const files = walk(dir).filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !/[\\/](phone|dev|i18n)[\\/]/.test(f));
    const pair = /\b(?:t|L|tt)\(\s*(['`])(?:(?!\1)[^\\]|\\.)*\1\s*,\s*(['`])((?:(?!\2)[^\\]|\\.)*)\2/g;
    const choice = /\?\s*'(?:[^'\\]|\\.)*'\s*:\s*'((?:[^'\\]|\\.)*)'/g;
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(pair)) check(f.slice(dir.length + 1), m[3]);
      for (const m of src.matchAll(choice)) check(f.slice(dir.length + 1), m[1]);
    }
    // seams outside the shell named by the acceptance review (model status, site placement)
    for (const f of ['../types/model/editor/ModelEditor.tsx', '../types/site/editor.tsx']) {
      const src = readFileSync(join(dir, f), 'utf8');
      for (const w of ['3D nodes', 'Raw canvas']) if (src.includes(w)) hits.push(`${f}: ${w}`);
    }
    expect(hits).toEqual([]);
  });
  it('uses the agreed Polish vocabulary', () => {
    expect(translate('pl', 'wsp.components')).toBe('Składniki');
    expect(translate('pl', 'c.inputs')).toBe('Wejścia');
    expect(translate('pl', 'c.outputs')).toBe('Wyjścia');
    const all = Object.values(STRINGS).map(p => p[0]).join(' ').toLowerCase();
    expect(all.includes('komponent')).toBe(false);
  });
  it('interpolates variables', () => {
    expect(translate('en', 'v.deleted', { name: 'X' })).toBe('Moved "X" to the recycle bin');
  });
  describe('Polish overlay of v2 keys (one language per screen)', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    it('only overlays existing v2 keys, with the same placeholders, and never the banned words', () => {
      for (const [key, pl] of Object.entries(V2_PL)) {
        expect(V2_STRINGS[key], key).toBeTruthy();
        expect(ph(pl), key).toEqual(ph(V2_STRINGS[key]));
        for (const w of FORBIDDEN_UI_WORDS) expect(pl.toLowerCase().includes(w), `${key}: ${pl}`).toBe(false);
      }
    });
    it('translates the New item gallery whole (every ni.* / item.* / room.* key has Polish)', () => {
      const missing = Object.keys(V2_STRINGS).filter(k => /^(ni|item|room)\./.test(k) && !(k in V2_PL));
      expect(missing).toEqual([]);
    });
    it('shows Polish for an overlaid key only when Polish is chosen', () => {
      expect(translate('pl', 'item.g.interior' as StringKey)).toBe('Wnętrza');
      expect(translate('en', 'item.g.interior' as StringKey)).toBe('Interior');
    });
  });
  describe('v2 keys (English-only)', () => {
    const files: Record<string, Record<string, string>> = { shell: SHELL, editor: EDITOR, project: PROJECT, phone: PHONE, catalog: CATALOG };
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
      expect(translate('pl', 'c.close')).toBe('Zamknij');
      expect(translate('en', 'c.close')).toBe('Close');
    });
  });
});
