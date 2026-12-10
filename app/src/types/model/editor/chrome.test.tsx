// Building model on the editor contract (ux-v2 S4a): the real editor's declaration for each kind of selection (limits,
// Basic ≤ 6 main fields, Basic/Pro parity), the ribbon of View3D.dc.html (Roof / Present / Check, no commands that do
// not exist yet), the view bar (Outside | Top, View options), the on-object actions per element kind, the roof
// Properties (shape / pitch / overhang), the List pane, the Check remarks (English text + basis) and the roof data the
// sections read (D1). Node only (react-dom/server + conformance's effect-running renderer).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { EditorProps, LoadedComponent } from '../../../sdk';
import { applyCommand, computeOutput } from '../../../sdk';
import { basicMainFields, captureChrome } from '../../../sdk/conformance';
import { chromeCommandIds, chromeCommands, chromeProblems, type EditorChrome } from '../../../sdk/chrome';
import model from '../index';
import { remarkOf } from '../compute';
import { defaultRidgeAxis } from '../scene/roof';
import { levelsFromInputs } from '../scene/levels';
import { buildModelChrome, type ModelChromeActions, type ModelChromeState } from './chrome';
import { objectActions, type ObjectDeps } from './objectActions';
import { effectiveRoof, RoofProps, SHAPE_OPTIONS, shapeOf, uniformRoof, withOverhang, withPitch, withShape } from './PropsPane';
import { payloadOfRoof, toPutRoof, type RoofPayload } from '../scene/roof';
import type { ModelPart } from '../model';
import Editor from './ModelEditor';

const cases = async () => (await model.fixtures!()).cases;
const outputsOf = (c: Awaited<ReturnType<typeof cases>>[number]) => Object.fromEntries(Object.keys(model.outputs).map(p => [p, computeOutput(model, c.component, p, c.inputs)]));
async function capture(caseIdx: number, selection: string[] = [], mode: 'basic' | 'pro' = 'basic', parts?: LoadedComponent['parts']) {
  const c0 = (await cases())[caseIdx], c = parts ? { ...c0, component: { ...c0.component, parts } } : c0;
  const props = {
    component: c.component, status: undefined, inputs: c.inputs, outputs: outputsOf(c), locale: 'en', dispatch: () => undefined, selection, select: () => undefined,
    project: { workspace: { id: 'demo' } as never, components: { model: c.component } }, blobUrl: (p: string) => p,
  } as unknown as EditorProps;
  return (await captureChrome(Editor, props, mode)).chrome!;
}
const html = (c: EditorChrome, mode: 'basic' | 'pro' = 'basic') => renderToStaticMarkup(c.panes.props.render({ mode, readOnly: false, locale: 'en' }) as ReactElement);
const visibleLabels = (c: EditorChrome, tab: string) => c.tabs.find(t => t.id === tab)!.commands.map(x => String(x.label));

describe('building model declaration (real editor, each kind of selection)', () => {
  const sel: [string, number, string[]][] = [
    ['nothing (one level)', 0, []], ['nothing (two storeys, roof)', 1, []], ['roof', 1, ['demo/model#RF1']],
    ['wall', 0, ['demo/plan-l0#N']], ['room', 0, ['demo/plan-l0#R01']], ['several', 0, ['demo/plan-l0#N', 'demo/plan-l0#S']],
  ];
  for (const [name, i, s] of sel) it(`${name}: within the limits, ≤ 6 Basic main fields, Basic and Pro expose the same commands`, async () => {
    const basic = await capture(i, s), pro = await capture(i, s, 'pro');
    expect(basic, 'declared').toBeTruthy();
    expect(chromeProblems(basic)).toEqual([]);
    expect(await basicMainFields(basic)).toBeLessThanOrEqual(6);
    expect(chromeCommandIds(pro)).toEqual(chromeCommandIds(basic));
    expect(basic.tabs.map(t => t.id)).toEqual(['roof', 'present', 'check']);
    if (s.length) {
      expect(basic.objectToolbar!.actions.length).toBeGreaterThan(0);
      expect(basic.objectToolbar!.actions.length).toBeLessThanOrEqual(4);
      expect(String(basic.objectToolbar!.label)).toMatch(/^Actions for: /);
      expect(String(basic.canvasSummary)).toMatch(/selected/i);
    } else expect(basic.objectToolbar).toBeNull();
  });

  it('ribbon: Roof = Select (V) │ Roof shape · More tools (Slab, Stair, Railing, Post, Section box); Present; Check – nothing the code cannot do', async () => {
    const c = await capture(1);
    expect(visibleLabels(c, 'roof')).toEqual(['Select', 'Roof shape', 'More tools']);
    expect(c.tabs[0].commands[0]).toMatchObject({ kind: 'tool', action: 'tool.select', active: true });
    expect(c.tabs[0].commands[2].items!.map(x => String(x.label))).toEqual(['Slab', 'Stair', 'Railing', 'Post', 'Section box']);
    expect(visibleLabels(c, 'present')).toEqual(['View snapshot', 'Saved views']);
    expect(visibleLabels(c, 'check')).toEqual(['Check regulations']);
    const all = chromeCommands(c).map(x => String(x.label).toLowerCase()).join('|');
    for (const gap of ['dormer', 'chimney', 'walk', 'panorama', 'sun']) expect(all).not.toContain(gap);
    // the old 2D / 3D / split, levels, cutaway, quality, edges, X-ray, categories and camera views are in View options / Ctrl K
    const view = c.viewBar!.items.find(v => v.type === 'menu')!;
    expect(view.type === 'menu' && view.commands.map(x => String(x.label))).toEqual(expect.arrayContaining(['3D only', '3D with the plan alongside', 'Plan only', 'Cutaway at 1.6 m', 'Edges', 'X-ray', 'Room heights']));
    expect(chromeCommandIds(c)).toEqual(expect.arrayContaining(['model.view.cat.roof', 'model.camera.top', 'model.fitAll', 'model.snapshot']));
  });

  it('view bar: Outside | Top segmented, a level picker only with more than one level, zoom by the host', async () => {
    const one = await capture(0), two = await capture(1);
    expect(one.viewBar!.items[0]).toMatchObject({ type: 'segmented', id: 'camera', options: [{ value: 'outside', label: 'Outside' }, { value: 'top', label: 'Top' }] });
    expect(one.viewBar!.items.some(v => v.id === 'level')).toBe(false);
    expect(two.viewBar!.items.some(v => v.id === 'level')).toBe(true);
    expect(two.viewBar!.zoom).toBeTruthy();
  });

  it('Properties: nothing selected offers "Add the roof"; with a roof the banner and "Edit the roof"', async () => {
    expect(html(await capture(0))).toContain('data-testid="me-add-roof"');
    const h = html(await capture(1));
    expect(h).toContain('data-testid="me-edit-roof"');
    expect(h).toContain('Nothing selected');
  });

  it('Properties: roof main tier = Shape, Pitch, Overhang, Roof area, Ridge height; Pro adds Technical data', async () => {
    const b = await capture(1, ['demo/model#RF1']), h = html(b);
    for (const l of ['Shape', 'Pitch', 'Overhang', 'Roof area', 'Ridge height', 'More settings']) expect(h).toContain(`>${l}<`);
    expect(h).toContain('data-me-focus="pitch"');
    expect(h).toContain('value="40"');
    expect(h).toMatch(/data-testid="me-ridge">6\.79 m/);
    expect(h).not.toContain('Technical data');
    expect(html(await capture(1, ['demo/model#RF1'], 'pro'), 'pro')).toContain('Technical data');
    expect(b.objectToolbar!.actions.map(a => String(a.label))).toEqual(['Shape', 'Pitch', 'Overhang', 'Zoom to it']);
    expect(b.objectToolbar!.more!.map(a => String(a.label))).toEqual(['Delete']);
  });

  it('List pane: roofs and rooms with row test ids', async () => {
    const c = await capture(1), h = renderToStaticMarkup(c.panes.list!.render({ mode: 'basic', readOnly: false, locale: 'en' }) as ReactElement);
    expect(h).toContain('data-testid="me-row-RF1"');
    expect(h).toMatch(/Rooms/);
  });
});

describe('chrome builder (pure)', () => {
  const noop = () => undefined;
  const actions = new Proxy({}, { get: () => noop }) as unknown as ModelChromeActions;
  const state = (o: Partial<ModelChromeState> = {}): ModelChromeState => ({
    tool: 'select', readOnly: false, hasLevels: true, hasBounds: true, hasRoof: false, sectionOn: false, layout: '3d', camera: 'outside',
    levels: [{ value: 'L0', label: 'Ground floor' }], level: '', view: { cut: false, edges: true, xray: false, heights: false, tier: 'auto', autoTier: 'high', tiles: null },
    categories: [{ id: 'roof', label: 'Roof', on: true }], namedViews: [{ id: 'top', label: 'the top' }, { id: 'front', label: 'the front' }], options: [],
    zoomPercent: 100, hasSelection: false, status: { hint: 'x' }, summary: 'Building model', objectToolbar: null, panes: { props: { render: () => null } }, elementLabel: () => undefined, ...o,
  });
  it('tools ↔ aria-pressed; the Present tab is preferred while Saved views is on', () => {
    const c = buildModelChrome(state({ tool: 'views' }), actions);
    expect(chromeCommands(c).find(x => x.id === 'model.views')?.active).toBe(true);
    expect(c.activeTab).toBe('present');
    expect(chromeCommands(buildModelChrome(state({ tool: 'stair' }), actions)).find(x => x.id === 'model.stair')?.active).toBe(true);
  });
  it('read-only: every command that writes is disabled with a reason; viewing stays possible', () => {
    const c = buildModelChrome(state({ readOnly: true }), actions);
    const by = (id: string) => chromeCommands(c).find(x => x.id === id)!;
    for (const id of ['model.roofShape', 'model.slab', 'model.stair', 'model.view.cut']) expect(by(id).disabled && String(by(id).disabled && (by(id).disabled as { reason: string }).reason)).toMatch(/past version/);
    for (const id of ['model.select', 'model.snapshot', 'model.view.xray']) expect(by(id).disabled).toBeFalsy();
  });
  it('finish options appear as "Compare finish options" in the Check tab', () => {
    const c = buildModelChrome(state({ options: [{ group: 'bath', label: 'Bathroom', options: [{ id: 'A', name: 'A', on: true }, { id: 'B', name: 'Warm', on: false }] }] }), actions);
    const m = c.tabs[2].commands[1];
    expect(m.kind).toBe('menu');
    expect(m.items!.map(x => [String(x.label), x.active])).toEqual([['Bathroom: option A', true], ['Bathroom: option B (Warm)', false]]);
    expect(chromeProblems(c)).toEqual([]);
  });
});

describe('on-object actions per element kind', () => {
  const base: ObjectDeps = { kind: 'wall', title: 'Wall N', count: 1, readOnly: false, canEdit: true, focusField: () => undefined, fitSelection: () => undefined, clear: () => undefined };
  const labels = (d: Partial<ObjectDeps>) => objectActions({ ...base, ...d }).toolbar?.actions.map(a => String(a.label));
  it('wall / opening / room / several', () => {
    expect(labels({ openOwner: () => undefined })).toEqual(['Move', 'Thickness', 'Open the floor plan', 'Zoom to it']);
    expect(labels({ kind: 'opening' })).toEqual(['Move along the wall', 'Zoom to it']);
    expect(labels({ kind: 'room' })).toEqual(['Clear height', 'Zoom to it']);
    expect(labels({ count: 3 })).toEqual(['Zoom to them', 'Clear selection']);
    expect(objectActions({ ...base, count: 0 }).toolbar).toBeNull();
  });
  it('an element its floor plan does not let change here: writes disabled with the reason', () => {
    const t = objectActions({ ...base, canEdit: false, whyNot: 'The floor plan is not connected.' }).toolbar!;
    expect(t.actions[0].disabled).toEqual({ reason: 'The floor plan is not connected.' });
    expect(t.actions.at(-1)!.disabled).toBeFalsy();     // Zoom to it
  });
});

describe('roof shape helpers', () => {
  it('shape ↔ kind + ridge axis; a flat roof gets its pitch back', () => {
    expect(SHAPE_OPTIONS).toHaveLength(6);
    expect(shapeOf({ kind: 'gable', ridgeAxis: 'y' })).toBe('gable-y');
    expect(shapeOf({ kind: 'hip' })).toBe('hip');
    const flat = withShape({ id: 'RF1', kind: 'gable', pitchDeg: 35, overhang: 500, ridgeAxis: 'x' }, 'flat');
    expect(flat).toEqual({ id: 'RF1', kind: 'flat', pitchDeg: 0, overhang: 500 });
    expect(withShape(flat, 'mono-y')).toEqual({ id: 'RF1', kind: 'mono', pitchDeg: 38, overhang: 500, ridgeAxis: 'y' });
  });
});

describe('Check remarks: English text and basis', () => {
  it('a WT citation becomes the basis; other remarks carry none', () => {
    expect(remarkOf({ message: { en: 'Stair ST1: flight width 700 mm < 800 mm (WT §68)', pl: 'Schody ST1: szerokość biegu 700 mm < 800 mm (WT §68)' } }))
      .toEqual({ text: { en: 'Stair ST1: flight width 700 mm < 800 mm', pl: 'Schody ST1: szerokość biegu 700 mm < 800 mm' }, basis: { kind: 'regulation', label: 'WT §68' } });
    expect(remarkOf({ message: { en: 'Stair ST1: more than 17 steps in one flight (WT §69 – not binding for single-family houses)', pl: 'x' } }).basis?.kind).toBe('practice');
    expect(remarkOf({ message: { en: 'Roof RF1: pitch 80° outside 0–75°', pl: 'Dach' } })).toEqual({ text: { en: 'Roof RF1: pitch 80° outside 0–75°', pl: 'Dach' } });
  });
  it('the model check publishes them', async () => {
    const c = (await cases())[1];
    const narrow = applyCommand(model, c.component, 'model.putStair', { id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[700, 900], [700, 2000]], width_mm: 700, going_mm: 260 });
    const b = computeOutput(model, { ...c.component, parts: narrow }, 'building', c.inputs);
    const ps = model.checks![0].run({ typeVersion: '1', componentId: 'model', workspace: 'demo', settings: {}, log: () => undefined }, narrow, { building: b });
    const w = ps.find(p => /flight width/.test(typeof p.text === 'object' ? p.text.en : String(p.text)))!;
    expect(w.basis).toEqual({ kind: 'regulation', label: 'WT §68' });
  });
});

describe('roof data read by the sections (D1, model side)', () => {
  it('a new roof runs its ridge along the longer side of the footprint', () => {
    expect(defaultRidgeAxis([0, 0, 9300, 6300])).toBe('x');
    expect(defaultRidgeAxis([0, 0, 6300, 9300])).toBe('y');
    expect(defaultRidgeAxis(null)).toBe('x');
  });
  it('Geometry.Building: outline = eaves outline, ridge = top of the planes – eaves derived from them match the kernel', async () => {
    const c = (await cases())[1];
    const b = computeOutput(model, c.component, 'building', c.inputs) as { roofs: { outline: [number, number][]; pitchDeg: number; ridge_mm: number }[]; levels: { level: { id: string; elevation_mm: number; wallTop_mm?: number } }[] };
    const r = b.roofs[0], xs = r.outline.map(p => p[0]), ys = r.outline.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), d = Math.max(...ys) - Math.min(...ys), t = Math.tan((r.pitchDeg * Math.PI) / 180);
    // the sections assume the ridge along the longer side: eaves = ridge − tan · half of the shorter side
    const eaveBySection = r.ridge_mm - t * Math.min(w, d) / 2;
    const sem = computeOutput(model, c.component, 'semantic', c.inputs) as { tables: { Roofs: { slopeArea_m2: number }[] } };
    expect(sem.tables.Roofs[0].slopeArea_m2).toBeGreaterThan(0);
    // kernel: eaves = wall plate (top of the walls of the roof's level) − overhang · tan
    const l1 = levelsFromInputs(c.inputs).find(l => l.id === 'L1')!, overhang = 500;
    expect(eaveBySection).toBeCloseTo(l1.elevation + l1.wallTop - overhang * t, 0);
    expect(w).toBeGreaterThan(d);                       // fixture: ridge along x is the longer side → the section agrees
  });
});

describe('roofs with per-side slopes (edges) – never lost on an edit', () => {
  const E = (side: 'N' | 'E' | 'S' | 'W', slope: boolean, pitchDeg: number, overhang_mm: number) => ({ side, slope, pitchDeg, overhang_mm });
  const mixed: RoofPayload = { id: 'RF1', kind: 'gable', pitchDeg: 40, overhang: 500, edges: [E('N', true, 40, 500), E('E', false, 0, 300), E('S', true, 30, 800), E('W', false, 0, 300)] };
  const even: RoofPayload = { id: 'RF1', kind: 'gable', pitchDeg: 35, overhang: 500, edges: [E('N', true, 35, 500), E('E', false, 0, 500), E('S', true, 35, 500), E('W', false, 0, 500)] };
  it('the put payload carries the edges', () => {
    expect(toPutRoof(mixed, 'L1').edges).toEqual(mixed.edges);
  });
  it('even sides: a new overhang / pitch goes to every side explicitly; a new shape rebuilds the sides', () => {
    expect(withOverhang(even, 700).edges!.map(e => e.overhang_mm)).toEqual([700, 700, 700, 700]);
    expect(withPitch(even, 42).edges!.map(e => e.pitchDeg)).toEqual([42, 0, 42, 0]);
    const hip = withShape(even, 'hip');
    expect(hip.edges!.map(e => [e.side, e.slope, e.pitchDeg, e.overhang_mm])).toEqual([['N', true, 35, 500], ['E', true, 35, 500], ['S', true, 35, 500], ['W', true, 35, 500]]);
    expect(effectiveRoof(hip)).toMatchObject({ kind: 'hip', pitchDeg: 35, mixed: false });
  });
  it('different sides: shown as they are, fields read-only, "Make all sides the same" is explicit', () => {
    expect(effectiveRoof(mixed)).toMatchObject({ kind: 'gable', pitchDeg: 40, overhang: 800, mixed: true });
    const puts: [RoofPayload, string][] = [];
    const h = renderToStaticMarkup(<RoofProps roof={{ ...mixed, level: 'L1' }} levels={[]} defaultAxis="x" facts={{ ridge: 6000, area: 100 }} locale="en" mode="basic" readOnly={false} put={(r, _l, label) => puts.push([r, label])} />);
    expect(h).toContain('different slopes per side');
    expect(h).toContain('data-testid="me-roof-uniform"');
    expect(h).toMatch(/data-me-focus="overhang"[^>]*readOnly|readOnly=""[^>]*data-me-focus="overhang"|data-me-focus="overhang"[^>]*readonly/i);
    expect(h).not.toContain('me-ridge');                         // the aggregate facts are not this roof – not shown
    expect(h).toContain('Slopes per side');
    expect(uniformRoof(mixed)).toEqual({ id: 'RF1', kind: 'gable', pitchDeg: 40, overhang: 800, ridgeAxis: 'x' });
  });
  it('through the command: an overhang change on an even per-side roof keeps per-side data', async () => {
    const c = (await cases())[1];
    const withEdges = applyCommand(model, c.component, 'model.putRoof', toPutRoof(even, 'L1'));
    const stored = (withEdges['model.yaml'] as ModelPart).roofs[0];
    const next = applyCommand(model, { ...c.component, parts: withEdges }, 'model.putRoof', toPutRoof(withOverhang(payloadOfRoof(stored), 650), 'L1'));
    expect((next['model.yaml'] as ModelPart).roofs[0].edges!.map(e => [e.side, e.slope, e.pitchDeg, e.overhang_mm])).toEqual([['N', true, 35, 650], ['E', false, 0, 650], ['S', true, 35, 650], ['W', false, 0, 650]]);
  });
  it('the real editor: a mixed roof selected → read-only fields and the uniform action', async () => {
    const c = (await cases())[1];
    const parts = applyCommand(model, c.component, 'model.putRoof', toPutRoof(mixed, 'L1'));
    const b = await capture(1, ['demo/model#RF1'], 'basic', parts), h = html(b);
    expect(h).toContain('data-testid="me-roof-uniform"');
    expect(await basicMainFields(b)).toBeLessThanOrEqual(6);
  });
});

describe('shape without a stored ridge direction (S4a review)', () => {
  it('falls back to the kernel default – the longer side of the footprint', () => {
    expect(shapeOf({ kind: 'gable' }, 'y')).toBe('gable-y');
    expect(shapeOf({ kind: 'mono' }, 'y')).toBe('mono-y');
    const h = renderToStaticMarkup(<RoofProps roof={{ id: 'RF1', kind: 'gable', pitchDeg: 38, overhang: 500, level: 'L0' }} levels={[]} defaultAxis="y" facts={{}} locale="en" mode="basic" readOnly={false} put={() => undefined} />);
    expect(h).toMatch(/<option value="gable-y" selected=""/);
  });
});
