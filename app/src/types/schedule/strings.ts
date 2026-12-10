// Schedule strings – keyed (AGENTS.md rule 6), English source text resolved with sdk msg(). Where the pre-v2 editor had a
// Polish text it is kept as the `pl` overlay. Values written into the Table output (area classes, joinery categories,
// "not set") are resolved in English – the table is data for sheets, exports and other parts.
// Editor texts are in editorStrings.ts (editor-only, out of the boot chunk).
import { msg, type Text } from '../../sdk/i18n';

export const SC_DATA = {
  // values in the table
  'v.notSet': { en: 'not set', pl: 'nie podano' },
  'v.door': { en: 'Door', pl: 'Drzwi' }, 'v.entrance': { en: 'Entrance door', pl: 'Drzwi zewnętrzne' }, 'v.interior': { en: 'Interior door', pl: 'Drzwi wewnętrzne' }, 'v.window': { en: 'Window', pl: 'Okno' }, 'v.gate': { en: 'Garage gate', pl: 'Brama garażowa' }, 'v.passage': { en: 'Passage', pl: 'Przejście' },
  'v.main': { en: 'Usable – main', pl: 'Użytkowa – podstawowa' }, 'v.aux': { en: 'Usable – auxiliary', pl: 'Użytkowa – pomocnicza' },
  'v.several': { en: 'several rooms', pl: 'kilka pomieszczeń' }, 'v.house': { en: 'whole house', pl: 'cały dom' },
  'v.service': { en: 'Service', pl: 'Usługowa' }, 'v.circulation': { en: 'Circulation', pl: 'Ruchu' },
} satisfies Record<string, Text>;

/** Table values (English data). */
export const vt = (key: keyof typeof SC_DATA) => msg('en', SC_DATA[key]);
