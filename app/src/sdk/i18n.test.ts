import { describe, expect, it } from 'vitest';
import { msg } from './i18n';

describe('sdk msg()', () => {
  it('returns plain strings as they are', () => { expect(msg('pl', 'Save')).toBe('Save'); });
  it('picks the locale and falls back to English', () => {
    expect(msg('pl', { en: 'Save', pl: 'Zapisz' })).toBe('Zapisz');
    expect(msg('en', { en: 'Save', pl: 'Zapisz' })).toBe('Save');
    expect(msg('pl', { en: 'Save' })).toBe('Save');
    expect(msg('pl', { en: 'Save', pl: '' })).toBe('Save');
  });
  it('interpolates variables and tolerates undefined', () => {
    expect(msg('en', 'Moved {n} walls', { n: 3 })).toBe('Moved 3 walls');
    expect(msg('en', undefined)).toBe('');
  });
});
