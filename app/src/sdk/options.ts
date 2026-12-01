// Component options A/B/C (E08-F03-S01) – a generic SDK helper any component type can adopt.
//
//   export default withOptions(myPlugin, { parts: ['layout.yaml'] });
//
// Model ("swap" layout, keeps every existing command and editor unchanged):
//   - the plugin's ordinary parts always hold the ACTIVE option (editors and commands see nothing new);
//   - the extra part `options.yaml` lists the options; each INACTIVE option stores its own copy of the optioned parts;
//   - the active option id is the component setting `option` (acceptance: "active option is a setting");
//   - commands `<ns>.option.duplicate | rename | delete | activate` (namespaced by the type, so the bus, undo/redo,
//     rights and the fuzz harness treat them like any plugin command); activate swaps the parts in one undo step;
//   - an extra output `variants` (VariantSet@1) evaluates ALL options in one compute (each option's parts are
//     materialised and the plugin's own measures/outputs run on them) – the decision board and the compare view read it;
//   - every other output keeps computing the active option, so downstream components follow the switch.
// Plugins that need all options in a regular output (FinishLayout carries `option` per finish) call `optionViews()`.
import { z } from 'zod';
import type {
  ApplyContext, CommandDef, ComponentTypePlugin, ComputeContext, Json, Localized, OutputDef, Parts, PartDecl, ResolvedInputs,
} from './types';
import { defineCommand, definePart, type CommandWithExamples } from './define';
import { output } from './ports';
import { clone } from './json';

export const OPTIONS_PART = 'options.yaml';
export const OPTION_SETTING = 'option';
export const VARIANTS_PORT = 'variants';
export const MAX_OPTIONS = 8;

const OptionId = z.string().regex(/^[A-Za-z0-9_-]{1,16}$/, 'option id: 1–16 letters, digits, - or _');
export const OptionEntrySchema = z.object({
  id: OptionId,
  name: z.string().min(1).max(60),
  note: z.string().max(500).optional(),
  /** Inactive options only: their own copy of the optioned parts (part path → content). */
  parts: z.record(z.unknown()).optional(),
});
export const OptionsPartSchema = z.object({ list: z.array(OptionEntrySchema).min(1).max(MAX_OPTIONS) })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    for (const o of p.list) { if (seen.has(o.id)) ctx.addIssue({ code: 'custom', message: `duplicate option id ${o.id}` }); seen.add(o.id); }
  });
export type OptionEntry = z.infer<typeof OptionEntrySchema>;
export type OptionsPart = z.infer<typeof OptionsPartSchema>;

export const DEFAULT_OPTIONS: OptionsPart = { list: [{ id: 'A', name: 'A' }] };
export const optionsPartDecl = (): PartDecl => definePart(OptionsPartSchema, 1);

/** One option, materialised: the parts the plugin's computes would see if this option were active. */
export interface OptionView { id: string; name: string; active: boolean; parts: Parts }

export interface OptionsSpec {
  /** Part paths whose content differs per option (e.g. ['layout.yaml']). Other parts are shared by all options. */
  parts: string[];
  /** Command namespace (default: the last segment of the type id, 'myhouse.cladding' → 'cladding'). */
  namespace?: string;
  /** Measures per option for the VariantSet (default: the plugin's MeasureDefs evaluated on each option). */
  measures?(view: OptionView, ctx: ComputeContext, inputs: ResolvedInputs): Record<string, number>;
  /** One-line summary per option (default: measures joined). */
  summary?(view: OptionView, measures: Record<string, number>): string;
  /** Label of the VariantSet output. */
  label?: Localized;
}

// ---------------------------------------------------------------- reading

export function readOptions(parts: Readonly<Parts>): OptionsPart {
  const raw = parts[OPTIONS_PART];
  const r = OptionsPartSchema.safeParse(raw);
  return r.success ? r.data : DEFAULT_OPTIONS;
}

/** The active option id: the `option` setting when it names an option, else the first option. */
export function activeOptionId(parts: Readonly<Parts>, settings: Readonly<Record<string, Json>> | undefined): string {
  const list = readOptions(parts).list;
  const s = settings?.[OPTION_SETTING];
  return typeof s === 'string' && list.some(o => o.id === s) ? s : list[0].id;
}

/** All options with materialised parts (the active one = the component's own parts). Order = options list order. */
export function optionViews(parts: Readonly<Parts>, settings: Readonly<Record<string, Json>> | undefined, optioned?: string[]): OptionView[] {
  const list = readOptions(parts).list, active = activeOptionId(parts, settings);
  return list.map(o => {
    if (o.id === active) return { id: o.id, name: o.name, active: true, parts: parts as Parts };
    const own = (o.parts ?? {}) as Parts;
    const keys = optioned ?? Object.keys(own);
    const merged: Parts = { ...parts };
    for (const k of keys) if (k in own) merged[k] = own[k];
    return { id: o.id, name: o.name, active: false, parts: merged };
  });
}

/** Next free id: A, B, C … Z, then A2, B2 … */
export function nextOptionId(list: { id: string }[]): string {
  const taken = new Set(list.map(o => o.id));
  for (let round = 1; round < 10; round++)
    for (let c = 65; c <= 90; c++) { const id = String.fromCharCode(c) + (round > 1 ? round : ''); if (!taken.has(id)) return id; }
  return `O${list.length + 1}`;
}

// ---------------------------------------------------------------- pure operations (shared by commands and tests)

const pick = (parts: Readonly<Parts>, keys: string[]): Record<string, Json> =>
  Object.fromEntries(keys.filter(k => k in parts).map(k => [k, clone(parts[k])]));

interface OpResult { parts: Parts; active: string }

function activate(parts: Readonly<Parts>, active: string, id: string, keys: string[]): OpResult {
  const opts = readOptions(parts);
  const target = opts.list.find(o => o.id === id);
  if (!target) throw new Error(`option ${id} does not exist`);
  if (id === active) return { parts: { ...parts }, active };
  const out: Parts = { ...parts };
  const own = (target.parts ?? {}) as Record<string, Json>;
  for (const k of keys) if (k in own) out[k] = clone(own[k]);
  const list = opts.list.map(o => {
    if (o.id === active) return { ...o, parts: pick(parts, keys) };
    if (o.id === id) { const { parts: _p, ...rest } = o; return rest; }
    return o;
  });
  out[OPTIONS_PART] = { list } as unknown as Json;
  return { parts: out, active: id };
}

function duplicate(parts: Readonly<Parts>, active: string, keys: string[], p: { from?: string; id?: string; name?: string; activate?: boolean }): OpResult {
  const opts = readOptions(parts);
  if (opts.list.length >= MAX_OPTIONS) throw new Error(`at most ${MAX_OPTIONS} options`);
  const fromId = p.from ?? active;
  const from = opts.list.find(o => o.id === fromId);
  if (!from) throw new Error(`option ${fromId} does not exist`);
  const id = p.id ?? nextOptionId(opts.list);
  if (opts.list.some(o => o.id === id)) throw new Error(`option ${id} already exists`);
  const copy = fromId === active ? pick(parts, keys) : clone((from.parts ?? {}) as Json) as Record<string, Json>;
  const entry: OptionEntry = { id, name: p.name ?? id, parts: copy };
  const next: Parts = { ...parts, [OPTIONS_PART]: { list: [...opts.list, entry] } as unknown as Json };
  return p.activate ? activate(next, active, id, keys) : { parts: next, active };
}

function remove(parts: Readonly<Parts>, active: string, keys: string[], id: string): OpResult {
  const opts = readOptions(parts);
  if (!opts.list.some(o => o.id === id)) throw new Error(`option ${id} does not exist`);
  if (opts.list.length <= 1) throw new Error('the last option cannot be deleted');
  let cur: OpResult = { parts: { ...parts }, active };
  if (id === active) {
    const other = opts.list.find(o => o.id !== id)!;
    cur = activate(parts, active, other.id, keys);
  }
  const list = readOptions(cur.parts).list.filter(o => o.id !== id);
  return { parts: { ...cur.parts, [OPTIONS_PART]: { list } as unknown as Json }, active: cur.active };
}

function rename(parts: Readonly<Parts>, id: string, name: string, note?: string): Parts {
  const opts = readOptions(parts);
  if (!opts.list.some(o => o.id === id)) throw new Error(`option ${id} does not exist`);
  const list = opts.list.map(o => (o.id === id ? { ...o, name, ...(note !== undefined ? { note } : {}) } : o));
  return { ...parts, [OPTIONS_PART]: { list } as unknown as Json };
}

export const optionOps = { activate, duplicate, remove, rename };

// ---------------------------------------------------------------- commands

const withSetting = (ctx: ApplyContext, active: string) => ({ ...ctx.component.settings, [OPTION_SETTING]: active });

/** Option commands for a namespace ('cladding' → 'cladding.option.duplicate' …). */
export function optionCommands(namespace: string, keys: string[]): CommandWithExamples<any>[] {   // eslint-disable-line @typescript-eslint/no-explicit-any
  const ids = (parts: Readonly<Parts>) => readOptions(parts).list.map(o => o.id);
  const DupP = z.object({ from: OptionId.optional(), id: OptionId.optional(), name: z.string().min(1).max(60).optional(), activate: z.boolean().optional() });
  const IdP = z.object({ id: OptionId });
  const RenP = z.object({ id: OptionId, name: z.string().min(1).max(60), note: z.string().max(500).optional() });
  return [
    defineCommand<z.infer<typeof DupP>>({
      type: `${namespace}.option.duplicate`, schema: DupP,
      apply: (ctx, parts, p) => { const r = duplicate(parts, activeOptionId(parts, ctx.component.settings), keys, p); return { parts: r.parts, settings: withSetting(ctx, r.active) }; },
      describe: (p, l) => (l === 'pl' ? `Nowy wariant${p.name ? ` „${p.name}”` : ''}${p.from ? ` z ${p.from}` : ''}` : `New option${p.name ? ` “${p.name}”` : ''}${p.from ? ` from ${p.from}` : ''}`),
      examples: parts => [{}, { from: ids(parts)[0], name: 'Wariant próbny' }],
      fuzz: (parts, rng) => (ids(parts).length < MAX_OPTIONS ? [{ from: rng.pick(ids(parts)), activate: rng.bool(0.3) }] : []),
    }),
    defineCommand<z.infer<typeof RenP>>({
      type: `${namespace}.option.rename`, schema: RenP,
      update: (_ctx, parts, p) => rename(parts, p.id, p.name, p.note),
      describe: (p, l) => (l === 'pl' ? `Zmień nazwę wariantu ${p.id} na „${p.name}”` : `Rename option ${p.id} to “${p.name}”`),
      examples: parts => [{ id: ids(parts)[0], name: 'Jasny' }],
      fuzz: (parts, rng) => [{ id: rng.pick(ids(parts)), name: rng.pick(['Jasny', 'Ciemny', 'Ekonomiczny', 'Premium']) }],
    }),
    defineCommand<z.infer<typeof IdP>>({
      type: `${namespace}.option.delete`, schema: IdP,
      apply: (ctx, parts, p) => { const r = remove(parts, activeOptionId(parts, ctx.component.settings), keys, p.id); return { parts: r.parts, settings: withSetting(ctx, r.active) }; },
      describe: (p, l) => (l === 'pl' ? `Usuń wariant ${p.id}` : `Delete option ${p.id}`),
      examples: parts => (ids(parts).length > 1 ? [{ id: ids(parts).at(-1)! }] : []),
      fuzz: (parts, rng) => (ids(parts).length > 1 ? [{ id: rng.pick(ids(parts)) }] : []),
    }),
    defineCommand<z.infer<typeof IdP>>({
      type: `${namespace}.option.activate`, schema: IdP,
      apply: (ctx, parts, p) => { const r = activate(parts, activeOptionId(parts, ctx.component.settings), p.id, keys); return { parts: r.parts, settings: withSetting(ctx, r.active) }; },
      describe: (p, l) => (l === 'pl' ? `Aktywny wariant: ${p.id}` : `Active option: ${p.id}`),
      examples: parts => [{ id: ids(parts)[0] }],
      fuzz: (parts, rng) => [{ id: rng.pick(ids(parts)) }],
    }),
  ];
}

// ---------------------------------------------------------------- VariantSet output

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function variantsOutput(plugin: ComponentTypePlugin, spec: OptionsSpec): OutputDef {
  return {
    dependsOn: {},                                                   // all parts, settings and inputs
    compute(ctx, parts, inputs) {
      const views = optionViews(parts, ctx.settings, spec.parts);
      const options = views.map(v => {
        let measures: Record<string, number> = {};
        if (spec.measures) measures = spec.measures(v, ctx, inputs);
        else for (const m of plugin.measures ?? []) {
          const def = plugin.outputs[m.port];
          if (!def) continue;
          try {
            const payload = def.compute({ ...ctx, settings: { ...ctx.settings, [OPTION_SETTING]: v.id } }, v.parts, inputs);
            const n = m.evaluate(payload);
            if (Number.isFinite(n)) measures[m.id] = n;
          } catch (e) { ctx.log(`option ${v.id}: measure ${m.id} failed: ${(e as Error).message}`); }
        }
        const summary = spec.summary ? spec.summary(v, measures)
          : Object.entries(measures).map(([k, n]) => {
            const md = plugin.measures?.find(x => x.id === k);
            return `${md?.label.pl ?? k} ${fmt(n)}${md?.unit ? ` ${md.unit}` : ''}`;
          }).join(' · ') || (v.active ? 'aktywny' : '');
        return { id: v.id, label: v.name, ownerComponent: ctx.componentId, summary, measures };
      });
      return { options, status: 'derived' };
    },
  };
}

// ---------------------------------------------------------------- wrapper

export const isOptionsPlugin = (plugin: ComponentTypePlugin | undefined): boolean => !!plugin?.definition.parts[OPTIONS_PART];
export const optionNamespace = (plugin: ComponentTypePlugin, spec?: Pick<OptionsSpec, 'namespace'>): string =>
  spec?.namespace ?? (plugin.manifest.id.split('.').pop() || plugin.manifest.id);

/** Adds options to a plugin: the options part, the four option commands and the VariantSet output `variants`. */
export function withOptions(plugin: ComponentTypePlugin, spec: OptionsSpec): ComponentTypePlugin {
  if (isOptionsPlugin(plugin)) return plugin;
  for (const p of spec.parts) if (!plugin.definition.parts[p]) throw new Error(`withOptions(${plugin.manifest.id}): unknown part ${p}`);
  const ns = optionNamespace(plugin, spec);
  const hasPort = plugin.manifest.ports.outputs.some(o => o.name === VARIANTS_PORT);
  return {
    ...plugin,
    manifest: {
      ...plugin.manifest,
      ports: {
        ...plugin.manifest.ports,
        outputs: hasPort ? plugin.manifest.ports.outputs
          : [...plugin.manifest.ports.outputs, output(VARIANTS_PORT, 'VariantSet', spec.label ?? { pl: 'Warianty', en: 'Options' })],
      },
    },
    definition: {
      ...plugin.definition,
      parts: { ...plugin.definition.parts, [OPTIONS_PART]: optionsPartDecl() },
      create(ctx, settings) {
        return { ...plugin.definition.create(ctx, settings), [OPTIONS_PART]: clone(DEFAULT_OPTIONS) as unknown as Json };
      },
    },
    outputs: { ...plugin.outputs, [VARIANTS_PORT]: variantsOutput(plugin, spec) },
    commands: [...plugin.commands, ...(optionCommands(ns, spec.parts) as CommandDef<unknown>[])],
  };
}

/** Part migration helper for components created before the type adopted options: adds the default options part. */
export function ensureOptionsPart(parts: Readonly<Parts>): Parts {
  return OPTIONS_PART in parts ? { ...parts } : { ...parts, [OPTIONS_PART]: clone(DEFAULT_OPTIONS) as unknown as Json };
}
