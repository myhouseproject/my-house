// Site editor on the editor contract (ux-v2 S4b): the real editor's declaration (limits, Basic ≤ 6 main fields,
// Basic/Pro parity, plain Basic labels vs technical Pro labels), the on-object toolbar of the building and of a plot,
// the plot balance, the List pane and the pure chrome builder. Node only (conformance's effect-running renderer).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { EditorProps } from '../../../sdk';
import { basicMainFields, captureChrome } from '../../../sdk/conformance';
import { chromeCommandIds, chromeCommands, chromeProblems, type EditorChrome } from '../../../sdk/chrome';
import { computeContext } from '../../../sdk/compute';
import site from '../index';
import { PLAN, SAMPLE, siteComponent } from '../fixtures';
import { SitePartSchema } from '../model';
import Editor from '../editor';
import { buildSiteChrome, type SiteChromeActions, type SiteChromeState } from './chrome';
import { plotBalance } from './balance';
import { listGroups } from './ListPane';
import { placementCheck } from '../placement';
import { buildingOf } from '../compute';

const placed = siteComponent(site, 'site', SAMPLE);
const empty = siteComponent(site, 'site-empty', SitePartSchema.parse({}), false);
const props = (c = placed, selection: string[] = [], withPlan = true): EditorProps => {
  const inputs = withPlan ? { plan: [{ connectorId: 'c-plan', payload: PLAN }] } : {};
  const outputs: Record<string, unknown> = {};
  for (const [port, def] of Object.entries(site.outputs)) { try { outputs[port] = def.compute(computeContext(site, c), c.parts, inputs as never); } catch { /* n/a */ } }
  return { component: c, status: undefined, inputs, outputs, locale: 'en', dispatch: () => undefined, selection, select: () => undefined,
    project: { workspace: { id: 'demo' } as never, components: { [c.component.id]: c } }, blobUrl: (p: string) => p } as unknown as EditorProps;
};
const capture = async (p: EditorProps, mode: 'basic' | 'pro' = 'basic') => (await captureChrome(Editor, p, mode)).chrome!;
const html = (c: EditorChrome, mode: 'basic' | 'pro' = 'basic') => renderToStaticMarkup(c.panes.props.render({ mode, readOnly: false, locale: 'en' }) as ReactElement);

describe('site declaration (real editor)', () => {
  const cases: [string, () => EditorProps][] = [
    ['placed, nothing selected', () => props()],
    ['building selected', () => props(placed, ['demo/site#building'])],
    ['plot selected', () => props(placed, ['demo/site#parcel-000000_0.0000.1'])],
    ['raw canvas', () => props(empty, [], false)],
  ];
  for (const [name, mk] of cases) it(`${name}: within the limits, ≤ 6 Basic main fields, Basic and Pro expose the same commands`, async () => {
    const basic = await capture(mk()), pro = await capture(mk(), 'pro');
    expect(basic, 'declared').toBeTruthy();
    expect(chromeProblems(basic)).toEqual([]);
    expect(await basicMainFields(basic)).toBeLessThanOrEqual(6);
    expect(chromeCommandIds(pro)).toEqual(chromeCommandIds(basic));
    expect(basic.tabs.map(t => t.id)).toEqual(['draw', 'check']);   // the Garden is its own item since the Land split
    expect(String(basic.canvasSummary)).toMatch(/^Site map: /);
  });

  it('view bar: Plan | Terrain 3D, Map background, Shadow at the study time; zoom in 2D', async () => {
    const c = await capture(props());
    const items = c.viewBar!.items;
    expect(items[0]).toMatchObject({ type: 'segmented', value: '2d' });
    expect(items.map(i => i.label)).toEqual(['View', 'Map background', `Shadow at ${SAMPLE.sun.time}`]);
    expect(c.viewBar!.zoom?.percent).toBeGreaterThan(0);
    const raw = await capture(props(empty, [], false));
    expect(raw.viewBar!.items.map(i => i.id)).toEqual(['view']);   // no layers, not placed: nothing to toggle
  });

  it('no Pan tool and no st-toolbar on the ribbon: pan is the default gesture (Ctrl K "Pan the map", V)', async () => {
    const c = await capture(props());
    const ribbon = c.tabs.flatMap(t => t.commands.flatMap(x => [x, ...(x.items ?? [])])).map(x => x.id);
    expect(ribbon).not.toContain('site.pan');
    expect(c.more?.find(x => x.id === 'site.pan')).toMatchObject({ action: 'tool.select', active: true });
    expect(chromeCommands(c).find(x => x.id === 'site.move')).toMatchObject({ action: 'tool.move' });
  });

  it('building selected: on-object toolbar Move, Rotate left/right 1°, Rotation and level; More: Remove placement', async () => {
    const c = await capture(props(placed, ['demo/site#building']));
    expect(c.objectToolbar?.label).toBe('Actions for: Building');
    expect(c.objectToolbar!.actions.map(a => a.id)).toEqual(['site.obj.move', 'site.obj.rotL', 'site.obj.rotR', 'site.obj.position']);
    expect(c.objectToolbar!.more?.map(a => a.id)).toContain('site.obj.clear');
    const plot = await capture(props(placed, ['demo/site#parcel-000000_0.0000.1']));
    expect(plot.objectToolbar?.label).toBe('Actions for: Plot 1');
    expect((await capture(props())).objectToolbar).toBeNull();
  });

  it('Properties: plot balance, plain labels in Basic, technical details closed in Basic, technical labels (CRS, x-axis bearing, EVRF2007) only in Pro', async () => {
    const b = html(await capture(props()));
    expect(b).toContain('data-testid="st-balance"');
    for (const l of ['Plot area', 'Building footprint', 'Built-up share', 'Green area (biologically active)', 'Paved surfaces', 'Rotation']) expect(b).toContain(l);
    for (const t of ['x-axis bearing', 'EVRF2007', 'siatka', 'Technical data']) expect(b).not.toContain(t);
    // Land decision 5: Basic keeps levels and coordinates behind a closed "Technical details" disclosure
    const [visible, tech] = b.split('<span>Technical details</span>');
    for (const t of ['CRS', 'Ground floor level', 'latitude, longitude', 'WGS84']) { expect(visible).not.toContain(t); expect(tech).toContain(t); }
    expect(tech).toMatch(/^<\/button><div id="[^"]+" class="ds-disclosure__body" hidden="">/);
    const p = html(await capture(props(), 'pro'), 'pro');
    for (const t of ['Coordinate system (CRS)', 'x-axis bearing', 'EVRF2007', 'Technical data']) expect(p).toContain(t);
  });

});

describe('chrome builder, balance and list (pure)', () => {
  const state = (o: Partial<SiteChromeState> = {}): SiteChromeState => ({
    tool: 'pan', mode: '2d', readOnly: false, placed: true, hasBuilding: true, noSources: null, noParcelSource: null, sunTime: '12:00',
    view: { map: true, shadows: true }, zoomPercent: 100, status: { hint: 'x' }, summary: 'Site map', objectToolbar: null,
    panes: { props: { render: () => null } }, elementLabel: () => undefined, ...o,
  });
  const calls: string[] = [];
  const actions = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { calls.push(`${String(k)}:${a.join(',')}`); } }) as SiteChromeActions;
  it('tools are pressed by state; Move needs a placed building; Terrain 3D switches the view bar', () => {
    const c = buildSiteChrome(state({ tool: 'move' }), actions);
    expect(c.tabs[0].commands[0]).toMatchObject({ id: 'site.move', active: true });
    expect(c.activeTab).toBe('draw');
    expect(buildSiteChrome(state({ placed: false }), actions).tabs[0].commands[0].disabled).toMatchObject({ reason: /Place the building/ });
    const v = c.viewBar!.items[0]; if (v.type === 'segmented') v.onChange('3d');
    expect(calls).toContain('setMode:3d');
    expect(buildSiteChrome(state({ mode: '3d' }), actions).viewBar!.zoom).toBeUndefined();
    expect(chromeProblems(c)).toEqual([]);
  });
  it('read-only: editing commands carry the past-version reason, Pan and Check stay available', () => {
    const all = chromeCommands(buildSiteChrome(state({ readOnly: true }), actions));
    expect(all.find(x => x.id === 'site.place')?.disabled).toMatchObject({ reason: /past version/ });
    expect(all.find(x => x.id === 'site.pan')?.disabled).toBeFalsy();
    expect(all.find(x => x.id === 'site.checkDistances')?.disabled).toBeFalsy();
  });
  it('no sources: background / find / file explain why they are off', () => {
    const c = buildSiteChrome(state({ noSources: 'Map data sources are not available here.', noParcelSource: 'Map data sources are not available here.' }), actions);
    for (const id of ['site.background', 'site.findParcel', 'site.file', 'site.parcel']) expect(chromeCommands(c).find(x => x.id === id)?.disabled).toBeTruthy();
  });
  it('plot balance: computed shares, "—" with a reason for what is not drawn', () => {
    const b = buildingOf([PLAN])!;
    const chk = placementCheck(SAMPLE, b.outline, null);
    const plot: [number, number][] = [[0, 0], [40000, 0], [40000, 35000], [0, 35000]];
    const rows = plotBalance(plot, b.outline, chk.edges);
    expect(rows.find(r => r.id === 'plot')?.value).toBe('1,400 m²');
    expect(rows.find(r => r.id === 'footprint')?.value).toBe('108 m²');
    expect(rows.find(r => r.id === 'builtup')?.value).toBe('7.7%');
    expect(rows.find(r => r.id === 'green')).toMatchObject({ value: '—', hint: expect.stringMatching(/Garden tab/) });
    expect(rows.find(r => r.id === 'nearest')).toMatchObject({ value: '5.00 m', tone: 'ok' });
    expect(plotBalance(null, null, []).every(r => r.value === '—')).toBe(true);
  });
  it('plot balance (Land 4): drawn green and paved areas against the local plan limits', () => {
    const b = buildingOf([PLAN])!;
    const plot: [number, number][] = [[0, 0], [40000, 0], [40000, 35000], [0, 35000]];
    const rows = plotBalance(plot, b.outline, [], { green_m2: 560, paved_m2: 140, drawn: true }, { builtUpMax_pct: 5, greenMin_pct: 50 });
    expect(rows.find(r => r.id === 'builtup')).toMatchObject({ value: '7.7%', tone: 'warn', hint: expect.stringMatching(/At most 5%/) });
    expect(rows.find(r => r.id === 'green')).toMatchObject({ value: '560 m² · 40%', tone: 'warn', hint: expect.stringMatching(/At least 50% \(700 m²\)/) });
    expect(rows.find(r => r.id === 'paved')?.value).toBe('140 m² · 10%');
    expect(plotBalance(plot, b.outline, [], { green_m2: 800, paved_m2: 0, drawn: true }, { builtUpMax_pct: 30, greenMin_pct: 50 }).filter(r => r.tone === 'ok').map(r => r.id)).toEqual(['builtup', 'green']);
  });
  it('List pane: building, plots, setbacks, layers, surroundings', () => {
    const g = listGroups(SAMPLE, { hasBuilding: true, area: () => 1400 });
    expect(g.map(x => x.id)).toEqual(['building', 'plots', 'setbacks', 'layers', 'context']);
    expect(g[1].rows[0]).toMatchObject({ id: 'parcel:000000_0.0000.1', value: '1,400 m²' });
  });
});
