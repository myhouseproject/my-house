// Section / elevation strings – keyed (AGENTS.md rule 6), English source text resolved with sdk msg(). Where the
// pre-v2 editor or drawing had a Polish text it is kept as the `pl` overlay. Drawing texts (`d.*`) are always printed
// in English (ux-v2: produced drawings are English), so compute resolves them with the 'en' locale.
import { msg, type Locale, type Text } from '../../sdk/i18n';

export const SE = {
  // drawing texts
  'd.section': { en: 'Section {name}', pl: 'Przekrój {name}' },
  'd.sectionTitle': { en: 'SECTION {name}', pl: 'PRZEKRÓJ {name}' },
  'd.elevation': { en: '{dir} elevation', pl: 'Elewacja {dir}' },
  'd.elevations': { en: 'Elevations', pl: 'Elewacje' },
  'd.cutPlan': { en: 'Plan with the section line', pl: 'Rzut z linią przekroju' },
  'd.noBuilding': { en: 'Connect the building model (building geometry).', pl: 'Podłącz model budynku (Geometria budynku).' },
  'd.noCut': { en: 'Draw the section line on the plan (two points).', pl: 'Narysuj linię przekroju na rzucie (dwa punkty).' },
  'd.N': { en: 'north', pl: 'północna' }, 'd.E': { en: 'east', pl: 'wschodnia' }, 'd.S': { en: 'south', pl: 'południowa' }, 'd.W': { en: 'west', pl: 'zachodnia' },
  'd.ridge': { en: 'ridge', pl: 'kalenica' }, 'd.eaves': { en: 'eaves', pl: 'okap' }, 'd.ground': { en: 'ground', pl: 'teren' },
  'd.topWall': { en: 'top of wall', pl: 'wierzch ściany' }, 'd.topSlab': { en: 'top of slab', pl: 'wierzch stropu' }, 'd.footing': { en: 'footing bottom', pl: 'spód ławy' },
  'd.wall': { en: '{id}: wall', pl: '{id}: ściana' }, 'd.roof': { en: '{id}: roof (pitch / ridge)', pl: '{id}: dach (spadek/kalenica)' },
  'd.covering': { en: 'Roof covering with battens {cm} cm', pl: 'Pokrycie dachowe z łatami {cm} cm' },
  'd.rafters': { en: 'Rafters {cm} cm, mineral wool between', pl: 'Krokwie {cm} cm + wełna między krokwiami' },
  'd.insulation': { en: 'Mineral wool under the rafters {cm} cm, vapour barrier', pl: 'Wełna pod krokwiami {cm} cm, paroizolacja' },
  'd.datum': { en: '±0.00 = finished ground floor level', pl: '±0,00 = poziom posadzki parteru' },
  'd.datumAbs': { en: ' = {m} m above sea level', pl: ' = {m} m n.p.m.' },
  'd.lgFacade': 'Façade (finish not set in the model)', 'd.lgPlinth': { en: 'Plinth', pl: 'Cokół' }, 'd.lgRoof': { en: 'Roof covering', pl: 'Pokrycie dachu' }, 'd.lgGlazing': 'Glazing',
  // editor
  'e.readOnly': 'This is a past version – it cannot be changed.',
  'e.reportAuto': 'Section line drawn across the building.', 'e.reportSet': 'Section line set.',
  'e.showElevations': 'Elevations N, E, S, W', 'e.showPlan': { en: 'Plan with the section line', pl: 'Rzut z linią przekroju' },
  'e.whyNotSection': 'Section lines belong to sections – set Kind to Section in Properties.',
  'e.whyNoBuilding': 'There is no building to cut yet – connect the building model in Dependencies.',
  'e.tabSection': { en: 'Section', pl: 'Przekrój' }, 'e.select': 'Select', 'e.line': 'Section line', 'e.auto': 'Line through the building',
  'e.flip': { en: 'Flip view direction', pl: 'Odwróć kierunek patrzenia' }, 'e.elevation': { en: 'Elevation', pl: 'Elewacja' },
  'e.addElev': 'Add {elev}', 'e.showElev': 'Show {elev}', 'e.reportElev': '{elev} added alongside {name}.',
  'e.tabCheck': 'Check', 'e.check': 'Check the section', 'e.show': 'Show', 'e.scale': 'Scale',
  'e.subStored': 'Section {name} through the building', 'e.subDefault': 'Section {name} – default line through the building', 'e.subNone': 'No section line yet',
  'e.hintSecond': 'Click the second point of the section line. Nearly straight lines (within 7°) are straightened – hold Alt for any angle.',
  'e.hintFirst': 'Click the first point of the section line on the plan.',
  'e.hintNoBuilding': 'Connect the building model to draw the section.',
  'e.hintDefault': 'The section follows the default line through the building – draw your own with Section line (L).',
  'e.hintShown': '{view} at 1:{scale}.', 'e.factTemplate': 'Template: {name}', 'e.factRo': 'Read-only',
  'e.summaryNone': 'Section without a building model.', 'e.summary': '{view}. {levels} storeys, {roofs} roofs.',
  'e.emptyBuilding': 'There is no building to cut yet. Connect the building model to this part in Dependencies.',
  'e.nothing': 'Nothing to draw yet.',
  // properties
  'p.kind': { en: 'Kind', pl: 'Rodzaj' }, 'p.kindSection': { en: 'Section', pl: 'przekrój' }, 'p.kindElevation': { en: 'Elevation', pl: 'elewacja' },
  'p.elevations': 'Elevations alongside the section',
  'p.kept': 'Sheets placed before show this part as the {elev}.', 'p.keptFix': 'Show the section there instead',
  'p.name': { en: 'Name', pl: 'Nazwa' }, 'p.elevation': { en: 'Elevation', pl: 'Elewacja' }, 'p.template': { en: 'View template', pl: 'Szablon' },
  'p.depth': { en: 'View depth', pl: 'Głębokość widoku' }, 'p.depthAll': { en: 'whole building', pl: 'cały budynek' }, 'p.flip': { en: 'Flip view direction', pl: 'Odwróć kierunek patrzenia' },
  'p.ground': { en: 'Ground relative to ±0.00', pl: 'Teren względem ±0,00' }, 'p.abs': { en: '±0.00 above sea level', pl: '±0,00 = [m n.p.m.]' }, 'p.unknown': { en: 'unknown', pl: 'nieznane' },
  'p.fDepth': { en: 'Footing depth below ground', pl: 'Posadowienie poniżej terenu' }, 'p.fWidth': { en: 'Footing width', pl: 'Szerokość ławy' }, 'p.fHeight': { en: 'Footing height', pl: 'Wysokość ławy' },
  'p.covering': { en: 'Roof covering with battens', pl: 'Pokrycie z łatami' }, 'p.rafters': { en: 'Rafters', pl: 'Krokwie' }, 'p.insulation': { en: 'Insulation under the rafters', pl: 'Wełna pod krokwiami' },
  'p.line': 'Section line (plan coordinates)', 'p.ax': 'Start X', 'p.ay': 'Start Y', 'p.bx': 'End X', 'p.by': 'End Y',
  'p.north': 'Project north', 'p.northVal': '{deg}° (set in the floor plan)', 'p.shownAt': 'Shown at', 'p.units': 'Drawing units',
} satisfies Record<string, Text>;

export type SeKey = keyof typeof SE;
/** Editor text in the UI locale. */
export const tr = (locale: Locale, key: SeKey, vars?: Record<string, string | number>) => msg(locale, SE[key], vars);
/** Drawing text – produced drawings are English. */
export const dt = (key: SeKey, vars?: Record<string, string | number>) => msg('en', SE[key], vars);
