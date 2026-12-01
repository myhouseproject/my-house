// Command bus: the only write path. Validates envelopes (target scope, zod payload, rights), dispatches core.*
// commands and plugin CommandDefs from the registry, applies changesets atomically and derives forward/inverse
// patches for undo/redo.
import type { Author, ClaimInput, CommandEnvelope, Changeset, ComponentId, Patch, ProjectState, Role } from '../core/model';
import type { CommandDef } from '../sdk/plugin';
import { CommandError, CORE_COMMANDS, getComponent, partRefsFor, touch, type CoreContext } from './core';
import { applyPatches, diff } from './patch';
import { createUlid } from './ulid';

export const ROLE_RANK: Record<Role, number> = { viewer: 0, contractor: 1, assistant: 2, editor: 3, owner: 4 };
export const isAgent = (a: Author) => a.startsWith('agent:');

export interface BusContext extends CoreContext {
  /** Role of the human user in this workspace (default 'owner': the only user before auth exists). */
  role?: Role;
}

export interface Rights { minRole: Role; aiAllowed: boolean; forbidsStatuses?: string[] }

export function checkRights(rights: Rights, author: Author, role: Role, claim?: ClaimInput, type = ''): void {
  if (isAgent(author)) {
    if (!rights.aiAllowed) throw new CommandError(`${type}: not allowed for the AI assistant`, undefined, 'rights');
    if (rights.minRole === 'owner') throw new CommandError(`${type}: owner only`, undefined, 'rights');
    // status ceiling: AI-authored claims are assumptions, never measured or ordered (system-design §9.3)
    if (claim && (claim.status === 'measured' || claim.status === 'ordered'))
      throw new CommandError(`${type}: the AI assistant cannot record ${claim.status} values`, undefined, 'rights');
  } else if (ROLE_RANK[role] < ROLE_RANK[rights.minRole]) {
    throw new CommandError(`${type}: needs role ${rights.minRole} (you are ${role})`, undefined, 'rights');
  }
  if (claim && rights.forbidsStatuses?.includes(claim.status))
    throw new CommandError(`${type}: status ${claim.status} is not allowed for this command`, undefined, 'rights');
}

/** Rights metadata of a command type (for UI enablement and AI tool schemas). */
export function rightsOf(ctx: BusContext, type: string, componentType?: string): Rights | undefined {
  const core = CORE_COMMANDS.get(type);
  if (core) return core.rights;
  const plugin = componentType ? ctx.registry.get(componentType) : undefined;
  return plugin?.commands.find(c => c.type === type)?.rights
    ?? ctx.registry.list().flatMap(p => p.commands).find(c => c.type === type)?.rights;
}

/** Resolve the envelope target within the open workspace. */
export function resolveTarget(state: ProjectState, cmd: CommandEnvelope): ComponentId | undefined {
  const t = cmd.target, i = t.indexOf('/');
  if (i < 0) throw new CommandError(`Invalid target '${t}' (expected '<workspace>/' or '<workspace>/<component>')`, cmd);
  if (t.slice(0, i) !== state.workspace.id) throw new CommandError(`Command targets workspace ${t.slice(0, i)}, open workspace is ${state.workspace.id}`, cmd, 'rights');
  return t.slice(i + 1) || undefined;
}

/** Apply one command. Pure; throws CommandError. */
export function applyCommand(state: ProjectState, cmd: CommandEnvelope, ctx: BusContext): ProjectState {
  try {
    const target = resolveTarget(state, cmd);
    const role = ctx.role ?? 'owner';
    const core = CORE_COMMANDS.get(cmd.type);
    if (core) {
      if (core.scope === 'component' && !target) throw new CommandError(`${cmd.type} needs a component target`, cmd);
      if (core.scope === 'workspace' && target) throw new CommandError(`${cmd.type} targets the workspace ('${state.workspace.id}/')`, cmd);
      checkRights(core.rights, cmd.author, role, cmd.claim, cmd.type);
      const parsed = core.schema.safeParse(cmd.payload);
      if (!parsed.success) throw new CommandError(`${cmd.type}: ${parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`, cmd);
      if (target) {
        const lock = state.components[target]?.component.lifecycle.locked;
        if (lock && cmd.type !== 'core.renameComponent' && cmd.type !== 'core.moveComponent' && role !== 'owner')
          throw new CommandError(`${target} is locked: ${lock.reason}`, cmd, 'rights');
      }
      return core.apply(state, parsed.data, cmd, ctx, target);
    }
    if (!target) throw new CommandError(`Unknown workspace command ${cmd.type}`, cmd, 'unknown');
    return applyPluginCommand(state, target, cmd, ctx, role);
  } catch (e) {
    if (e instanceof CommandError) throw e.command ? e : new CommandError(e.message, cmd, e.code);
    throw new CommandError(`${cmd.type}: ${(e as Error).message}`, cmd);
  }
}

function applyPluginCommand(state: ProjectState, target: ComponentId, cmd: CommandEnvelope, ctx: BusContext, role: Role): ProjectState {
  const { component, parts } = getComponent(state, target);
  if (component.lifecycle.deleted) throw new CommandError(`${target} is in the recycle bin`, cmd);
  if (component.lifecycle.locked) throw new CommandError(`${target} is locked: ${component.lifecycle.locked.reason}`, cmd, 'rights');
  const plugin = ctx.registry.get(component.type.id);
  if (!plugin) throw new CommandError(`Component type ${component.type.id} is not installed – ${target} is read-only`, cmd, 'unknown');
  const def = plugin.commands.find(d => d.type === cmd.type) as CommandDef<unknown> | undefined;
  if (!def) throw new CommandError(`Unknown command ${cmd.type} for ${component.type.id}`, cmd, 'unknown');
  checkRights(def.rights, cmd.author, role, cmd.claim, cmd.type);
  const parsed = def.schema.safeParse(cmd.payload);
  if (!parsed.success) throw new CommandError(`${cmd.type}: ${parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`, cmd);
  const out = def.apply({ component, at: cmd.at, author: cmd.author, claim: cmd.claim }, parts, parsed.data);
  const next = touch(component, cmd, { parts: partRefsFor(plugin, component.parts, out.parts), ...(out.settings ? { settings: out.settings } : {}) });
  return { ...state, components: { ...state.components, [target]: { component: next, parts: out.parts } } };
}

export interface Applied { changeset: Changeset; forward: Patch[]; inverse: Patch[]; group?: string }

/** Apply a changeset atomically (all commands or none). */
export function applyChangeset(state: ProjectState, changeset: Changeset, ctx: BusContext): { state: ProjectState; applied: Applied } {
  let next = state;
  for (const cmd of changeset.commands) next = applyCommand(next, cmd, ctx);
  return { state: next, applied: { changeset, forward: diff(state, next), inverse: diff(next, state) } };
}

export const undoApplied = (state: ProjectState, a: Applied) => applyPatches(state, a.inverse);
export const redoApplied = (state: ProjectState, a: Applied) => applyPatches(state, a.forward);

/** Replay changesets (drafts, determinism tests). Throws on the first failure. */
export function replay(state: ProjectState, changesets: Changeset[], ctx: BusContext): { state: ProjectState; applied: Applied[] } {
  const applied: Applied[] = [];
  for (const cs of changesets) { const r = applyChangeset(state, cs, ctx); state = r.state; applied.push(r.applied); }
  return { state, applied };
}

export type CommandInput = Omit<CommandEnvelope, 'id' | 'at' | 'author'> & { author?: Author };

/** Envelope factory with ULIDs and a clock (inject both for deterministic tests). */
export function createEnvelopes(opts: { author: Author; clock?: () => string; ids?: () => string }) {
  const ids = opts.ids ?? createUlid();
  const clock = opts.clock ?? (() => new Date().toISOString());
  return {
    envelope(input: CommandInput, at = clock()): CommandEnvelope {
      return { ...input, id: ids(), at, author: input.author ?? opts.author };
    },
    changeset(label: string, inputs: CommandInput[], author = opts.author): Changeset {
      const at = clock();
      const commands = inputs.map(i => ({ ...i, id: ids(), at, author: i.author ?? author }));
      return { id: ids(), label, author, at, commands };
    },
  };
}

/** Human label for a command (plugin describe() or core text). */
export function describeCommand(cmd: CommandEnvelope, ctx: BusContext, state: ProjectState | null, locale: 'pl' | 'en' = 'pl'): string {
  if (cmd.label) return cmd.label;
  const id = cmd.target.split('/')[1];
  if (!cmd.type.startsWith('core.') && state && id) {
    const c = state.components[id];
    const d = c && ctx.registry.get(c.component.type.id)?.commands.find(x => x.type === cmd.type);
    if (d) { try { return d.describe(d.schema.parse(cmd.payload), locale); } catch { /* fall through */ } }
  }
  const p = (cmd.payload ?? {}) as Record<string, unknown>;
  const L = locale === 'pl';
  switch (cmd.type) {
    case 'core.createComponent': return L ? `Nowy komponent „${p.name}”` : `New component “${p.name}”`;
    case 'core.renameComponent': return L ? `Zmiana nazwy ${id} na „${p.name}”` : `Rename ${id} to “${p.name}”`;
    case 'core.deleteComponent': return L ? `Usuń ${id} (kosz)` : `Delete ${id} (recycle bin)`;
    case 'core.restoreComponent': return L ? `Przywróć ${id}` : `Restore ${id}`;
    case 'core.purgeComponent': return L ? `Usuń trwale ${id}` : `Purge ${id}`;
    case 'core.connect': return L ? `Połącz ${id}` : `Connect ${id}`;
    case 'core.disconnect': return L ? `Rozłącz ${id}.${p.connectorId}` : `Disconnect ${id}.${p.connectorId}`;
    case 'core.refresh': return L ? `Aktualizuj ${id}` : `Refresh ${id}`;
    case 'core.replaceDefinition': return L ? `Przywróć ${id} z wersji ${p.restoredFrom ?? ''}`.trim() : `Restore ${id} from ${p.restoredFrom ?? 'a past version'}`;
    case 'core.pin': return L ? `Przypnij ${id}.${p.connectorId}` : `Pin ${id}.${p.connectorId}`;
    default: return `${cmd.type}${id ? ' ' + id : ''}`;
  }
}

export { CommandError };
