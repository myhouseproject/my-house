// Default labels of the kit components (ux-v2 plan S1a). English is the source language (AGENTS.md rule 6);
// every component also takes its label as a prop, and the translation phase installs a table with
// setKitStrings({ … }) (missing keys fall back to English).

export interface KitStrings {
  remove: string;
  close: string;
  dismiss: string;
  ribbon: string;
  expandRibbon: string;
  collapseRibbon: string;
  collapsePane: string;
  expandPane: string;
  moreCount(n: number): string;
  more: string;
  loading: string;
  /** Spoken when a loading state lasts longer than a second (ux-v2 §8). */
  stillLoading: string;
  moreSettings: string;
  technicalData: string;
  details: string;
  tryAgain: string;
  nothingSelected: string;
  nothingSelectedHint: string;
  toFix: string;
  toConsider: string;
  basis: string;
  showOnPlan: string;
  remarksDoNotBlock: string;
  /** Marker on a "More settings" disclosure that holds a changed value (ux-v2 §5 rule 2). */
  hasChanges: string;
  required: string;
  pages: string;
  page(n: number): string;
  noMatches(query: string): string;
  clearSearch: string;
  search: string;
  /** NumberField messages (spec §13 3.3.1: say how to fix the entry). */
  cannotReadLength(raw: string): string;
  cannotReadNumber(raw: string): string;
  absoluteOnly: string;
  between(min: string, max: string, unit: string): string;
  atLeast(min: string, unit: string): string;
  atMost(max: string, unit: string): string;
  /** StateView error: "Your project is safe." */
  projectSafe: string;
}

export const KIT_STRINGS_EN: KitStrings = {
  remove: 'Remove',
  close: 'Close',
  dismiss: 'Dismiss',
  ribbon: 'Ribbon',
  expandRibbon: 'Expand the ribbon',
  collapseRibbon: 'Collapse the ribbon (Ctrl F1)',
  collapsePane: 'Collapse the pane',
  expandPane: 'Expand the pane',
  moreCount: n => `More (${n})`,
  more: 'More',
  loading: 'Loading…',
  stillLoading: 'Still loading…',
  moreSettings: 'More settings',
  technicalData: 'Technical data',
  details: 'Details',
  tryAgain: 'Try again',
  nothingSelected: 'Nothing selected.',
  nothingSelectedHint: 'Click an element on the drawing, or pick one in the List.',
  toFix: 'To fix',
  toConsider: 'To consider',
  basis: 'Basis:',
  showOnPlan: 'Show on the plan',
  remarksDoNotBlock: 'Remarks do not block your work. Undo any fix with Ctrl Z.',
  hasChanges: 'contains changed values',
  required: 'required',
  pages: 'Pages',
  page: n => `Page ${n}`,
  noMatches: q => `Nothing matches "${q}".`,
  clearSearch: 'Clear search',
  search: 'Search',
  cannotReadLength: raw => `Cannot read "${raw}". Type a number such as 2650, 265 cm or 75+100+90 cm.`,
  cannotReadNumber: raw => `Cannot read "${raw}". Type a number.`,
  absoluteOnly: 'Enter the full value, not a change (without + or −).',
  between: (min, max, unit) => `Enter a value between ${min} and ${max}${unit ? ' ' + unit : ''}.`,
  atLeast: (min, unit) => `Enter a value of at least ${min}${unit ? ' ' + unit : ''}.`,
  atMost: (max, unit) => `Enter a value of at most ${max}${unit ? ' ' + unit : ''}.`,
  projectSafe: 'Your project is safe.',
};

let current: KitStrings = KIT_STRINGS_EN;

/** The labels in force (English unless a translation table was installed). */
export const kitStrings = (): KitStrings => current;

/** Install translated labels; keys left out keep their English text. `setKitStrings(null)` restores English. */
export function setKitStrings(table: Partial<KitStrings> | null): void {
  current = table ? { ...KIT_STRINGS_EN, ...table } : KIT_STRINGS_EN;
}
