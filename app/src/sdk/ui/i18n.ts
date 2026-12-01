import type { Localized } from '../types';
/** Pick a string for the editor locale: L(locale)('Zapisz', 'Save') or tr(locale, { pl, en }). */
export const L = (locale: 'pl' | 'en') => (pl: string, en: string) => (locale === 'pl' ? pl : en);
export const tr = (locale: 'pl' | 'en', s: Localized) => s[locale] || s.en;
