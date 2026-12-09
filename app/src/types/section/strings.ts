// Section / elevation strings – keyed (AGENTS.md rule 6), English source text resolved with sdk msg(). Where the
// pre-v2 editor or drawing had a Polish text it is kept as the `pl` overlay. Drawing texts (`d.*`) are always printed
// in English (ux-v2: produced drawings are English), so compute resolves them with the 'en' locale.
// Editor texts are in editorStrings.ts (editor-only, out of the boot chunk).
import { msg, type Text } from '../../sdk/i18n';

export const SE_DATA = {
  // drawing texts
  'd.section': { en: 'Section {name}', pl: 'Przekrój {name}' },
  'd.sectionTitle': { en: 'SECTION {name}', pl: 'PRZEKRÓJ {name}' },
  'd.elevation': { en: '{dir} elevation', pl: 'Elewacja {dir}' },
  'd.elevations': { en: 'Elevations', pl: 'Elewacje' },
  'd.cutPlan': { en: 'Plan with the section line', pl: 'Rzut z linią przekroju' },
  'd.noBuilding': { en: 'Connect the building model (building geometry).', pl: 'Podłącz model budynku (Geometria budynku).' },
  'd.noCut': { en: 'Draw the section line on the plan (two points).', pl: 'Narysuj linię przekroju na rzucie (dwa punkty).' },
  'd.N': { en: 'north', pl: 'północna' }, 'd.E': { en: 'east', pl: 'wschodnia' }, 'd.S': { en: 'south', pl: 'południowa' }, 'd.W': { en: 'west', pl: 'zachodnia' },
  'd.ridge': { en: 'ridge', pl: 'kalenica' }, 'd.roofTop': { en: 'top of roof', pl: 'wierzch dachu' }, 'd.parapet': { en: 'top of parapet', pl: 'wierzch attyki' },
  'd.flatRoof': { en: 'Flat roof {cm} cm: waterproofing, insulation laid to falls, vapour barrier', pl: 'Dach płaski {cm} cm: hydroizolacja, termoizolacja ze spadkiem, paroizolacja' },
  'd.parapetH': { en: 'Parapet {cm} cm above the roof', pl: 'Attyka {cm} cm ponad dachem' }, 'd.eaves': { en: 'eaves', pl: 'okap' }, 'd.ground': { en: 'ground', pl: 'teren' },
  'd.topWall': { en: 'top of wall', pl: 'wierzch ściany' }, 'd.topSlab': { en: 'top of slab', pl: 'wierzch stropu' }, 'd.footing': { en: 'footing bottom', pl: 'spód ławy' },
  'd.wall': { en: '{id}: wall', pl: '{id}: ściana' }, 'd.roof': { en: '{id}: roof (pitch / ridge)', pl: '{id}: dach (spadek/kalenica)' },
  'd.covering': { en: 'Roof covering with battens {cm} cm', pl: 'Pokrycie dachowe z łatami {cm} cm' },
  'd.rafters': { en: 'Rafters {cm} cm, mineral wool between', pl: 'Krokwie {cm} cm + wełna między krokwiami' },
  'd.insulation': { en: 'Mineral wool under the rafters {cm} cm, vapour barrier', pl: 'Wełna pod krokwiami {cm} cm, paroizolacja' },
  'd.datum': { en: '±0.00 = finished ground floor level', pl: '±0,00 = poziom posadzki parteru' },
  'd.datumAbs': { en: ' = {m} m above sea level', pl: ' = {m} m n.p.m.' },
  'd.lgFacade': 'Façade (finish not set in the model)', 'd.lgPlinth': { en: 'Plinth', pl: 'Cokół' }, 'd.lgRoof': { en: 'Roof covering', pl: 'Pokrycie dachu' }, 'd.lgGlazing': 'Glazing',
} satisfies Record<string, Text>;

/** Drawing text – produced drawings are English. */
export const dt = (key: keyof typeof SE_DATA, vars?: Record<string, string | number>) => msg('en', SE_DATA[key], vars);
