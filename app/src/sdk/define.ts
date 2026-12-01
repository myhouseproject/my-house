// Authoring helpers: definePlugin, defineCommand (with conformance examples), definePart, createRegistry.
import type { z } from 'zod';
import type {
  ApplyContext, CommandDef, ComponentTypePlugin, Json, Localized, PartDecl, Parts, Role, Status, TypeRegistry, Urn,
} from './types';
import { manifestProblems } from './manifest';

/** Identity with type checking; also catches manifest mistakes at import time in dev and tests. */
export function definePlugin(plugin: ComponentTypePlugin): ComponentTypePlugin {
  return plugin;
}

export function definePart<S extends z.ZodTypeAny>(schema: S, version = 1, migrate?: Record<number, (old: Json) => Json>): PartDecl {
  return { schema, version, ...(migrate ? { migrate } : {}) };
}

/** Payload examples used by the conformance kit: given the parts of a fixture, return payloads valid for them. */
export type CommandExamples<P> = (parts: Readonly<Parts>) => P[];
export type CommandWithExamples<P = Json> = CommandDef<P> & { examples?: CommandExamples<P>; fuzz?: CommandSpec<P>['fuzz'] };

export interface CommandSpec<P> {
  type: string;
  schema: z.ZodType<P>;
  /** Pure: new parts for the target component (most commands). */
  update?(ctx: ApplyContext, parts: Readonly<Parts>, payload: P): Parts;
  /** Pure: new parts and settings (when a command also changes component settings). Use either update or apply. */
  apply?(ctx: ApplyContext, parts: Readonly<Parts>, payload: P): { parts: Parts; settings?: Record<string, Json> };
  describe: Localized | ((payload: P, locale: 'pl' | 'en') => string);
  touches?(payload: P, parts: Readonly<Parts>): Urn[];
  rights?: Partial<{ minRole: Role; aiAllowed: boolean; forbidsStatuses: Status[] }>;
  examples?: CommandExamples<P>;
  /** Optional fuzz generator (sdk/fuzz.ts): candidate payloads valid for these parts, using the seeded rng. */
  fuzz?: (parts: Readonly<Parts>, rng: { next(): number; int(lo: number, hi: number): number; pick<T>(xs: readonly T[]): T; bool(p?: number): boolean }) => P[];
}

/** Builds a CommandDef with sensible defaults (editor role, AI allowed) and attaches examples for the kit. */
export function defineCommand<P>(spec: CommandSpec<P>): CommandWithExamples<P> {
  const describe = typeof spec.describe === 'function' ? spec.describe : (() => { const d = spec.describe as Localized; return (_p: P, l: 'pl' | 'en') => d[l] || d.en; })();
  const update = spec.update;
  const apply = spec.apply ?? (update ? (ctx: ApplyContext, parts: Readonly<Parts>, payload: P) => ({ parts: update(ctx, parts, payload) }) : undefined);
  if (!apply) throw new Error(`Command ${spec.type}: provide update() or apply()`);
  return {
    type: spec.type,
    schema: spec.schema,
    apply,
    describe,
    ...(spec.touches ? { touches: spec.touches } : {}),
    rights: { minRole: spec.rights?.minRole ?? 'editor', aiAllowed: spec.rights?.aiAllowed ?? true, ...(spec.rights?.forbidsStatuses ? { forbidsStatuses: spec.rights.forbidsStatuses } : {}) },
    ...(spec.examples ? { examples: spec.examples } : {}),
    ...(spec.fuzz ? { fuzz: spec.fuzz } : {}),
  };
}

export const examplesOf = <P>(cmd: CommandDef<P>): CommandExamples<P> | undefined => (cmd as CommandWithExamples<P>).examples;

/** Replace one part, returning the full parts object (commands return all parts). */
export const withPart = (parts: Readonly<Parts>, path: string, value: unknown): Parts => ({ ...parts, [path]: value as Json });

/** Typed read of a part (the shell/bus validated it against the schema on load). */
export const readPart = <T>(parts: Readonly<Parts>, path: string): T => parts[path] as unknown as T;

/** Typed read of all payloads connected to an input port. */
export const inputPayloads = <T>(inputs: Record<string, { payload: unknown }[]> | undefined, port: string): T[] =>
  (inputs?.[port] ?? []).map(x => x.payload as T).filter(x => x !== undefined && x !== null);

// ---------- registry ----------

export function createRegistry(plugins: ComponentTypePlugin[] = []): TypeRegistry & { commands(): Map<string, { plugin: ComponentTypePlugin; command: CommandDef<unknown> }> } {
  const map = new Map<string, ComponentTypePlugin>();
  const registry = {
    register(plugin: ComponentTypePlugin) {
      const problems = manifestProblems(plugin.manifest);
      if (problems.length) throw new Error(`Cannot register ${plugin.manifest?.id ?? '(no id)'}: ${problems.join('; ')}`);
      if (map.has(plugin.manifest.id)) throw new Error(`Type ${plugin.manifest.id} is already registered`);
      map.set(plugin.manifest.id, plugin);
    },
    get: (typeId: string) => map.get(typeId),
    list: () => [...map.values()],
    /** Command type → owning plugin and definition (for the command bus and AI tool schemas). */
    commands() {
      const out = new Map<string, { plugin: ComponentTypePlugin; command: CommandDef<unknown> }>();
      for (const plugin of map.values()) for (const command of plugin.commands) out.set(command.type, { plugin, command });
      return out;
    },
  };
  for (const p of plugins) registry.register(p);
  return registry;
}
