// @myhouse/sdk – plugin text (ux-v2 S0). English is the source language; Polish is an optional overlay until the
// translation phase. New plugin strings are written as plain English or { en, pl? } and resolved with msg().
export type Locale = 'pl' | 'en';

/** A UI string from a plugin: plain English, or English with optional translations. */
export type Text = string | { en: string; pl?: string };

/** Resolve a Text for a locale, falling back to English when the translation is missing or empty. */
export function msg(locale: Locale, text: Text | undefined, vars?: Record<string, string | number>): string {
  if (text === undefined) return '';
  let s = typeof text === 'string' ? text : (locale !== 'en' && text[locale]) || text.en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
