// View-mode switcher (#824): one labelled list after the ribbon tabs of Building, Installations and Interior design
// items. It sits in the tab row, which every item already has, so the drawing keeps its full height. The mode is
// saved on the item it belongs to (settings `viewMode`), also when the 3D model fills the pane in 3D or Dollhouse.
// Unfolded room needs a selected room: until one is selected it is disabled, with the hint in its label.
import type { ComponentId } from '../../core/model';
import { useShell } from '../context';
import { ROOM_MODES, VIEW_MODES, VIEW_MODE_KEY, viewModeOf, type ViewMode } from '../viewModes';
import { faceOfWall, roomsFor, selectedRoom, surfacesFor, wallsFor } from '../wallViews';

export function ViewModeSwitch({ ws, item, sel }: { ws: string; item: ComponentId; sel: readonly string[] }) {
  const { snap, runtime, t } = useShell();
  const st = snap.current, outputs = snap.outputs ?? {};
  const mode = viewModeOf(st?.components[item]?.component.settings);
  const surfaces = st ? surfacesFor(st, outputs, item) : undefined;
  const room = st ? selectedRoom(roomsFor(st, outputs, item), sel, surfaces ? faceOfWall(wallsFor(st, outputs, item), surfaces, sel) : undefined) : undefined;
  const set = (m: ViewMode) => runtime.dispatch({ type: 'core.updateSettings', target: `${ws}/${item}`, payload: { settings: { [VIEW_MODE_KEY]: m === 'plan' ? null : m } } } as never);
  return (
    <label className="sh-vmode" data-testid="vm-bar">
      <span>{t('vm.label')}</span>
      <select value={mode} onChange={e => set(e.target.value as ViewMode)} data-testid="vm-select">
        {VIEW_MODES.map(m => {
          const off = ROOM_MODES.has(m) && !room && mode !== m;
          return <option key={m} value={m} disabled={off}>{t(`vm.${m}` as never)}{off ? ` (${t('vm.needsRoom')})` : ''}</option>;
        })}
      </select>
    </label>
  );
}
