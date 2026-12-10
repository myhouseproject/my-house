// Simple step flow for a room on its own floor (room planner feature 2): Shape → Style → Furnish → View as a thin
// guide over the editors of the room's folder – never a new editor and never a lock. Each step is ticked from the
// data (walls drawn, a style chosen, something placed, a 3D view made). Pure: no runtime, no React.
import type { ComponentId, Connector, Json, LoadedComponent, ProjectState } from '../../core/model';
import { planIsEmpty, roomSettingsOf } from './plan';

export type RoomStepId = 'shape' | 'style' | 'furnish' | 'view';
export interface RoomStep { id: RoomStepId; done: boolean }
export interface RoomSteps { tool: LoadedComponent; plan?: ComponentId; model?: ComponentId; steps: RoomStep[]; current?: RoomStepId; next?: RoomStepId }

const live = (s: ProjectState) => Object.values(s.components).filter(c => !c.component.lifecycle.deleted);

/** The room behind an item: the room's tool itself, its own floor plan, or another item in the room's folder. */
export function roomOf(state: ProjectState, id: ComponentId): LoadedComponent | undefined {
  const me = state.components[id]; if (!me || me.component.lifecycle.deleted) return undefined;
  if (roomSettingsOf(me.component.settings)) return me;
  const tools = live(state).filter(c => roomSettingsOf(c.component.settings));
  return tools.find(t => roomSettingsOf(t.component.settings)!.plan === id) ?? (me.component.folder ? tools.find(t => t.component.folder === me.component.folder) : undefined);
}

export function roomSteps(state: ProjectState, id: ComponentId): RoomSteps | undefined {
  const tool = roomOf(state, id); if (!tool) return undefined;
  const rs = roomSettingsOf(tool.component.settings)!;
  const type = tool.component.type.id, part = (f: string) => tool.parts[f] as Record<string, unknown> | undefined;
  const plan = rs.plan && state.components[rs.plan] && !state.components[rs.plan].component.lifecycle.deleted ? rs.plan : undefined;
  const model = live(state).find(c => c.component.type.id === 'myhouse.model' && !!tool.component.folder && c.component.folder === tool.component.folder)?.component.id;
  const steps: RoomStep[] = [{ id: 'shape', done: plan ? !planIsEmpty(state, plan) : rs.plan === '' }];
  if (type === 'myhouse.furnishing' || type === 'myhouse.kitchen') {
    const settings = (part(type === 'myhouse.kitchen' ? 'kitchen.yaml' : 'furnishing.yaml')?.settings ?? {}) as { style?: string };
    steps.push({ id: 'style', done: !!settings.style });
    const n = type === 'myhouse.kitchen' ? ((part('kitchen.yaml')?.runs as unknown[] | undefined) ?? []).length : ((part('furnishing.yaml')?.items as unknown[] | undefined) ?? []).length;
    steps.push({ id: 'furnish', done: n > 0 });
  } else if (type === 'myhouse.bathroom') steps.push({ id: 'furnish', done: false });
  steps.push({ id: 'view', done: !!model });
  const here = state.components[id]?.component.type.id;
  const current: RoomStepId | undefined = id === plan ? 'shape' : id === model || here === 'myhouse.model' ? 'view' : id === tool.component.id ? (steps.find(s => s.id === 'style' && !s.done) ? 'style' : steps.some(s => s.id === 'furnish') ? 'furnish' : undefined) : undefined;
  const next = steps.find(s => !s.done && s.id !== current)?.id;
  return { tool, ...(plan ? { plan } : {}), ...(model ? { model } : {}), steps, ...(current ? { current } : {}), ...(next ? { next } : {}) };
}

type Cmd = { type: string; target: string; payload: Json };
/** The View step's 3D item: a building model in the room's folder fed by the room's own floor plan and its furniture. */
export function planRoomView(state: ProjectState, r: RoomSteps, name: string): { commands: Cmd[]; id: ComponentId } | undefined {
  if (!r.plan) return undefined;
  const ws = state.workspace.id;
  const ids = new Set(Object.keys(state.components));
  let id = `${r.tool.component.id}-3d`; for (let i = 2; ids.has(id); i++) id = `${r.tool.component.id}-3d-${i}`;
  const conn = (cid: string, port: string, from: ComponentId, out: string): Cmd => ({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: cid, target: { port }, source: { component: from, port: out }, policy: 'live' } satisfies Connector as unknown as Json } });
  const commands: Cmd[] = [
    { type: 'core.createComponent', target: `${ws}/`, payload: { id, type: 'myhouse.model', name, ...(r.tool.component.folder ? { folder: r.tool.component.folder } : {}) } },
    conn('c-levels', 'levels', r.plan, 'level'),
  ];
  if (r.tool.component.type.id === 'myhouse.furnishing' || r.tool.component.type.id === 'myhouse.kitchen') commands.push(conn('c-placements', 'placements', r.tool.component.id, 'placements'));
  return { commands, id };
}
