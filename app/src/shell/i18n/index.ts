// UI string catalog (ux-v2 S0). The UI is English-first: new strings are English-only v2 keys
// (`key: 'English text'`) in shell.ts (S1b), editor.ts (S2) and project.ts (S5); translation comes later.
// legacy.ts keeps the pre-v2 [Polish, English] tuples until their screens are replaced.
// Vocabulary (docs/design/ux-v2.md §2, owner decision 2026-12-10): Workspace, Item, Element, Dependency, "To fix" /
// "To consider", Comments. Never in the UI: component, connector, port, input/output, lineage, pipeline, dataset.
import { LEGACY } from './legacy';
import { SHELL } from './shell';
import { EDITOR } from './editor';
import { PROJECT } from './project';
import { PHONE } from './phone';   // S6p
import { CATALOG } from './catalog';   // S6e
import { PL } from './pl';

export type Locale = 'pl' | 'en';

export type LegacyKey = keyof typeof LEGACY;
export type V2Key = keyof typeof SHELL | keyof typeof EDITOR | keyof typeof PROJECT | keyof typeof PHONE | keyof typeof CATALOG;
export type StringKey = V2Key | LegacyKey;

/** Legacy [pl, en] tuples. */
export const STRINGS: Record<LegacyKey, readonly [string, string]> = LEGACY;
/** v2 keys → English text. */
export const V2_STRINGS: Readonly<Record<string, string>> = { ...SHELL, ...EDITOR, ...PROJECT, ...PHONE, ...CATALOG };

/** Polish overlay of v2 keys (whole screens at a time; shell/i18n/pl.ts). */
export const V2_PL: Readonly<Record<string, string>> = PL;
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** v2 key → English, or its Polish overlay when Polish is chosen and the key has one; else legacy tuple; else the key. */
export function translate(locale: Locale, key: StringKey, vars?: Record<string, string | number>): string {
  const v2 = locale === 'pl' && has(PL, key) ? PL[key] : has(V2_STRINGS, key) ? V2_STRINGS[key] : undefined;
  const pair = (LEGACY as Record<string, readonly [string, string]>)[key];
  let s: string = v2 ?? (pair ? pair[locale === 'pl' ? 0 : 1] : key);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
export type T = (key: StringKey, vars?: Record<string, string | number>) => string;
export const makeT = (locale: Locale): T => (key, vars) => translate(locale, key, vars);

/** Words that must never appear in UI strings (native vocabulary rule, ux.md principle 8). */
export const FORBIDDEN_UI_WORDS = ['dataset', 'pipeline', 'lakehouse', 'refresh'];
/** Data-platform phrases at the seams of the v2 UI (wave-2 acceptance): never in the English UI text of the catalog
 *  nor in the English literals of shell screens (checked by shell/i18n.test.ts). v2 words instead: Project part,
 *  Uses / Used by, "New part for this…", "To review", "updates itself", "Edit as text". */
export const FORBIDDEN_EN_TERMS = ['new component', 'inputs', 'outputs', 'create source', 'needs update', 'field mapping', 'recomputes',
  '3d nodes', 'raw canvas', 'empty component', 'record changed', 'records changed', 'payload', 'semantic', 'from yaml', 'never gate'];
