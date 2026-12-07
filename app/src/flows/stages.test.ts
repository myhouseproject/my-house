import { describe, expect, it } from 'vitest';
import type { ComponentStatus, LoadedComponent, Problem, ProjectState } from '../core/model';
import { STAGE_SETS, currentStage, nextStep, stageLocks, stageStatus, startingPointAmender, startingPointOf, startingPointOfTemplate, startingPointSettings } from './stages';

const comp = (id: string, type: string): LoadedComponent => ({
  component: { id, type: { id: `myhouse.${type}` }, name: id, connectors: [], lifecycle: {} },
} as unknown as LoadedComponent);
const state = (comps: [string, string][], settings: Record<string, unknown> = {}): ProjectState => ({
  workspace: { schema: 'myhouse.workspace/1', id: 'w', name: 'W', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings, roles: [] },
  components: Object.fromEntries(comps.map(([id, t]) => [id, comp(id, t)])),
} as unknown as ProjectState);
const fresh = (id: string): ComponentStatus => ({ component: id, freshness: 'fresh', ports: [], problems: 0 });
const prob = (component: string, severity: Problem['severity'] = 'warning', message = 'too little daylight'): Problem => ({ id: `${component}-${severity}`, component, severity, message });

describe('stages (ux-v2 §3.4)', () => {
  it('has six stages for a new house and three for a renovation', () => {
    expect(STAGE_SETS['new-house'].stages.map(s => s.label)).toEqual(['Plot', 'Floor plan', 'Massing and roof', 'Interiors', 'Services', 'Documentation']);
    expect(STAGE_SETS.renovation.stages.map(s => s.label)).toEqual(['Measurement', 'Finishes', 'Quantities and documents']);
  });
  it('reads the stored starting point, else infers it from the parts', () => {
    expect(startingPointOf(state([], { startingPoint: 'renovation' }))).toBe('renovation');
    expect(startingPointOf(state([['s', 'survey'], ['p', 'floorplan'], ['r', 'room']]))).toBe('renovation');
    expect(startingPointOf(state([['p', 'floorplan'], ['m', 'model']]))).toBe('new-house');
    expect(startingPointOf(state([]))).toBe('new-house');
    // sheets and sections do not make a renovation a house
    expect(startingPointOf(state([['s', 'survey'], ['r', 'room'], ['sh', 'sheet'], ['x', 'section']]))).toBe('renovation');
    expect(startingPointOfTemplate('one-room')).toBe('renovation');
    expect(startingPointOfTemplate('existing-pdf')).toBe('new-house');
    expect(startingPointSettings({ a: 1 }, 'renovation')).toEqual({ a: 1, startingPoint: 'renovation' });
  });
  it('derives Done / remarks / In progress / Not started from content, freshness and To fix remarks', () => {
    const st = state([['site', 'site'], ['plan', 'floorplan'], ['model', 'model'], ['sheet', 'sheet']]);
    const statuses = { site: fresh('site'), plan: fresh('plan'), model: { ...fresh('model'), freshness: 'stale' as const }, sheet: fresh('sheet') };
    const out = stageStatus({ state: st, statuses, problems: [prob('plan'), prob('plan', 'info')], isEmpty: id => id === 'sheet' });
    expect(out.map(s => s.state)).toEqual(['done', 'remarks', 'progress', 'not-started', 'not-started', 'not-started']);
    expect(out[1].remarks).toBe(1);            // the info remark is "To consider", never counted
    expect(currentStage(out)?.stage.id).toBe('plan');
  });
  it('N5: a stage is not Done while a required part is missing or incomplete (no roof, no sheet)', () => {
    // right after "New house": plan, building model (no roof yet) and the room schedule – no plot, no sheet
    const st = state([['plan', 'floorplan'], ['model', 'model'], ['schedule', 'schedule']], { startingPoint: 'new-house' });
    const statuses = { plan: fresh('plan'), model: fresh('model'), schedule: fresh('schedule') };
    const noRoof = stageStatus({ state: st, statuses, problems: [], isComplete: id => id !== 'model' });
    expect(noRoof.map(s => s.state)).toEqual(['not-started', 'done', 'progress', 'not-started', 'not-started', 'progress']);
    expect(noRoof[2].incomplete).toEqual(['model']);
    expect(noRoof[5].missing).toEqual(['myhouse.sheet']);
    // with a roof and a sheet both stages are Done
    const st2 = state([['plan', 'floorplan'], ['model', 'model'], ['schedule', 'schedule'], ['sheet', 'sheet']], { startingPoint: 'new-house' });
    const done = stageStatus({ state: st2, statuses: { ...statuses, sheet: fresh('sheet') }, problems: [], isComplete: () => true });
    expect(done[2].state).toBe('done');
    expect(done[5].state).toBe('done');
    // a stage with no parts at all is never Done
    expect(stageStatus({ state: state([], { startingPoint: 'new-house' }), statuses: {}, problems: [] }).every(s => s.state === 'not-started')).toBe(true);
  });
  it('acceptance-5 N5: plan Done needs walls and rooms; Interiors needs every interior part finished; a placed plot is Done while it waits for a review', () => {
    const st = state([['site', 'site'], ['plan', 'floorplan'], ['room', 'room'], ['fin', 'cladding']], { startingPoint: 'new-house' });
    const statuses = { site: { ...fresh('site'), freshness: 'stale' as const }, plan: fresh('plan'), room: fresh('room'), fin: fresh('fin') };
    const out = stageStatus({ state: st, statuses, problems: [], isComplete: id => id !== 'plan' && id !== 'fin' });
    expect(out[0].state).toBe('done');          // plot: placed, only "to review"
    expect(out[1].state).toBe('progress');      // floor plan without walls / rooms
    expect(out[3].state).toBe('progress');      // one tiled floor is not a finished interior
    expect(out[3].incomplete).toEqual(['fin']);
    expect(stageStatus({ state: st, statuses: { ...statuses, site: fresh('site') }, problems: [], isComplete: () => true })[3].state).toBe('done');
  });
  it('acceptance-5 review: a placed plot whose part cannot update (blocked / error) is not Done', () => {
    const st = state([['site', 'site']], { startingPoint: 'new-house' });
    const out = stageStatus({ state: st, statuses: { site: { ...fresh('site'), freshness: 'blocked' as never } }, problems: [], isComplete: () => true });
    expect(out[0].state).toBe('progress');
  });
  it('N5: the next step opens the incomplete required part, then adds a missing required type', () => {
    const st = state([['site', 'site'], ['plan', 'floorplan'], ['model', 'model'], ['room', 'room'], ['light', 'lighting'], ['schedule', 'schedule']], { startingPoint: 'new-house' });
    const statuses = Object.fromEntries(Object.keys(st.components).map(id => [id, fresh(id)]));
    expect(nextStep({ state: st, statuses, problems: [], isComplete: id => id !== 'model' })).toMatchObject({ kind: 'open', component: 'model' });
    expect(nextStep({ state: st, statuses, problems: [], isComplete: () => true })).toMatchObject({ kind: 'create', type: 'myhouse.sheet' });
  });
  it('never locks a part, whatever the stage', () => {
    const st = state([['plan', 'floorplan'], ['sheet', 'sheet'], ['room', 'room']]);
    const out = stageStatus({ state: st, statuses: {}, problems: [prob('plan', 'error')] });
    for (const id of Object.keys(st.components)) expect(stageLocks(out, id)).toBe(false);
  });
  describe('next step (rule order)', () => {
    it('1. the top To fix remark, errors first', () => {
      const st = state([['plan', 'floorplan'], ['model', 'model']]);
      const n = nextStep({ state: st, statuses: { plan: fresh('plan'), model: fresh('model') }, problems: [prob('model'), prob('plan', 'warning', 'w'), prob('plan', 'error', 'e')] });
      expect(n.kind).toBe('fix');
      if (n.kind === 'fix') { expect(n.component).toBe('plan'); expect(n.problem.message).toBe('e'); expect(n.remarks).toBe(3); }
    });
    it('2a. an empty part of the first unfinished stage opens', () => {
      const st = state([['plan', 'floorplan'], ['model', 'model']], { startingPoint: 'new-house' });
      const n = nextStep({ state: st, statuses: {}, problems: [], isEmpty: () => true });
      // an existing empty part is the cheapest step (the engine's "assign" rule) – before creating the missing plot
      expect(n).toMatchObject({ kind: 'open', component: 'plan' });
      const n3 = nextStep({ state: state([], { startingPoint: 'new-house' }), statuses: {}, problems: [] });
      expect(n3).toMatchObject({ kind: 'create', type: 'myhouse.site' });
      const n2 = nextStep({ state: state([['plan', 'floorplan']], { startingPoint: 'renovation' }), statuses: {}, problems: [], isEmpty: () => true });
      expect(n2).toMatchObject({ kind: 'open', component: 'plan' });
    });
    it('2b. a part that is not up to date is reviewed', () => {
      const st = state([['s', 'survey'], ['r', 'room'], ['q', 'schedule']], { startingPoint: 'renovation' });
      const n = nextStep({ state: st, statuses: { s: fresh('s'), r: { ...fresh('r'), freshness: 'stale' }, q: fresh('q') }, problems: [] });
      expect(n).toMatchObject({ kind: 'review', component: 'r' });
    });
    it('3. everything done → complete', () => {
      const st = state([['s', 'survey'], ['r', 'room'], ['q', 'schedule']], { startingPoint: 'renovation' });
      expect(nextStep({ state: st, statuses: {}, problems: [] }).kind).toBe('complete');
    });
  });
  it('a "To consider" remark (engine problem count) never holds a stage or the next step back', () => {
    const st = state([['s', 'survey'], ['r', 'room'], ['q', 'schedule']], { startingPoint: 'renovation' });
    const statuses = { s: fresh('s'), r: { ...fresh('r'), problems: 1 }, q: fresh('q') };   // the engine counts the info remark
    const input = { state: st, statuses, problems: [prob('r', 'info')] };
    expect(stageStatus(input).map(x => x.state)).toEqual(['done', 'done', 'done']);
    expect(nextStep(input).kind).toBe('complete');
  });
  it('never reports "0 remarks": a blocked part keeps its stage in progress', () => {
    const st = state([['s', 'survey'], ['r', 'room']], { startingPoint: 'renovation' });
    const out = stageStatus({ state: st, statuses: { s: fresh('s'), r: { ...fresh('r'), freshness: 'blocked' } }, problems: [] });
    expect(out[1]).toMatchObject({ state: 'progress', remarks: 0 });
    expect(out.every(x => x.state !== 'remarks' || x.remarks > 0)).toBe(true);
  });
  it('records the inferred starting point with the first edit, once', () => {
    const st = state([['s', 'survey'], ['r', 'room']]);
    const extra = startingPointAmender(st, [{ type: 'core.renameComponent', target: 'w/r', payload: {} }]);
    expect(extra).toEqual([{ type: 'core.updateWorkspace', target: 'w/', payload: { patch: { settings: { startingPoint: 'renovation' } } } }]);
    expect(startingPointAmender(state([], { startingPoint: 'new-house' }), [])).toBeUndefined();
    // a changeset that already replaces the settings is left alone (its patch would be overwritten)
    expect(startingPointAmender(st, [{ type: 'core.updateWorkspace', target: 'w/', payload: { patch: { settings: { a: 1 } } } }])).toBeUndefined();
  });
});
