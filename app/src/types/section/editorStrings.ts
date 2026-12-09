// Section / elevation editor strings (keyed, AGENTS.md rule 6): the drawing texts of strings.ts plus the editor, chrome and
// properties texts. Editor-only, so they stay out of the boot chunk (compute imports strings.ts for drawing texts).
import { msg, type Locale, type Text } from '../../sdk/i18n';
import { SE_DATA } from './strings';

export const SE = {
  ...SE_DATA,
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
  'p.north': 'Project north', 'p.northVal': '{deg}° (set in the floor plan)', 'p.northOwn': 'This part still holds its own north ({deg}°) from an older version. It is not used: elevations follow the floor plan north. Change north in the floor plan.', 'p.shownAt': 'Shown at', 'p.units': 'Drawing units',
} satisfies Record<string, Text>;

export type SeKey = keyof typeof SE;
/** Editor text in the UI locale. */
export const tr = (locale: Locale, key: SeKey, vars?: Record<string, string | number>) => msg(locale, SE[key], vars);
