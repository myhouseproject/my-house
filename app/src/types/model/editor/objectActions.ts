// On-object toolbar of the building model (ux-v2 spec §4.3, plan S4a): ≤ 4 actions on the selection plus "More". The
// same list is the canvas context menu (Shift F10 / context-menu key, handled by the host). Only actions on the
// selection – nothing that creates unrelated things.
//   roof      Shape · Pitch · Overhang · Zoom to it                 More: Delete
//   slab      Edit · Zoom to it                                     More: Delete
//   stair     Edit · Zoom to it                                     More: Delete
//   wall      Move · Thickness · Open the floor plan · Zoom to it   (the edit is saved in the floor plan that owns it)
//   opening   Move along the wall · Open the floor plan · Zoom to it
//   room      Clear height · Open the floor plan · Zoom to it
//   other     Zoom to it (+ Open the owning part)
//   several   Zoom to them · Clear selection
import type { ChromeCommand, ObjectToolbar } from '../../../sdk/chrome';
import { ICON } from './chrome';

export type FocusField = 'shape' | 'pitch' | 'overhang' | 'move' | 'thickness' | 'height' | 'main';
export type SelKind = 'roof' | 'slab' | 'stair' | 'railing' | 'post' | 'wall' | 'opening' | 'room' | 'other';
export interface ObjectDeps {
  kind: SelKind | null;
  /** "Roof RF1", "Wall W3" … */
  title: string;
  count: number;
  readOnly: boolean;
  /** The owning floor plan accepts routed edits (false: read-only, not connected, protected …). */
  canEdit: boolean;
  /** Why an edit is not possible (shown as the disabled reason). */
  whyNot?: string;
  focusField(f: FocusField): void;
  edit?(): void;
  remove?(): void;
  openOwner?(): void;
  fitSelection(): void;
  clear(): void;
}

const RO = { reason: 'This is a past version – it cannot be changed.' } as const;

/** Toolbar and full action list for the current selection. Exported for tests. */
export function objectActions(d: ObjectDeps): { toolbar: ObjectToolbar | null; all: ChromeCommand[] } {
  if (!d.count || (!d.kind && d.count === 1)) return { toolbar: null, all: [] };
  const cmd = (id: string, label: string, icon: string, run: () => void, writes = true): ChromeCommand => {
    const c: ChromeCommand = { id: `model.obj.${id}`, label, icon, run };
    if (!writes) return c;
    if (d.readOnly) return { ...c, disabled: RO };
    if (!d.canEdit) return { ...c, disabled: { reason: d.whyNot || 'This element cannot be changed here.' } };
    return c;
  };
  const zoom = cmd('zoom', d.count > 1 ? 'Zoom to them' : 'Zoom to it', ICON.fit, d.fitSelection, false);
  const open = d.openOwner ? [cmd('open', 'Open the floor plan', ICON.open, d.openOwner, false)] : [];
  let actions: ChromeCommand[], more: ChromeCommand[] = [];
  if (d.count > 1) {
    actions = [zoom, cmd('deselect', 'Clear selection', ICON.close, d.clear, false)];
  } else {
    const del = d.remove ? [cmd('delete', 'Delete', ICON.trash, d.remove)] : [];
    switch (d.kind) {
      case 'roof':
        actions = [cmd('shape', 'Shape', ICON.roof, () => d.focusField('shape')), cmd('pitch', 'Pitch', ICON.pitch, () => d.focusField('pitch')), cmd('overhang', 'Overhang', ICON.overhang, () => d.focusField('overhang')), zoom];
        more = del; break;
      case 'slab': case 'stair': case 'railing': case 'post':
        actions = [cmd('edit', 'Edit', ICON.edit, () => d.edit?.()), zoom];
        more = del; break;
      case 'wall':
        actions = [cmd('move', 'Move', ICON.move, () => d.focusField('move')), cmd('thickness', 'Thickness', ICON.slab, () => d.focusField('thickness')), ...open, zoom]; break;
      case 'opening':
        actions = [cmd('move', 'Move along the wall', ICON.move, () => d.focusField('move')), ...open, zoom]; break;
      case 'room':
        actions = [cmd('height', 'Clear height', ICON.height, () => d.focusField('height')), ...open, zoom]; break;
      default:
        actions = [zoom, ...open];
    }
  }
  return { toolbar: { label: `Actions for: ${d.count > 1 ? `${d.count} elements` : d.title}`, actions, more }, all: [...actions, ...more] };
}
