// v2 editor frame (ux-v2 plan S2): legacy adapter mapping table, "no lost command" for every real editor, host
// limits, pane switcher, ribbon roles and keyboard, status bar live region, on-object toolbar placement, tool
// letters, Check pane grouping and Ctrl K publishing. Node only: markup via react-dom/server, keyboard via a small
// shallow renderer that drives the component's own hooks (same approach as sdk/ui/kit/kit.test.tsx).
import * as React from 'react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Problem } from '../../../core/model';
import type { EditorProps, LoadedComponent, ResolvedInputs } from '../../../sdk/types';
import type { FrameRibbonGroup, FrameRibbonTab } from '../../../sdk/frame';
import { chromeCommandIds, type ChromeCommand, type EditorChrome } from '../../../sdk/chrome';
import { BUILTIN_TYPES } from '../../../sdk/catalog';
import { captureChrome } from '../../../sdk/conformance';
import { computeContext } from '../../../sdk/compute';
import { adaptLegacy, legacyCommandIds, type LegacyLabels } from './legacyAdapter';
import { enforceLimits } from './chromeLimits';
import { PaneSwitcher, nextPane } from './PaneSwitcher';
import { clampPaneWidth, defaultPaneWidth } from './EditorFrameV2';
import { createPrefs } from '../../format';
import { RibbonV2 } from './RibbonV2';
import { StatusBar } from './StatusBar';
import { placeToolbar } from './ObjectToolbarLayer';
import { CheckPane, groupRemarks, remarkText } from './panes/CheckPane';
import { createToolKeys, toolKeyTarget, ariaKeys, displayKey } from './toolKeys';
import { createChromeSlot } from './chromeSlot';
import { chromeSignature, trampolined } from '../../../sdk/chrome';
import { chromeToActive } from '../../commandRegistry';

// ---------- shallow renderer (one component level, real hook state) ----------
type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
const internals = (React as unknown as { __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: unknown } } }).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
function shallow<P>(C: (p: P) => ReactNode, props: P) {
  const slots: unknown[] = []; let i = 0, tree: ReactNode = null; const current = props;
  const slot = <T,>(init: () => T): [number, T] => { const k = i++; if (!(k in slots)) slots[k] = init(); return [k, slots[k] as T]; };
  const dispatcher = {
    useState: <T,>(init: T | (() => T)) => { const [k, v] = slot(() => (typeof init === 'function' ? (init as () => T)() : init)); return [v, (n: T | ((p: T) => T)) => { slots[k] = typeof n === 'function' ? (n as (p: T) => T)(slots[k] as T) : n; render(); }]; },
    useRef: <T,>(v: T) => slot(() => ({ current: v }))[1], useId: () => slot(() => `:s${i}:`)[1],
    useMemo: <T,>(f: () => T) => f(), useCallback: <T,>(f: T) => f, useEffect: () => undefined, useLayoutEffect: () => undefined,
    useContext: (c: { _currentValue: unknown }) => c._currentValue,
  };
  function render() { i = 0; const prev = internals.ReactCurrentDispatcher.current; internals.ReactCurrentDispatcher.current = dispatcher; try { tree = C(current); } finally { internals.ReactCurrentDispatcher.current = prev; } }
  render();
  const all = (n: ReactNode, out: El[] = []): El[] => { if (Array.isArray(n)) n.forEach(x => all(x, out)); else if (n && typeof n === 'object' && 'props' in n) { out.push(n as El); all((n as El).props.children, out); } return out; };
  return { find(pred: (e: El) => boolean) { const e = all(tree).find(pred); if (!e) throw new Error('element not found'); return e; } };
}
const html = (el: ReactElement) => renderToStaticMarkup(el);
beforeAll(() => {
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
  const err = console.error.bind(console);
  vi.spyOn(console, 'error').mockImplementation((m: unknown, ...rest: unknown[]) => { if (!String(m).includes('useLayoutEffect does nothing on the server')) err(m, ...rest); });
});

const LABELS: LegacyLabels = { tools: 'Tools', insert: 'Insert', check: 'Check', moreTools: 'More tools', viewOptions: 'View options', notNow: 'Not now.', readOnly: 'Past version.', ready: 'Ready.' };
const icon = 'M4 4h16v16H4z';
const fc = (id: string, o: Partial<{ disabled: boolean; active: boolean; shortcut: string }> = {}) => ({ id, label: id.toUpperCase(), icon, onClick: () => undefined, ...o });
const group = (id: string, ids: string[]): FrameRibbonGroup => ({ id, label: id, commands: ids.map(x => fc(x)) });
const legacy = (tabs: FrameRibbonTab[], home: FrameRibbonGroup[], extra: Partial<Parameters<typeof adaptLegacy>[0]> = {}) =>
  adaptLegacy({ tabs, home, status: [], readOnly: false, labels: LABELS, props: { render: () => null }, canvasSummary: 'Plan', ...extra });

describe('legacy adapter – mapping table', () => {
  it('home groups → "Tools": 7 visible commands, the rest in "More tools"; groups become separators', () => {
    const c = legacy([], [group('draw', ['select', 'wall', 'room', 'opening']), group('modify', ['move', 'copy', 'rotate', 'mirror', 'array'])]);
    expect(c.tabs.map(t => t.label)).toEqual(['Tools']);
    const cmds = c.tabs[0].commands;
    expect(cmds.slice(0, 7).map(x => x.id)).toEqual(['select', 'wall', 'room', 'opening', 'move', 'copy', 'rotate']);
    expect(cmds[4].groupStart).toBe(true);
    expect(cmds[7]).toMatchObject({ kind: 'menu', label: 'More tools' });
    expect(cmds[7].items!.map(x => x.id)).toEqual(['mirror', 'array']);
  });
  it('insert → Insert, analyze → Check, own tab ids → own tabs, view → view bar "View options"', () => {
    const c = legacy([
      { id: 'plumbing', label: 'Plumbing', groups: [group('g', ['water', 'drain'])] },
      { id: 'insert', label: 'Wstaw', groups: [group('g', ['dimension', 'text'])] },
      { id: 'analyze', label: 'Analiza', groups: [group('g', ['heights-a'])] },
      { id: 'view', label: 'Widok', groups: [group('g', ['fit', 'snaps'])] },
    ], []);
    expect(c.tabs.map(t => [t.id, t.label])).toEqual([['plumbing', 'Plumbing'], ['insert', 'Insert'], ['check', 'Check']]);
    expect(c.viewBar?.items).toHaveLength(1);
    const v = c.viewBar!.items[0];
    expect(v.type === 'menu' && v.label).toBe('View options');
    expect(v.type === 'menu' && v.commands.map(x => x.id)).toEqual(['fit', 'snaps']);
  });
  it('more than 3 tabs: the extra commands join the last tab\'s "More tools" – nothing is lost', () => {
    const tabs = ['a', 'b', 'c', 'd'].map(x => ({ id: `bath-${x}`, label: x, groups: [group('g', [`${x}1`, `${x}2`])] }));
    const c = legacy(tabs, [group('home', ['select'])]);
    expect(c.tabs).toHaveLength(3);
    expect(chromeCommandIds(c)).toEqual(expect.arrayContaining(legacyCommandIds(tabs, [group('home', ['select'])])));
  });
  it('disabled commands get a reason; read-only disables everything with the read-only reason; status → hint + facts', () => {
    const c = legacy([], [{ id: 'g', label: 'g', commands: [fc('a', { disabled: true }), fc('b', { active: true, shortcut: 'W' })] }], { status: [{ id: 'h', text: 'Click to start a wall.' }, { id: 's', text: '1:50' }] });
    expect(c.tabs[0].commands[0].disabled).toEqual({ reason: 'Not now.' });
    expect(c.tabs[0].commands[1]).toMatchObject({ active: true, shortcut: 'W' });
    expect(c.status).toEqual({ hint: 'Click to start a wall.', facts: [{ id: 's', text: '1:50' }] });
    const ro = legacy([], [group('g', ['a'])], { readOnly: true });
    expect(ro.tabs[0].commands[0].disabled).toEqual({ reason: 'Past version.' });
    expect(legacy([], []).status.hint).toBe('Ready.');
  });
  it('host extras: Ctrl K commands land in `more`, templates in the Insert tab', () => {
    const more: ChromeCommand[] = [{ id: 'part.rename', label: 'Rename part…', icon, run: () => undefined }];
    const tpl: ChromeCommand[] = [{ id: 'tpl-bath', label: 'Bathroom for R07', icon, run: () => undefined }];
    const c = legacy([], [group('g', ['a'])], { more, insertExtras: tpl });
    expect(c.more?.map(x => x.id)).toEqual(['part.rename']);
    expect(c.tabs.find(t => t.id === 'insert')?.commands.map(x => x.id)).toEqual(['tpl-bath']);
  });
});

// every real editor: whatever it publishes through setRibbon is reachable in the adapted chrome AND in Ctrl K
describe('legacy adapter – no lost command in any real editor', () => {
  const project = (lc: LoadedComponent) => ({ workspace: { schema: 'myhouse.workspace/1' as const, id: lc.component.workspace, name: 'Demo', kind: 'sandbox' as const, units: { length: 'mm' as const, area: 'm2' as const, currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: { [lc.component.id]: lc } });
  for (const plugin of BUILTIN_TYPES.filter(p => p.manifest.maturity !== 'planned')) {
    it(plugin.manifest.id, async () => {
      const mod = await plugin.ui.editor();
      const cases = plugin.fixtures ? (await plugin.fixtures()).cases : [];
      let published = 0;
      for (const c of cases) {
        const outputs: Record<string, unknown> = {};
        for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, c.component), c.component.parts, c.inputs as ResolvedInputs); } catch { /* not needed */ } }
        const props = { component: c.component, status: undefined, inputs: c.inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined, project: project(c.component), blobUrl: (p: string) => p } as unknown as EditorProps;
        const cap = await captureChrome(mod.default, props, 'basic');
        if (cap.chrome || !cap.ribbon) continue;
        published++;
        const adapted = enforceLimits(legacy(cap.ribbon.tabs, cap.ribbon.home), 'More tools', 'View options');
        const ids = legacyCommandIds(cap.ribbon.tabs, cap.ribbon.home);
        expect(chromeCommandIds(adapted), `${plugin.manifest.id} / ${c.name}`).toEqual(expect.arrayContaining(ids));
        const palette = chromeToActive(adapted, 'en', { more: 'This part', object: 'More', view: 'View', check: 'Check' }).map(x => x.id);
        expect(palette, `${plugin.manifest.id} / ${c.name} in Ctrl K`).toEqual(expect.arrayContaining(ids));
        expect(adapted.tabs.length).toBeLessThanOrEqual(3);
        for (const t of adapted.tabs) expect(t.commands.filter(x => x.kind !== 'menu').length, t.id).toBeLessThanOrEqual(7);
      }
      // these editors publish their ribbon from an effect that runs without a DOM; the others are covered by e2e
      // (myhouse.floorplan declares v2 chrome since S3 – covered by types/floorplan/editor/chrome.test.tsx; myhouse.site since
      // S4b – types/site/ui/chrome.test.tsx; myhouse.model since S4a – types/model/editor/chrome.test.tsx)
      // (the interiors types – furnishing, kitchen, bathroom, lighting, plumbing – declare v2 chrome since S6a through
      // sdk/ui/interiors, covered by sdk/ui/interiors/interiors.test.tsx; no editor publishes a legacy ribbon any more)
      expect(published, 'no legacy ribbon left').toBe(0);
      if (process.env.V2_DEBUG) console.log(plugin.manifest.id, published);
    }, 30_000);
  }
});

describe('host limits (chromeLimits.enforceLimits)', () => {
  const cmd = (i: number): ChromeCommand => ({ id: `p.c${i}`, label: `C${i}`, icon, run: () => undefined });
  const base: EditorChrome = { tabs: [], panes: { props: { render: () => null } }, status: { hint: '' }, canvasSummary: 'x' };
  it('moves the overflow to "More tools", the object toolbar\'s More, View options and Ctrl K – nothing dropped', () => {
    const c = enforceLimits({
      ...base,
      tabs: [{ id: 't1', label: 'T1', commands: Array.from({ length: 9 }, (_, k) => cmd(k)) }, { id: 't2', label: 'T2', commands: [cmd(20)] }, { id: 't3', label: 'T3', commands: [cmd(30)] }, { id: 't4', label: 'T4', commands: [cmd(40)] }],
      trailing: [cmd(50), cmd(51)],
      objectToolbar: { label: 'Actions for: X', anchor: { x: 0, y: 0, width: 1, height: 1 }, actions: [60, 61, 62, 63, 64].map(cmd) },
      viewBar: { items: [1, 2, 3, 4, 5].map(i => ({ type: 'toggle' as const, id: `v${i}`, label: `V${i}`, on: false, onChange: () => undefined })) },
    }, 'More tools', 'View options');
    expect(c.tabs).toHaveLength(3);
    expect(c.tabs[0].commands).toHaveLength(8);
    expect(c.tabs[0].commands[7]).toMatchObject({ kind: 'menu', label: 'More tools' });
    expect(c.tabs[2].commands.map(x => x.id)).toEqual(['p.c30', 'p.c40']);
    expect(c.trailing).toHaveLength(1); expect(c.more?.map(x => x.id)).toEqual(['p.c51']);
    expect(c.objectToolbar?.actions).toHaveLength(4); expect(c.objectToolbar?.more?.map(x => x.id)).toEqual(['p.c64']);
    expect(c.viewBar?.items).toHaveLength(4); expect(c.viewBar?.items[3]).toMatchObject({ type: 'menu', label: 'View options' });
    for (const i of [0, 8, 20, 30, 40, 50, 51, 60, 64]) expect(chromeCommandIds(c)).toContain(`p.c${i}`);
  });
});

describe('pane switcher', () => {
  const panes = [{ id: 'props' as const, label: 'Properties' }, { id: 'check' as const, label: 'Check (2)' }, { id: 'comments' as const, label: 'Comments' }];
  it('one pane at a time; the open pane is aria-expanded and controls the pane; clicking it collapses', () => {
    const h = html(<PaneSwitcher panes={panes} open="check" onChange={() => undefined} paneId="P" label="Panes" />);
    expect(h).toContain('role="toolbar"'); expect(h).toContain('aria-orientation="vertical"'); expect(h).toContain('aria-label="Panes"');
    expect((h.match(/aria-expanded="true"/g) ?? []).length).toBe(1);
    expect(h).toMatch(/aria-expanded="true" aria-controls="P"[^>]*>.*?Check \(2\)/);
    expect(nextPane('check', 'check')).toBeNull();
    expect(nextPane('check', 'props')).toBe('props');
    expect(nextPane(null, 'comments')).toBe('comments');
  });
  it('labels are words next to icons (no icon-only buttons)', () => {
    const h = html(<PaneSwitcher panes={panes} open={null} onChange={() => undefined} paneId="P" label="Panes" />);
    for (const p of panes) expect(h).toContain(`<span>${p.label}</span>`);
  });
});

describe('ribbon', () => {
  const tabs = [
    { id: 'draw', label: 'Draw', commands: [
      { id: 'fp.select', label: 'Select', icon, kind: 'tool' as const, shortcut: 'v', active: true, run: () => undefined },
      { id: 'fp.wall', label: 'Wall', icon, kind: 'tool' as const, shortcut: 'W', active: false, run: () => undefined },
      { id: 'fp.more', label: 'More tools', icon, kind: 'menu' as const, groupStart: true, items: [{ id: 'fp.move', label: 'Move', icon, run: () => undefined }] },
    ] },
    { id: 'check', label: 'Check', commands: [{ id: 'fp.rules', label: 'Check regulations', icon, disabled: { reason: 'Draw a room first.' } }] },
  ];
  const props = (o: Partial<Parameters<typeof RibbonV2>[0]> = {}) => ({
    tabs, activeTab: 'draw', onTab: () => undefined, locale: 'en' as const, mode: 'basic' as const, onMode: () => undefined,
    undo: { run: () => undefined }, redo: { run: () => undefined, reason: 'Nothing to redo in this part.' },
    labels: { ribbon: 'Ribbon', tabs: 'Ribbon tabs', mode: 'Working mode', basic: 'Basic', pro: 'Pro', undo: 'Undo', redo: 'Redo', undoRedo: 'Undo and redo' }, ...o,
  });
  it('tablist + tabpanel + labelled toolbar; tools pressed with letters; Undo / Redo; Basic | Pro radiogroup', () => {
    const h = html(<RibbonV2 {...props()} />);
    expect(h).toContain('role="tablist"'); expect(h).toContain('aria-label="Ribbon tabs"');
    expect(h).toMatch(/role="tab" aria-selected="true"[^>]*>Draw</);
    expect(h).toContain('role="tabpanel"'); expect(h).toMatch(/role="toolbar" aria-label="Draw"/);
    expect(h).toMatch(/data-testid="rcmd-select"[^>]*aria-pressed="true"[^>]*aria-keyshortcuts="V"/);
    expect(h).toContain('data-testid="rcmd-more"'); expect(h).toContain('aria-haspopup="menu"');
    expect(h).toMatch(/data-testid="rcmd-redo"[^>]*aria-disabled="true"/); expect(h).toContain('Nothing to redo in this part.');
    expect(h).toContain('role="radiogroup"'); expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>Basic/);
  });
  it('host-canvas density: tabs, commands, Undo / Redo and Basic | Pro share ONE ribbon row (tablist before its tabpanel)', () => {
    const h = html(<RibbonV2 {...props()} />);
    expect(h.match(/class="ev2-ribbon__bar"/g)).toHaveLength(1);
    const bar = h.slice(h.indexOf('ev2-ribbon__bar'));
    const at = (needle: string) => { const i = bar.indexOf(needle); expect(i, needle).toBeGreaterThan(-1); return i; };
    expect(at('role="tablist"')).toBeLessThan(at('role="tabpanel"'));
    expect(at('role="tabpanel"')).toBeLessThan(at('data-testid="rcmd-undo"'));
    expect(at('data-testid="rcmd-undo"')).toBeLessThan(at('role="radiogroup"'));
    expect(h).not.toContain('ev2-ribbon__tabs');
  });
  it('m-n: no tabs and no trailing command → one slim row (Undo / Redo + Basic | Pro), no empty command band', () => {
    const h = html(<RibbonV2 {...props({ tabs: [] })} />);
    expect(h).toContain('is-slim');
    expect(h).not.toContain('ev2-ribbon__row');
    expect(h).toContain('data-testid="rcmd-undo"'); expect(h).toContain('role="radiogroup"');
  });
  it('a disabled command keeps focus and carries its reason (tooltip + description)', () => {
    const h = html(<RibbonV2 {...props({ activeTab: 'check' })} />);
    expect(h).toMatch(/data-testid="rcmd-rules"[^>]*aria-disabled="true"[^>]*title="Draw a room first."/);
    expect(h).toContain('<span class="ds-sr">. Draw a room first.</span>');
  });
  it('arrow keys move between tabs and select them (Home / End jump)', () => {
    const onTab = vi.fn();
    const r = shallow(RibbonV2, props({ onTab }));
    const list = r.find(e => e.props.role === 'tablist');
    const ev = (key: string) => ({ key, preventDefault: vi.fn() });
    (list.props.onKeyDown as (e: unknown) => void)(ev('ArrowRight')); expect(onTab).toHaveBeenLastCalledWith('check');
    (list.props.onKeyDown as (e: unknown) => void)(ev('End')); expect(onTab).toHaveBeenLastCalledWith('check');
    (list.props.onKeyDown as (e: unknown) => void)(ev('ArrowLeft')); expect(onTab).toHaveBeenLastCalledWith('check');   // wraps from the first tab
  });
});

describe('status bar', () => {
  it('both sides are polite live regions; a report replaces the hint and offers Undo', () => {
    const h = html(<StatusBar label="Status bar" hint="Selected: Living room." report={null} undoLabel="Undo" facts={[{ id: 's', text: '1:50' }]} units="Units: mm" />);
    expect(h).toMatch(/<footer[^>]*aria-label="Status bar"/);
    expect((h.match(/role="status" aria-live="polite"/g) ?? []).length).toBe(2);
    expect(h).toContain('Selected: Living room.'); expect(h).toContain('Units: mm'); expect(h).toContain('1:50');
    const r = html(<StatusBar label="Status bar" hint="Selected: Living room." report={{ id: 1, text: 'Window O2 enlarged', undo: () => undefined }} undoLabel="Undo" facts={[]} units="Units: mm" />);
    expect(r).toContain('Window O2 enlarged'); expect(r).toContain('>Undo</button>'); expect(r).not.toContain('Selected: Living room.');
  });
});

describe('on-object toolbar placement and tool letters', () => {
  it('centres above the selection, flips below at the top edge and stays inside the canvas box', () => {
    expect(placeToolbar({ x: 400, y: 300, width: 100, height: 50 }, 200, 40, 1000, 800)).toEqual({ left: 350, top: 252, flipped: false });
    expect(placeToolbar({ x: 400, y: 10, width: 100, height: 50 }, 200, 40, 1000, 800)).toMatchObject({ top: 68, flipped: true });
    expect(placeToolbar({ x: 980, y: 300, width: 10, height: 10 }, 200, 40, 1000, 800).left).toBe(792);
    expect(placeToolbar({ x: 0, y: 300, width: 10, height: 10 }, 200, 40, 1000, 800).left).toBe(8);
     // acceptance-5 minor 9: never over the zoom bar; a tall selection (room) gets the toolbar beside it, not on it
    const zoom = { x: 0, y: 740, width: 380, height: 52 };
    const p = placeToolbar({ x: 100, y: 700, width: 60, height: 20 }, 300, 40, 1000, 800, [zoom]);
    expect(p.top + 40 <= 700 || p.left >= 380).toBe(true);
    const room = placeToolbar({ x: 100, y: 20, width: 200, height: 760 }, 300, 40, 1000, 800);
    expect(room.left).toBeGreaterThanOrEqual(300);
  });
  it('maps a letter to an enabled tool, including tools inside a menu', () => {
    const c: EditorChrome = { tabs: [{ id: 't', label: 'T', commands: [
      { id: 'a.select', label: 'Select', icon, kind: 'tool', shortcut: 'V', run: () => undefined },
      { id: 'a.more', label: 'More', icon, kind: 'menu', items: [{ id: 'a.move', label: 'Move', icon, kind: 'tool', shortcut: 'M', run: () => undefined }] },
      { id: 'a.wall', label: 'Wall', icon, kind: 'tool', shortcut: 'W', disabled: { reason: 'no' } },
    ] }], panes: { props: { render: () => null } }, status: { hint: '' }, canvasSummary: 'x' };
    const k = createToolKeys(() => 'default');
    const ev = (key: string, o = {}) => ({ key, ...o });
    expect(k.handle(c, ev('v'), 0)?.id).toBe('a.select');
    expect(k.handle(c, ev('m'), 10)?.id).toBe('a.move');
    expect(k.handle(c, ev('w'), 20)).toBeNull();
    expect(k.handle(c, ev('v', { ctrlKey: true }), 30)).toBeNull();
  });
  it('binds keyboard-scheme actions: single keys, Ctrl chords, Space and sequences (AutoCAD-like "W A")', () => {
    const c: EditorChrome = { tabs: [{ id: 't', label: 'T', commands: [
      { id: 'a.select', label: 'Select', icon, kind: 'tool', action: 'tool.select', run: () => undefined },
      { id: 'a.wall', label: 'Wall', icon, kind: 'tool', action: 'tool.wall', run: () => undefined },
      { id: 'a.dim', label: 'Dimension', icon, kind: 'tool', action: 'tool.dimension', run: () => undefined },
    ] }], panes: { props: { render: () => null } }, status: { hint: '' }, canvasSummary: 'x' };
    const d = createToolKeys(() => 'default');
    expect(d.handle(c, { key: 'w' }, 0)?.id).toBe('a.wall');
    expect(d.handle(c, { key: 'd', ctrlKey: true }, 5000)?.id).toBe('a.dim');
    const su = createToolKeys(() => 'sketchup');
    expect(su.handle(c, { key: ' ' }, 0)?.id).toBe('a.select');
    const ac = createToolKeys(() => 'autocad');
    expect(ac.handle(c, { key: 'w' }, 0)).toBeNull();            // waits for the second key
    expect(ac.handle(c, { key: 'a' }, 100)?.id).toBe('a.wall');
    expect(displayKey({ action: 'tool.wall' }, 'autocad')).toBe('W A');
    expect(displayKey({ shortcut: 'w' })).toBe('W');
    expect(ariaKeys('W A')).toBeUndefined(); expect(ariaKeys('Ctrl+D')).toBe('Control+D'); expect(ariaKeys('Delete / Backspace')).toBe('Delete Backspace');
  });
  it('tool keys never fire while typing, inside the on-object toolbar / view bar, or after the editor handled the key', () => {
    const el = (sel: string | null) => ({ closest: (q: string) => (sel && q.includes(sel) ? {} : null) });
    expect(toolKeyTarget({ defaultPrevented: false, target: el(null) as never })).toBe(true);
    expect(toolKeyTarget({ defaultPrevented: true, target: el(null) as never })).toBe(false);
    for (const sel of ['input', '.ev2-ot', '.ev2-viewbar']) expect(toolKeyTarget({ defaultPrevented: false, target: el(sel) as never })).toBe(false);
  });
});

describe('Check pane', () => {
  const p = (id: string, severity: Problem['severity'], extra: Partial<Problem> = {}): Problem => ({ id, severity, component: 'plan', message: `${id} message`, ...extra });
  const problems = [
    p('i1', 'info'), p('w1', 'warning', { basis: { kind: 'practice', label: '' } }), p('e1', 'error', { urn: 'w/plan#O2', basis: { kind: 'regulation', label: 'WT 2026 §53 ust. 2' }, fix: { label: 'Enlarge window O2', command: { id: '', at: '', author: 'owner', type: 'fp.x', target: 'w/plan', payload: {} } } }),
    p('w2', 'warning', { source: { label: 'WT 2026 §74', rule: 'wt26.door' } }), p('x', 'error', { component: 'other' }),
  ];
  it('To fix = error/warning with a regulation (or no) basis; To consider = info or good practice', () => {
    const r = groupRemarks(problems, 'plan');
    expect(r.fix.map(x => x.id)).toEqual(['e1', 'w2']);
    expect(r.consider.map(x => x.id)).toEqual(['w1', 'i1']);
  });
  it('Problem.text wins over message; a first line break splits title and explanation', () => {
    expect(remarkText(p('a', 'error', { text: { en: 'Living room: too little daylight\nWindows 1:11, need 1:8.', pl: 'Salon' } }), 'en')).toEqual({ title: 'Living room: too little daylight', body: 'Windows 1:11, need 1:8.' });
    expect(remarkText(p('a', 'error', { text: { en: 'EN', pl: 'PL' } }), 'pl').title).toBe('PL');
    expect(remarkText(p('a', 'error'), 'en').title).toBe('a message');
  });
  it('cards show the word, basis line, fix button and Show; Pro adds the rule id', () => {
    const labels = { none: 'No remarks.', practice: 'good practice, not a rule', rule: (id: string) => `Rule: ${id}`, verify: 'Check on site.', show: (n: string) => `Show ${n}`, actions: 'Check' };
    const props = { problems, component: 'plan', locale: 'en' as const, readOnly: false, elementName: (x: Problem) => x.urn?.split('#')[1], onFix: () => undefined, onShow: () => undefined, labels };
    const h = html(<CheckPane {...props} mode="basic" />);
    expect(h.indexOf('To fix')).toBeLessThan(h.indexOf('To consider'));
    expect(h).toContain('Basis: WT 2026 §53 ust. 2'); expect(h).toContain('Basis: good practice, not a rule');
    expect(h).toContain('data-testid="fix-e1"'); expect(h).toContain('Show O2'); expect(h).toContain('O2: e1 message');
    expect(h).not.toContain('Rule: wt26.door');
    expect(html(<CheckPane {...props} mode="pro" />)).toContain('Rule: wt26.door');
    expect(html(<CheckPane {...props} problems={[]} mode="basic" />)).toContain('No remarks.');
  });
});

describe('Ctrl K publishing (chromeToActive)', () => {
  it('flattens menus, keeps reasons, and the ribbon wins over duplicates in `more`', () => {
    const c: EditorChrome = {
      tabs: [{ id: 't', label: 'Draw', commands: [{ id: 'a.wall', label: 'Wall', icon, run: () => undefined }, { id: 'a.more', label: 'More tools', icon, kind: 'menu', items: [{ id: 'a.move', label: 'Move', icon, disabled: { reason: 'Select something.' } }] }] }],
      panes: { props: { render: () => null } }, status: { hint: '' }, canvasSummary: 'x',
      more: [{ id: 'a.wall', label: 'Wall again', icon, run: () => undefined }, { id: 'part.text', label: 'Edit as text', icon, run: () => undefined, keywords: ['yaml'] }],
    };
    const a = chromeToActive(c, 'en', { more: 'This part', object: 'More', view: 'View', check: 'Check' });
    expect(a.map(x => [x.id, x.group])).toEqual([['a.wall', 'Draw'], ['a.move', 'Draw › More tools'], ['part.text', 'This part']]);
    expect(a[1]).toMatchObject({ disabled: true, reason: 'Select something.' });
    expect(a[2].keywords).toEqual(['yaml']);
  });
});

// keep createElement referenced for JSX in older TS settings
void createElement;

describe('chrome slot – publications tagged by part', () => {
  const ch = (hint: string): EditorChrome => ({ tabs: [{ id: 't', label: 'T', commands: [] }], panes: { props: { render: () => null } }, status: { hint }, canvasSummary: hint });
  it('switching between two parts of one type keeps the new part\'s chrome and ribbon whatever the effect order', () => {
    const s = createChromeSlot(f => f());
    s.use('w/plan-a');
    s.setChrome('w/plan-a', ch('A')); s.setRibbon('w/plan-a', [{ id: 'x', label: 'X', groups: [] }], []);
    expect(s.shape().chrome?.status.hint).toBe('A');
    // part B of the same type: the new frame publishes BEFORE the host selects the part (child effects first) …
    s.setChrome('w/plan-b', ch('B')); s.setRibbon('w/plan-b', [{ id: 'y', label: 'Y', groups: [] }], []);
    s.use('w/plan-b');
    expect(s.shape().chrome?.status.hint).toBe('B');
    expect(s.shape().ribbon.tabs.map(x => x.id)).toEqual(['y']);
    // … and the old frame's late clear (unmount) or publication is ignored
    s.setChrome('w/plan-a', null); s.setRibbon('w/plan-a', [], []);
    expect(s.shape().chrome?.status.hint).toBe('B');
    expect(s.shape().ribbon.tabs.map(x => x.id)).toEqual(['y']);
  });
  it('the same object again only ticks the pane; a new object changes the shape; anchors are coalesced per frame', () => {
    const frames: (() => void)[] = [];
    const s = createChromeSlot(f => { frames.push(f); });
    s.use('k');
    let shapes = 0, ticks = 0, anchors = 0;
    s.subscribeShape(() => shapes++); s.subscribeTick(() => ticks++); s.subscribeAnchor(() => anchors++);
    const a = ch('A');
    s.setChrome('k', a); s.setChrome('k', a); s.setChrome('k', a);
    expect([shapes, ticks]).toEqual([1, 3]);
    s.setAnchor('k', { x: 1, y: 1, width: 1, height: 1 }); s.setAnchor('k', { x: 2, y: 2, width: 1, height: 1 });
    expect(frames).toHaveLength(1); frames[0]();
    expect(anchors).toBe(1); expect(s.anchor()?.x).toBe(2);
  });
});

describe('useEditorChrome publishing (signature + trampolines)', () => {
  it('handlers resolve the latest declaration; the signature ignores new closures but sees visible changes', () => {
    let n = 0;
    const make = (k: number, disabled = false): EditorChrome => ({
      tabs: [{ id: 't', label: 'T', commands: [{ id: 'a.inc', label: 'Add', icon, run: () => { n = k; }, ...(disabled ? { disabled: { reason: 'no' } } : {}) }] }],
      viewBar: { items: [{ type: 'toggle', id: 'g', label: 'Grid', on: false, onChange: v => { n = v ? 100 + k : -k; } }], zoom: { percent: 100, zoomIn: () => { n = 1000 + k; }, zoomOut: () => undefined, fit: () => undefined } },
      panes: { props: { render: () => `props ${k}` } }, status: { hint: 'h' }, canvasSummary: 's',
    });
    let latest = make(1);
    const pub = trampolined(() => latest);
    expect(chromeSignature(make(1))).toBe(chromeSignature(make(2)));
    expect(chromeSignature(make(1))).not.toBe(chromeSignature(make(1, true)));
    latest = make(2);
    pub.tabs[0].commands[0].run!(); expect(n).toBe(2);
    const v = pub.viewBar!.items[0]; if (v.type === 'toggle') v.onChange(true); expect(n).toBe(102);
    pub.viewBar!.zoom!.zoomIn(); expect(n).toBe(1002);
    expect(pub.panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' })).toBe('props 2');
  });
});

describe('host-canvas density – pane width (E02-F01-S02)', () => {
  it('defaults to 20.5 % of the window between 260 and 320 px; the splitter clamps to 260–640', () => {
    expect(defaultPaneWidth(1440)).toBe(295);
    expect(defaultPaneWidth(1280)).toBe(262);
    expect(defaultPaneWidth(1024)).toBe(260);
    expect(defaultPaneWidth(1920)).toBe(320);
    expect(clampPaneWidth(100)).toBe(260); expect(clampPaneWidth(900)).toBe(640); expect(clampPaneWidth(333.4)).toBe(333);
  });
  it('the canvas keeps ≥ 60 % (pane open) / ≥ 80 % (closed) of 1440×900 with the layout tokens', async () => {
    const { LAYOUT } = await import('../../../sdk/ui/kit');
    const h = 900 - LAYOUT.topbarH - LAYOUT.ribbonH - LAYOUT.statusBarH;
    const w = 1440 - LAYOUT.railWEditor - LAYOUT.paneSwitcherW;
    expect((w * h) / (1440 * 900)).toBeGreaterThanOrEqual(0.8);
    expect(((w - defaultPaneWidth(1440)) * h) / (1440 * 900)).toBeGreaterThanOrEqual(0.6);
  });
  it('opening / closing a pane never stores a width: only the splitter does (per user, per editor type)', () => {
    const mem = new Map<string, string>();
    const prefs = createPrefs({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); } });
    prefs.setPane('myhouse.floorplan', { open: false });
    expect(prefs.get().panes['myhouse.floorplan']).toEqual({ open: false });
    prefs.setPane('myhouse.floorplan', { width: 400 });
    expect(prefs.get().panes['myhouse.floorplan']).toEqual({ open: false, width: 400 });
    expect(JSON.parse(mem.get('myhouse.shell.prefs')!).panes['myhouse.floorplan'].width).toBe(400);
  });
});
