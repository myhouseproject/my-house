// View / Edit mode of the open item (owner request 2026-12-12, Power BI service style; model and storage: ../editMode).
// EditorHost calls useEditMode once: it says whether the item is being edited, gives the ribbon's Edit · Save · View
// buttons and the Save / Don't save / Cancel question, keeps Ctrl S and the leave guard wired while editing.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Dialog, I } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { editMode, hasUnsaved, opensInEdit, revertSession } from '../editMode';
import { notify } from '../notify/notify';
import { parseRoute } from '../router';
import { ext } from '../rt';

const EYE = 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';
const SAVE = 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6';

export interface EditModeOptions {
  ws: string;
  id: string;
  name: string;
  /** The item can have modes here (not a split's second pane, not the phone, not a past version / locked copy). */
  enabled: boolean;
  /** An item with nothing in it yet opens straight in Edit (a new item, Power BI's new report). */
  startsEmpty: boolean;
  /** Result line in the status bar. */
  report(text: string): void;
}

export interface EditModeState {
  editing: boolean;
  /** The ribbon's mode buttons (Edit in View; Save and View in Edit). */
  actions: ReactNode;
  /** The Save / Don't save / Cancel question (rendered by the host). */
  dialog: ReactNode;
  /** Switch to Edit (undefined while editing or when the item has no modes) – Ctrl K. */
  enter?: () => void;
  /** Leave this item for another one: unsaved edits get the Save / Don't save question first, then the session
   *  ends and `next` runs (#895: an item created on the way out is never part of this item's session). */
  leaveThen(next: () => void): void;
}

export function useEditMode({ ws, id, name, enabled, startsEmpty, report }: EditModeOptions): EditModeState {
  const { runtime, snap, t, navigate } = useShell();
  const rx = ext(runtime);
  const session = useSyncExternalStore(editMode.subscribe, editMode.get, editMode.get);
  const [entering, setEntering] = useState(false);
  // a new or empty item opens in Edit; automation can ask for Edit everywhere (editMode.ITEM_MODE_KEY). The editor's
  // first render already gets Edit (some editors set themselves up once, on mount); the session begins right after.
  const autoFor = useRef('');
  const loaded = !!snap.current && snap.current.workspace.id === ws && !!snap.current.components[id];
  const wantsAuto = enabled && loaded && autoFor.current !== `${ws}/${id}` && (opensInEdit() || startsEmpty);
  const editing = enabled && ((!!session && session.ws === ws && session.id === id) || wantsAuto || entering);
  /** What to do after the question is answered with Save or Don't save (null = no question open). */
  const [pending, setPending] = useState<null | (() => void)>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef({ report, t }); live.current = { report, t };

  const undoIds = () => runtime.getSnapshot().undo.map(c => c.id);
  /** Entering Edit: an unsaved draft from before (another page, a crash, a new item's setup) is saved FIRST, so no
   *  edit of the session can slip into that commit; the item counts as editing meanwhile (no flicker). */
  const enter = () => {
    if (!runtime.getSnapshot().dirty) { editMode.begin(ws, id, undoIds()); return; }
    setEntering(true);
    void rx.save(undefined, { auto: true }).catch(() => undefined).finally(() => { setEntering(false); editMode.begin(ws, id, undoIds()); });
  };
  const save = async (): Promise<boolean> => {
    setBusy(true);
    try {
      await rx.save();
      editMode.rebase(undoIds());
      live.current.report(live.current.t('edm.saved'));
      return true;
    } catch (e) {
      notify({ kind: 'transient', text: `${live.current.t('edm.saveFailed')} ${(e as Error).message ?? ''}`.trim() });
      return false;
    } finally { setBusy(false); }
  };
  const discard = () => {
    revertSession(runtime);
    editMode.end();
    // the draft is the saved version again: mark it clean (a save with nothing to write)
    void rx.save(undefined, { auto: true }).catch(() => undefined);
  };
  /** Run `next` now, or after Save / Don't save when there are unsaved changes. */
  const askThen = (next: () => void) => { if (hasUnsaved(runtime)) setPending(() => next); else next(); };
  const toView = () => askThen(() => editMode.end());

  useEffect(() => {
    if (!enabled || !loaded || autoFor.current === `${ws}/${id}`) return;
    autoFor.current = `${ws}/${id}`;
    editMode.opened.add(`${ws}/${id}`);
    if (wantsAuto && !editMode.isEditing(ws, id)) enter();
  }, [enabled, loaded, ws, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // while editing: Ctrl S saves, leaving with unsaved changes asks first
  useEffect(() => {
    if (!editing) return;
    editMode.saveHandler = () => { void save(); };
    editMode.leaveGuard = to => {
      if (!hasUnsaved(runtime)) return true;
      const r = parseRoute(to).route;
      if (r.page === 'component' && r.ws === ws && r.id === id) return true;   // same item, other view state
      // #866: an item added in this session and then dropped by "Don't save" no longer exists; stay on this item
      // instead of opening a dead link
      setPending(() => () => {
        if (r.page === 'component' && r.ws === ws && !runtime.getSnapshot().current?.components[r.id]) return;
        navigate(to);
      });
      return false;
    };
    return () => { editMode.saveHandler = null; editMode.leaveGuard = null; };
  }, [editing, ws, id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the item closes (another item, another page): its session ends; anything still unsaved is autosaved as before
  useEffect(() => () => { autoFor.current = ''; if (editMode.isEditing(ws, id)) editMode.end(); }, [ws, id]);

  const dirty = editing && snap.dirty && hasUnsaved(runtime);
  const actions: ReactNode = !enabled ? null : editing ? <>
    <Button size="sm" variant="primary" icon={SAVE} data-testid="mode-save" loading={busy} aria-keyshortcuts="Control+S"
      title={dirty ? `${t('edm.save')} (Ctrl S)` : t('edm.nothingToSave')} aria-disabled={dirty ? undefined : true}
      onClick={() => { if (dirty) void save(); }}>{t('edm.save')}</Button>
    <Button size="sm" icon={EYE} data-testid="mode-view" title={t('edm.viewTitle')} onClick={toView}>{t('edm.view')}</Button>
  </> : (
    <Button size="sm" variant="primary" icon={I.edit} data-testid="mode-edit" title={t('edm.editTitle')} onClick={enter}>{t('edm.edit')}</Button>
  );

  const close = () => setPending(null);
  const dialog = (
    <Dialog open={!!pending} onClose={close} title={t('edm.unsavedTitle')} closeLabel={t('c.close')}
      footer={<>
        <Button variant="primary" data-testid="unsaved-save" loading={busy} onClick={() => { const next = pending; void save().then(ok => { if (!ok) return; editMode.end(); close(); next?.(); }); }}>{t('edm.save')}</Button>
        <Button data-testid="unsaved-discard" onClick={() => { const next = pending; discard(); close(); next?.(); }}>{t('edm.dontSave')}</Button>
        <Button variant="ghost" data-testid="unsaved-cancel" onClick={close}>{t('c.cancel')}</Button>
      </>}>
      <p>{t('edm.unsavedBody', { name })}</p>
    </Dialog>
  );
  const leaveThen = (next: () => void) => askThen(() => { if (editMode.isEditing(ws, id)) editMode.end(); next(); });
  return { editing, actions, dialog, enter: enabled && !editing ? enter : undefined, leaveThen };
}
