// N1 regression (wave-2 acceptance): every registered editor type, mounted on a synthetic part (create() + its
// synthetic fixtures) inside a host loop that behaves like EditorHost: the editor publishes to the real chrome slot
// (shell/editor/v2/chromeSlot.ts); whenever the slot tells the host its shape changed, the host renders again, which
// renders the editor again. An editor + host pair that never settles is an update loop (React error #185 in the
// browser – Finishes / "Tile layout" crashed on open because it re-published an identical status every render).
//
// The suite has no DOM: the editor is rendered on the server and its effects are collected and run afterwards
// (the same technique as sdk/conformance.ts captureChrome). Hook state does not survive between server renders, so
// every effect runs on every round – the strictest case for a host. useEditorChrome keeps one published object per
// visible signature (useMemo); across server renders that memo is lost, so the harness compares v2 publications by
// signature, as the memo would.
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import type { EditorProps, LoadedComponent, ResolvedInputs } from '../../../sdk/types';
import type { EditorFrame, FrameRibbonGroup, FrameRibbonTab } from '../../../sdk/frame';
import { chromeSignature, type EditorChrome } from '../../../sdk/chrome';
import { BUILTIN_TYPES } from '../../../sdk/catalog';
import { computeContext } from '../../../sdk/compute';
import { loadParts } from '../../../sdk/parts';
import { createChromeSlot } from './chromeSlot';

type Dispatcher = Record<string, unknown> | null;
async function renderRunningEffects(el: unknown): Promise<void> {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');
  const holder = (React as unknown as { __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: Dispatcher } } })
    .__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
  const pending: (() => unknown)[] = [];
  let raw: Dispatcher = holder.current;
  const collect = (fn: () => unknown) => { pending.push(fn); };
  const wrap = (d: Dispatcher): Dispatcher => (d ? { ...d, useEffect: collect, useLayoutEffect: collect, useInsertionEffect: collect } : d);
  Object.defineProperty(holder, 'current', { configurable: true, enumerable: true, get: () => wrap(raw), set: (v: Dispatcher) => { raw = v; } });
  const err = console.error;
  console.error = () => undefined;
  try { renderToString(el as never); }
  finally { Object.defineProperty(holder, 'current', { configurable: true, enumerable: true, writable: true, value: raw }); }
  try { for (const fn of pending) { try { fn(); } catch { /* DOM-only effect */ } } } finally { console.error = err; }
}

const AT = '2026-01-01T00:00:00.000Z';
const project = (lc: LoadedComponent) => ({ workspace: { schema: 'myhouse.workspace/1' as const, id: lc.component.workspace, name: 'Demo', kind: 'sandbox' as const, units: { length: 'mm' as const, area: 'm2' as const, currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: { [lc.component.id]: lc } });

/** Host loop: returns the number of host renders until the slot stops reporting shape changes (Infinity = loop). */
async function hostRounds(Editor: unknown, base: Omit<EditorProps, 'frame'>, mode: 'basic' | 'pro'): Promise<number> {
  const slot = createChromeSlot(f => f());
  const key = 'ws/part';
  slot.use(key);
  let changes = 0;
  slot.subscribeShape(() => { changes++; });
  let v2sig = '';
  const frame: EditorFrame = {
    registerLifecycle: () => () => undefined,
    setRibbon: (tabs: FrameRibbonTab[], home: FrameRibbonGroup[] = []) => slot.setRibbon(key, tabs, home),
    setStatus: items => slot.setStatus(key, items),
    setChrome: (c: EditorChrome | null) => { const s = c ? chromeSignature(c) : ''; if (s === v2sig) return; v2sig = s; slot.setChrome(key, c); },
    setObjectAnchor: a => slot.setAnchor(key, a),
    highlight: [], readOnly: false, focusMode: false,
    prefs: { units: 'mm', density: 'comfortable', touch: false, keyboard: 'default' },
    beginInteraction: () => undefined, endInteraction: () => undefined, dispatchGrouped: () => undefined, notify: () => undefined,
    mode, openPane: () => undefined, report: () => undefined, onReveal: () => () => undefined,
  };
  const MAX = 12;
  for (let round = 1; round <= MAX; round++) {
    const before = changes;
    await renderRunningEffects(createElement(Editor as never, { ...base, frame } as never));
    if (round > 1 && changes === before) return round;   // the host re-rendered once and nothing changed: settled
  }
  return Infinity;
}

describe('every editor type settles inside the host (no update loop, N1)', () => {
  const types = BUILTIN_TYPES.filter(p => !!p.ui?.editor);
  it('covers every registered editor type', () => { expect(types.length).toBeGreaterThan(15); });
  for (const plugin of types) {
    it(plugin.manifest.id, async () => {
      const mod = await plugin.ui.editor();
      const targets: { name: string; component: LoadedComponent; inputs: ResolvedInputs }[] = [];
      try {
        const parts = plugin.definition.create({ workspace: 'loop', id: 'new', at: AT, author: 'owner' }, {});
        const blank = { component: { schema: 'myhouse.component/1', id: 'new', workspace: 'loop', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'New', parts: [], settings: {}, connectors: [], lifecycle: { created: { at: AT, by: 'owner' }, modified: { at: AT, by: 'owner' } } }, parts } as LoadedComponent;
        const loaded = loadParts(plugin, blank);
        targets.push({ name: 'new part', inputs: {} as ResolvedInputs, component: loaded.errors.length ? blank : { ...blank, parts: loaded.parts } });
      } catch { /* types without create() are covered by their fixtures */ }
      if (plugin.fixtures) for (const c of (await plugin.fixtures()).cases.slice(0, 2)) {
        const r = loadParts(plugin, c.component);   // the host migrates old part versions on load
        targets.push({ name: c.name, component: r.errors.length ? c.component : { ...c.component, parts: r.parts }, inputs: c.inputs as ResolvedInputs });
      }
      expect(targets.length, 'a synthetic part to mount').toBeGreaterThan(0);
      for (const tgt of targets) {
        const outputs: Record<string, unknown> = {};
        for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, tgt.component), tgt.component.parts, tgt.inputs); } catch { /* not needed */ } }
        const props = { component: tgt.component, status: undefined, inputs: tgt.inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined, project: project(tgt.component), blobUrl: (p: string) => p } as unknown as EditorProps;
        for (const mode of ['basic', 'pro'] as const) expect(await hostRounds(mod.default, props, mode).catch(e => { throw new Error(`${tgt.name}: ${e}`); }), `${plugin.manifest.id} / ${tgt.name} / ${mode}`).toBeLessThan(Infinity);
      }
    }, 60_000);
  }
});

describe('chrome slot: identical legacy publications do not re-render the host', () => {
  it('same ribbon / status → no shape change; the shown ribbon runs the latest handler', () => {
    const slot = createChromeSlot(f => f());
    slot.use('k');
    let changes = 0; slot.subscribeShape(() => { changes++; });
    const calls: string[] = [];
    const tab = (h: string): FrameRibbonTab[] => [{ id: 'cladding', label: 'Layout', groups: [{ id: 'g', label: 'G', commands: [{ id: 'fit', label: 'Fit', icon: 'M0 0', onClick: () => calls.push(h) }] }] }];
    slot.setRibbon('k', tab('first'), []); slot.setStatus('k', [{ id: 's', text: 'Option A' }]);
    expect(changes).toBe(2);
    for (let i = 0; i < 50; i++) { slot.setRibbon('k', tab(`render ${i}`), []); slot.setStatus('k', [{ id: 's', text: 'Option A' }]); }
    expect(changes).toBe(2);
    slot.shape().ribbon.tabs[0].groups[0].commands[0].onClick();
    expect(calls).toEqual(['render 49']);
    slot.setStatus('k', [{ id: 's', text: 'Option B' }]);
    expect(changes).toBe(3);
    slot.setRibbon('k', [], []);
    expect(changes).toBe(4);
  });
});
