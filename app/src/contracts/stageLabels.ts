// Construction stage words for the UI (English-first; Polish for the translation phase). Kept out of
// contracts/stages.ts so the boot chunk carries no UI text: only editors and shell pages import this.
import { BUILD_STAGES, type BuildStage } from './stages';

export const STAGE_LABEL: Record<BuildStage, { en: string; pl: string }> = {
  land: { en: 'Land', pl: 'Działka' },
  'raw-open': { en: 'Raw open', pl: 'Stan surowy otwarty' },
  'raw-closed': { en: 'Raw closed', pl: 'Stan surowy zamknięty' },
  developer: { en: 'Developer state', pl: 'Stan deweloperski' },
  interior: { en: 'Interior', pl: 'Wykończenie' },
};
/** What each stage holds, in the owner's words (2026-12-12). */
export const STAGE_HINT: Record<BuildStage, string> = {
  land: 'Plot, map, terrain, surroundings and garden – everything on the ground without the building.',
  'raw-open': 'Foundations, walls, ceilings, stairs and the attic.',
  'raw-closed': 'The roof with its covering, windows and external doors.',
  developer: 'Installations (electrics, water, heating, ventilation), plasters, screeds, external insulation and smoothing.',
  interior: 'Tiles, floor covers, paint, internal doors, cabinetry, furniture and lighting.',
};
export const stageLabel = (s: BuildStage, l: 'pl' | 'en' = 'en') => STAGE_LABEL[s][l];
/** Options for a stage picker; `defaultOf` adds a first "Default (…)" entry whose value is ''. */
export function stageOptions(defaultOf?: BuildStage): { value: string; label: string }[] {
  const opts = BUILD_STAGES.map(s => ({ value: s, label: STAGE_LABEL[s].en }));
  return defaultOf ? [{ value: '', label: `Default (${STAGE_LABEL[defaultOf].en})` }, ...opts] : opts;
}
