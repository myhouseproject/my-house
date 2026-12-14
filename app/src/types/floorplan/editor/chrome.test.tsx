// Floor plan on the editor contract (ux-v2 S3): the real editor's declaration for each kind of selection (limits,
// Basic ≤ 6 main fields, Basic/Pro parity), tool ↔ aria-pressed, the on-object actions per element kind, the List and
// Catalog panes, the display-list label collisions (M3) and the "chrome updates never reach the canvas" contract
// (stable signature + memoised canvas). Node only (react-dom/server + conformance's effect-running renderer).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { EditorProps } from '../../../sdk';
import { basicMainFields, captureChrome } from '../../../sdk/conformance';
import { chromeCommandIds, chromeCommands, chromeProblems, chromeSignature, type EditorChrome } from '../../../sdk/chrome';
import { LabelSet } from '../../../sdk/ui';
import floorplan from '../index';
import { demoComponent } from '../fixtures';
import { computeContext } from '../../../sdk/compute';
import { buildPlanChrome, type PlanChromeActions, type PlanChromeState } from './chrome';
import { objectActions, type ObjectDeps } from './objectActions';
import { listGroups } from './ListPane';
import { catalogItems } from './CatalogPane';
import { buildPlanDisplay, swingBoxes } from './display';
import { heightItems } from './heights';
import { solvePlanView } from './fromLegacy';
import { demoParts } from '../fixtures';
import { WALL_TYPES } from './presets';
import Editor, { PlanCanvas } from './Editor';

const c = demoComponent(floorplan);
const outputs: Record<string, unknown> = {};
for (const [port, def] of Object.entries(floorplan.outputs)) outputs[port] = def.compute(computeContext(floorplan, c), c.parts, {});
const urn = (id: string) => `demo/plan-l0#${id}`;
const props = (selection: string[] = []): EditorProps => ({
  component: c, status: undefined, inputs: {}, outputs, locale: 'en', dispatch: () => undefined, selection: selection.map(urn), select: () => undefined,
  project: { workspace: { id: 'demo' } as never, components: { 'plan-l0': c } }, blobUrl: (p: string) => p,
} as unknown as EditorProps);
const capture = async (sel: string[] = [], mode: 'basic' | 'pro' = 'basic') => (await captureChrome(Editor, props(sel), mode)).chrome!;
const ids = (x: EditorChrome) => chromeCommandIds(x);
const sol = () => solvePlanView(demoParts(), { level: 'L0' });

describe('floor plan declaration (real editor, each kind of selection)', () => {
  const cases: [string, string[]][] = [['nothing', []], ['room', ['R01']], ['wall', ['N']], ['door', ['D1']], ['window', ['O1']], ['several', ['N', 'S', 'D1']]];
  for (const [name, sel] of cases) it(`${name}: within the limits, ≤ 6 Basic main fields, Basic and Pro expose the same commands`, async () => {
    const basic = await capture(sel), pro = await capture(sel, 'pro');
    expect(basic, 'declared').toBeTruthy();
    expect(chromeProblems(basic)).toEqual([]);
    expect(await basicMainFields(basic)).toBeLessThanOrEqual(6);
    expect(ids(pro)).toEqual(ids(basic));
    expect(basic.tabs.map(t => t.id)).toEqual(['draw', 'insert', 'check']);
    if (sel.length) {
      expect(basic.objectToolbar?.actions.length).toBeGreaterThan(0);
      expect(basic.objectToolbar!.actions.length).toBeLessThanOrEqual(4);
      expect(String(basic.objectToolbar!.label)).toMatch(/^Actions for: /);
      expect(String(basic.canvasSummary)).toMatch(/selected/i);
    } else expect(basic.objectToolbar).toBeNull();
  });

  it('Properties: room main tier = Name, Room use, Area, Height; the why line keeps its test id; Pro adds Technical data', async () => {
    const b = await capture(['R01']), html = renderToStaticMarkup(b.panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' }) as ReactElement);
    for (const l of ['Name', 'Room use', 'Area', 'Height', 'More settings']) expect(html).toContain(`>${l}<`);
    expect(html).toContain('data-testid="fp-height-why"');
    expect(html).not.toContain('Technical data');
    const p = await capture(['R01'], 'pro'), proHtml = renderToStaticMarkup(p.panes.props.render({ mode: 'pro', readOnly: false, locale: 'en' }) as ReactElement);
    expect(proHtml).toContain('Technical data'); expect(proHtml).toContain('Perimeter');
    expect(String(b.panes.props.subtitle)).toBe('Room selected on the plan');
  });
  it('Properties with nothing selected: the level, the facts and a hint (part properties)', async () => {
    const html = renderToStaticMarkup((await capture()).panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' }) as ReactElement);
    expect(html).toContain('Clear height (default)'); expect(html).toContain('Plan north'); expect(html).toContain('Room area');
  });
  it('labels for Check / Comments name elements in words', async () => {
    const b = await capture();
    expect(b.elementLabel?.(urn('O2'))).toBe('Window O2');
    expect(b.elementLabel?.(urn('D1'))).toBe('Door D1');
    expect(b.elementLabel?.(urn('N'))).toBe('Wall N');
    expect(b.elementLabel?.('demo/other#N')).toBeUndefined();
  });
  it('the canvas is marked for F6 / Esc and is one tab stop with a name', () => {
    const html = renderToStaticMarkup(<Editor {...props()} />);
    expect(html).toMatch(/data-canvas-focus=""[^>]*role="application"[^>]*aria-roledescription="drawing"[^>]*aria-label="Floor plan drawing"/);
    expect(html).toContain('data-testid="fp-count-walls"');
    expect(html).not.toMatch(/fp-inspector|fp-status|fp-toast|fp-ribbon/);
  });
});

// ---------- pure builder ----------
const noop = () => undefined;
const A: PlanChromeActions = { tool: noop, openPane: noop, toggle: noop, filter: noop, snapKind: noop, openLevel: noop, zoomIn: noop, zoomOut: noop, fit: noop, fitSelection: noop, selectAll: noop, help: noop, exportSvg: noop };
const S = (o: Partial<PlanChromeState> = {}): PlanChromeState => ({
  tool: 'select', openingKind: 'door', readOnly: false, hasTrace: false, levels: [], level: 'a',
  view: { heights: false, ghost: false, ghostAvailable: false, snaps: true, underlay: null, plot: null, filter: new Set(['wall', 'opening', 'room', 'annotation', 'other']), snapKinds: {} },
  zoomPercent: 100, links: {}, hasSelection: false, status: { hint: 'Click an element to select it.' }, summary: 'Plan', objectToolbar: null,
  panes: { props: { render: () => null } }, elementLabel: () => undefined, ...o,
});
const cmd = (x: EditorChrome, id: string) => chromeCommands(x).find(k => k.id === id)!;

describe('buildPlanChrome', () => {
  it('Draw = Select, Wall, Room, Room separator, Door, Window, Dimension + Modify; keys from the scheme, Window = O, F never', () => {
    const x = buildPlanChrome(S(), A);
    expect(x.tabs[0].commands.map(k => k.id)).toEqual(['floorplan.select', 'floorplan.wall', 'floorplan.room', 'floorplan.separator', 'floorplan.door', 'floorplan.window', 'floorplan.dimension', 'floorplan.modify']);
    expect(cmd(x, 'floorplan.modify').items?.map(k => k.id)).toEqual(['floorplan.move', 'floorplan.copy', 'floorplan.rotate', 'floorplan.mirror', 'floorplan.array', 'floorplan.match']);
    expect(cmd(x, 'floorplan.wall').action).toBe('tool.wall');
    expect(cmd(x, 'floorplan.door').action).toBe('tool.opening');
    expect(cmd(x, 'floorplan.window').shortcut).toBe('O');
    expect(chromeCommands(x).some(k => /^f$/i.test(k.shortcut ?? ''))).toBe(false);
    expect(chromeProblems(x)).toEqual([]);
  });
  it('the active tool is the only pressed one (Door and Window follow the armed preset)', () => {
    const pressed = (s: Partial<PlanChromeState>) => chromeCommands(buildPlanChrome(S(s), A)).filter(k => k.kind === 'tool' && k.active).map(k => k.id);
    expect(pressed({})).toEqual(['floorplan.select']);
    expect(pressed({ tool: 'wall' })).toEqual(['floorplan.wall']);
    expect(pressed({ tool: 'opening', openingKind: 'window' })).toEqual(['floorplan.window']);
    expect(pressed({ tool: 'opening', openingKind: 'door' })).toEqual(['floorplan.door']);
    expect(pressed({ tool: 'mirror' })).toEqual(['floorplan.mirror']);
  });
  it('read-only: every writing tool is disabled with a reason; Select and view commands stay', () => {
    const x = buildPlanChrome(S({ readOnly: true }), A);
    expect(cmd(x, 'floorplan.wall').disabled).toEqual({ reason: expect.stringContaining('past version') });
    expect(cmd(x, 'floorplan.select').disabled).toBeFalsy();
    expect(cmd(x, 'floorplan.view.heights').disabled).toBeFalsy();
  });
  it('links to other parts appear only when the project has them (no placeholders)', () => {
    expect(buildPlanChrome(S(), A).tabs[1].commands.map(k => k.id)).toEqual(['floorplan.text']);
    const x = buildPlanChrome(S({ links: { survey: noop, schedule: noop } }), A);
    expect(x.tabs[1].commands.map(k => k.id)).toEqual(['floorplan.text', 'floorplan.reference']);
    const all = buildPlanChrome(S({ hasTrace: true, links: { roomBySize: noop, storey: noop, furniture: noop, land: noop, underlay: noop } }), A);
    expect(all.tabs[1].commands.map(k => k.id)).toEqual(['floorplan.text', 'floorplan.roomBySize', 'floorplan.furniture', 'floorplan.reference']);
    expect(cmd(all, 'floorplan.reference').items?.map(k => k.id)).toEqual(['floorplan.land', 'floorplan.underlay', 'floorplan.trace']);
    expect(all.more?.map(k => k.id)).toContain('floorplan.storey');      // the Level picker adds storeys; Ctrl K too
    expect(x.tabs[2].commands.map(k => k.id)).toEqual(['floorplan.check', 'floorplan.schedule']);
  });
  it('SHL-RIB-006 (#707): Export ▾ on the plan – SVG drawing, and PDF via its sheet (greyed with a reason without one)', () => {
    const x = buildPlanChrome(S(), A);
    expect(x.trailing?.map(k => k.id)).toEqual(['floorplan.export']);
    expect(cmd(x, 'floorplan.exportSvg').disabled).toBeFalsy();
    expect(cmd(x, 'floorplan.exportPdf').disabled).toEqual({ reason: expect.stringContaining('Sheets') });
    expect(cmd(buildPlanChrome(S({ links: { sheet: noop } }), A), 'floorplan.exportPdf').disabled).toBeFalsy();
  });
  it('view bar: level picker only with several levels, View options holds the rare toggles; zoom is host-rendered', () => {
    const one = buildPlanChrome(S(), A).viewBar!;
    expect(one.items.map(i => i.id)).toEqual(['view-options']);
    const two = buildPlanChrome(S({ levels: [{ value: 'a', label: 'Ground' }, { value: 'b', label: 'First' }] }), A).viewBar!;
    expect(two.items.map(i => i.id)).toEqual(['level', 'view-options']);
    expect(two.zoom?.percent).toBe(100);
    const vo = two.items[1];
    expect(vo.type === 'menu' && vo.commands.map(k => k.id)).toEqual(expect.arrayContaining(['floorplan.view.heights', 'floorplan.view.ghost', 'floorplan.view.snaps', 'floorplan.view.filter-wall', 'floorplan.shortcuts']));
  });
  it('the visible shape ignores handlers and pane content: a new closure or a new pane render never re-publishes', () => {
    const a = buildPlanChrome(S({ panes: { props: { render: () => 'a' } } }), A);
    const b = buildPlanChrome(S({ panes: { props: { render: () => 'b' } } }), { ...A, tool: () => 1 as never });
    expect(chromeSignature(a)).toBe(chromeSignature(b));
    expect(chromeSignature(buildPlanChrome(S({ zoomPercent: 125 }), A))).not.toBe(chromeSignature(a));
  });
});

describe('on-object actions', () => {
  const D = (o: Partial<ObjectDeps> = {}): ObjectDeps => ({ sol: sol(), readOnly: false, label: id => id, tool: noop, focusField: noop, emit: noop, select: noop, fitSelection: noop, split: noop, ...o });
  const act = (sel: string[], o?: Partial<ObjectDeps>) => objectActions(sel, D(o));
  it('room: Rename · Clear height · Add window · Split; More ends with Delete', () => {
    const r = act(['R01']);
    expect(r.toolbar!.actions.map(x => x.label)).toEqual(['Rename', 'Clear height', 'Add window', 'Split']);
    expect(r.toolbar!.more!.at(-1)!.id).toBe('floorplan.obj.delete');
  });
  it('wall, door, window, several – ≤ 4 actions each, only actions on the selection', () => {
    expect(act(['N']).toolbar!.actions.map(x => x.label)).toEqual(['Add door', 'Add window', 'Move', 'Length']);
    expect(act(['D1']).toolbar!.actions.map(x => x.label)).toEqual(['Flip side', 'Hinge left', 'Hinge right', 'Width']);
    expect(act(['O1']).toolbar!.actions.map(x => x.label)).toEqual(['Flip side', 'Width', 'Move']);
    expect(act(['N', 'S']).toolbar!.label).toBe('Actions for: 2 elements');
    for (const s of [['R01'], ['N'], ['D1'], ['O1'], ['N', 'S']]) expect(act(s).toolbar!.actions.length).toBeLessThanOrEqual(4);
    expect(act([]).toolbar).toBeNull();
  });
  it('one undoable command per action (flip / delete), and read-only disables writes with a reason', () => {
    const sent: unknown[] = [];
    const r = act(['D1'], { emit: c => sent.push(c) });
    r.all.find(x => x.id === 'floorplan.obj.hinge-right')!.run!();
    r.all.find(x => x.id === 'floorplan.obj.delete')!.run!();
    expect(sent).toEqual([{ type: 'floorplan.flipOpening', payload: { opening: 'D1', swing: 'R' } }, { type: 'floorplan.deleteElements', payload: { ids: ['D1'] } }]);
    const ro = act(['D1'], { readOnly: true });
    expect(ro.all.find(x => x.id === 'floorplan.obj.delete')!.disabled).toBeTruthy();
    expect(ro.all.find(x => x.id === 'floorplan.obj.zoom')!.disabled).toBeFalsy();
  });
});

describe('List and Catalog panes', () => {
  it('groups rooms, windows, doors and walls with counts and one key value; the search filters', () => {
    const g = listGroups(sol(), 'en');
    expect(g.find(x => x.id === 'rooms')!.rows.map(r => r.id)).toEqual(['R01', 'R02']);
    expect(g.find(x => x.id === 'windows')!.rows[0]).toMatchObject({ id: 'O1', label: expect.stringContaining('O1, '), value: '290 × 120', testId: 'fp-row-O1' });
    expect(g.find(x => x.id === 'doors')!.rows[0].value).toBe('90');
    const f = listGroups(sol(), 'en', 'O2');
    expect(f.flatMap(x => x.rows.map(r => r.id))).toEqual(['O2']);
  });
  it('catalog: windows / doors from the opening library, walls from the wall types; the query filters', () => {
    expect(catalogItems('windows', '', WALL_TYPES, 'en').length).toBeGreaterThan(0);
    expect(catalogItems('doors', '', WALL_TYPES, 'en').every(i => i.id.startsWith('opening:'))).toBe(true);
    expect(catalogItems('walls', '', WALL_TYPES, 'en').length).toBe(WALL_TYPES.length);
    expect(catalogItems('windows', 'zzzz', WALL_TYPES, 'en')).toEqual([]);
  });
});

describe('labels never collide (finding M3)', () => {
  type Txt = { k: string; at: [number, number]; text: string; size: number };
  const boxes = (items: Txt[], k: number) => items.filter(i => i.k === 'text').map(i => { const w = i.text.length * i.size * 0.6 / k / 2, h = i.size * 0.62 / k; return [i.at[0] - w, i.at[1] - h, i.at[0] + w, i.at[1] + h]; });
  const overlap = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  it('room tags avoid door swings; height values avoid the tags', () => {
    const s = sol(), k = 0.08;
    const hs = s.rooms.map(r => ({ room: r.id, value: 2600, levelDefault: 2600, override: false, status: 'project', delta: 12, reading: { value: 2612, key: 'h1', label: 'x', component: 's', status: 'measured' } })) as never;
    const list = buildPlanDisplay(s, { urn: x => x, locale: 'en', k, heights: placed => heightItems(s, hs, { mode: true, locale: 'en', k, placed }) });
    const tags = list.layers.find(l => l.id === 'tags')!.items as unknown as Txt[], hts = (list.layers.find(l => l.id === 'heights')?.items ?? []) as unknown as Txt[];
    const swings = swingBoxes(s);
    expect(swings.length).toBe(1);
    const tb = boxes(tags, k), hb = boxes(hts, k);
    for (const t of tb) for (const sw of swings) expect(overlap(t, sw), 'tag on a door swing').toBe(false);
    for (const h of hb) for (const t of tb) expect(overlap(h, t), 'height on a tag').toBe(false);
    expect(hts.map(h => h.text).join(' ')).toMatch(/\(default\).*reading|reading.*\(default\)/);
  });
  it('a label that finds no free spot is left out instead of overlapping', () => {
    const placed = new LabelSet(); placed.add([-1e9, -1e9, 1e9, 1e9]);
    const s = sol();
    expect(heightItems(s, [{ room: s.rooms[0].id, value: 2700, levelDefault: 2600, override: true, status: 'project' }] as never, { mode: true, locale: 'en', k: 0.1, placed })).toEqual([]);
  });
});

describe('chrome updates never re-render the canvas', () => {
  it('the canvas is a memoised component (its props are display lists and stable callbacks)', () => {
    expect((PlanCanvas as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
  });
});
