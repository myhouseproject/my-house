// Platform commands 'core.*': the only way to write component envelopes (name, folder, connectors, lifecycle)
// and the workspace record. Pure: (state, payload, envelope) → new state. Timestamps and authors come from the envelope.
import { isMappable } from '../engine/fieldmap';
import { contracts } from '../contracts/index';
import { z } from 'zod';
import type {
  CommandEnvelope, Component, ComponentId, Connector, Json, LoadedComponent, Parts, PartRef, ProjectState, Role,
} from '../core/model';
import type { ComponentTypePlugin, TypeRegistry } from '../sdk/plugin';
import type { ConnectCheck } from '../core/runtime';
import { parseContractRef, satisfies } from '../contracts/types';
import { bridge } from '../engine/adapters';
import { ConnectorSchema, JsonValue, SLUG } from '../store/schema';

export class CommandError extends Error {
  /** Polish user-facing message (additive; `message` stays English for logs). */
  messagePl?: string;
  constructor(message: string, readonly command?: CommandEnvelope, readonly code: 'rights' | 'invalid' | 'conflict' | 'unknown' = 'invalid') {
    super(message);
    this.name = 'CommandError';
  }
}

export interface CoreContext {
  registry: TypeRegistry;
  /** Extra connect validation (cycle check through the engine's port graph). */
  validateConnect?: (state: ProjectState, target: ComponentId, connector: Connector) => ConnectCheck;
}

interface CoreDef<P> {
  type: string;
  scope: 'workspace' | 'component';
  schema: z.ZodType<P>;
  rights: { minRole: Role; aiAllowed: boolean };
  apply(state: ProjectState, payload: P, env: CommandEnvelope, ctx: CoreContext, target?: ComponentId): ProjectState;
}

const Settings = z.record(JsonValue);
const Id = z.string().regex(SLUG, 'id must be a lowercase slug');
const ConnectorPatch = ConnectorSchema.pick({ policy: true, filter: true, mapping: true, options: true }).partial()
  .extend({ filter: ConnectorSchema.shape.filter.nullable(), mapping: ConnectorSchema.shape.mapping.nullable(), options: ConnectorSchema.shape.options.nullable() }).partial();

// ---------- helpers ----------

const stampOf = (env: CommandEnvelope) => ({ at: env.at, by: env.author });

export function getComponent(state: ProjectState, id: ComponentId): LoadedComponent {
  const c = state.components[id];
  if (!c) throw new CommandError(`Component ${id} does not exist`);
  return c;
}
function live(state: ProjectState, id: ComponentId): LoadedComponent {
  const c = getComponent(state, id);
  if (c.component.lifecycle.deleted) throw new CommandError(`Component ${id} is in the recycle bin`);
  return c;
}
function put(state: ProjectState, c: LoadedComponent): ProjectState {
  return { ...state, components: { ...state.components, [c.component.id]: c } };
}
export function touch(c: Component, env: CommandEnvelope, patch: Partial<Component> = {}): Component {
  return { ...c, ...patch, lifecycle: { ...c.lifecycle, ...(patch.lifecycle ?? {}), modified: stampOf(env) } };
}
function connectorOf(c: Component, id: string): Connector {
  const k = c.connectors.find(x => x.id === id);
  if (!k) throw new CommandError(`${c.id}: connector ${id} does not exist`);
  return k;
}
const withConnector = (c: Component, k: Connector): Component => ({ ...c, connectors: c.connectors.map(x => (x.id === k.id ? k : x)) });

/** Part references for a set of parts, keeping existing refs and adding `<stem>/<version>` for new ones. */
export function partRefsFor(plugin: ComponentTypePlugin | undefined, existing: PartRef[], parts: Parts): PartRef[] {
  const keep = existing.filter(r => r.path in parts).map(r => { const { hash: _h, ...rest } = r; return rest; });
  const known = new Set(keep.map(r => r.path));
  for (const path of Object.keys(parts)) {
    if (known.has(path)) continue;
    if (!path || path.startsWith('/') || path.split('/').includes('..') || path === 'component.yaml') throw new CommandError(`Invalid part path ${path}`);
    const stem = path.replace(/\.[^.]+$/, '').split('/').pop()!;
    keep.push({ path, schema: `${stem}/${plugin?.definition.parts[path]?.version ?? 1}` });
  }
  return keep;
}

/** Structural connect validation (existence, ports, contracts, cardinality); cycles via ctx.validateConnect. */
const no = (reason: string, reasonPl: string, cyclePath?: string[]): ConnectCheck => ({ ok: false, reason, reasonPl, ...(cyclePath ? { cyclePath } : {}) });
/** Contract id for a Polish message ('RoomSet@^1' → 'RoomSet'). */
const dataName = (ref: string) => ref.split('@')[0];

export function checkConnect(state: ProjectState, targetId: ComponentId, k: Connector, ctx: CoreContext): ConnectCheck {
  const target = state.components[targetId];
  if (!target) return no(`Component ${targetId} does not exist`, `Składnik ${targetId} nie istnieje.`);
  if (target.component.lifecycle.deleted) return no(`${targetId} is in the recycle bin`, `Składnik ${targetId} jest w koszu.`);
  if (target.component.connectors.some(x => x.id === k.id)) return no(`${targetId}: connector ${k.id} already exists`, `To połączenie już istnieje (${k.id}).`);
  const ref = String(k.source.component), slash = ref.indexOf('/');
  const crossWs = slash >= 0 && ref.slice(0, slash) !== state.workspace.id;
  const sourceId = slash >= 0 ? ref.slice(slash + 1) : ref;
  if (!crossWs && sourceId === targetId) return no('A component cannot consume its own output', 'Składnik nie może czytać własnego wyjścia.', [targetId, targetId]);
  const tPlugin = ctx.registry.get(target.component.type.id);
  const inPort = tPlugin?.manifest.ports.inputs.find(p => p.name === k.target.port);
  if (tPlugin && !inPort) return no(`${target.component.type.id} has no input port '${k.target.port}'`, `Ten składnik nie ma wejścia „${k.target.port}”.`);
  if (!crossWs) {
    const source = state.components[sourceId];
    if (!source) return no(`Source ${sourceId} does not exist`, `Źródło ${sourceId} nie istnieje.`);
    if (source.component.lifecycle.deleted) return no(`Source ${sourceId} is in the recycle bin`, `Źródło ${sourceId} jest w koszu.`);
    const sPlugin = ctx.registry.get(source.component.type.id);
    const outPort = sPlugin?.manifest.ports.outputs.find(p => p.name === k.source.port);
    if (sPlugin && !outPort) return no(`${source.component.type.id} has no output port '${k.source.port}'`, `Źródło nie ma wyjścia „${k.source.port}”.`);
    if (inPort && outPort) {
      const want = parseContractRef(inPort.contract), have = parseContractRef(outPort.contract);
      if (want.id !== have.id || !satisfies(have.range, want.range)) {
        const b = bridge(outPort.contract, inPort.contract);   // E04-F01-S03: older minors bridged by adapters
        // E04-F02-S07: a Table (CSV columns) can feed any record contract through a field mapping
        const mappable = !b.ok && want.id !== have.id && isMappable(contracts.resolve(outPort.contract), contracts.resolve(inPort.contract), !!k.mapping && Object.keys(k.mapping).length > 0);
        if (!b.ok && !mappable) return no(`Contract mismatch: ${outPort.contract} does not satisfy ${inPort.contract} (${b.reason})`, `Te dane nie pasują do tego wejścia: wyjście daje „${dataName(outPort.contract)}”, a wejście przyjmuje „${dataName(inPort.contract)}”.`);
      }
    }
  }
  if (inPort && (inPort.cardinality === '1' || inPort.cardinality === '0..1') && target.component.connectors.some(x => x.target.port === k.target.port))
    return no(`Input '${k.target.port}' accepts one connector`, `Wejście „${inPort.label?.pl ?? k.target.port}” przyjmuje tylko jedno połączenie – najpierw odłącz obecne źródło albo użyj „Zmień źródło…”.`);
  // A same-workspace connector may be created 'pinned' without a pin: the pin is pending and the runtime sets it to the
  // source's current output hash right after the changeset commits (one rule for every creation path – templates,
  // workflow planners, Nowy składnik, runtime.connect). Until then the engine uses the current output. A cross-workspace
  // reference must carry its pin (its hash comes from the other workspace, known when the connector is made).
  if (k.policy === 'pinned' && !k.pin && crossWs) return no('A pinned connector needs a pin (output hash)', 'Przypięte połączenie z innym obszarem wymaga wskazania wersji źródła.');
  return ctx.validateConnect?.(state, targetId, k) ?? { ok: true };
}

// ---------- definitions ----------

const defs: CoreDef<any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
function def<P>(d: CoreDef<P>) { defs.push(d); }
const editor = { minRole: 'editor' as Role, aiAllowed: true };

def({
  type: 'core.createComponent', scope: 'workspace', rights: editor,
  schema: z.object({ id: Id, type: z.string(), name: z.string().min(1), description: z.string().optional(), folder: z.string().optional(), tags: z.array(z.string()).optional(), settings: Settings.optional(), parts: z.record(JsonValue).optional(), planned: z.boolean().optional() }),
  apply(state, p, env, ctx) {
    if (state.components[p.id]) throw new CommandError(`Component ${p.id} already exists`);
    if (p.folder && !state.workspace.folders.some(f => f.id === p.folder)) throw new CommandError(`Folder ${p.folder} does not exist`);
    const plugin = ctx.registry.get(p.type);
    if (!plugin && !p.planned) throw new CommandError(`Unknown component type ${p.type}`, env, 'unknown');
    const settings = p.settings ?? {};
    const parts: Parts = p.parts ?? (plugin && !p.planned ? plugin.definition.create({ workspace: state.workspace.id, id: p.id, at: env.at, author: env.author, siblings: Object.values(state.components).filter(c => c.component.type.id === p.type && !c.component.lifecycle.deleted).map(c => c.parts) }, settings) : {});
    const component: Component = {
      schema: 'myhouse.component/1', id: p.id, workspace: state.workspace.id, type: { id: p.type, version: plugin?.manifest.version ?? '0.0.0' },
      name: p.name, ...(p.description ? { description: p.description } : {}), ...(p.folder ? { folder: p.folder } : {}), ...(p.tags?.length ? { tags: p.tags } : {}),
      parts: partRefsFor(plugin, [], parts), settings, connectors: [],
      lifecycle: { created: stampOf(env), modified: stampOf(env), ...(p.planned ? { planned: true } : {}) },
    };
    return put(state, { component, parts });
  },
});

def({
  type: 'core.renameComponent', scope: 'component', rights: editor,
  schema: z.object({ name: z.string().min(1), description: z.string().nullable().optional() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    const next = touch(component, env, { name: p.name });
    if (p.description === null || p.description === '') delete next.description; else if (p.description !== undefined) next.description = p.description;
    return put(state, { component: next, parts });
  },
});

def({
  type: 'core.moveComponent', scope: 'component', rights: editor,
  schema: z.object({ folder: z.string().nullable() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    if (p.folder && !state.workspace.folders.some(f => f.id === p.folder)) throw new CommandError(`Folder ${p.folder} does not exist`);
    const next = touch(component, env);
    if (p.folder) next.folder = p.folder; else delete next.folder;
    return put(state, { component: next, parts });
  },
});

def({
  type: 'core.updateSettings', scope: 'component', rights: editor,
  schema: z.object({ settings: Settings, replace: z.boolean().optional() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    const settings = p.replace ? p.settings : Object.fromEntries(Object.entries({ ...component.settings, ...p.settings }).filter(([, v]) => v !== null)) as Record<string, Json>;
    return put(state, { component: touch(component, env, { settings }), parts });
  },
});

def({
  type: 'core.setTags', scope: 'component', rights: editor,
  schema: z.object({ tags: z.array(z.string()) }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    const next = touch(component, env);
    if (p.tags.length) next.tags = [...new Set(p.tags)]; else delete next.tags;
    return put(state, { component: next, parts });
  },
});

def({
  type: 'core.deleteComponent', scope: 'component', rights: editor,
  schema: z.object({}).passthrough(),
  apply(state, _p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    return put(state, { component: touch(component, env, { lifecycle: { ...component.lifecycle, deleted: stampOf(env) } }), parts });
  },
});

def({
  type: 'core.restoreComponent', scope: 'component', rights: editor,
  schema: z.object({}).passthrough(),
  apply(state, _p, env, _ctx, id) {
    const { component, parts } = getComponent(state, id!);
    if (!component.lifecycle.deleted) throw new CommandError(`${id} is not in the recycle bin`);
    const { deleted: _d, ...lifecycle } = component.lifecycle;
    return put(state, { component: { ...component, lifecycle: { ...lifecycle, modified: stampOf(env) } }, parts });
  },
});

def({
  type: 'core.purgeComponent', scope: 'component', rights: { minRole: 'owner', aiAllowed: false },
  schema: z.object({}).passthrough(),
  apply(state, _p, _env, _ctx, id) {
    const { component } = getComponent(state, id!);
    if (!component.lifecycle.deleted) throw new CommandError(`${id} must be in the recycle bin before it is purged`);
    const { [id!]: _gone, ...components } = state.components;
    return { ...state, components };
  },
});

def({
  type: 'core.duplicateComponent', scope: 'component', rights: editor,
  schema: z.object({ newId: Id, name: z.string().min(1).optional(), withInputs: z.boolean() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    if (state.components[p.newId]) throw new CommandError(`Component ${p.newId} already exists`);
    const { state: _s, ...rest } = component;
    const copy: Component = {
      ...structuredClone(rest), id: p.newId, name: p.name ?? `${component.name} (copy)`,
      parts: component.parts.map(({ hash: _h, ...r }) => r),
      connectors: p.withInputs ? component.connectors.map(({ accepted: _a, ...k }) => structuredClone(k)) : [],
      lifecycle: { created: stampOf(env), modified: stampOf(env), ...(component.lifecycle.planned ? { planned: true } : {}) },
    };
    return put(state, { component: copy, parts: structuredClone(parts) });
  },
});

def({
  // E08-F02-S02: restore a component's definition from a past version as a NEW change (append-only history).
  type: 'core.replaceDefinition', scope: 'component', rights: editor,
  schema: z.object({ parts: z.record(JsonValue), partSchemas: z.record(z.string()).optional(), settings: Settings.optional(), name: z.string().min(1).optional(), restoredFrom: z.string().optional() }),
  apply(state, p, env, ctx, id) {
    const { component } = live(state, id!);
    const plugin = ctx.registry.get(component.type.id);
    const refs = partRefsFor(plugin, [], p.parts).map(r => (p.partSchemas?.[r.path] ? { ...r, schema: p.partSchemas[r.path] } : r));
    const next = touch(component, env, { parts: refs, ...(p.settings ? { settings: p.settings } : {}), ...(p.name ? { name: p.name } : {}) });
    return put(state, { component: next, parts: structuredClone(p.parts) as Parts });
  },
});

def({
  // R2 authoring mode YAML / File: replace ONE part with new content, validated against the type's part schema
  // (the YAML tab and the generic yaml-parts importer). The part's version is written as the type's current one.
  type: 'core.replacePart', scope: 'component', rights: editor,
  schema: z.object({ path: z.string().min(1), value: JsonValue }),
  apply(state, p, env, ctx, id) {
    const { component, parts } = live(state, id!);
    const plugin = ctx.registry.get(component.type.id);
    const decl = plugin?.definition.parts[p.path];
    if (plugin && !decl) throw new CommandError(`${component.type.id} has no part ${p.path}`, env);
    let value: unknown = p.value;
    if (decl) {
      const r = decl.schema.safeParse(p.value);
      if (!r.success) throw new CommandError(`${p.path}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`, env);
      value = r.data;
    }
    const nextParts = { ...parts, [p.path]: structuredClone(value) } as Parts;
    const refs = partRefsFor(plugin, component.parts.filter(r => r.path !== p.path), nextParts);
    return put(state, { component: touch(component, env, { parts: refs }), parts: nextParts });
  },
});

def({
  type: 'core.changeId', scope: 'component', rights: editor,
  schema: z.object({ newId: Id }),
  apply(state, p, env, _ctx, id) {
    const old = id!;
    const { component, parts } = getComponent(state, old);
    if (state.components[p.newId]) throw new CommandError(`Component ${p.newId} already exists`);
    const ws = state.workspace.id, components: Record<string, LoadedComponent> = {};
    for (const [cid, c] of Object.entries(state.components)) {
      if (cid === old) continue;
      const hit = c.component.connectors.some(k => k.source.component === old || k.source.component === `${ws}/${old}`);
      components[cid] = !hit ? c : {
        ...c, component: touch(c.component, env, {
          connectors: c.component.connectors.map(k => (k.source.component === old ? { ...k, source: { ...k.source, component: p.newId } }
            : k.source.component === `${ws}/${old}` ? { ...k, source: { ...k.source, component: `${ws}/${p.newId}` } } : k)),
        }),
      };
    }
    components[p.newId] = { component: touch(component, env, { id: p.newId }), parts };
    return { ...state, components };
  },
});

def({
  type: 'core.connect', scope: 'component', rights: editor,
  schema: z.object({ connector: ConnectorSchema }),
  apply(state, p, env, ctx, id) {
    const k = p.connector as Connector;
    const check = checkConnect(state, id!, k, ctx);
    if (!check.ok) { const e = new CommandError(check.reason ?? 'Cannot connect', env, 'conflict'); if (check.reasonPl) e.messagePl = check.reasonPl; throw e; }
    const { component, parts } = live(state, id!);
    return put(state, { component: touch(component, env, { connectors: [...component.connectors, k] }), parts });
  },
});

def({
  type: 'core.updateConnector', scope: 'component', rights: editor,
  schema: z.object({ connectorId: z.string(), patch: ConnectorPatch }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    const k: Connector = { ...connectorOf(component, p.connectorId) };
    for (const key of ['policy', 'filter', 'mapping', 'options'] as const) {
      if (!(key in p.patch)) continue;
      const v = p.patch[key];
      if (v === null || v === undefined) delete k[key]; else (k as unknown as Record<string, unknown>)[key] = v;
    }
    if (k.policy !== 'pinned') delete k.pin;
    else if (!k.pin) throw new CommandError('Use core.pin to pin a connector (needs the output hash)', env);
    return put(state, { component: touch(withConnector(component, k), env), parts });
  },
});

def({
  type: 'core.disconnect', scope: 'component', rights: editor,
  schema: z.object({ connectorId: z.string() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    connectorOf(component, p.connectorId);
    return put(state, { component: touch(component, env, { connectors: component.connectors.filter(k => k.id !== p.connectorId) }), parts });
  },
});

def({
  type: 'core.refresh', scope: 'component', rights: editor,
  schema: z.object({ accepted: z.record(z.string()) }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    let next = component;
    for (const [cid, hash] of Object.entries(p.accepted)) next = withConnector(next, { ...connectorOf(next, cid), accepted: { outputHash: hash, at: env.at, by: env.author } });
    return put(state, { component: touch(next, env), parts });
  },
});

def({
  type: 'core.pin', scope: 'component', rights: editor,
  schema: z.object({ connectorId: z.string(), outputHash: z.string().min(1), label: z.string().optional(), commit: z.string().optional() }),
  apply(state, p, env, _ctx, id) {
    const { component, parts } = live(state, id!);
    const k = connectorOf(component, p.connectorId);
    const pin = { outputHash: p.outputHash, at: env.at, ...(p.commit ? { commit: p.commit } : {}), ...(p.label ? { label: p.label } : {}) };
    return put(state, { component: touch(withConnector(component, { ...k, policy: 'pinned', pin }), env), parts });
  },
});

def({
  type: 'core.updateWorkspace', scope: 'workspace', rights: editor,
  schema: z.object({
    patch: z.object({
      name: z.string().min(1).optional(), description: z.string().nullable().optional(),
      folders: z.array(z.object({ id: z.string(), name: z.string(), parent: z.string().optional() })).optional(),
      stage: z.enum(['concept', 'permit', 'construction', 'as_built']).optional(),
      settings: Settings.optional(),
    }),
  }),
  apply(state, p, env) {
    const ws = { ...state.workspace };
    if (p.patch.settings) ws.settings = p.patch.settings;
    if (p.patch.name !== undefined) ws.name = p.patch.name;
    if (p.patch.description === null || p.patch.description === '') delete ws.description; else if (p.patch.description !== undefined) ws.description = p.patch.description;
    if (p.patch.stage) ws.stage = p.patch.stage;
    if (p.patch.folders) {
      const ids = new Set(p.patch.folders.map(f => f.id));
      if (ids.size !== p.patch.folders.length) throw new CommandError('Duplicate folder id', env);
      for (const c of Object.values(state.components)) if (c.component.folder && !ids.has(c.component.folder)) throw new CommandError(`Folder ${c.component.folder} is still used by ${c.component.id}`, env);
      ws.folders = p.patch.folders;
    }
    return { ...state, workspace: ws };
  },
});

def({
  type: 'core.createFolder', scope: 'workspace', rights: editor,
  schema: z.object({ id: Id, name: z.string().min(1), parent: z.string().optional() }),
  apply(state, p) {
    if (state.workspace.folders.some(f => f.id === p.id)) throw new CommandError(`Folder ${p.id} already exists`);
    if (p.parent && !state.workspace.folders.some(f => f.id === p.parent)) throw new CommandError(`Folder ${p.parent} does not exist`);
    return { ...state, workspace: { ...state.workspace, folders: [...state.workspace.folders, { id: p.id, name: p.name, ...(p.parent ? { parent: p.parent } : {}) }] } };
  },
});

def({
  type: 'core.renameFolder', scope: 'workspace', rights: editor,
  schema: z.object({ id: z.string(), name: z.string().min(1) }),
  apply(state, p) {
    if (!state.workspace.folders.some(f => f.id === p.id)) throw new CommandError(`Folder ${p.id} does not exist`);
    return { ...state, workspace: { ...state.workspace, folders: state.workspace.folders.map(f => (f.id === p.id ? { ...f, name: p.name } : f)) } };
  },
});

def({
  type: 'core.deleteFolder', scope: 'workspace', rights: editor,
  schema: z.object({ id: z.string() }),
  apply(state, p, env) {
    const f = state.workspace.folders.find(x => x.id === p.id);
    if (!f) throw new CommandError(`Folder ${p.id} does not exist`);
    const folders = state.workspace.folders.filter(x => x.id !== p.id).map(x => (x.parent === p.id ? (f.parent ? { ...x, parent: f.parent } : (({ parent: _p, ...r }) => r)(x)) : x));
    const components = Object.fromEntries(Object.entries(state.components).map(([id, c]) => {
      if (c.component.folder !== p.id) return [id, c];
      const next = touch(c.component, env);
      if (f.parent) next.folder = f.parent; else delete next.folder;
      return [id, { ...c, component: next }];
    }));
    return { workspace: { ...state.workspace, folders }, components };
  },
});

export const CORE_COMMANDS: ReadonlyMap<string, CoreDef<unknown>> = new Map(defs.map(d => [d.type, d]));
export type { CoreDef };
