// View templates (E17-F01-S03): one definition controls categories, pen weights, default scale and units for every
// view and sheet that uses it – changing a template here updates all of them. (Library-workspace storage of
// user-defined templates is a later step; these are the built-in ones.)
import type { Category } from './types';
import type { DrawUnit } from './units';

export type TemplateId = 'working' | 'permit' | 'electrical' | 'tiling' | 'client';
export interface ViewTemplate {
  id: TemplateId;
  name: { pl: string; en: string };
  hidden: Category[];
  weight: number;
  scale: number;
  unit: DrawUnit;
  hatches: boolean;
}

export const VIEW_TEMPLATES: Record<TemplateId, ViewTemplate> = {
  // usability round 3 (default for new sheet sets, owner can change): everything drawn – walls, furniture, fixtures,
  // kitchen units, tiles and services – the plan you hand to the client and the trades. Permit stays one pick away.
  working: { id: 'working', name: { pl: 'Dla wykonawców', en: 'For contractors and client' }, hidden: [], weight: 1, scale: 100, unit: 'cm', hatches: true },
  permit: { id: 'permit', name: { pl: 'Pozwolenie na budowę', en: 'Permit' }, hidden: ['tiles', 'services', 'furniture', 'finishes'], weight: 1, scale: 100, unit: 'cm', hatches: true },
  electrical: { id: 'electrical', name: { pl: 'Elektryka', en: 'Electrical' }, hidden: ['tiles', 'finishes', 'furniture'], weight: 0.9, scale: 50, unit: 'cm', hatches: false },
  tiling: { id: 'tiling', name: { pl: 'Glazurnik', en: 'Tiling' }, hidden: [],   // usability round 3: the tiler needs where the WC, basin and tray stand
  weight: 1, scale: 20, unit: 'cm', hatches: true },
  client: { id: 'client', name: { pl: 'Dla klienta', en: 'Client' }, hidden: ['dimensions', 'grid'], weight: 0.8, scale: 50, unit: 'cm', hatches: true },
};
export const templateOf = (id: string | undefined): ViewTemplate => VIEW_TEMPLATES[(id as TemplateId) ?? 'tiling'] ?? VIEW_TEMPLATES.tiling;
