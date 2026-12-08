// On-object toolbar of the floor plan (ux-v2 spec §4.3, plan S3): ≤ 4 actions on the selection plus "More" (the
// remaining selection actions, then Delete). The same list is the canvas context menu (right click, long press,
// Shift F10). Only actions on the selection – nothing that creates unrelated things.
//   room     Rename · Clear height · Add window · Split            More: Divide without a wall, Move, Copy, Rotate, Mirror, Zoom to it, Delete
//   wall     Add door · Add window · Move · Length                 More: Copy, Rotate, Mirror, Array, Match properties, Zoom to it, Delete
//   door     Flip side · Hinge left · Hinge right · Width          More: Move, Copy, Match properties, Zoom to it, Delete
//   window   Flip side · Width · Move                              More: Copy, Match properties, Zoom to it, Delete
//   several  Move · Copy · Rotate · Mirror                         More: Array, Zoom to them, Clear selection, Delete
import type { ChromeCommand, ObjectToolbar } from '../../../sdk/chrome';
import type { PlanSolution } from '../../../kernel/api';
import type { Emitted } from '../../../sdk/ui';
import { kindIndex, openingOf, roomOf, wallOf } from './plan';
import { ICON, type ToolId } from './chrome';

export type FocusField = 'name' | 'height' | 'main';
export interface ObjectDeps {
  sol: PlanSolution;
  readOnly: boolean;
  label(id: string): string;
  tool(id: ToolId, preset?: 'door' | 'window'): void;
  focusField(f: FocusField): void;
  emit(cmd: Emitted): void;
  select(ids: string[]): void;
  fitSelection(): void;
  /** Split a room: the wall tool with a partition. */
  split(): void;
}

const RO = { reason: 'This is a past version – it cannot be changed.' } as const;

/** Toolbar and full action list (context menu) for `ids`. Exported for tests. */
export function objectActions(ids: string[], d: ObjectDeps): { toolbar: ObjectToolbar | null; all: ChromeCommand[] } {
  if (!ids.length) return { toolbar: null, all: [] };
  const w = (c: ChromeCommand): ChromeCommand => (d.readOnly && c.id !== 'floorplan.obj.zoom' && c.id !== 'floorplan.obj.deselect' ? { ...c, disabled: RO } : c);
  const cmd = (id: string, label: string, icon: string, run: () => void): ChromeCommand => w({ id: `floorplan.obj.${id}`, label, icon, run });
  const tool = (id: ToolId, label: string, preset?: 'door' | 'window') => cmd(preset ? `add-${preset}` : id, label, preset === 'window' ? ICON.window : preset === 'door' ? ICON.door : ICON[id as keyof typeof ICON] ?? ICON.move, () => d.tool(id, preset));
  const zoom = cmd('zoom', ids.length > 1 ? 'Zoom to them' : 'Zoom to it', ICON.fit, d.fitSelection);
  const del = cmd('delete', ids.length > 1 ? `Delete ${ids.length} elements` : 'Delete', ICON.trash, () => d.emit({ type: 'floorplan.deleteElements', payload: { ids } }));
  const flip = (o: string, payload: Record<string, unknown>, id: string, label: string, icon: string) => cmd(id, label, icon, () => d.emit({ type: 'floorplan.flipOpening', payload: { opening: o, ...payload } }));
  const title = ids.length > 1 ? `${ids.length} elements` : d.label(ids[0]);
  let actions: ChromeCommand[], more: ChromeCommand[];
  if (ids.length > 1) {
    actions = [tool('move', 'Move'), tool('copy', 'Copy'), tool('rotate', 'Rotate'), tool('mirror', 'Mirror')];
    more = [tool('array', 'Array'), zoom, w({ id: 'floorplan.obj.deselect', label: 'Clear selection', icon: ICON.close, run: () => d.select([]) }), del];
  } else {
    const id = ids[0], kind = kindIndex(d.sol)(id), o = openingOf(d.sol, id);
    if (roomOf(d.sol, id)) {
      actions = [cmd('rename', 'Rename', ICON.edit, () => d.focusField('name')), cmd('height', 'Clear height', ICON.height, () => d.focusField('height')), tool('opening', 'Add window', 'window'), cmd('split', 'Split', ICON.wall, d.split)];
      more = [tool('separator', 'Divide without a wall'), tool('move', 'Move'), tool('copy', 'Copy'), tool('rotate', 'Rotate'), tool('mirror', 'Mirror'), zoom, del];
    } else if (wallOf(d.sol, id)) {
      actions = [tool('opening', 'Add door', 'door'), tool('opening', 'Add window', 'window'), tool('move', 'Move'), cmd('length', 'Length', ICON.dimension, () => d.focusField('main'))];
      more = [tool('copy', 'Copy'), tool('rotate', 'Rotate'), tool('mirror', 'Mirror'), tool('array', 'Array'), tool('match', 'Match properties'), zoom, del];
    } else if (o && o.kind === 'door') {
      actions = [flip(id, {}, 'flip', 'Flip side', ICON.mirror), flip(id, { swing: 'L' }, 'hinge-left', 'Hinge left', ICON.door), flip(id, { swing: 'R' }, 'hinge-right', 'Hinge right', ICON.door), cmd('width', 'Width', ICON.dimension, () => d.focusField('main'))];
      more = [tool('move', 'Move'), tool('copy', 'Copy'), tool('match', 'Match properties'), zoom, del];
    } else if (o) {
      actions = [flip(id, {}, 'flip', 'Flip side', ICON.mirror), cmd('width', 'Width', ICON.dimension, () => d.focusField('main')), tool('move', 'Move')];
      more = [tool('copy', 'Copy'), tool('match', 'Match properties'), zoom, del];
    } else {
      actions = kind === 'frozen' ? [] : [tool('move', 'Move')];
      more = [zoom, del];
    }
  }
  return { toolbar: { label: `Actions for: ${title}`, actions, more }, all: [...actions, ...more] };
}
