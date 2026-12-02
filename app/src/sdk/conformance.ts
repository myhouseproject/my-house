// Plugin conformance kit (backlog E38-F01-S01, system-design §6.4). Framework-agnostic: returns a report;
// app/src/sdk/conformance.test.ts runs it for EVERY registered type, and the scaffold test for a new type.
//
// Checks: manifest + cross references valid · create() output parses every part schema · part migration
// chains complete and fixture parts at old versions migrate · every command has examples, its payloads pass the
// schema, apply is pure (frozen input not mutated, same input → same output) and its result passes the part
// schemas · compute is deterministic (run twice, deep-equal) and does not read the clock or randomness ·
// fixture outputs have the declared contract shape / equal the expected payload · checks and measures run ·
// the editor module resolves to a component and renders every fixture (SSR smoke test, pl + en) · editor contract
// (ux-v2 S2): an editor that declares its chrome (frame.setChrome / useEditorChrome) meets the limits of
// sdk/chrome.ts, exposes the same commands in Basic and Pro and shows ≤ 6 fields in the Basic Properties main tier.
import type { z } from 'zod';
import type { ApplyContext, ComponentTypePlugin, EditorProps, Json, LoadedComponent, Parts, ResolvedInputs } from './types';
import { examplesOf } from './define';
import { clone, deepEqual, deepFreeze, stableStringify } from './json';
import { pluginProblems } from './manifest';
import { loadParts, partSchemaId, validateParts } from './parts';
import { computeContext } from './compute';
import { contracts } from '../contracts/index';

export interface CheckResult { check: string; ok: boolean; detail?: string }
export interface ConformanceReport { type: string; ok: boolean; results: CheckResult[] }
export interface ConformanceOptions {
  /** Contract schema for a ref – defaults to the real registry in app/src/contracts. An unknown contract fails. */
  contractSchema?: (ref: string) => z.ZodTypeAny | undefined;
  /** Skip importing the editor module (e.g. environments without the editor's runtime deps). */
  skipEditor?: boolean;
}

import { REQUIRED_INPUT_ALLOWLIST, STANDALONE_COMPUTE_ALLOWLIST } from './conformance-required-inputs';
import { CHROME_LIMITS, chromeCommandIds, chromeCommands, chromeProblems, type EditorChrome } from './chrome';
import type { EditorFrame, FrameRibbonGroup, FrameRibbonTab } from './frame';
import { authoringOf } from './authoring';
const AT = '2026-01-01T12:00:00Z';

/** Run fn with Date.now / new Date() / Math.random / performance.now throwing – purity guard for compute. */
function withPurityGuard<T>(fn: () => T): T {
  const RealDate = Date, realRandom = Math.random, realNow = Date.now;
  const forbid = (what: string) => () => { throw new Error(`impure: ${what} used in compute/apply`); };
  const Guarded = new Proxy(RealDate, {
    construct(target, args) { if (!args.length) forbid('new Date()')(); return Reflect.construct(target, args); },
    apply() { return forbid('Date()')(); },
    get(target, key) { return key === 'now' ? forbid('Date.now()') : Reflect.get(target, key); },
  });
  const g = globalThis as { Date: DateConstructor };
  g.Date = Guarded as DateConstructor; Math.random = forbid('Math.random()'); Date.now = forbid('Date.now()');
  try { return fn(); } finally { g.Date = RealDate; Math.random = realRandom; RealDate.now = realNow; }
}

function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }

export async function runConformance(plugin: ComponentTypePlugin, opts: ConformanceOptions = {}): Promise<ConformanceReport> {
  const results: CheckResult[] = [];
  const pass = (check: string, detail?: string) => results.push({ check, ok: true, ...(detail ? { detail } : {}) });
  const fail = (check: string, detail: string) => results.push({ check, ok: false, detail });
  const contract = opts.contractSchema ?? ((ref: string) => contracts.resolve(ref)?.schema);
  const id = plugin.manifest?.id ?? '(no id)';

  // 1. manifest and cross references
  const problems = pluginProblems(plugin);
  if (problems.length) fail('manifest', problems.join('\n')); else pass('manifest');

  // 2. create() output parses every part schema
  const created = (() => {
    try {
      const parts = plugin.definition.create({ workspace: 'conformance', id: 'new', at: AT, author: 'owner' }, {});
      const errs = validateParts(plugin, parts);
      const extra = Object.keys(parts).filter(p => !(p in plugin.definition.parts));
      if (extra.length) errs.push(`create() returned undeclared parts: ${extra.join(', ')}`);
      const sem = plugin.definition.validate?.(parts).filter(p => p.severity === 'error') ?? [];
      errs.push(...sem.map(p => `validate(): ${p.message}`));
      if (errs.length) fail('create', errs.join('\n')); else pass('create');
      return parts;
    } catch (e) { fail('create', errText(e)); return null; }
  })();

  // fixtures (synthetic) + a blank component from create()
  let cases: { name: string; component: LoadedComponent; inputs: ResolvedInputs; expected?: Record<string, unknown> }[] = [];
  try { cases = plugin.fixtures ? (await plugin.fixtures()).cases : []; } catch (e) { fail('fixtures', errText(e)); }
  if (plugin.manifest.maturity !== 'planned' && !cases.length) fail('fixtures', 'non-planned types must ship at least one synthetic fixture case');

  // 3. migrations: chain completeness + every fixture loads (migrating old part versions)
  const migrationErrors: string[] = [];
  for (const [path, decl] of Object.entries(plugin.definition.parts)) {
    for (let v = 1; v < decl.version; v++) if (!decl.migrate?.[v]) migrationErrors.push(`${path}: missing migrate[${v}] (${partSchemaId(path, v)} → ${partSchemaId(path, v + 1)})`);
    for (const k of Object.keys(decl.migrate ?? {})) if (Number(k) >= decl.version || Number(k) < 1) migrationErrors.push(`${path}: migrate[${k}] outside 1..${decl.version - 1}`);
  }
  const loaded: typeof cases = [];
  for (const c of cases) {
    const r = loadParts(plugin, c.component);
    if (r.errors.length) migrationErrors.push(`fixture "${c.name}": ${r.errors.join('; ')}`);
    else loaded.push({ ...c, component: { ...c.component, parts: r.parts } });
  }
  if (migrationErrors.length) fail('migrations', migrationErrors.join('\n'));
  else pass('migrations', loaded.some((c, i) => !deepEqual(c.component.parts, cases[i]?.component.parts)) ? 'old fixture versions migrated' : undefined);

  const blank: LoadedComponent | null = created ? {
    component: { schema: 'myhouse.component/1', id: 'new', workspace: 'conformance', type: { id, version: plugin.manifest.version }, name: 'new', parts: [], settings: {}, connectors: [],
      lifecycle: { created: { at: AT, by: 'owner' }, modified: { at: AT, by: 'owner' } } },
    parts: created,
  } : null;
  const subjects: LoadedComponent[] = [...loaded.map(c => c.component), ...(blank ? [blank] : [])];

  // 4. commands: examples, schema, purity, result schema, describe
  for (const cmd of plugin.commands) {
    const name = `command ${cmd.type}`;
    const examples = examplesOf(cmd);
    if (!examples) { fail(name, 'no examples – use defineCommand({ examples }) so the kit can exercise the command'); continue; }
    const errs: string[] = []; let ran = 0;
    for (const s of subjects) {
      let payloads: unknown[] = [];
      try { payloads = examples(s.parts); } catch (e) { errs.push(`examples(): ${errText(e)}`); continue; }
      for (const payload of payloads) {
        const parsed = cmd.schema.safeParse(payload);
        if (!parsed.success) { errs.push(`example ${stableStringify(payload)} fails the schema: ${parsed.error.issues[0]?.message}`); continue; }
        const ctx: ApplyContext = { component: s.component, at: AT, author: 'owner' };
        try {
          const input = deepFreeze(clone(s.parts));
          const a = withPurityGuard(() => cmd.apply(ctx, input, clone(parsed.data) as never));
          const b = withPurityGuard(() => cmd.apply(ctx, deepFreeze(clone(s.parts)), clone(parsed.data) as never));
          if (!deepEqual(a, b)) errs.push(`apply is not deterministic for ${stableStringify(payload)}`);
          const bad = validateParts(plugin, a.parts as Parts);
          if (bad.length) errs.push(`result fails part schemas: ${bad.join('; ')}`);
          ran++;
        } catch (e) {
          const msg = errText(e);
          if (/impure|read only|read-only|not extensible|Cannot assign|Cannot add|Cannot delete/i.test(msg)) errs.push(`apply mutates input or is impure: ${msg}`);
          // otherwise: a domain rejection (e.g. unknown id in a blank component) – acceptable
        }
      }
    }
    for (const l of ['pl', 'en'] as const) {
      try { const ex = subjects.flatMap(s => { try { return examples(s.parts); } catch { return []; } })[0]; if (ex !== undefined && !cmd.describe(cmd.schema.parse(ex), l).trim()) errs.push(`describe(${l}) is empty`); }
      catch (e) { errs.push(`describe(${l}): ${errText(e)}`); }
    }
    if (!ran) errs.push('no example applied successfully to any fixture or blank component');
    if (errs.length) fail(name, errs.join('\n')); else pass(name, `${ran} application(s)`);
  }

  // 5. compute: deterministic, pure, declared shape, expected payloads; checks and measures run
  const outPorts = new Map(plugin.manifest.ports.outputs.map(o => [o.name, o]));
  for (const c of loaded) {
    const errs: string[] = [];
    const ctx = computeContext(plugin, c.component);
    const outputs: Record<string, unknown> = {};
    for (const [port, def] of Object.entries(plugin.outputs)) {
      try {
        const a = withPurityGuard(() => def.compute(ctx, deepFreeze(clone(c.component.parts)), deepFreeze(clone(c.inputs))));
        const b = withPurityGuard(() => def.compute(ctx, deepFreeze(clone(c.component.parts)), deepFreeze(clone(c.inputs))));
        if (a instanceof Promise) { errs.push(`${port}: compute must be synchronous in R0`); continue; }
        if (!deepEqual(a, b)) errs.push(`${port}: compute is not deterministic`);
        // E-R9: undefined = "no output yet" – allowed, not validated
        if (a === undefined) { outputs[port] = a; continue; }
        if (stableStringify(JSON.parse(JSON.stringify(a ?? null))) !== stableStringify(a ?? null)) errs.push(`${port}: payload is not plain JSON`);
        outputs[port] = a;
        const ref = outPorts.get(port)?.contract;
        const shape = ref ? contract(ref) : undefined;
        if (!shape) errs.push(`${port}: contract ${ref ?? '(none)'} is not registered – the output cannot be validated`);
        else { const r = shape.safeParse(a); if (!r.success) errs.push(`${port}: payload does not match ${ref}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`); }
        if (c.expected && port in c.expected && !deepEqual(a, c.expected[port])) errs.push(`${port}: differs from the expected fixture payload`);
      } catch (e) { errs.push(`${port}: ${errText(e)}`); }
    }
    for (const chk of plugin.checks ?? []) {
      try { const ps = withPurityGuard(() => chk.run(ctx, c.component.parts, outputs)); if (!Array.isArray(ps)) errs.push(`check ${chk.id} did not return an array`); }
      catch (e) { errs.push(`check ${chk.id}: ${errText(e)}`); }
    }
    for (const m of plugin.measures ?? []) {
      if (!outPorts.has(m.port)) { errs.push(`measure ${m.id}: unknown port ${m.port}`); continue; }
      try { const v = m.evaluate(outputs[m.port]); if (typeof v !== 'number' || !Number.isFinite(v)) errs.push(`measure ${m.id} returned ${v}`); }
      catch (e) { errs.push(`measure ${m.id}: ${errText(e)}`); }
    }
    if (errs.length) fail(`compute "${c.name}"`, errs.join('\n')); else pass(`compute "${c.name}"`);
  }

  // 6. editor module resolves (lazy chunk) and renders (server-side smoke render with each fixture, pl + en)
  if (!opts.skipEditor) {
    try {
      const mod = await plugin.ui.editor();
      if (typeof mod?.default !== 'function') fail('editor', 'editor module has no default component export');
      else {
        pass('editor');
        const { createElement } = await import('react');
        const { renderToString } = await import('react-dom/server');
        const errs: string[] = [];
        const targets = [...loaded.map(c => ({ name: c.name, component: c.component, inputs: c.inputs })), ...(blank ? [{ name: 'blank', component: blank, inputs: {} as ResolvedInputs }] : [])];
        for (const tgt of targets) for (const locale of ['pl', 'en'] as const) {
          const outputs: Record<string, unknown> = {};
          for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, tgt.component), tgt.component.parts, tgt.inputs); } catch { /* reported above */ } }
          const props: EditorProps = {
            component: tgt.component, status: undefined, inputs: tgt.inputs, outputs, locale, dispatch: () => undefined, selection: [], select: () => undefined,
            project: { workspace: { schema: 'myhouse.workspace/1', id: tgt.component.component.workspace, name: 'Demo', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: { [tgt.component.component.id]: tgt.component } },
            blobUrl: path => `blob:${path}`,
          };
          try { const html = renderToString(createElement(mod.default, props)); if (!html) errs.push(`"${tgt.name}" (${locale}) rendered nothing`); }
          catch (e) { errs.push(`"${tgt.name}" (${locale}): ${errText(e)}`); }
        }
        if (errs.length) fail('editor render', errs.join('\n')); else pass('editor render', `${targets.length * 2} render(s)`);
        // editor contract (ux-v2 S2) – only for editors that declare their chrome; legacy editors are reported
        const chromeErrs: string[] = []; let declared = 0, legacy = 0;
        for (const tgt of targets) {
          const outputs: Record<string, unknown> = {};
          for (const [port, def] of Object.entries(plugin.outputs)) { try { outputs[port] = def.compute(computeContext(plugin, tgt.component), tgt.component.parts, tgt.inputs); } catch { /* reported above */ } }
          const props: EditorProps = {
            component: tgt.component, status: undefined, inputs: tgt.inputs, outputs, locale: 'en', dispatch: () => undefined, selection: [], select: () => undefined,
            project: { workspace: { schema: 'myhouse.workspace/1', id: tgt.component.component.workspace, name: 'Demo', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: { [tgt.component.component.id]: tgt.component } },
            blobUrl: path => `blob:${path}`,
          };
          const basic = await captureChrome(mod.default, props, 'basic'), pro = await captureChrome(mod.default, props, 'pro');
          if (!basic.chrome) { if (basic.legacy) legacy++; continue; }
          declared++;
          for (const p of chromeProblems(basic.chrome)) chromeErrs.push(`"${tgt.name}": ${p}`);
          const { ACTIONS } = await import('./ui/keyboard');
          for (const x of chromeCommands(basic.chrome)) if (x.action && !ACTIONS.some(a => a.id === x.action)) chromeErrs.push(`"${tgt.name}": command ${x.id}: unknown keyboard action ${x.action} (sdk/ui/keyboard.ts)`);
          if (!pro.chrome) chromeErrs.push(`"${tgt.name}": no chrome declared in Pro`);
          else if (chromeCommandIds(basic.chrome).join() !== chromeCommandIds(pro.chrome).join()) chromeErrs.push(`"${tgt.name}": Basic and Pro expose different commands (${chromeCommandIds(basic.chrome).join(', ')} ≠ ${chromeCommandIds(pro.chrome).join(', ')})`);
          const n = await basicMainFields(basic.chrome);
          if (n > CHROME_LIMITS.basicFields) chromeErrs.push(`"${tgt.name}": Properties shows ${n} fields in the Basic main tier > ${CHROME_LIMITS.basicFields} (move the rest under PropsSection tier="more")`);
        }
        if (chromeErrs.length) fail('editor contract', chromeErrs.join('\n'));
        else pass('editor contract', declared ? `${declared} declaration(s)` : legacy ? 'legacy chrome (setRibbon) – shown through the adapter' : 'no chrome declared');
      }
    } catch (e) { fail('editor', errText(e)); }
  }

  // 7. standalone (docs/design/AUTHORING-MODES.md §5): computes with NO inputs, no required input ports, modes offered
  {
    const errs: string[] = [];
    const targets = [...(created ? [{ name: 'blank', component: { component: { schema: 'myhouse.component/1', id: 'new', workspace: 'conformance', type: { id, version: plugin.manifest.version }, name: 'New', parts: [], settings: {}, connectors: [], lifecycle: { created: { at: AT, by: 'owner' }, modified: { at: AT, by: 'owner' } } }, parts: created } as LoadedComponent }] : []),
      ...loaded.map(c => ({ name: c.name, component: c.component }))];
    if (plugin.manifest.maturity !== 'planned') for (const tgt of targets) for (const [port, def] of Object.entries(plugin.outputs)) {
      try { def.compute(computeContext(plugin, tgt.component), tgt.component.parts, {}); }
      catch (e) { if (!STANDALONE_COMPUTE_ALLOWLIST[id]?.ports.includes(port)) errs.push(`"${tgt.name}" › ${port} without inputs: ${errText(e)}`); }
    }
    if (errs.length) fail('standalone: compute without inputs', errs.join('\n')); else pass('standalone: compute without inputs', plugin.manifest.maturity === 'planned' ? 'planned type' : `${targets.length} case(s)`);
    const required = plugin.manifest.ports.inputs.filter(i => i.required || i.cardinality === '1' || i.cardinality === '1..n').map(i => i.name);
    const allowed = new Set(REQUIRED_INPUT_ALLOWLIST[id]?.ports ?? []);
    const offenders = required.filter(p => !allowed.has(p));
    if (offenders.length) fail('standalone: no required inputs', `input port(s) ${offenders.join(', ')} are required (cardinality 1/1..n) – make them optional (0..1/0..n) and author the data locally; allow-list only with a reason in sdk/conformance-required-inputs.ts`);
    else pass('standalone: no required inputs', required.length ? `allow-listed: ${required.join(', ')} (${REQUIRED_INPUT_ALLOWLIST[id]?.reason})` : undefined);
    const modes = authoringOf(plugin);
    if (modes.length < 2) fail('standalone: authoring modes', `only ${modes.join(', ')} – the empty state must offer at least two modes`);
    else pass('standalone: authoring modes', modes.join(', '));
  }

  return { type: id, ok: results.every(r => r.ok), results };
}

// ---------- editor contract capture (ux-v2 S2) ----------
// The suite renders on the server (no DOM): effects do not run there, so the editor's useEffect / useLayoutEffect
// callbacks are collected during renderToString and run afterwards – which is when useEditorChrome / setRibbon publish
// to the frame. Effects that need the DOM throw and are ignored (they are not part of the declaration).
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

/** Render the editor with a capturing frame; returns the last chrome it declared (null = none) and whether it used
 *  the legacy setRibbon. */
export async function captureChrome(Editor: unknown, props: EditorProps, mode: 'basic' | 'pro'): Promise<{ chrome: EditorChrome | null; legacy: boolean; ribbon: { tabs: FrameRibbonTab[]; home: FrameRibbonGroup[] } | null }> {
  const { createElement } = await import('react');
  let chrome: EditorChrome | null = null, legacy = false;
  let ribbon: { tabs: FrameRibbonTab[]; home: FrameRibbonGroup[] } | null = null;
  const frame: EditorFrame = {
    registerLifecycle: () => () => undefined,
    setRibbon: (tabs: FrameRibbonTab[], home?: FrameRibbonGroup[]) => { if (tabs.length || home?.length) { legacy = true; ribbon = { tabs, home: home ?? [] }; } },
    setStatus: () => undefined, highlight: [], readOnly: false, focusMode: false,
    prefs: { units: 'mm', density: 'comfortable', touch: false, keyboard: 'default' },
    beginInteraction: () => undefined, endInteraction: () => undefined, dispatchGrouped: () => undefined, notify: () => undefined,
    setChrome: c => { if (c) chrome = c; }, mode, openPane: () => undefined, report: () => undefined, onReveal: () => () => undefined,
  };
  try { await renderRunningEffects(createElement(Editor as never, { ...props, frame } as never)); } catch { /* render errors are reported by 'editor render' */ }
  return { chrome, legacy, ribbon };
}

/** Fields shown in the Basic main tier of the Properties pane: kit fields (.ds-field / .ds-check / .ds-seg) and bare
 *  form controls inside the data-props-tier="main" sections (or the whole pane when it uses no tiers). */
export async function basicMainFields(chrome: EditorChrome): Promise<number> {
  const { renderToStaticMarkup } = await import('react-dom/server');
  let html = '';
  try { html = renderToStaticMarkup(chrome.panes.props.render({ mode: 'basic', readOnly: false, locale: 'en' }) as never); } catch { return 0; }
  const tiered = html.includes('data-props-tier=');
  let depth = 0, inMain = 0, n = 0, fieldDepth = -1;
  const re = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
  const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'col', 'area', 'source', 'wbr']);
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [, close, tag, attrs, selfClose] = m;
    if (close) { if (inMain && depth === inMain) inMain = 0; if (depth === fieldDepth) fieldDepth = -1; depth--; continue; }
    const isVoid = VOID.has(tag.toLowerCase()) || selfClose === '/';
    if (!isVoid) depth++;
    if (!inMain && attrs.includes('data-props-tier="main"')) { inMain = depth; continue; }
    if (tiered && !inMain) continue;
    if (fieldDepth >= 0) continue;
    const cls = / class="([^"]*)"/.exec(attrs)?.[1].split(/\s+/) ?? [];
    if (cls.includes('ds-field') || cls.includes('ds-check') || cls.includes('ds-seg')) { n++; if (!isVoid) fieldDepth = depth; continue; }
    if (/^(input|select|textarea)$/i.test(tag) && !/type="hidden"/.test(attrs)) n++;
  }
  return n;
}

/** Human-readable failure summary for test output. */
export const formatReport = (r: ConformanceReport): string =>
  `${r.type}: ${r.ok ? 'OK' : 'FAILED'}\n` + r.results.filter(x => !x.ok).map(x => `  ✗ ${x.check}\n    ${(x.detail ?? '').split('\n').join('\n    ')}`).join('\n');

export type { Json };
