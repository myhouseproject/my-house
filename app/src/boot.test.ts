import { describe, expect, it } from 'vitest';
import { BOOT_PREFS_KEY, storedLocale } from './boot';
import { PREFS_KEY, createPrefs } from './shell/format';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

describe('boot locale (ux-v2 S1b)', () => {
  it('reads the same preferences key as the shell', () => { expect(BOOT_PREFS_KEY).toBe(PREFS_KEY); });
  it('defaults to English and keeps a stored Polish choice', () => {
    const s = mem();
    expect(storedLocale(s)).toBe('en');
    expect(storedLocale(null)).toBe('en');
    createPrefs(s).setLocale('pl');
    expect(storedLocale(s)).toBe('pl');
    s.setItem(PREFS_KEY, '{broken');
    expect(storedLocale(s)).toBe('en');
  });
});
