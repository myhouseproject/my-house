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

/** Short rail label key per type (spec §3.2: "Floor plan", "3D", "Plot", "Sheets"); undefined → the part name. */
const SHORT: Record<string, string> = {
  floorplan: 'part.short.floorplan', model: 'part.short.model', site: 'part.short.site', sheet: 'part.short.sheet',
  section: 'part.short.section', schedule: 'part.short.schedule', costs: 'part.short.costs', room: 'part.short.room',
  furnishing: 'part.short.furnishing', kitchen: 'part.short.kitchen', bathroom: 'part.short.bathroom', lighting: 'part.short.lighting',
  plumbing: 'part.short.plumbing', cladding: 'part.short.cladding', documents: 'part.short.documents', underlay: 'part.short.underlay',
  photos: 'part.short.photos', survey: 'part.short.survey', render: 'part.short.render', library: 'part.short.library',
};
export const partShortKey = (typeId: string): string | undefined => SHORT[bare(typeId)];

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
