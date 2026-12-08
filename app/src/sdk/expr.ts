// Number formatting (mm, fixed digits) in the user's locale. parseLength (typed dimension expressions) is in
// parseLength.ts – only editors parse typed input, so it stays out of the boot chunk.
// English is the default (ux-v2 S0/S1a); callers pass the user's locale explicitly.
export const fmtNum = (v: number, locale: 'pl' | 'en' = 'en', digits = 1) =>
  v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: digits });
export const fmtMm = (v: number, locale: 'pl' | 'en' = 'en') => fmtNum(v, locale) + ' mm';
export const fmtFixed = (v: number, digits = 2, locale: 'pl' | 'en' = 'en') =>
  v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
