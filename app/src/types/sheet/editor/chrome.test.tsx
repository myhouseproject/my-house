// Sheets for print on the editor contract (ux-v2 S4c): the real editor's declaration (limits, Basic ≤ 6 main fields,
// Basic/Pro parity, tabs Sheet / Check, Export ▾), the project's drawings ready to place without Dependencies (N2),
// "Place all drawings" = connect + arrange in ONE changeset at standard scales, readable names (m4), the print checks
// and the "To review" baseline. Node only (react-dom/server + conformance's effect-running renderer).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { EditorProps, Json, LoadedComponent } from '../../../sdk';
import { applyCommand, computeOutput } from '../../../sdk';
import { basicMainFields, captureChrome } from '../../../sdk/conformance';
import { chromeCommandIds, chromeCommands, chromeProblems, type ChromeCommand, type EditorChrome } from '../../../sdk/chrome';
import { DrawingBuilder, digestOf, type Drawing } from '../../../sdk/drawing';
import sheet from '../index';
import { SHEETS, SheetSetSchema, type SheetOutput, type SheetSetPart } from '../model';
import { sheetProblems } from '../compute';
import Editor from './SheetEditor';
import { buildSheetChrome, viewActions } from './chrome';
import { connectAll, englishTitle, placedMap, projectDrawings } from './drawings';

/** Synthetic drawings: a 12 × 9 m plan, a section with its own title, the four elevations side by side. */
function plan(): Drawing {
  const b = new DrawingBuilder('fp');
  b.rect('walls', 0, 0, 12000, 9000, { pen: 'cut' });
  b.text('rooms', [6000, 4500], 'Living room', { size: 3 });
  return b.drawing({ title: 'Rzut – Parter' });
}
function section(): Drawing {
  const b = new DrawingBuilder('sx');
  b.rect('cut', 0, 0, 9000, 6000, { pen: 'cut' });
  b.text('title', [4500, 7000], 'PRZEKRÓJ A-A', { size: 5, bold: true });
  b.text('scale', [4500, 6900], 'skala 1:100', { size: 2.5 });
  return b.drawing({ title: 'Przekrój A-A', yUp: true, scale: 100 });
}
function elevations(): Drawing {
  const b = new DrawingBuilder('el');
  b.rect('walls', 0, 0, 46000, 16000, { pen: 'cut' });
  b.text('title', [6000, 17000], 'ELEWACJA PÓŁNOCNA', { size: 5, bold: true });
  b.text('openings', [3000, 1500], 'Okno 90 × 150', { size: 2 });
  b.text('openings', [3400, 1500], 'Okno 150 × 150', { size: 2 });
  return b.drawing({ title: 'Elewacje', yUp: true, scale: 100 });
}
const lc = (id: string, type: string, name: string, parts: Record<string, Json> = {}, connectors: LoadedComponent['component']['connectors'] = []): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1.0.0' }, name, parts: [], settings: {}, connectors, lifecycle: { created: { at: '2026-12-01T10:00:00Z', by: 'owner' }, modified: { at: '2026-12-01T10:00:00Z', by: 'owner' } } },
  parts,
});
const OUT: Record<string, Record<string, unknown>> = { 'plan-l0': { drawing: plan() }, 'sec-aa': { view: section(), elevations: elevations(), plan: plan() }, sched: { table: { title: 'Rooms', columns: [{ id: 'n', label: 'Room', type: 'string' }], rows: [{ id: 'R1', cells: { n: 'Living' } }] } } };
const project = (self: LoadedComponent) => ({
  workspace: { id: 'demo', name: 'Demo house', stage: 'permit' } as never,
  components: { 'plan-l0': lc('plan-l0', 'myhouse.floorplan', 'Ground floor plan'), 'sec-aa': lc('sec-aa', 'myhouse.section', 'Section / elevation'), sched: lc('sched', 'myhouse.schedule', 'Room schedule'), [self.component.id]: self },
});
const emptySet = () => lc('sheets', 'myhouse.sheet', 'Sheets for print', { [SHEETS]: SheetSetSchema.parse({ title: 'Sheets', template: 'permit' }) as unknown as Json });
function props(self: LoadedComponent, extra: Partial<EditorProps> = {}, inputs: EditorProps['inputs'] = {}): EditorProps {
  const outputs: Record<string, unknown> = { pdf: computeOutput(sheet, self, 'pdf', inputs) };
  return {
    component: self, status: undefined, inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined,
    project: project(self), blobUrl: (p: string) => p, outputOf: (c: string, port: string) => OUT[c]?.[port], ...extra,
  } as unknown as EditorProps;
}
const capture = async (p: EditorProps, mode: 'basic' | 'pro' = 'basic') => (await captureChrome(Editor, p, mode)).chrome!;
const find = (c: EditorChrome, id: string) => chromeCommands(c).find(x => x.id === id);
const tx = (t: unknown) => (typeof t === 'string' ? t : (t as { en: string }).en);

describe('sheet set declaration (real editor)', () => {
  it('empty set: within the limits, Basic = Pro commands, tabs Sheet / Check, Export ▾ with PDF for print, no sh-bar', async () => {
    const p = props(emptySet(), { transact: () => 'cs' });
    const b = await capture(p), pro = await capture(p, 'pro');
    expect(chromeProblems(b)).toEqual([]);
    expect(chromeCommandIds(pro)).toEqual(chromeCommandIds(b));
    expect(await basicMainFields(b)).toBeLessThanOrEqual(6);
    expect(b.tabs.map(t => [t.id, tx(t.label)])).toEqual([['sheet', 'Sheet'], ['check', 'Check']]);
    expect(b.tabs[0].commands.map(c => c.id)).toEqual(['sheet.select', 'sheet.newSheet', 'sheet.addDrawing', 'sheet.schedule', 'sheet.titleBlock', 'sheet.moreTools']);
    expect(b.tabs[0].commands.at(-1)!.items!.map(c => c.id)).toEqual(['sheet.arrangePerSheet', 'sheet.arrangeGrid', 'sheet.issue']);
    expect(b.trailing).toHaveLength(1);
    expect(b.trailing![0].items!.map(c => tx(c.label))).toEqual(['PDF for print']);
    const html = renderToStaticMarkup(<Editor {...p} />);
    expect(html).not.toMatch(/sh-bar|sh-banner|sh-insp|sh-list/);
    expect(html).toMatch(/data-canvas-focus=""[^>]*role="application"/);
  });

  it('N2: every drawing of the project is ready to place – Add drawing lists them by name, no Dependencies needed', async () => {
    const b = await capture(props(emptySet(), { transact: () => 'cs' }));
    const add = find(b, 'sheet.addDrawing')!;
    expect(add.kind).toBe('menu');
    expect(add.items!.map(c => tx(c.label))).toEqual(['Ground floor plan', 'Section A-A', 'Elevations', 'Section / elevation – plan with the section line']);
    expect(find(b, 'sheet.schedule')!.items!.map(c => tx(c.label))).toEqual(['Room schedule']);
    // the empty state offers "Place all drawings" and names them
    const html = renderToStaticMarkup(<Editor {...props(emptySet(), { transact: () => 'cs' })} />);
    expect(html).toContain('data-testid="sh-place-all"');
    expect(html).toContain('3 drawings ready to place: Ground floor plan, Section A-A, Elevations');
    // no raw ids in names (m4)
    for (const c of add.items!) expect(tx(c.label)).not.toMatch(/plan-l0|sec-aa|::/);
  });

  it('"Place all drawings" connects and arranges in ONE changeset at standard scales (1:100, a larger sheet first)', async () => {
    const calls: { label: string; cmds: { type: string; payload: Json }[] }[] = [];
    const self = emptySet();
    const b = await capture(props(self, { transact: (label, cmds) => { calls.push({ label, cmds: cmds as never }); return 'cs'; } }));
    find(b, 'sheet.arrangePerSheet')!.run!();
    expect(calls).toHaveLength(1);
    const types = calls[0].cmds.map(c => c.type);
    expect(types).toEqual(['core.connect', 'core.connect', 'core.connect', 'sheet.arrange']);
    const arr = calls[0].cmds[3].payload as { sheets: { id: string; size?: string; title?: string; viewports: { scale: number; connector: string }[] }[]; seen: Record<string, string> };
    expect(arr.sheets.map(s => s.viewports[0].scale)).toEqual([100, 100, 100]);
    expect(arr.sheets.map(s => s.title)).toEqual(['Ground floor plan', 'Section A-A', 'Elevations']);
    expect(arr.sheets[2].size).toBe('A2');                       // 46 m of elevations: A2 at 1:100, not A3 at 1:150
    expect(Object.keys(arr.seen).sort()).toEqual(['c-view', 'c-view-2', 'c-view-3']);   // the "To review" baseline
    // the commands apply: the new set has three sheets at 1:100
    let parts = self.parts;
    const comp = { ...self, component: { ...self.component, connectors: calls[0].cmds.filter(c => c.type === 'core.connect').map(c => (c.payload as { connector: never }).connector) } };
    parts = applyCommand(sheet, { ...comp, parts }, 'sheet.arrange', arr as never, { at: '2026-12-01T10:00:00Z', author: 'owner' });
    const part = SheetSetSchema.parse(parts[SHEETS]);
    expect(part.sheets.map(s => [s.id, s.size ?? part.size, s.viewports[0].scale])).toEqual([['A01', 'A3', 100], ['A02', 'A3', 100], ['A03', 'A2', 100]]);
  });

  it('Add drawing places one drawing (connect + place, one changeset) on the sheet on screen', async () => {
    const calls: { label: string; cmds: { type: string; payload: Json }[] }[] = [];
    const b = await capture(props(emptySet(), { transact: (label, cmds) => { calls.push({ label, cmds: cmds as never }); return 'cs'; } }));
    find(b, 'sheet.draw-sec-aa-view')!.run!();
    expect(calls[0].label).toBe('Add Section A-A');
    expect(calls[0].cmds.map(c => c.type)).toEqual(['core.connect', 'sheet.placeView']);
    expect(calls[0].cmds[0].payload).toMatchObject({ connector: { id: 'c-view', target: { port: 'view' }, source: { component: 'sec-aa', port: 'view' }, policy: 'review' } });
    expect(calls[0].cmds[1].payload).toMatchObject({ newSheet: true, connector: 'c-view', scale: 100, title: 'Section A-A' });
  });

  it('review #2: placing a drawing that is already on another sheet keeps that sheet\'s "To review" baseline', async () => {
    const part = SheetSetSchema.parse({ title: 'Sheets', template: 'permit', seen: { 'c-view': 'old-digest' }, sheets: [{ id: 'A01', title: 'Section A-A', viewports: [{ id: 'V01', connector: 'c-view', x: 200, y: 130, w: 120, h: 90, scale: 100 }] }, { id: 'A02', title: 'Other', viewports: [] }] });
    const self = lc('sheets', 'myhouse.sheet', 'Sheets for print', { [SHEETS]: part as unknown as Json }, [{ id: 'c-view', target: { port: 'view' }, source: { component: 'sec-aa', port: 'view' }, policy: 'review' }]);
    const calls: { type: string; payload: Record<string, unknown> }[] = [];
    const dispatch = (type: string, payload: Json) => { calls.push({ type, payload: payload as Record<string, unknown> }); };
    const b = await capture(props(self, { selection: ['demo/sheets#A02'], dispatch, transact: (_l, cmds) => { calls.push(...(cmds as never[])); return 'cs'; } }, { view: [{ connectorId: 'c-view', payload: section() }] }));
    find(b, 'sheet.draw-sec-aa-view')!.run!();
    const place = calls.find(c => c.type === 'sheet.placeView')!;
    expect(place.payload.connector).toBe('c-view');
    expect(place.payload.seen).toBeUndefined();
    expect(calls.some(c => c.type === 'sheet.markReviewed')).toBe(false);
    // a NEW source does get its baseline
    calls.length = 0;
    find(b, 'sheet.draw-plan-l0-drawing')!.run!();
    expect(calls.find(c => c.type === 'sheet.placeView')!.payload.seen).toEqual({ 'c-view-2': digestOf(plan()) });
  });

  it('Arrange fills in the baseline of drawings placed before it existed (never overwrites one)', async () => {
    const part = SheetSetSchema.parse({ title: 'Sheets', template: 'permit', seen: { 'c-old2': 'kept' }, sheets: [{ id: 'A01', title: 'Old', viewports: [{ id: 'V01', connector: 'c-old', x: 200, y: 130, w: 120, h: 90, scale: 100 }, { id: 'V02', connector: 'c-old2', x: 300, y: 130, w: 120, h: 90, scale: 100 }] }] });
    const self = lc('sheets', 'myhouse.sheet', 'Sheets for print', { [SHEETS]: part as unknown as Json }, [
      { id: 'c-old', target: { port: 'view' }, source: { component: 'plan-l0', port: 'drawing' }, policy: 'review' },
      { id: 'c-old2', target: { port: 'view' }, source: { component: 'sec-aa', port: 'view' }, policy: 'review' }]);
    const calls: { type: string; payload: Record<string, unknown> }[] = [];
    const b = await capture(props(self, { transact: (_l, cmds) => { calls.push(...(cmds as never[])); return 'cs'; } }, { view: [{ connectorId: 'c-old', payload: plan() }, { connectorId: 'c-old2', payload: section() }] }));
    find(b, 'sheet.arrangeGrid')!.run!();
    const seen = calls.find(c => c.type === 'sheet.arrange')!.payload.seen as Record<string, string>;
    expect(seen['c-old']).toBe(digestOf(plan()));
    expect(seen['c-old2']).toBeUndefined();
  });

  it('a placed view: on-object Scale · Rename · Show all + Remove; Properties ≤ 6 main fields; scale field in the pane', async () => {
    const part = SheetSetSchema.parse({ title: 'Sheets', template: 'permit', sheets: [{ id: 'A01', title: 'Section A-A', viewports: [{ id: 'V01', connector: 'c-view', x: 200, y: 130, w: 120, h: 90, scale: 100, title: 'Section A-A' }] }] });
    const self = lc('sheets', 'myhouse.sheet', 'Sheets for print', { [SHEETS]: part as unknown as Json }, [{ id: 'c-view', target: { port: 'view' }, source: { component: 'sec-aa', port: 'view' }, policy: 'review' }]);
    const inputs = { view: [{ connectorId: 'c-view', payload: section() }] };
    const b = await capture(props(self, { selection: ['demo/sheets#A01.V01'], transact: () => 'cs' }, inputs));
    expect(chromeProblems(b)).toEqual([]);
    expect(tx(b.objectToolbar!.label)).toBe('Actions for: Section A-A');
    expect(b.objectToolbar!.actions.map(a => tx(a.label))).toEqual(['Scale 1:100', 'Rename', 'Show all']);
    expect(b.objectToolbar!.more!.map(a => tx(a.label))).toEqual(['Remove from sheet']);
    expect(await basicMainFields(b)).toBeLessThanOrEqual(6);
    const html = renderToStaticMarkup(b.panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' }) as ReactElement);
    expect(html).toContain('data-sh-focus="scale"');
    expect(html).toContain('>Scale<');
    expect(tx(b.status.hint)).toMatch(/^Selected: Section A-A at 1:100/);
    expect(b.elementLabel?.('demo/sheets#A01.V01')).toBe('Section A-A on A-01');
    // the sheet itself (nothing selected): Drawings on this sheet + Add drawing list (the others of the project)
    const s = await capture(props(self, { selection: ['demo/sheets#A01'], transact: () => 'cs' }, inputs));
    const sh = renderToStaticMarkup(s.panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' }) as ReactElement);
    expect(sh).toContain('Drawings on this sheet'); expect(sh).toContain('data-testid="sh-add-draw-plan-l0-drawing"');
    expect(await basicMainFields(s)).toBeLessThanOrEqual(6);
    expect(s.objectToolbar).toBeNull();
  });

  it('read-only (past version): writing commands are disabled with a reason, Export stays', async () => {
    const p = props(emptySet(), { transact: () => 'cs' });
    const ro = (await captureChrome(Editor, { ...p, frame: undefined } as never, 'basic')).chrome;
    expect(ro).toBeTruthy();
    const c = buildSheetChrome({ readOnly: true, canWire: false, drawings: [{ cmd: 'draw-a', name: 'A', placed: false }], tables: [], arrangeable: 1, sheet: null, hasPages: true, nextRev: 'A', busy: false, toReview: 0, zoomPercent: 50, objectToolbar: null, status: { hint: 'x' }, summary: 'x', panes: { props: { render: () => null } }, elementLabel: () => undefined },
      { deselect() {}, newSheet() {}, addDrawing() {}, titleBlock() {}, arrange() {}, issue() {}, exportPdf() {}, check() {}, reviewed() {}, moveSheet() {}, deleteSheet() {}, zoomIn() {}, zoomOut() {}, fit() {} });
    const by = (id: string) => chromeCommands(c).find(x => x.id === id) as ChromeCommand;
    expect(by('sheet.newSheet').disabled).toBeTruthy();
    expect(by('sheet.addDrawing').disabled).toBeTruthy();
    expect(by('sheet.exportPdf').disabled).toBeFalsy();
    expect(chromeProblems(c)).toEqual([]);
    expect(viewActions({ title: 'X', scale: 100, readOnly: true, canReset: false, focusField() {}, reset() {}, remove() {} }).actions.every(a => a.disabled)).toBe(true);
  });
});

/** Server render that runs the collected effects and returns their cleanups (= unmount). */
async function mountEffects(el: ReactElement): Promise<() => void> {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');
  const holder = (React as unknown as { __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: Record<string, unknown> | null } } }).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
  const pending: (() => unknown)[] = [];
  let raw = holder.current;
  const collect = (fn: () => unknown) => { pending.push(fn); };
  Object.defineProperty(holder, 'current', { configurable: true, enumerable: true, get: () => (raw ? { ...raw, useEffect: collect, useLayoutEffect: collect, useInsertionEffect: collect } : raw), set: v => { raw = v; } });
  try { renderToString(el); } finally { Object.defineProperty(holder, 'current', { configurable: true, enumerable: true, writable: true, value: raw }); }
  const cleanups: (() => void)[] = [];
  for (const fn of pending) { try { const c = fn(); if (typeof c === 'function') cleanups.push(c as () => void); } catch { /* DOM-only */ } }
  return () => cleanups.forEach(c => { try { c(); } catch { /* DOM-only */ } });
}

describe('project drawings, print checks and the "To review" baseline', () => {
  it('the "To review" decision is raised through hostExtras.decide and dismissed when the editor closes', async () => {
    const d0 = section(), d1 = { ...section(), items: [...section().items, { id: 'x', layer: 'cut', kind: 'line', points: [[0, 0], [100, 0]] } as never] };
    const part = SheetSetSchema.parse({ title: 'S', sheets: [{ id: 'A01', title: 'Section', viewports: [{ id: 'V01', connector: 'c-view', x: 200, y: 130, w: 120, h: 90, scale: 100 }] }], seen: { 'c-view': digestOf(d0) } });
    const self = lc('sheets', 'myhouse.sheet', 'S', { [SHEETS]: part as unknown as Json }, [{ id: 'c-view', target: { port: 'view' }, source: { component: 'sec-aa', port: 'view' }, policy: 'review' }]);
    const got: Record<string, unknown>[] = [];
    const p = { ...props(self, {}, { view: [{ connectorId: 'c-view', payload: d1 }] }), decide: (d: Record<string, unknown>) => got.push(d) };
    const unmount = await mountEffects(<Editor {...(p as unknown as EditorProps)} />);
    expect(got[0]).toMatchObject({ id: 'review', title: 'This sheet changed together with Section A-A.' });
    unmount();
    expect(got.at(-1)).toEqual({ id: 'review', dismiss: true });
  });

  it('names are readable and unique; connected drawings keep their connector; new connector ids do not clash', () => {
    const self = lc('sheets', 'myhouse.sheet', 'S', {}, [{ id: 'c-view', target: { port: 'view' }, source: { component: 'demo/plan-l0', port: 'drawing' }, policy: 'review' }]);
    const ds = projectDrawings(project(self), self, { view: [{ connectorId: 'c-view', payload: plan() }] }, placedMap([{ id: 'A01', viewports: [{ connector: 'c-view' }], tables: [] }]), (c, p) => OUT[c]?.[p]);
    expect(ds.map(d => [d.name, d.connector ?? '', d.placedOn.join()])).toEqual([
      ['Ground floor plan', 'c-view', 'A01'], ['Section A-A', '', ''], ['Elevations', '', ''], ['Section / elevation – plan with the section line', '', ''], ['Room schedule', '', ''],
    ]);
    const { commands, ids } = connectAll(ds.filter(d => d.kind === 'view'), self);
    expect([...ids.values()]).toEqual(['c-view', 'c-view-2', 'c-view-3', 'c-view-4']);
    expect(commands).toHaveLength(3);
    expect(englishTitle('Elewacje')).toBe('Elevations');
    expect(englishTitle('Przekrój B-B')).toBe('Section B-B');
    expect(englishTitle('Ground floor')).toBe('Ground floor');
  });

  it('acceptance-5 B / m4: a section part with an added elevation gives "Section A-A" and "South elevation" as two drawings to place', () => {
    const self = emptySet();
    const south = { ...elevations(), title: 'South elevation' };
    const out: Record<string, Record<string, unknown>> = { ...OUT, 'sec-aa': { ...OUT['sec-aa'], view: { ...section(), title: 'Section A-A' }, elevationS: south } };
    const ds = projectDrawings(project(self), self, {}, placedMap([]), (c, p) => out[c]?.[p]);
    const prim = ds.filter(d => d.primary && d.kind === 'view').map(d => d.name);
    expect(prim).toEqual(['Ground floor plan', 'Section A-A', 'South elevation']);
    expect(ds.find(d => d.port === 'elevations')?.primary).toBe(false);
  });

  it('single elevations a section part does not draw yet are offered from its four-in-one sheet (rebuild bug 14)', () => {
    const self = emptySet();
    const four = (() => { const e = elevations(); return { ...e, items: [...e.items.map(i => ({ ...i, id: `N/${i.id}` })), ...e.items.map(i => ({ ...i, id: `E/${i.id}` }))] }; })();
    const out: Record<string, Record<string, unknown>> = { ...OUT, 'sec-aa': { ...OUT['sec-aa'], elevations: four, elevationE: { ...elevations(), title: 'East elevation' } } };
    const ds = projectDrawings(project(self), self, {}, placedMap([]), (c, p) => out[c]?.[p]);
    const north = ds.find(d => d.port === 'elevationN')!;
    expect(north.name).toBe('North elevation');
    expect(north.primary).toBe(false);                                     // offered in Add drawing, not by Place all
    expect((north.payload as Drawing).items.every(i => i.id.startsWith('N/'))).toBe(true);
    expect(north.prepare).toEqual([{ type: 'section.setProps', target: 'demo/sec-aa', payload: { elevations: ['E', 'N'] }, label: 'Add the north elevation' }]);
    expect(ds.find(d => d.port === 'elevationS')).toBeUndefined();         // nothing of it in the four-in-one
    expect(ds.find(d => d.port === 'elevationE')!.prepare).toBeUndefined();
  });

  it('Check before print: a view that does not fit, a non-standard scale (1:150) – each with a one-click fix', () => {
    const part = SheetSetSchema.parse({ title: 'S', size: 'A3', sheets: [
      { id: 'A01', title: 'Elevations', viewports: [{ id: 'V01', connector: 'c-el', x: 210, y: 140, w: 330, h: 200, scale: 50 }] },
      { id: 'A02', title: 'Section', viewports: [{ id: 'V01', connector: 'c-sec', x: 200, y: 130, w: 80, h: 60, scale: 150 }] },
    ] });
    const self = lc('sheets', 'myhouse.sheet', 'S', { [SHEETS]: part as unknown as Json });
    const out = computeOutput(sheet, self, 'pdf', { view: [{ connectorId: 'c-el', payload: elevations() }, { connectorId: 'c-sec', payload: section() }] }) as SheetOutput;
    const ps = sheetProblems('demo', 'sheets', out);
    const fit = ps.find(x => x.id === 'fit-A01-V01')!;
    expect(fit.severity).toBe('warning'); expect(fit.basis).toEqual({ kind: 'print', label: 'Check before print' });
    expect(tx(fit.text)).toMatch(/^Does not fit on the sheet at 1:50\n/);
    expect(fit.message).toMatch(/^A-01: Elewacje – /);
    expect(fit.fix!.command.payload).toMatchObject({ sheet: 'A01', id: 'V01', patch: { scale: 200 } });
    expect(fit.urn).toBe('demo/sheets#A01.V01');
    const sc = ps.find(x => x.id === 'scale-A02-V01')!;
    expect(sc.basis!.kind).toBe('practice'); expect(sc.fix!.label).toBe('Change A-02 to 1:100');
    // the plugin registers the check
    expect(sheet.checks?.map(c => c.id)).toEqual(['sheet.print']);
  });

  it('a placed source that changes after placement puts its sheets in "To review"; Mark as reviewed ends it', () => {
    const d0 = section(), d1 = { ...section(), items: [...section().items, { id: 'x', layer: 'cut', kind: 'line', points: [[0, 0], [100, 0]] } as never] };
    const part = SheetSetSchema.parse({ title: 'S', sheets: [{ id: 'A01', title: 'Section', viewports: [{ id: 'V01', connector: 'c-sec', x: 200, y: 130, w: 120, h: 90, scale: 100 }] }], seen: { 'c-sec': digestOf(d0) } });
    const self = lc('sheets', 'myhouse.sheet', 'S', { [SHEETS]: part as unknown as Json });
    const same = computeOutput(sheet, self, 'pdf', { view: [{ connectorId: 'c-sec', payload: d0 }] }) as SheetOutput;
    expect(same.review).toEqual([]);
    const changed = computeOutput(sheet, self, 'pdf', { view: [{ connectorId: 'c-sec', payload: d1 }] }) as SheetOutput;
    expect(changed.review).toEqual([{ connector: 'c-sec', sheets: ['A01'], digest: digestOf(d1) }]);
    expect(sheetProblems('demo', 'sheets', changed).find(p => p.id === 'review-c-sec')).toBeTruthy();
    const after = applyCommand(sheet, self, 'sheet.markReviewed', { seen: { 'c-sec': digestOf(d1) } } as never, { at: '2026-12-01T10:00:00Z', author: 'owner' });
    const out2 = computeOutput(sheet, { ...self, parts: after }, 'pdf', { view: [{ connectorId: 'c-sec', payload: d1 }] }) as SheetOutput;
    expect(out2.review).toEqual([]);
    // old sets without a baseline are never flagged
    const old = lc('sheets', 'myhouse.sheet', 'S', { [SHEETS]: SheetSetSchema.parse({ ...part, seen: {} }) as unknown as Json });
    expect((computeOutput(sheet, old, 'pdf', { view: [{ connectorId: 'c-sec', payload: d1 }] }) as SheetOutput).review).toEqual([]);
  });

  it('the stamp under the title block uses the part name, never its id (m4); the set defaults are English', async () => {
    const part: SheetSetPart = SheetSetSchema.parse({ title: 'Sheets', template: 'permit', sheets: [{ id: 'A01', title: 'Plan', viewports: [] }] });
    const self = lc('drawing-sheet', 'myhouse.sheet', 'Sheets for print', { [SHEETS]: part as unknown as Json });
    const html = renderToStaticMarkup(<Editor {...props(self)} />);
    expect(html).toContain('Sheets for print · rev. draft');
    expect(html).not.toContain('drawing-sheet · rev.');
    expect(sheet.definition.create({ workspace: 'w', id: 'x', at: '', author: 'owner' }, {})[SHEETS]).toMatchObject({ title: 'Sheets' });
  });
});
