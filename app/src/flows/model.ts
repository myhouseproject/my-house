// Workflows (Przepływy pracy) – the my-house counterpart of Microsoft Fabric *task flows*.
// A workflow is a workspace-level map of tasks (Zadania) connected by logical arrows. Each task has a kind, a
// description, recommended component types, suggested connections between those types, optional check ids and
// expected deliverables. Components are ASSIGNED to tasks (one task per component per workflow). The flow is
// guidance only: it never gates creation or editing, and its arrows are never data connections – the real wiring
// stays in the components' connectors. Pure TS (zod only): no runtime, no React.
import { z } from 'zod';

export interface Localized { pl: string; en: string }

/** Task kinds – the analogue of Fabric task types (Get data, Store, Prepare, Visualize …) in construction words. */
export type TaskKind =
  | 'pozyskaj' | 'zmierz' | 'zaprojektuj' | 'wykończ' | 'zainstaluj' | 'sprawdź'
  | 'udokumentuj' | 'wyceń' | 'zatwierdź' | 'wizualizuj' | 'ogólne';

export interface TaskKindInfo {
  id: TaskKind;
  label: Localized;
  /** Default description given to a new task of this kind. */
  description: Localized;
  /** Category token (ds CATEGORIES id) used for the task colour; the glyph keeps it legible without colour. */
  category: 'sources' | 'building' | 'interiors' | 'services' | 'site' | 'money' | 'deliverables' | 'assistant' | 'library';
  glyph: string;
  /** Default recommended component types for a new task of this kind. */
  recommendedTypes: string[];
}

export const TASK_KINDS: TaskKindInfo[] = [
  { id: 'pozyskaj', label: { pl: 'Pozyskaj dane', en: 'Get data' }, glyph: '⤓', category: 'sources',
    description: { pl: 'Zbierz dokumenty, mapy, projekty PDF, zdjęcia i katalogi produktów.', en: 'Collect documents, maps, PDF drawings, photos and product catalogues.' },
    recommendedTypes: ['myhouse.documents', 'myhouse.underlay', 'myhouse.photos', 'myhouse.library'] },
  { id: 'zmierz', label: { pl: 'Zmierz', en: 'Measure' }, glyph: '⟷', category: 'sources',
    description: { pl: 'Pomiary na miejscu: taśma, dalmierz, zdjęcia z wymiarami.', en: 'On-site measurements: tape, laser, photos with dimensions.' },
    recommendedTypes: ['myhouse.survey', 'myhouse.photos'] },
  { id: 'zaprojektuj', label: { pl: 'Zaprojektuj', en: 'Design' }, glyph: '▦', category: 'building',
    description: { pl: 'Rzuty, model budynku, przekroje i układ pomieszczeń.', en: 'Floor plans, building model, sections and room layout.' },
    recommendedTypes: ['myhouse.floorplan', 'myhouse.model', 'myhouse.section', 'myhouse.room'] },
  { id: 'wykończ', label: { pl: 'Wykończ', en: 'Finish' }, glyph: '▤', category: 'interiors',
    description: { pl: 'Wykończenia ścian, podłóg i sufitów, umeblowanie, kuchnia, łazienka.', en: 'Wall, floor and ceiling finishes, furniture, kitchen, bathroom.' },
    recommendedTypes: ['myhouse.cladding', 'myhouse.furnishing', 'myhouse.kitchen', 'myhouse.bathroom', 'myhouse.library'] },
  { id: 'zainstaluj', label: { pl: 'Zaprojektuj instalacje', en: 'Design services' }, glyph: 'ϟ', category: 'services',
    description: { pl: 'Elektryka, oświetlenie, woda, kanalizacja, ogrzewanie i wentylacja.', en: 'Electrics, lighting, water, drainage, heating and ventilation.' },
    recommendedTypes: ['myhouse.lighting', 'myhouse.plumbing'] },
  { id: 'sprawdź', label: { pl: 'Sprawdź', en: 'Check' }, glyph: '✓', category: 'assistant',
    description: { pl: 'Kontrola zgodności, kolizji, odległości i kompletności.', en: 'Compliance, clash, clearance and completeness checks.' },
    recommendedTypes: ['myhouse.schedule', 'myhouse.room', 'myhouse.assistant'] },
  { id: 'udokumentuj', label: { pl: 'Udokumentuj', en: 'Document' }, glyph: '▭', category: 'deliverables',
    description: { pl: 'Arkusze rysunkowe, karty pomieszczeń, zestawienia i PDF dla wykonawców.', en: 'Drawing sheets, room sheets, schedules and PDFs for contractors.' },
    recommendedTypes: ['myhouse.sheet', 'myhouse.schedule', 'myhouse.room', 'myhouse.section'] },
  { id: 'wyceń', label: { pl: 'Wyceń', en: 'Price' }, glyph: 'zł', category: 'money',
    description: { pl: 'Przedmiar, ilości materiałów i kosztorys.', en: 'Bill of quantities, material amounts and cost estimate.' },
    recommendedTypes: ['myhouse.costs', 'myhouse.schedule', 'myhouse.library'] },
  { id: 'zatwierdź', label: { pl: 'Zatwierdź', en: 'Decide' }, glyph: '★', category: 'deliverables',
    description: { pl: 'Porównaj warianty A/B/C i zapisz decyzję.', en: 'Compare options A/B/C and record the decision.' },
    recommendedTypes: ['myhouse.decision'] },
  { id: 'wizualizuj', label: { pl: 'Wizualizuj', en: 'Visualise' }, glyph: '◐', category: 'deliverables',
    description: { pl: 'Widoki 3D i wizualizacje dla klienta.', en: '3D views and renderings for the client.' },
    recommendedTypes: ['myhouse.model', 'myhouse.render'] },
  { id: 'ogólne', label: { pl: 'Zadanie ogólne', en: 'General task' }, glyph: '◇', category: 'library',
    description: { pl: 'Dowolne zadanie – przypisz składniki dowolnego typu.', en: 'Any task – assign components of any type.' },
    recommendedTypes: [] },
];
export const TASK_KIND_IDS = TASK_KINDS.map(k => k.id) as [TaskKind, ...TaskKind[]];
export const kindInfo = (k: string): TaskKindInfo => TASK_KINDS.find(x => x.id === k) ?? TASK_KINDS[TASK_KINDS.length - 1];

/** "A component of type `from` usually feeds a component of type `to`" – used by "Utwórz składnik dla zadania". */
export interface SuggestedConnection { from: string; to: string }

export interface WorkflowTask {
  id: string;
  name: Localized;
  kind: TaskKind;
  description: Localized;
  recommendedTypes: string[];
  suggestedConnections: SuggestedConnection[];
  /** Check / rule-pack ids relevant to the task (informative until rule packs exist). */
  checks?: string[];
  /** What the task should produce, in plain words. */
  deliverables: Localized[];
}

export interface WorkflowEdge { from: string; to: string }

export interface WorkflowDefinition {
  id: string;
  name: Localized;
  description: Localized;
  /** Short grouping for the picker: 'plan' | 'interiors' | 'services' | 'site' | 'full' | 'docs' | 'money' | 'custom'. */
  group?: string;
  tasks: WorkflowTask[];
  edges: WorkflowEdge[];
  /** Components pre-created when the flow is applied to a workspace (the R1 workspace templates live on as these). */
  starters?: { key: string; task: string; type: string; name: Localized }[];
}

// ---------- schema (import / settings validation) ----------
const Loc = z.union([z.string().min(1).max(200), z.object({ pl: z.string().max(200), en: z.string().max(200) })])
  .transform(v => (typeof v === 'string' ? { pl: v, en: v } : { pl: v.pl || v.en, en: v.en || v.pl }));
const LongLoc = z.union([z.string().max(2000), z.object({ pl: z.string().max(2000), en: z.string().max(2000) })])
  .transform(v => (typeof v === 'string' ? { pl: v, en: v } : { pl: v.pl || v.en, en: v.en || v.pl }));
const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'id: lowercase letters, digits and dashes');

export const TaskSchema = z.object({
  id: Id,
  name: Loc,
  kind: z.enum(TASK_KIND_IDS).catch('ogólne'),
  description: LongLoc.default(''),
  recommendedTypes: z.array(z.string().min(1).max(120)).max(40).default([]),
  suggestedConnections: z.array(z.object({ from: z.string().min(1), to: z.string().min(1) })).max(80).default([]),
  checks: z.array(z.string().min(1).max(80)).max(40).optional(),
  deliverables: z.array(Loc).max(40).default([]),
});

export const WorkflowSchema = z.object({
  schema: z.literal('myhouse.workflow/1').optional(),
  id: Id,
  name: Loc,
  description: LongLoc.default(''),
  group: z.string().max(40).optional(),
  tasks: z.array(TaskSchema).max(60),
  edges: z.array(z.object({ from: Id, to: Id })).max(200).default([]),
  starters: z.array(z.object({ key: Id, task: Id, type: z.string().min(1), name: Loc })).max(30).optional(),
});

export interface ValidationIssue { path: string; message: string }

/** Structural checks beyond the schema: unique task ids, edges between existing tasks, no self-loops or duplicates, acyclic. */
export function validateWorkflow(def: WorkflowDefinition): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const ids = new Set<string>();
  def.tasks.forEach((t, i) => { if (ids.has(t.id)) out.push({ path: `tasks[${i}].id`, message: `duplicate task id ${t.id}` }); ids.add(t.id); });
  const names = new Set<string>();
  def.tasks.forEach((t, i) => { const n = t.name.pl.trim().toLowerCase(); if (names.has(n)) out.push({ path: `tasks[${i}].name`, message: `duplicate task name ${t.name.pl}` }); names.add(n); });
  const seen = new Set<string>();
  def.edges.forEach((e, i) => {
    if (!ids.has(e.from)) out.push({ path: `edges[${i}].from`, message: `unknown task ${e.from}` });
    if (!ids.has(e.to)) out.push({ path: `edges[${i}].to`, message: `unknown task ${e.to}` });
    if (e.from === e.to) out.push({ path: `edges[${i}]`, message: 'self-loop' });
    const k = `${e.from}>${e.to}`;
    if (seen.has(k)) out.push({ path: `edges[${i}]`, message: 'duplicate edge' });
    seen.add(k);
  });
  if (!out.length && findCycle(def.tasks.map(t => t.id), def.edges)) out.push({ path: 'edges', message: 'cycle' });
  for (const s of def.starters ?? []) if (!ids.has(s.task)) out.push({ path: `starters.${s.key}`, message: `unknown task ${s.task}` });
  return out;
}

/** A cycle as a list of task ids, or null. */
export function findCycle(nodes: string[], edges: WorkflowEdge[]): string[] | null {
  const adj = new Map<string, string[]>(nodes.map(n => [n, []]));
  for (const e of edges) adj.get(e.from)?.push(e.to);
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const dfs = (n: string): string[] | null => {
    state.set(n, 1); stack.push(n);
    for (const m of adj.get(n) ?? []) {
      if (state.get(m) === 1) return [...stack.slice(stack.indexOf(m)), m];
      if (!state.get(m)) { const c = dfs(m); if (c) return c; }
    }
    state.set(n, 2); stack.pop();
    return null;
  };
  for (const n of nodes) if (!state.get(n)) { const c = dfs(n); if (c) return c; }
  return null;
}

/** Tasks in a stable topological order (ties keep declaration order). Assumes acyclic; leftovers appended. */
export function topoOrder(def: Pick<WorkflowDefinition, 'tasks' | 'edges'>): string[] {
  const indeg = new Map(def.tasks.map(t => [t.id, 0]));
  for (const e of def.edges) if (indeg.has(e.to) && indeg.has(e.from)) indeg.set(e.to, indeg.get(e.to)! + 1);
  const order: string[] = [];
  const done = new Set<string>();
  while (order.length < def.tasks.length) {
    const next = def.tasks.find(t => !done.has(t.id) && indeg.get(t.id) === 0);
    if (!next) { for (const t of def.tasks) if (!done.has(t.id)) order.push(t.id); break; }
    order.push(next.id); done.add(next.id);
    for (const e of def.edges) if (e.from === next.id && indeg.has(e.to)) indeg.set(e.to, indeg.get(e.to)! - 1);
  }
  return order;
}

/** Column (longest path from a root) of each task – used for the lane layout. */
export function taskColumns(def: Pick<WorkflowDefinition, 'tasks' | 'edges'>): Record<string, number> {
  const col: Record<string, number> = {};
  for (const id of topoOrder(def)) {
    const preds = def.edges.filter(e => e.to === id && col[e.from] !== undefined).map(e => col[e.from] + 1);
    col[id] = preds.length ? Math.max(...preds) : 0;
  }
  return col;
}

/** Parse untrusted input (imported file, stored settings) into a definition; throws with readable messages. */
export function parseWorkflow(raw: unknown): WorkflowDefinition {
  const r = WorkflowSchema.safeParse(raw);
  if (!r.success) throw new Error(r.error.issues.slice(0, 5).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '));
  const def = r.data as WorkflowDefinition;
  const { schema: _s, ...rest } = def as WorkflowDefinition & { schema?: string };
  const issues = validateWorkflow(rest);
  if (issues.length) throw new Error(issues.slice(0, 5).map(i => `${i.path}: ${i.message}`).join('; '));
  return rest;
}

export const slugify = (s: string, fallback = 'zadanie') =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || fallback;

export function uniqueId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  let id = base;
  for (let i = 2; set.has(id); i++) id = `${base}-${i}`;
  return id;
}

export const loc = (s: string): Localized => ({ pl: s, en: s });

/** Readable names of the check ids used by the library (unknown ids are shown as they are). */
export const CHECK_LABELS: Record<string, Localized> = {
  clearances: { pl: 'Odległości funkcjonalne', en: 'Clearances' },
  clashes: { pl: 'Kolizje', en: 'Clashes' },
  'electrical-zones': { pl: 'Strefy łazienkowe (IP)', en: 'Bathroom zones (IP)' },
  'drain-falls': { pl: 'Spadki odpływów', en: 'Drain falls' },
  'ceiling-height': { pl: 'Wysokość pomieszczeń', en: 'Ceiling height' },
  'to-verify': { pl: 'Wartości do sprawdzenia', en: 'Values to verify' },
  'boundary-distances': { pl: 'Odległości od granic działki', en: 'Boundary distances' },
  'biologically-active-area': { pl: 'Powierzchnia biologicznie czynna', en: 'Biologically active area' },
  'building-height': { pl: 'Wysokość budynku', en: 'Building height' },
  'roof-angle': { pl: 'Kąt nachylenia dachu', en: 'Roof angle' },
};
export const checkLabel = (id: string, locale: 'pl' | 'en') => CHECK_LABELS[id]?.[locale] ?? id;
