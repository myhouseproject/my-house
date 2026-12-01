// Saved canvases per workspace (E05-F03-S01): 'Całość', 'Łazienka R07', 'Ogród' … A canvas stores ONLY node
// positions and visibility – the wiring stays one truth in the components' connectors. Stored in
// `workspace.settings.canvases` (versioned with the workspace, undoable through core.updateWorkspace). The implicit
// default canvas 'all' shows every node; its positions keep living in the browser (layout preference).
import type { Json, Workspace } from '../../core/model';

export interface SavedCanvas {
  id: string;                                   // slug, unique in the workspace
  name: string;
  /** Components shown on this canvas (undefined = all). */
  nodes?: string[];
  positions: Record<string, { x: number; y: number }>;
}
export const DEFAULT_CANVAS = 'all';
const KEY = 'canvases';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function readCanvases(ws: Pick<Workspace, 'settings'> | undefined): SavedCanvas[] {
  const raw = ws?.settings?.[KEY];
  if (!Array.isArray(raw)) return [];
  const out: SavedCanvas[] = [];
  for (const c of raw) {
    if (!isObj(c) || typeof c.id !== 'string' || typeof c.name !== 'string') continue;
    const positions: SavedCanvas['positions'] = {};
    if (isObj(c.positions)) for (const [k, v] of Object.entries(c.positions)) if (isObj(v) && typeof v.x === 'number' && typeof v.y === 'number') positions[k] = { x: v.x, y: v.y };
    out.push({ id: c.id, name: c.name, positions, ...(Array.isArray(c.nodes) ? { nodes: c.nodes.filter((x): x is string => typeof x === 'string') } : {}) });
  }
  return out;
}

/** New settings object with the canvases replaced (other settings untouched). */
export function withCanvases(ws: Pick<Workspace, 'settings'>, canvases: SavedCanvas[]): Record<string, Json> {
  const next: Record<string, Json> = { ...ws.settings };
  if (canvases.length) next[KEY] = canvases.map(c => ({ id: c.id, name: c.name, positions: c.positions, ...(c.nodes ? { nodes: c.nodes } : {}) })) as unknown as Json;
  else delete next[KEY];
  return next;
}

export function slugOf(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kanwa';
  let id = base, i = 2;
  while (taken.has(id) || id === DEFAULT_CANVAS) id = `${base}-${i++}`;
  return id;
}

export const canvasOps = {
  create(list: SavedCanvas[], name: string, nodes?: string[], positions: SavedCanvas['positions'] = {}): { list: SavedCanvas[]; id: string } {
    const id = slugOf(name, new Set(list.map(c => c.id)));
    return { list: [...list, { id, name, positions, ...(nodes ? { nodes } : {}) }], id };
  },
  rename: (list: SavedCanvas[], id: string, name: string) => list.map(c => (c.id === id ? { ...c, name } : c)),
  remove: (list: SavedCanvas[], id: string) => list.filter(c => c.id !== id),
  move: (list: SavedCanvas[], id: string, node: string, at: { x: number; y: number }) =>
    list.map(c => (c.id === id ? { ...c, positions: { ...c.positions, [node]: { x: Math.round(at.x), y: Math.round(at.y) } } } : c)),
  show(list: SavedCanvas[], id: string, node: string, on: boolean, all: string[]) {
    return list.map(c => {
      if (c.id !== id) return c;
      const cur = new Set(c.nodes ?? all);
      if (on) cur.add(node); else cur.delete(node);
      const positions = { ...c.positions };
      if (!on) delete positions[node];
      return { ...c, nodes: all.filter(x => cur.has(x)), positions };
    });
  },
};

/** Visible node ids of a canvas (all nodes for the default canvas or a canvas without a node list). */
export function visibleOn(canvas: SavedCanvas | undefined, all: string[]): Set<string> {
  return new Set(canvas?.nodes ? canvas.nodes.filter(id => all.includes(id)) : all);
}
