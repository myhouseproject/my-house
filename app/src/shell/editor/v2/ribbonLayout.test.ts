import { describe, expect, it, vi } from 'vitest';
import type { EditorChrome } from '../../../sdk/chrome';
import { layoutRibbon, type RibbonContext } from './ribbonLayout';
import { buildPlanChrome, type PlanChromeActions, type PlanChromeState } from '../../../types/floorplan/editor/chrome';

const icon = 'M4 4h16v16H4z';
const ctx = (o: Partial<RibbonContext> = {}): RibbonContext => ({
  labels: { home: 'Home', insert: 'Insert', noPane: 'None here.', noViewOptions: 'No view options.', list: 'List', catalog: 'Catalog', review: 'Review', view: 'View', item: 'Item', issues: 'Issues', comments: 'Comments', basic: 'Basic', pro: 'Pro', fullScreen: 'Full screen', more: 'More tools', viewOptions: 'View options' },
  panes: [{ id: 'props', label: 'Properties' }, { id: 'check', label: 'Issues' }, { id: 'list', label: 'List' }, { id: 'catalog', label: 'Catalog' }, { id: 'comments', label: 'Comments' }],
  pane: null, onPane: () => undefined, mode: 'basic', onMode: () => undefined, focusMode: false, onFocusMode: () => undefined,
  item: [{ id: 'part.rename', label: 'Rename item…', icon }], insert: [{ id: 'part.import', label: 'Import a file', icon }], ...o,
});

describe('one ribbon layout for every item', () => {
  const select = vi.fn();
  const chrome = (wallActive = false): EditorChrome => ({
    tabs: [
      { id: 'draw', label: 'Draw', commands: [
        { id: 'fp.select', label: 'Select', icon, kind: 'tool', action: 'tool.select', active: !wallActive, run: select },
        { id: 'fp.wall', label: 'Wall', icon, kind: 'tool', active: wallActive, run: () => undefined, groupStart: true },
      ] },
      { id: 'insert', label: 'Insert', commands: [{ id: 'fp.text', label: 'Text', icon }] },
      { id: 'check', label: 'Check', commands: [
        { id: 'fp.check', label: 'Check regulations', icon },
        { id: 'fp.zones', label: 'Clearance zones', icon, active: false },
      ] },
    ],
    viewBar: { items: [
      { type: 'select', id: 'level', label: 'Level', value: 'L0', options: [{ value: 'L0', label: 'Ground' }], onChange: () => undefined },
      { type: 'menu', id: 'view-options', label: 'View options', commands: [{ id: 'fp.view.heights', label: 'Heights', icon, active: true }] },
    ] },
    panes: { props: { render: () => null } }, status: { hint: '' }, canvasSummary: '',
  });

  it('Home · own tabs · Review · View · Item, in that order', () => {
    const { chrome: c, homeTab } = layoutRibbon(chrome(), ctx());
    expect(c.tabs.map(t => `${t.id}:${t.label}`)).toEqual(['draw:Home', 'insert:Insert', 'review:Review', 'view:View', 'item:Item']);
    expect(homeTab).toBe('draw');
  });
  it('no Select button; clicking the armed tool again puts it down (runs the select command, kept in Ctrl K)', () => {
    const { chrome: c } = layoutRibbon(chrome(true), ctx());
    const home = c.tabs[0].commands;
    expect(home.map(x => x.id)).toEqual(['fp.wall']);
    expect(home[0].groupStart).toBeUndefined();
    home[0].run?.();
    expect(select).toHaveBeenCalled();
  });
  it('Review: Issues + Comments, then the item checks; the pane-opening "Check regulations" is not repeated', () => {
    const onPane = vi.fn();
    const { chrome: c } = layoutRibbon(chrome(), ctx({ onPane }));
    const review = c.tabs.find(t => t.id === 'review')!.commands;
    expect(review.map(x => x.label)).toEqual(['Issues', 'Comments', 'Clearance zones']);
    review[0].run?.();
    expect(onPane).toHaveBeenCalledWith('check');
  });
  it('View: panels, the view options (moved off the view bar), Basic / Pro, Full screen', () => {
    const onMode = vi.fn();
    const { chrome: c } = layoutRibbon(chrome(), ctx({ pane: 'list', onMode }));
    const view = c.tabs.find(t => t.id === 'view')!.commands;
    expect(view.map(x => x.label)).toEqual(['Properties', 'List', 'Catalog', 'View options', 'Basic', 'Pro', 'Full screen']);
    expect(view[3].items?.map(x => x.label)).toEqual(['Heights']);
    expect(view[1].active).toBe(true);
    view.find(x => x.label === 'Pro')!.run?.();
    expect(onMode).toHaveBeenCalledWith('pro');
    expect(c.viewBar?.items.map(v => v.id)).toEqual(['level']);
  });
  it('every item shows the same tabs: Insert is added when the item has none; panels it lacks are greyed', () => {
    const { chrome: c } = layoutRibbon({ ...chrome(), tabs: [chrome().tabs[0]], viewBar: undefined }, ctx({ panes: [{ id: 'props', label: 'Properties' }, { id: 'check', label: 'Issues' }, { id: 'comments', label: 'Comments' }] }));
    expect(c.tabs.map(t => t.label)).toEqual(['Home', 'Insert', 'Review', 'View', 'Item']);
    expect(c.tabs[1].commands.map(x => x.label)).toEqual(['Import a file']);
    const view = c.tabs.find(t => t.id === 'view')!.commands;
    expect(view.filter(x => x.disabled).map(x => x.label)).toEqual(['List', 'Catalog', 'View options']);
  });
  it('an Insert tab that already overflowed is unpacked, not nested in a second More tools menu', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `fp.i${i}`, label: `I${i}`, icon }));
    const insert = { id: 'insert', label: 'Insert', commands: [...many, { id: 'insert.more-tools', label: 'More tools', icon, kind: 'menu' as const, items: [{ id: 'fp.i7', label: 'I7', icon }] }] };
    const { chrome: c } = layoutRibbon({ ...chrome(), tabs: [chrome().tabs[0], insert] }, ctx());
    const ins = c.tabs.find(t => t.id === 'insert')!.commands;
    expect(ins).toHaveLength(8);
    expect(ins[7].items?.map(x => x.label)).toEqual(['I7', 'Import a file']);
  });
  it('an item with only an Insert tab (templates) gets no Home', () => {
    const { chrome: c } = layoutRibbon({ ...chrome(), tabs: [{ id: 'insert', label: 'Insert', commands: [{ id: 'tpl', label: 'Bathroom fit-out', icon }] }] }, ctx());
    expect(c.tabs.map(t => t.label)).toEqual(['Insert', 'Review', 'View', 'Item']);
  });
  it('an editor asking for its Check tab lands on Review', () => {
    expect(layoutRibbon({ ...chrome(), activeTab: 'check' }, ctx()).chrome.activeTab).toBe('review');
  });
});

describe('SHL-RIB-006 (#707): each command lives in one place', () => {
  const noop = () => undefined;
  const A = new Proxy({}, { get: () => noop }) as PlanChromeActions;
  const S: PlanChromeState = {
    tool: 'select', openingKind: 'door', readOnly: false, hasTrace: true, levels: [], level: 'a',
    view: { heights: false, ghost: false, ghostAvailable: false, snaps: true, underlay: { on: true, trace: false }, plot: null, filter: new Set(['wall']), snapKinds: {} },
    zoomPercent: 100, hasSelection: false, status: { hint: '' }, summary: 'Plan', objectToolbar: null, elementLabel: () => undefined,
    links: { land: noop, underlay: noop, survey: noop, furniture: noop, schedule: noop, kitchen: noop, bathroom: noop, storey: noop, roomBySize: noop, sheet: noop },
    panes: { props: { render: () => null }, list: { render: () => null }, catalog: { render: () => null } },
  };
  const flat = (cmds: { id: string; label: unknown; items?: unknown[] }[]): { id: string; label: string }[] =>
    cmds.flatMap(c => [{ id: c.id, label: String(c.label) }, ...flat((c.items ?? []) as never)]);

  it('the floor plan ribbon (every tab, menus and Export) names no command twice', () => {
    const { chrome: c } = layoutRibbon(buildPlanChrome(S, A), ctx());
    const all = flat([...c.tabs.flatMap(t => t.commands), ...(c.trailing ?? [])] as never);
    const dup = (k: 'id' | 'label') => all.map(x => x[k].toLowerCase()).filter((v, i, xs) => xs.indexOf(v) !== i);
    expect(dup('id')).toEqual([]);
    expect(dup('label')).toEqual([]);
    expect(all.some(x => /catalog/i.test(x.label) && x.id !== 'view.pane-catalog')).toBe(false);   // the catalog opens from View only
    expect(c.trailing?.map(t => t.id)).toEqual(['floorplan.export']);
    expect(c.tabs.flatMap(t => t.commands).some(x => /more-tools|moreTools/.test(x.id))).toBe(false);  // no junk drawer
  });
});
