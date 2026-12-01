// Kit components (ux-v2 plan S1a): roles, accessible names and keyboard behaviour of Tabs, Menu, Toolbar,
// Disclosure, Segmented (+ ListRows, PageStrip, CatalogGrid, Field, NumberField, StateView, RemarkCard), English
// default labels, and a snapshot of the gallery. The suite runs in node (no DOM library): markup is checked with
// react-dom/server, keyboard handlers with a small shallow renderer that drives the components' own hooks.
import * as React from 'react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CatalogGrid, Disclosure, Field, FieldList, ListRows, Menu, NumberField, PageStrip, Pane, Pill, RemarkCard, Ribbon, Segmented, StateView, Tabs,
  Toolbar, KIT_STRINGS_EN, menuKey, remarkKindOf, rovingIndex, setKitStrings, type ToolbarItem,
} from './index';
import KitGallery from './Gallery';
import { parseKitLength, parseKitNumber } from './parse';

// ---------- shallow renderer (one component level, real hooks state) ----------
type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
const internals = (React as unknown as { __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: unknown } } })
  .__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
function shallow<P>(C: (p: P) => ReactNode, props: P) {
  const slots: unknown[] = [];
  let i = 0, tree: ReactNode = null, current = props;
  const slot = <T,>(init: () => T): [number, T] => { const k = i++; if (!(k in slots)) slots[k] = init(); return [k, slots[k] as T]; };
  const dispatcher = {
    useState: <T,>(init: T | (() => T)) => { const [k, v] = slot(() => (typeof init === 'function' ? (init as () => T)() : init)); return [v, (n: T | ((p: T) => T)) => { slots[k] = typeof n === 'function' ? (n as (p: T) => T)(slots[k] as T) : n; render(); }]; },
    useRef: <T,>(v: T) => slot(() => ({ current: v }))[1],
    useId: () => slot(() => `:s${i}:`)[1],
    useMemo: <T,>(f: () => T) => f(), useCallback: <T,>(f: T) => f,
    useEffect: () => undefined, useLayoutEffect: () => undefined, useContext: (c: { _currentValue: unknown }) => c._currentValue,
  };
  function render() {
    i = 0; const prev = internals.ReactCurrentDispatcher.current; internals.ReactCurrentDispatcher.current = dispatcher;
    try { tree = C(current); } finally { internals.ReactCurrentDispatcher.current = prev; }
  }
  render();
  const all = (n: ReactNode, out: El[] = []): El[] => {
    if (Array.isArray(n)) n.forEach(x => all(x, out));
    else if (n && typeof n === 'object' && 'props' in n) { out.push(n as El); all((n as El).props.children, out); }
    return out;
  };
  return {
    get tree() { return tree; },
    rerender(p: Partial<P>) { current = { ...current, ...p }; render(); },
    findAll: (pred: (e: El) => boolean) => all(tree).filter(pred),
    find(pred: (e: El) => boolean) { const e = all(tree).find(pred); if (!e) throw new Error('element not found'); return e; },
  };
}
const role = (r: string) => (e: El) => e.props.role === r;
const key = (k: string, extra: Record<string, unknown> = {}) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn(), shiftKey: false, ...extra });
const html = (el: ReactElement) => renderToStaticMarkup(el);

beforeAll(() => {
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
  // server rendering of portal/measuring components warns about useLayoutEffect – expected here, not a failure
  const err = console.error.bind(console);
  vi.spyOn(console, 'error').mockImplementation((m: unknown, ...rest: unknown[]) => { if (!String(m).includes('useLayoutEffect does nothing on the server')) err(m, ...rest); });
});
afterEach(() => setKitStrings(null));

describe('roving tabindex helpers', () => {
  it('moves with arrows (wrapping), jumps with Home/End and ignores other keys', () => {
    expect(rovingIndex('ArrowRight', 2, 3)).toBe(0);
    expect(rovingIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(rovingIndex('ArrowDown', 0, 3)).toBe(-1);
    expect(rovingIndex('ArrowDown', 0, 3, 'vertical')).toBe(1);
    expect(rovingIndex('ArrowRight', 0, 3, 'vertical')).toBe(-1);
    expect(rovingIndex('End', 0, 3, 'both')).toBe(2);
    expect(rovingIndex('Home', 2, 3)).toBe(0);
    expect(rovingIndex('a', 0, 3)).toBe(-1);
  });
});

describe('Tabs', () => {
  const items = [{ id: 'parts', label: 'Parts' }, { id: 'deps', label: 'Dependencies' }, { id: 'history', label: 'History' }];
  it('is a labelled tablist with one tab stop on the selected tab', () => {
    const out = html(<Tabs label="Project" items={items} value="deps" onChange={() => undefined} />);
    expect(out).toContain('role="tablist" aria-label="Project"');
    expect(out.match(/role="tab"/g)).toHaveLength(3);
    expect(out).toMatch(/aria-selected="true" tabindex="0"[^>]*><span>Dependencies/);
    expect(out.match(/tabindex="-1"/g)).toHaveLength(2);
  });
  it('arrow keys select the next / previous tab (wrapping), Home and End jump', () => {
    const onChange = vi.fn();
    const r = shallow(Tabs, { label: 'Project', items, value: 'deps', onChange });
    const list = r.find(role('tablist'));
    (list.props.onKeyDown as (e: unknown) => void)(key('ArrowRight')); expect(onChange).toHaveBeenLastCalledWith('history');
    (list.props.onKeyDown as (e: unknown) => void)(key('ArrowLeft')); expect(onChange).toHaveBeenLastCalledWith('parts');
    (list.props.onKeyDown as (e: unknown) => void)(key('End')); expect(onChange).toHaveBeenLastCalledWith('history');
    (list.props.onKeyDown as (e: unknown) => void)(key('Home')); expect(onChange).toHaveBeenLastCalledWith('parts');
    r.rerender({ value: 'history' });
    (r.find(role('tablist')).props.onKeyDown as (e: unknown) => void)(key('ArrowRight')); expect(onChange).toHaveBeenLastCalledWith('parts');
  });
});

describe('Segmented', () => {
  const options = [{ value: 'basic', label: 'Basic' }, { value: 'pro', label: 'Pro' }];
  it('is a labelled radiogroup; only the checked option is a tab stop; border uses --control-border', () => {
    const out = html(<Segmented label="Mode" options={options} value="pro" onChange={() => undefined} />);
    expect(out).toContain('role="radiogroup" aria-label="Mode"');
    expect(out).toMatch(/role="radio" aria-checked="false" tabindex="-1"[^>]*>Basic/);
    expect(out).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*>Pro/);
  });
  it('arrow keys move and select (both orientations), Home/End jump', () => {
    const onChange = vi.fn();
    const r = shallow(Segmented<string>, { label: 'Mode', options, value: 'basic', onChange });
    const g = () => r.find(role('radiogroup')).props.onKeyDown as (e: unknown) => void;
    g()(key('ArrowRight')); expect(onChange).toHaveBeenLastCalledWith('pro');
    g()(key('ArrowUp')); expect(onChange).toHaveBeenLastCalledWith('pro');
    g()(key('End')); expect(onChange).toHaveBeenLastCalledWith('pro');
    r.rerender({ value: 'pro' });
    g()(key('ArrowDown')); expect(onChange).toHaveBeenLastCalledWith('basic');
    g()(key('Home')); expect(onChange).toHaveBeenLastCalledWith('basic');
  });
});

describe('Toolbar', () => {
  const run = vi.fn(), dim = vi.fn();
  const items: ToolbarItem[] = [
    { id: 'select', label: 'Select', shortcut: 'V', active: true, onClick: run },
    { id: 'wall', label: 'Wall', shortcut: 'W', active: false, onClick: run },
    { id: 'dim', label: 'Dimension', disabled: { reason: 'Draw a wall first' }, groupStart: true, onClick: dim },
  ];
  it('is a labelled toolbar of visibly labelled commands with pressed state, shortcuts and rcmd test ids', () => {
    const out = html(<Toolbar label="Draw" items={items} />);
    expect(out).toContain('role="toolbar" aria-label="Draw" aria-orientation="horizontal"');
    expect(out).toContain('data-testid="rcmd-select"');
    expect(out).toMatch(/aria-pressed="true" aria-keyshortcuts="V"/);
    expect(out).toContain('<span class="ds-tbtn__label">Wall</span>');
    expect(out).toContain('role="separator"');
    expect(out.match(/tabindex="0"/g)).toHaveLength(1);
  });
  it('a disabled command stays focusable, says why, and does not run', () => {
    const r = shallow(Toolbar, { label: 'Draw', items });
    const btn = r.find(e => e.props['data-testid'] === 'rcmd-dim');
    expect(btn.props['aria-disabled']).toBe(true);
    const why = r.find(e => e.props.id === btn.props['aria-describedby']);
    expect(why.props.children).toBe('Draw a wall first');
    (btn.props.onClick as () => void)();
    expect(dim).not.toHaveBeenCalled();
  });
  it('arrows move the single tab stop without activating; Home/End jump', () => {
    run.mockClear();
    const r = shallow(Toolbar, { label: 'Draw', items });
    const tabStop = () => r.findAll(e => e.props['data-tb-item'] !== undefined).findIndex(e => e.props.tabIndex === 0);
    const kd = () => r.find(role('toolbar')).props.onKeyDown as (e: unknown) => void;
    expect(tabStop()).toBe(0);
    kd()(key('ArrowRight')); expect(tabStop()).toBe(1);
    kd()(key('ArrowRight')); expect(tabStop()).toBe(2);
    kd()(key('ArrowRight')); expect(tabStop()).toBe(0);
    kd()(key('End')); expect(tabStop()).toBe(2);
    kd()(key('Home')); expect(tabStop()).toBe(0);
    kd()(key('ArrowDown')); expect(tabStop()).toBe(0);   // horizontal toolbar ignores Up/Down
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Disclosure ("More settings")', () => {
  it('is a button with aria-expanded / aria-controls over a hidden region; toggles on click', () => {
    const onToggle = vi.fn();
    const r = shallow(Disclosure, { children: 'Floor finish', onToggle, marked: true });
    const btn = () => r.find(e => e.type === 'button');
    const region = () => r.find(e => e.props.id === btn().props['aria-controls']);
    expect(btn().props['aria-expanded']).toBe(false);
    expect(region().props.hidden).toBe(true);
    (btn().props.onClick as () => void)();
    expect(btn().props['aria-expanded']).toBe(true);
    expect(region().props.hidden).toBe(false);
    expect(onToggle).toHaveBeenLastCalledWith(true);
    const out = html(<Disclosure marked>x</Disclosure>);
    expect(out).toContain('type="button"');
    expect(out).toContain('More settings');
    expect(out).toContain('aria-label="contains changed values"');
  });
});

describe('Menu', () => {
  it('has a labelled menu-button trigger', () => {
    const out = html(<Menu label="Part actions" items={[{ id: 'open', label: 'Open' }]} />);
    expect(out).toContain('aria-label="Part actions" aria-haspopup="menu" aria-expanded="false"');
  });
  it('keyboard: Up/Down wrap, Home/End jump, Esc and Tab close', () => {
    expect(menuKey('ArrowDown', 0, 3)).toEqual({ focus: 1 });
    expect(menuKey('ArrowDown', 2, 3)).toEqual({ focus: 0 });
    expect(menuKey('ArrowUp', 0, 3)).toEqual({ focus: 2 });
    expect(menuKey('ArrowUp', -1, 3)).toEqual({ focus: 2 });
    expect(menuKey('Home', 2, 3)).toEqual({ focus: 0 });
    expect(menuKey('End', 0, 3)).toEqual({ focus: 2 });
    expect(menuKey('Escape', 1, 3)).toEqual({ close: true });
    expect(menuKey('Tab', 1, 3)).toEqual({ close: true });
    expect(menuKey('x', 1, 3)).toBeNull();
  });
});

describe('ListRows, PageStrip, CatalogGrid', () => {
  const groups = [{ id: 'rooms', label: 'Rooms', rows: [{ id: 'r1', label: 'Living room', value: '37.7 m²' }, { id: 'r2', label: 'Kitchen' }] }, { id: 'win', label: 'Windows', rows: [{ id: 'w1', label: 'O1' }] }];
  it('ListRows: labelled listbox, groups with counts, one tab stop, arrows move, Enter selects', () => {
    const out = html(<ListRows label="Elements" groups={groups} selected="r2" onSelect={() => undefined} />);
    expect(out).toContain('role="listbox" aria-label="Elements"');
    expect(out).toContain('Rooms (2)');
    expect(out).toMatch(/role="option" aria-selected="true" tabindex="0"/);
    const onSelect = vi.fn();
    const r = shallow(ListRows, { label: 'Elements', groups, selected: 'r1', onSelect });
    const kd = () => r.find(role('listbox')).props.onKeyDown as (e: unknown) => void;
    kd()(key('ArrowDown')); kd()(key('ArrowDown')); kd()(key('Enter'));
    expect(onSelect).toHaveBeenLastCalledWith('w1');
    kd()(key('Home')); kd()(key(' '));
    expect(onSelect).toHaveBeenLastCalledWith('r1');
  });
  it('PageStrip: arrows move and select the page', () => {
    const onChange = vi.fn();
    const r = shallow(PageStrip, { pages: [{ id: 'a', label: 'A-01' }, { id: 'b', label: 'A-02' }], value: 'a', onChange });
    expect(r.find(role('listbox')).props['aria-label']).toBe('Pages');
    (r.find(role('listbox')).props.onKeyDown as (e: unknown) => void)(key('ArrowDown'));
    expect(onChange).toHaveBeenLastCalledWith('b');
  });
  it('CatalogGrid: empty result names the query and offers Clear search', () => {
    const out = html(<CatalogGrid label="Catalog" items={[]} onPick={() => undefined} query="sofa" onQuery={() => undefined} />);
    expect(out).toContain('Nothing matches &quot;sofa&quot;.');
    expect(out).toContain('Clear search');
  });
});

describe('kit value parser', () => {
  it('reads sums, units, decimal comma and relative entries; unitless means the display unit', () => {
    expect(parseKitLength('2650')).toMatchObject({ ok: true, mm: 2650, relative: false });
    expect(parseKitLength('265', 'cm')).toMatchObject({ ok: true, mm: 2650 });
    expect(parseKitLength('2,65 m')).toMatchObject({ ok: true, mm: 2650 });
    expect(parseKitLength('75+100+90cm')).toMatchObject({ ok: true, mm: 2650 });
    expect(parseKitLength('+52,6')).toMatchObject({ ok: true, mm: 52.6, relative: true });
    expect(parseKitLength('2m+15cm')).toMatchObject({ ok: true, mm: 2150 });
    expect(parseKitLength('abc').ok).toBe(false);
    expect(parseKitLength('').ok).toBe(false);
    expect(parseKitNumber('12,5')).toBe(12.5);
    expect(parseKitNumber('90°')).toBe(90);
    expect(parseKitNumber('x')).toBeNull();
  });
});

describe('Field and NumberField', () => {
  it('Field links label, hint and error to the control', () => {
    const out = html(<Field label="Width" hint="Between 60 and 300 cm." error="Enter a width between 60 and 300 cm." id="w"><input /></Field>);
    expect(out).toContain('<label for="w"');
    expect(out).toContain('id="w" aria-describedby="w-hint w-err" aria-invalid="true"');
    expect(out).toContain('id="w-err" class="ds-error"');
  });
  it('FieldList renders read-only facts as a description list', () => {
    expect(html(<FieldList rows={[['Area', '5 m²']]} />)).toBe('<dl><dt>Area</dt><dd>5 m²</dd></dl>');
  });
  it('NumberField: typed dimension in the display unit, range error says how to fix, Esc restores', () => {
    const onCommit = vi.fn();
    const r = shallow(NumberField, { label: 'Width', value: 900, unit: 'cm', min: 600, max: 3000, onCommit, id: 'nf' });
    const input = () => {
      const field = r.tree as El;
      const ctl = (field.props.children as unknown as (p: object) => El)({ id: 'nf', 'aria-describedby': undefined });
      return (ctl.props.children as El[]).find(c => c && c.type === 'input')!;
    };
    expect(input().props.value).toBe('90');
    expect(input().props['aria-describedby']).toBe('nf-unit');
    (input().props.onChange as (e: unknown) => void)({ target: { value: '120' } });
    (input().props.onKeyDown as (e: unknown) => void)(key('Enter'));
    expect(onCommit).toHaveBeenLastCalledWith(1200, { expression: '120', relative: false });
    (input().props.onChange as (e: unknown) => void)({ target: { value: '5' } });
    (input().props.onKeyDown as (e: unknown) => void)(key('Enter'));
    expect((r.tree as El).props.error).toBe('Enter a value between 60 and 300 cm.');
    expect(onCommit).toHaveBeenCalledTimes(1);
    (input().props.onKeyDown as (e: unknown) => void)(key('Escape'));
    expect((r.tree as El).props.error).toBeUndefined();
    expect(input().props.value).toBe('90');
    (input().props.onChange as (e: unknown) => void)({ target: { value: '2,5 m' } });
    (input().props.onKeyDown as (e: unknown) => void)(key('Enter'));
    expect(onCommit).toHaveBeenLastCalledWith(2500, { expression: '2,5 m', relative: false });
    (input().props.onChange as (e: unknown) => void)({ target: { value: 'abc' } });
    (input().props.onKeyDown as (e: unknown) => void)(key('Enter'));
    expect(String((r.tree as El).props.error)).toMatch(/^Cannot read "abc"/);
    (input().props.onKeyDown as (e: unknown) => void)(key('Escape'));
    (input().props.onKeyDown as (e: unknown) => void)(key('ArrowUp', { shiftKey: true }));
    expect(onCommit).toHaveBeenLastCalledWith(1000, { expression: '1000', relative: false });
  });
});

describe('StateView and RemarkCard', () => {
  it('error: human sentence + what was kept + action; the raw exception only inside a collapsed Details', () => {
    const out = html(<StateView kind="error" text="The 3D view could not start on this device." primary={{ label: 'Try again', onClick: () => undefined }} details={new TypeError('gl is null')} />);
    expect(out).toContain('role="alert"');
    expect(out).toContain('The 3D view could not start on this device. Your project is safe.');
    expect(out).toContain('Try again');
    const surface = out.replace(/<div[^>]*class="ds-disclosure__body"[^>]*hidden[^>]*>[\s\S]*$/, '');
    expect(surface).not.toContain('gl is null');
    expect(out).toMatch(/hidden=""><pre class="ds-state__pre">TypeError: gl is null/);
  });
  it('loading: skeleton first, the sentence after the delay in a status region; nothing-selected copy', () => {
    expect(html(<StateView kind="loading" text="Opening the 3D model…" />)).toMatch(/aria-busy="true"[\s\S]*role="status"><\/p>/);
    expect(html(<StateView kind="loading" delayMs={0} text="Opening the 3D model…" />)).toContain('role="status">Opening the 3D model…');
    expect(html(<StateView kind="nothing-selected" />)).toContain('Nothing selected. Click an element on the drawing, or pick one in the List.');
  });
  it('RemarkCard: word + glyph, basis line, fix button; mapping to To fix / To consider', () => {
    const out = html(<RemarkCard kind="fix" title="Living room: too little daylight" basis="WT 2026 §53 ust. 2" fix={{ label: 'Enlarge window O2', onClick: () => undefined }} onShow={() => undefined}>Needs 1/8.</RemarkCard>);
    expect(out).toContain('To fix');
    expect(out).toContain('Basis: WT 2026 §53 ust. 2');
    expect(out).toContain('Enlarge window O2');
    expect(out).toContain('Show on the plan');
    expect(remarkKindOf('error')).toBe('fix');
    expect(remarkKindOf('warning', 'regulation')).toBe('fix');
    expect(remarkKindOf('warning', 'practice')).toBe('consider');
    expect(remarkKindOf('info')).toBe('consider');
  });
});

describe('default labels are English (kit string table), overridable', () => {
  it('replaces the former Polish defaults', () => {
    expect(html(<Pill onRemove={() => undefined}>x</Pill>)).toContain('aria-label="Remove"');
    expect(html(<Ribbon groups={[{ id: 'g', label: 'G', commands: [{ id: 'wall', label: 'Wall', icon: 'M0 0' }] }]} />)).toContain('role="toolbar" aria-label="Ribbon"');
    expect(html(<Pane title="Properties" onToggle={() => undefined}>x</Pane>)).toContain('aria-label="Collapse the pane"');
    expect(html(<Pane title="Properties" collapsed onToggle={() => undefined}>x</Pane>)).toContain('aria-label="Expand the pane: Properties"');
    const all = JSON.stringify(Object.values(KIT_STRINGS_EN).map(v => (typeof v === 'function' ? v(1 as never, '' as never, '' as never) : v)));
    expect(all).not.toMatch(/[ąćęłńóśźż]|Usuń|Zamknij|Wstążka|panel/i);
  });
  it('keeps the e2e hooks: data-testid="rcmd-<id>" on ribbon commands', () => {
    expect(html(<Ribbon groups={[{ id: 'g', label: 'G', commands: [{ id: 'wall', label: 'Wall', icon: 'M0 0' }] }]} />)).toContain('data-testid="rcmd-wall"');
    expect(html(<Ribbon overflow groups={[{ id: 'g', label: 'G', commands: [{ id: 'wall', label: 'Wall', icon: 'M0 0' }] }]} />)).toContain('data-testid="rcmd-wall"');
  });
  it('setKitStrings installs a translation; missing keys fall back to English', () => {
    setKitStrings({ remove: 'Usuń' });
    expect(html(<Pill onRemove={() => undefined}>x</Pill>)).toContain('aria-label="Usuń"');
    expect(html(<Pane title="P" onToggle={() => undefined}>x</Pane>)).toContain('aria-label="Collapse the pane"');
  });
});

describe('kit stylesheet', () => {
  const css = readFileSync(new URL('./kit.css', import.meta.url), 'utf8');
  const editors = readFileSync(new URL('../editors.css', import.meta.url), 'utf8');
  const rule = (sel: string) => { const i = css.indexOf(sel + ' {'); expect(i, sel).toBeGreaterThanOrEqual(0); return css.slice(i, css.indexOf('}', i)); };
  it('every form control and the secondary button draw their boundary with --control-border (ux-v2 §12)', () => {
    for (const sel of ['.ds-btn, .mh-editor .btn', '.ds-input, .ds-select', '.ds-search', '.ds-seg', '.ds-check__box', '.ds-chip', '.ds-iconbtn--outline, .mh-editor .icon-btn'])
      expect(rule(sel), sel).toContain('var(--control-border)');
    expect(rule('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')).toContain('--line-strong: var(--control-border)');
  });
  it('the legacy editor classes are aliases of the kit rules, and editors.css no longer defines them or copies token colours', () => {
    expect(css).toContain('.ds-btn--primary, .mh-editor .btn.primary {');
    expect(editors).not.toMatch(/\.mh-editor \.(btn|icon-btn)[^{]*\{[^}]*(border|background)/);   // only phone sizes remain
    expect(editors).not.toMatch(/--(canvas|surface|line|line-strong|ink|accent|accent-strong|accent-tint):#/i);
  });
  it('collapsed regions stay hidden (Details never shows a raw message on the surface)', () => {
    expect(css).toContain('.ds-disclosure__body[hidden] { display: none; }');
  });
});

describe('gallery (Settings › Design system)', () => {
  it('renders every kit component (snapshot for visual review)', () => {
    const out = html(createElement(KitGallery, { locale: 'en' }));
    for (const s of ['role="toolbar"', 'role="radiogroup"', 'role="tablist"', 'role="listbox"', 'ds-remark--fix', 'ds-state--error', 'ds-check__box', 'ds-disclosure', 'ds-number', 'ds-catalog']) expect(out, s).toContain(s);
    expect(out.replace(/></g, '>\n<')).toMatchSnapshot();   // one tag per line: reviewable diffs
  });
});
