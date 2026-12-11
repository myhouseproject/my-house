// Stages (ux-v2 §3.4): guidance, never a lock. A stage set depends on the project's starting point
// (`workspace.settings.startingPoint`): a new house has six stages, a renovation three. Each stage is a set of part
// types; its state is derived from the parts of those types (content, freshness and open "To fix" remarks), never
// from manual ticks. The computation is a presentation over the workflow engine (flows/status.ts): a stage set is
// turned into a synthetic workflow instance (one task per stage, every part with content assigned to the stage of its
// type) and computeTaskStatuses / nextStep do the work. Stored workflow instances are not read or touched here.
// Pure TS: no runtime, no React, no shell imports.
import type { ComponentId, ComponentStatus, Json, LoadedComponent, Problem, ProjectState } from '../core/model';
import type { WorkflowInstance } from './settings';
import { computeTaskStatuses, nextStep as flowNextStep, type TaskStatus } from './status';

/** 'room' (room planner feature 2): a workspace of rooms designed on their own floors – Shape, Furnish, View. */
export type StartingPoint = 'new-house' | 'renovation' | 'room';
export const STARTING_POINT_KEY = 'startingPoint';

export interface StageDef {
  id: string;
  /** English UI label (translation phase: keyed by `stage.<set>.<id>` in shell/i18n/project.ts). */
  label: string;
  /** Part types that belong to the stage. */
  types: string[];
  /** Part types the stage cannot be Done without: each needs a started part (that is also complete, see
   *  StageInput.isComplete). A stage with started parts but a missing required one stays "In progress". */
  required?: string[];
  /** acceptance-5 N5: every started part of the stage must be complete (StageInput.isComplete), not only required ones. */
  allComplete?: boolean;
  /** acceptance-5 N5: complete required parts without "To fix" remarks make the stage Done even while a part waits for a
   *  review of an input change (a placed building on the plot is Done, not "In progress"). */
  doneWhenComplete?: boolean;
}
export interface StageSet { id: StartingPoint; stages: StageDef[] }

const T = (s: string) => `myhouse.${s}`;

/** The two built-in stage sets (owner decision 2026-12-01; renovation names 1 and 3 are the spec's proposal). */
export const STAGE_SETS: Record<StartingPoint, StageSet> = {
  'new-house': {
    id: 'new-house',
    stages: [
      { id: 'plot', label: 'Plot', types: [T('site'), T('garden')], required: [T('site')], doneWhenComplete: true },
      { id: 'plan', label: 'Floor plan', types: [T('floorplan'), T('underlay'), T('survey')], required: [T('floorplan')] },
      { id: 'massing', label: 'Massing and roof', types: [T('model'), T('section'), T('render')], required: [T('model')] },
      { id: 'interiors', label: 'Interiors', types: [T('room'), T('furnishing'), T('kitchen'), T('bathroom'), T('cladding')], allComplete: true },
      { id: 'services', label: 'Services', types: [T('lighting'), T('plumbing')] },
      { id: 'docs', label: 'Documentation', types: [T('sheet'), T('schedule'), T('costs')], required: [T('sheet')] },
    ],
  },
  renovation: {
    id: 'renovation',
    stages: [
      { id: 'measure', label: 'Measurement', types: [T('survey'), T('photos'), T('underlay'), T('floorplan')] },
      { id: 'finishes', label: 'Finishes', types: [T('room'), T('cladding'), T('bathroom'), T('kitchen'), T('furnishing'), T('lighting'), T('plumbing')] },
      { id: 'quantities', label: 'Quantities and documents', types: [T('schedule'), T('costs'), T('sheet')] },
    ],
  },
  room: {
    id: 'room',
    stages: [
      { id: 'shape', label: 'Shape', types: [T('floorplan'), T('underlay'), T('survey')], required: [T('floorplan')] },
      { id: 'furnish', label: 'Furnish', types: [T('room'), T('furnishing'), T('kitchen'), T('bathroom'), T('cladding'), T('lighting'), T('plumbing')] },
      { id: 'view', label: 'View', types: [T('model'), T('render'), T('sheet'), T('schedule')] },
    ],
  },
};

/** Settings key of a room's tool (shell/rooms/plan.ts ROOM_SETTINGS) – read here to tell a workspace of rooms. */
const ROOM_KEY = 'myhouse.room';
/** Every live part sits in a folder that holds a room's tool (a room on its own floor), and there is at least one. */
export function roomsOnly(state: Pick<ProjectState, 'workspace' | 'components'> | null | undefined): boolean {
  // the workspace Catalog sits beside the rooms and feeds them all, so it does not make this a house
  const live = Object.values(state?.components ?? {}).filter(c => !c.component.lifecycle.deleted && c.component.type.id !== 'myhouse.library');
  const roomFolders = new Set(live.filter(c => c.component.settings?.[ROOM_KEY] !== undefined).map(c => c.component.folder ?? ''));
  return roomFolders.size > 0 && !roomFolders.has('') && live.every(c => roomFolders.has(c.component.folder ?? ''));
}

/** Starting point of a template id (shell/templates.ts): only "one room" is a renovation. */
export const startingPointOfTemplate = (template: string): StartingPoint => (template === 'one-room' ? 'renovation' : 'new-house');

/**
 * The project's starting point: the stored setting, else inferred from the parts present (a project holding interior
 * parts but neither a building model nor a plot is a renovation), else a new house.
 */
export function startingPointOf(state: Pick<ProjectState, 'workspace' | 'components'> | null | undefined): StartingPoint {
  const v = state?.workspace.settings?.[STARTING_POINT_KEY];
  // 'renovation' and 'room' stay as recorded; a recorded 'new-house' gives way when every part is in a room folder
  if (v === 'renovation' || v === 'room') return v;
  // a workspace of rooms on their own floors follows the room steps, whatever was recorded before (feature 2)
  if (roomsOnly(state)) return 'room';
  if (v === 'new-house') return v;
  const types = new Set(Object.values(state?.components ?? {}).filter(c => !c.component.lifecycle.deleted).map(c => c.component.type.id));
  const interior = [T('room'), T('bathroom'), T('kitchen'), T('cladding')].some(t => types.has(t));
  // sheets and sections belong to renovations too (room sheets, a wall elevation) – only a massing or a plot means a house
  const house = [T('model'), T('site')].some(t => types.has(t));
  return interior && !house ? 'renovation' : 'new-house';
}

/** Settings patch that records the starting point (one core.updateWorkspace command, written by the template plan). */
export function startingPointSettings(settings: Record<string, Json> | undefined, sp: StartingPoint): Record<string, Json> {
  return { ...(settings ?? {}), [STARTING_POINT_KEY]: sp };
}

/**
 * Changeset amender (Runtime.amendChangesets): the FIRST edit of a project without a stored starting point records the
 * inferred one in the same changeset (one undo step), so the stage set never flips later as parts come and go.
 * Skipped when the changeset already edits the workspace settings (its patch replaces them; the next edit records it).
 */
export function startingPointAmender(state: Pick<ProjectState, 'workspace' | 'components'>, cmds: readonly { type: string; target: string; payload: unknown }[]): { type: string; target: string; payload: Json }[] | undefined {
  if (state.workspace.settings?.[STARTING_POINT_KEY] !== undefined) return undefined;
  if (state.workspace.kind === 'library') return undefined;
  if (cmds.some(c => c.type === 'core.updateWorkspace' && !!(c.payload as { patch?: { settings?: unknown } } | undefined)?.patch?.settings)) return undefined;
  // the first change creates a room on its own floor in an empty workspace: a workspace of rooms
  const empty = !Object.values(state.components).some(c => !c.component.lifecycle.deleted);
  const makesRoom = cmds.some(c => c.type === 'core.createComponent' && (c.payload as { settings?: Record<string, unknown> } | undefined)?.settings?.[ROOM_KEY] !== undefined);
  const sp = empty && makesRoom ? 'room' : startingPointOf(state);
  return [{ type: 'core.updateWorkspace', target: `${state.workspace.id}/`, payload: { patch: { settings: startingPointSettings(state.workspace.settings, sp) } } as unknown as Json }];
}

// ---------- status ----------
export type StageState = 'done' | 'remarks' | 'progress' | 'not-started';

export interface StageStatus {
  stage: StageDef;
  index: number;
  state: StageState;
  /** Live parts of the stage's types (with or without content). */
  parts: ComponentId[];
  /** Open "To fix" remarks in the stage's parts. */
  remarks: number;
  /** Required types (StageDef.required) without a started part. */
  missing: string[];
  /** Started parts of required types that are not complete yet (StageInput.isComplete), e.g. a model without a roof. */
  incomplete: ComponentId[];
}

export interface StageInput {
  state: Pick<ProjectState, 'workspace' | 'components'>;
  statuses: Record<ComponentId, ComponentStatus | undefined>;
  problems: Problem[];
  /** Is the part still empty (nothing authored)? The shell passes its emptiness check; default: never empty. */
  isEmpty?(id: ComponentId): boolean;
  /** Is a type only planned (placeholder)? Planned types are never suggested. */
  isPlanned?(type: string): boolean;
  /** Does a started part hold what its stage needs (e.g. the building model has a roof in "Massing and roof")? Asked
   *  for parts of the stage's required types only; default: complete. */
  isComplete?(id: ComponentId, stage: StageDef): boolean;
}

/** "To fix" (regulation / print / no basis, error|warning) – info or good-practice remarks are "To consider" and never
 *  counted. Same mapping as the Check pane (kit remarkKindOf; Problem.basis from ux-v2 S2). */
export const isToFix = (p: Pick<Problem, 'severity' | 'basis'>) => p.severity !== 'info' && p.basis?.kind !== 'practice';
export function toFixByPart(problems: Problem[]): Map<ComponentId, Problem[]> {
  const m = new Map<ComponentId, Problem[]>();
  for (const p of problems) if (isToFix(p)) m.set(p.component, [...(m.get(p.component) ?? []), p]);
  for (const list of m.values()) list.sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  return m;
}

const live = (state: Pick<ProjectState, 'components'>): LoadedComponent[] => Object.values(state.components).filter(c => !c.component.lifecycle.deleted);

/** Synthetic workflow instance: one task per stage; parts WITH content are assigned to the first stage of their type. */
export function stageInstance(set: StageSet, input: StageInput): WorkflowInstance {
  const assignments: Record<ComponentId, string> = {};
  for (const lc of live(input.state)) {
    const st = set.stages.find(s => s.types.includes(lc.component.type.id));
    if (st && !input.isEmpty?.(lc.component.id)) assignments[lc.component.id] = st.id;
  }
  return {
    id: `stages:${set.id}`, source: `stages:${set.id}`, assignments, done: [],
    def: {
      id: `stages-${set.id}`, name: { pl: set.id, en: set.id }, description: { pl: '', en: '' },
      tasks: set.stages.map(s => ({ id: s.id, name: { pl: s.label, en: s.label }, kind: 'ogólne', description: { pl: '', en: '' }, recommendedTypes: s.types, suggestedConnections: [], deliverables: [] })),
      edges: set.stages.slice(1).map((s, i) => ({ from: set.stages[i].id, to: s.id })),
    },
  };
}

/** Statuses as the stages see them: every live part has one, and `problems` counts only "To fix" remarks (the
 *  engine's count includes "To consider", which must never hold a stage back). Shared by stageStatus and nextStep. */
export function stageStatuses(input: StageInput): Record<ComponentId, ComponentStatus> {
  const fix = toFixByPart(input.problems);
  const statuses: Record<ComponentId, ComponentStatus> = {};
  for (const lc of live(input.state)) {
    const id = lc.component.id, s = input.statuses[id];
    statuses[id] = { component: id, freshness: s?.freshness ?? 'fresh', ports: s?.ports ?? [], problems: fix.get(id)?.length ?? 0 };
  }
  return statuses;
}

/** Status of every stage of the project's stage set (or of an explicit set). */
export function stageStatus(input: StageInput, set: StageSet = STAGE_SETS[startingPointOf(input.state)]): StageStatus[] {
  const inst = stageInstance(set, input);
  const fix = toFixByPart(input.problems);
  const statuses = stageStatuses(input);
  const tasks: Record<string, TaskStatus> = computeTaskStatuses(inst, input.state, statuses, input.isPlanned);
  return set.stages.map((stage, index) => {
    const parts = live(input.state).filter(c => stage.types.includes(c.component.type.id)).map(c => c.component.id).sort();
    const remarks = parts.reduce((n, id) => n + (fix.get(id)?.length ?? 0), 0);
    const ts = tasks[stage.id];
    const started = parts.filter(id => !input.isEmpty?.(id));
    const typeOf = (id: ComponentId) => input.state.components[id]?.component.type.id;
    const missing = (stage.required ?? []).filter(type => !started.some(id => typeOf(id) === type));
    const incomplete = started.filter(id => (stage.allComplete || (stage.required ?? []).includes(typeOf(id) ?? '')) && input.isComplete && !input.isComplete(id, stage));
    let state: StageState;
    // "n remarks" only with n > 0; a part that cannot update (blocked input, error) keeps the stage in progress
    if (remarks > 0) state = 'remarks';
    else if (stage.doneWhenComplete && ts.state !== 'problems' && started.length && !missing.length && !incomplete.length) state = 'done';
    else if (ts.state === 'empty') state = 'not-started';
    else if (ts.state === 'problems' || ts.state === 'progress' || parts.length > ts.components.length) state = 'progress';   // stale parts, or some parts still empty
    else if (missing.length || incomplete.length) state = 'progress';   // a required part is missing or not complete (no roof, no sheet)
    else state = 'done';
    return { stage, index, state, parts, remarks, missing, incomplete };
  });
}

/** The current stage: the first one that is not Done (the last stage when everything is done). */
export const currentStage = (st: StageStatus[]): StageStatus | undefined => st.find(s => s.state !== 'done') ?? st[st.length - 1];

/** Every part opens and edits at any stage: stages never lock anything (spec principle 9). Kept as an explicit API so
 *  the rule is tested and callers never invent a gate. */
export const stageLocks = (_stages: StageStatus[], _part: ComponentId): boolean => false;

// ---------- next step ----------
export type NextStep =
  /** Fix the top "To fix" remark (error before warning, in stage order). */
  | { kind: 'fix'; stage: StageStatus; component: ComponentId; problem: Problem; remarks: number }
  /** A part of the stage exists but is still empty: start working in it. */
  | { kind: 'open'; stage: StageStatus; component: ComponentId }
  /** No part of the stage exists yet: add one of `type`. */
  | { kind: 'create'; stage: StageStatus; type?: string }
  /** A part is waiting for a change elsewhere (to review / not up to date). */
  | { kind: 'review'; stage: StageStatus; component: ComponentId }
  | { kind: 'complete' };

/**
 * Exactly one suggestion, by a documented rule order (E08-F03-S02):
 *   1. the top "To fix" remark of the earliest stage that has one (errors before warnings);
 *   2. otherwise the workflow engine's next step over the synthetic stage instance (flows/status.ts nextStep):
 *      an empty stage with an existing empty part → open it; an empty stage → create its first non-planned type;
 *      a stage in progress → review the part that is not up to date;
 *   3. everything done → complete.
 */
export function nextStep(input: StageInput, set: StageSet = STAGE_SETS[startingPointOf(input.state)]): NextStep {
  const st = stageStatus(input, set);
  const fix = toFixByPart(input.problems);
  const withRemarks = st.find(s => s.remarks > 0);
  if (withRemarks) {
    const component = withRemarks.parts.find(id => fix.get(id)?.some(p => p.severity === 'error')) ?? withRemarks.parts.find(id => fix.has(id))!;
    return { kind: 'fix', stage: withRemarks, component, problem: fix.get(component)![0], remarks: [...fix.values()].reduce((n, l) => n + l.length, 0) };
  }
  const inst = stageInstance(set, input);
  const statuses = stageStatuses(input);
  const tasks = computeTaskStatuses(inst, input.state, statuses, input.isPlanned);
  const n = flowNextStep(inst, tasks, statuses, input.state);
  const stageOf = (task: string) => st.find(s => s.stage.id === task)!;
  switch (n.kind) {
    case 'assign': return { kind: 'open', stage: stageOf(n.task), component: n.component };
    case 'create': return { kind: 'create', stage: stageOf(n.task), type: n.type };
    case 'fix': case 'update': return { kind: 'review', stage: stageOf(n.task), component: n.component };
    case 'finish': {
      // fresh but some parts of the stage are still empty → open the first empty one
      const s = st.find(x => x.state === 'progress');
      const empty = s?.parts.find(id => !inst.assignments[id]);
      if (s && empty) return { kind: 'open', stage: s, component: empty };
      // a required part is not complete → open it; a required type is missing → add it
      if (s?.incomplete.length) return { kind: 'open', stage: s, component: s.incomplete[0] };
      if (s?.missing.length) return { kind: 'create', stage: s, type: s.missing.find(x => !input.isPlanned?.(x)) ?? s.missing[0] };
      return { kind: 'complete' };
    }
    default: return { kind: 'complete' };
  }
}
