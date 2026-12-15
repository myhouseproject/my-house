// View-mode switcher (#824): one labelled list after the ribbon tabs of Building, Installations and Interior design
// items. It sits in the tab row, which every item already has, so the drawing keeps its full height. The mode is
// saved on the item it belongs to (settings `viewMode`), also when the 3D model fills the pane in 3D or Dollhouse.
import type { ComponentId } from '../../core/model';
import { useShell } from '../context';
import { VIEW_MODES, VIEW_MODES_READY, VIEW_MODE_KEY, viewModeOf, type ViewMode } from '../viewModes';

export function ViewModeSwitch({ ws, item }: { ws: string; item: ComponentId }) {
  const { snap, runtime, t } = useShell();
  const mode = viewModeOf(snap.current?.components[item]?.component.settings);
  const set = (m: ViewMode) => runtime.dispatch({ type: 'core.updateSettings', target: `${ws}/${item}`, payload: { settings: { [VIEW_MODE_KEY]: m === 'plan' ? null : m } } } as never);
  return (
    <label className="sh-vmode" data-testid="vm-bar">
      <span>{t('vm.label')}</span>
      <select value={mode} onChange={e => set(e.target.value as ViewMode)} data-testid="vm-select">
        {VIEW_MODES.map(m => {
          const ready = VIEW_MODES_READY.has(m);
          return <option key={m} value={m} disabled={!ready}>{t(`vm.${m}` as never)}{ready ? '' : ` (${t('vm.soon')})`}</option>;
        })}
      </select>
    </label>
  );
}
