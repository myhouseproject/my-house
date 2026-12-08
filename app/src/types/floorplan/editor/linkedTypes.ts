// Linked-catalog wall types in the editor (H1-B1/B2): the wall type list (plan types, then the linked catalog's, then
// the default library; a plan copy of a catalog type shows the catalog's current definition) and the `typeDefs` a
// command needs when it uses a catalog type that is not in the plan yet (commands have no inputs).
import type { Parts } from '../../../sdk';
import type { Emitted } from '../../../sdk/ui';
import { libraryWallTypes, linkedTypeDefs, planParts } from '../plan-model';
import { WALL_TYPES, presetOf } from './presets';
import type { WallTypePreset } from './tools/context';

/** The command with `typeDefs` for the linked-catalog types it references (addWall: type + chainFix types; setWallType). */
export function withTypeDefs(cmd: Emitted, parts: Readonly<Parts>, inputs: unknown): Emitted {
  if (cmd.type !== 'floorplan.addWall' && cmd.type !== 'floorplan.setWallType') return cmd;
  const p = cmd.payload as { type?: unknown; chainFix?: { type?: unknown }[] };
  const ids = [p.type, ...(p.chainFix ?? []).map(f => f.type)].filter((x): x is string => typeof x === 'string');
  const defs = linkedTypeDefs(ids, parts, inputs);
  return defs.length ? { ...cmd, payload: { ...cmd.payload, typeDefs: defs } } : cmd;
}

/** Wall types offered by the Wall tool and the wall Properties: plan, linked catalog, default library (no duplicates). */
export function wallTypeList(parts: Readonly<Parts>, inputs: unknown): WallTypePreset[] {
  let own: ReturnType<typeof planParts>['walls']['types'] = [];
  try { own = planParts(parts).walls.types; } catch { /* unreadable parts */ }
  const linked = libraryWallTypes(inputs), live = new Map(linked.map(t => [t.id, t]));
  const mine = own.map(t => {
    const l = t.source === 'catalog' ? live.get(t.id) : undefined;
    return presetOf(l ?? { ...t, layers: t.layers.map(x => ({ ...x, thickness: { value: x.thickness.value } })) });
  });
  for (const t of linked) if (!mine.some(o => o.id === t.id)) mine.push(presetOf(t));
  return [...mine, ...WALL_TYPES.filter(w => !mine.some(o => o.id === w.id))];
}

/** A mirrored variant '<id>~' is the same type (layers reversed) – for lists, "— mixed —" and type changes. */
export const baseType = (id: string): string => (id.endsWith('~') ? id.slice(0, -1) : id);
