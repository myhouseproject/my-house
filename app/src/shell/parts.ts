// Project parts as the v2 shell shows them (spec §2, §3.3; E04-F02-S01): the group a part belongs to on the project
// page, its short rail label and its plain state. Pure functions – shared by the rail, the breadcrumb part switcher
// and (S5) the project page.
import type { ComponentStatus, Problem } from '../core/model';

export type PartGroup = 'building' | 'surroundings' | 'documents';
export const PART_GROUPS: PartGroup[] = ['building', 'surroundings', 'documents'];

const GROUP_OF: Record<string, PartGroup> = {
  floorplan: 'building', model: 'building', section: 'building', room: 'building', furnishing: 'building', kitchen: 'building',
  bathroom: 'building', lighting: 'building', plumbing: 'building', cladding: 'building', render: 'building',
  site: 'surroundings', garden: 'surroundings',
  sheet: 'documents', schedule: 'documents', costs: 'documents', documents: 'documents', underlay: 'documents',
  photos: 'documents', survey: 'documents', library: 'documents',
};
const bare = (typeId: string) => typeId.replace(/^myhouse\./, '');
export const partGroup = (typeId: string): PartGroup => GROUP_OF[bare(typeId)] ?? 'documents';
/** S5 (additive): files and measurements – the sources the project page lists under a collapsed
 *  "Files and measurements" row inside "Numbers and documents" (spec §3.3). */
const SOURCES = new Set(['documents', 'underlay', 'photos', 'survey', 'library']);
export const isSourcePart = (typeId: string): boolean => SOURCES.has(bare(typeId));

/** Short rail label, derived from the type's display name (its manifest name – the one name a type has everywhere:
 *  New part menu, Parts table, breadcrumb default): the part before " & " / " / " / " – "; a name longer than 11
 *  characters keeps its last word ("Building model" → "Model", "Drawing sheet" → "Sheet"), or its first word for
 *  types named after a place ("Site context" → "Site"). Always a word of the display name. */
const FIRST_WORD = new Set(['site', 'garden', 'sheet']);   // S4c: "Sheets for print" → "Sheets"
export function railLabel(typeId: string, displayName: string): string {
  const head = displayName.split(/\s+(?:&|\/|–|-|·)\s+/)[0].trim();
  if (head.length <= 11) return head;
  const words = head.split(/\s+/);
  const w = FIRST_WORD.has(bare(typeId)) ? words[0] : words[words.length - 1];
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** The plain states of a part (spec §2 "Part state"; v1 freshness values never reach the UI). */
export type PartState = 'up-to-date' | 'to-fix' | 'to-review' | 'refreshing' | 'not-started';
export interface PartStateInfo {
  state: PartState; /** "To fix: n" count (regulation remarks, never "To consider"). */ n: number;
  /** S5 (additive): an up-to-date file or measurement reads "Loaded" (spec §2). */
  loaded?: true;
}
/** S5 (additive): what the plain state also needs on the project page – is the part still empty (nothing authored),
 *  is it a file or measurement (sources read "Loaded"). Callers without it get the S1b mapping unchanged. */
export interface PartStateOptions { empty?: boolean; source?: boolean }

/** Map the v1 status of a part to its v2 state. `problems` = the project's problems (only this part's count). */
export function partState(status: Pick<ComponentStatus, 'freshness'> | undefined, problems: Pick<Problem, 'component' | 'severity'>[], id: string, opts?: PartStateOptions): PartStateInfo {
  const base = partStateOf(status, problems, id);
  if (base.state !== 'up-to-date' || !opts) return base;
  if (opts.empty) return { state: 'not-started', n: 0 };
  return opts.source ? { ...base, loaded: true } : base;
}
function partStateOf(status: Pick<ComponentStatus, 'freshness'> | undefined, problems: Pick<Problem, 'component' | 'severity'>[], id: string): PartStateInfo {
  const n = problems.filter(p => p.component === id && p.severity !== 'info').length;
  const f = status?.freshness;
  if (f === 'planned' || f === 'incomplete') return { state: n ? 'to-fix' : 'not-started', n };
  if (f === 'error' || f === 'blocked') return { state: 'to-fix', n: Math.max(1, n) };
  if (n) return { state: 'to-fix', n };
  if (f === 'to_verify' || f === 'pinned-behind') return { state: 'to-review', n };
  if (f === 'stale' || f === 'computing') return { state: 'refreshing', n };
  return { state: 'up-to-date', n };
}
export const PART_STATE_GLYPH: Record<PartState, string> = { 'up-to-date': '✓', 'to-fix': '!', 'to-review': '?', refreshing: '◌', 'not-started': '○' };
