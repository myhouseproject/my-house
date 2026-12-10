// The step bar of a room on its own floor (feature 2): 1 Shape · 2 Style · 3 Furnish · 4 View, ticked from the data,
// with "Next: …" on the right. Shown above the editors of the room's folder; closable per room (tool setting).
import { Button, I, cx, useToast } from '../../sdk/ui/kit';
import type { Json } from '../../core/model';
import { useShell } from '../context';
import { R } from '../router';
import { bindUndo } from '../undoBind';
import type { StringKey } from '../i18n';
import { ROOM_SETTINGS } from './plan';
import { planRoomView, roomSteps, type RoomStepId } from './steps';

/** canCreate: a new 3D item may be made and the bar hidden – also in a locked room (the lock protects the room's
 *  own items, not the workspace); false in a past version and on the phone. */
export function RoomStepsBar({ id, canCreate }: { id: string; canCreate: boolean }) {
  const { t, snap, runtime, navigate } = useShell();
  const toast = useToast();
  const state = snap.current;
  const r = state ? roomSteps(state, id) : undefined;
  if (!state || !r) return null;
  const rs = r.tool.component.settings[ROOM_SETTINGS] as Record<string, Json>;
  if (rs.steps === false) return null;
  const ws = state.workspace.id, tool = r.tool.component.id;
  const go = (s: RoomStepId) => {
    if (s === 'shape') { navigate(r.plan && r.steps[0].done ? R.component(ws, r.plan) : R.component(ws, tool, { dialog: 'room' })); return; }
    if (s === 'style' || s === 'furnish') { navigate(R.component(ws, tool)); return; }
    if (r.model) { navigate(R.component(ws, r.model)); return; }
    const p = planRoomView(state, r, t('room.view3d', { room: r.tool.component.name }));
    if (!p || !canCreate) return;
    runtime.transact(t('room.view3d', { room: r.tool.component.name }), p.commands as never);
    toast({ text: t('room.view3d', { room: r.tool.component.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
    navigate(R.component(ws, p.id));
  };
  const hide = () => runtime.transact(t('room.steps.hide'), [{ type: 'core.updateSettings', target: `${ws}/${tool}`, payload: { settings: { [ROOM_SETTINGS]: { ...rs, steps: false } } } }] as never);
  return (
    <nav className="sh-rsteps" aria-label={t('room.steps')} data-testid="room-steps">
      <ol>
        {r.steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={cx('sh-rsteps__step', s.done && 'is-done', r.current === s.id && 'is-current')} aria-current={r.current === s.id ? 'step' : undefined}
              disabled={s.id === 'view' && !r.model && (!r.plan || !canCreate)} onClick={() => go(s.id)} data-testid={`room-step-${s.id}`}>
              <span className="sh-rsteps__n" aria-hidden="true">{s.done ? '✓' : i + 1}</span>{t(`room.step.${s.id}` as StringKey)}
            </button>
          </li>
        ))}
      </ol>
      <span className="ds-grow" />
      {r.next && <Button size="sm" variant="primary" icon={I.chevronRight} onClick={() => go(r.next!)} data-testid="room-step-next">{t('room.step.next', { step: t(`room.step.${r.next}` as StringKey) })}</Button>}
      {canCreate && <Button size="sm" variant="ghost" onClick={hide}>{t('room.steps.hide')}</Button>}
    </nav>
  );
}
