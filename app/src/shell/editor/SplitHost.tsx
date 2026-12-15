// Split editor area (E01-F01-S05): two components side by side ("plan left, cladding right"). Drop a tab on the right
// edge of the editor area (or use the tab menu "Otwórz obok" – the non-drag alternative) → vertical split with a
// resizable divider (drag, or arrow keys on the focused separator). Selection (URNs) is shared through the primary's
// URL, so selecting R07.S2 in the plan highlights it in the cladding editor too. Layout remembered per workspace.
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { ComponentId } from '../../core/model';
import { useShell } from '../context';
import { R, type EditorParams } from '../router';
import { EditorHost } from './EditorHost';
import { Button } from '../../sdk/ui/kit';
import { MODES_3D, VIEW_MODE_KEY, hasViewModes, levelOf, modelFor, plansOf, viewModeOf, type ViewMode } from '../viewModes';
import { faceOfWall, roomsFor, selectedRoom, surfacesFor, wallsFor } from '../wallViews';

// Plan + wall and Unfolded room draw in a lazy chunk (#831: Plan loads neither it nor the 3D engine)
const WallViewsPane = lazy(() => import('./WallViewsPane'));

export const TAB_MIME = 'application/x-myhouse-tab';

/** Prefs key holder (kept in localStorage per workspace: last split pair and ratio). */
const KEY = (ws: string) => `myhouse.split.${ws}`;
export function loadSplit(ws: string): { left: string; right: string; ratio: number } | null {
  try { const v = JSON.parse(localStorage.getItem(KEY(ws)) ?? 'null'); return v && typeof v.left === 'string' && typeof v.right === 'string' ? { ratio: 0.5, ...v } : null; } catch { return null; }
}
export function saveSplit(ws: string, v: { left: string; right: string; ratio: number } | null) {
  try { if (v) localStorage.setItem(KEY(ws), JSON.stringify(v)); else localStorage.removeItem(KEY(ws)); } catch { /* quota */ }
}
export const clampRatio = (r: number) => Math.max(0.2, Math.min(0.8, r));

export function SplitHost({ ws, id, params }: { ws: string; id: ComponentId; params: EditorParams }) {
  const { navigate, isPhone, snap, locale, registry, runtime, t: tr } = useShell();
  const [ratio, setRatio] = useState(() => loadSplit(ws)?.ratio ?? 0.5);
  const [dragOn, setDragOn] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const split = params.split && params.split !== id && snap.current?.components[params.split] ? params.split : undefined;

  // restore the remembered split for this workspace when the left component opens without one
  useEffect(() => {
    if (params.split || isPhone) return;
    const m = loadSplit(ws);
    if (m && m.left === id && m.right !== id) navigate(R.component(ws, id, { ...params, split: m.right }), { replace: true });
  }, [ws, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (split) saveSplit(ws, { left: id, right: split, ratio }); }, [ws, id, split, ratio]);

  // show the right-edge drop zone while a tab is being dragged
  useEffect(() => {
    const on = (e: DragEvent) => { if (e.dataTransfer?.types.includes(TAB_MIME)) setDragOn(true); };
    const off = () => { setDragOn(false); setOver(false); };
    addEventListener('dragstart', on); addEventListener('dragend', off); addEventListener('drop', off);
    return () => { removeEventListener('dragstart', on); removeEventListener('dragend', off); removeEventListener('drop', off); };
  }, []);

  const close = () => { saveSplit(ws, null); navigate(R.component(ws, id, { ...params, split: undefined }), { replace: true }); };
  const openRight = (key: string) => {
    const [w, c] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
    if (w !== ws || c === id) return;
    navigate(R.component(ws, id, { ...params, split: c }), { replace: true });
  };
  const startResize = () => {
    const r = box.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => setRatio(clampRatio((ev.clientX - r.left) / r.width));
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);

  // ---- view modes (#823): Building, Installations and Interior design items ----
  const st = snap.current;
  const vmOn = !isPhone && !!st && hasViewModes(st, registry, id);
  const mode: ViewMode = vmOn ? viewModeOf(st!.components[id]?.component.settings) : 'plan';
  const setMode = (m: ViewMode) => runtime.dispatch({ type: 'core.updateSettings', target: `${ws}/${id}`, payload: { settings: { [VIEW_MODE_KEY]: m === 'plan' ? null : m } } } as never);
  if (vmOn && (mode === 'plan-wall' || mode === 'unfolded')) {
    const sel = (params.sel as string[] | undefined) ?? [];
    const outs = snap.outputs ?? {}, surfaces = surfacesFor(st!, outs, id);
    const room = selectedRoom(roomsFor(st!, outs, id), sel, surfaces ? faceOfWall(wallsFor(st!, outs, id), surfaces, sel) : undefined);
    const full = mode === 'unfolded' && !!room;                      // the unfolding replaces the plan
    const gone = mode === 'unfolded' && !room;                       // #824: no room → the plan, with a hint
    const onSelect = (urns: string[]) => navigate(R.component(ws, id, { ...params, sel: urns }), { replace: true });
    return (
      <div className="sh-edsplit is-split" ref={box} data-view-mode={mode}>
        <div className="sh-edsplit__pane" data-split-pane={`${ws}/${id}`} hidden={full} style={{ flexBasis: '55%' }}><EditorHost ws={ws} id={id} params={params} /></div>
        {!full && <div className="sh-edsplit__divider" aria-hidden="true" />}
        <div className="sh-edsplit__pane" style={{ flexBasis: full ? '100%' : '45%' }}>
          {gone ? <div className="sh-vmode-none" data-testid="vm-room-gone"><p>{tr('vm.roomGone')}</p></div>
            : <Suspense fallback={null}><WallViewsPane ws={ws} item={id} mode={mode} sel={sel} onSelect={onSelect} /></Suspense>}
        </div>
      </div>
    );
  }
  if (vmOn && MODES_3D.has(mode)) {
    const model = modelFor(st!, id);
    const level = levelOf(st!, id);
    const buildModel = () => {
      const plans = plansOf(st!, id);
      const mid = runtime.createComponent({ type: 'myhouse.model', name: tr('vm.modelName') });
      for (const p of plans) { const req = { target: { component: mid, port: 'levels' }, source: { component: p, port: 'level' } }; if (runtime.canConnect(req).ok) runtime.connect(req); }
    };
    const third = model
      ? <EditorHost key={`${model}/${mode}`} ws={ws} id={model} params={{}} secondary={{ primaryId: id, primaryParams: params, onClose: () => setMode('plan'), viewMode: mode === 'split' ? 'split' : mode === 'dollhouse' ? 'dollhouse' : '3d', ...(level ? { viewLevel: level } : {}) }} />
      : <div className="sh-vmode-none" data-testid="vm-no-model"><p>{tr('vm.noModel')}</p>{plansOf(st!, id).length > 0 && <Button variant="primary" data-testid="vm-build-model" onClick={buildModel}>{tr('vm.buildModel')}</Button>}</div>;
    // The plan stays mounted in the first pane in every mode (hidden in 3D and Dollhouse), so switching modes keeps
    // its Edit session, its unsaved changes and its view; the same tree shape as the plain layout below.
    return (
      <div className={'sh-edsplit' + (mode === 'split' ? ' is-split' : '')} ref={box} data-view-mode={mode}>
        <div className="sh-edsplit__pane" data-split-pane={`${ws}/${id}`} hidden={mode !== 'split'} style={{ flexBasis: '50%' }}><EditorHost ws={ws} id={id} params={params} /></div>
        {mode === 'split' && <div className="sh-edsplit__divider" aria-hidden="true" />}
        <div className="sh-edsplit__pane" style={{ flexBasis: mode === 'split' ? '50%' : '100%' }}>{third}</div>
      </div>
    );
  }
  if (isPhone || !split) {
    return (
      <div className="sh-edsplit" ref={box}>
        <div className="sh-edsplit__pane" data-split-pane={`${ws}/${id}`} style={{ flexBasis: '100%' }}><EditorHost ws={ws} id={id} params={params} /></div>
        {dragOn && !isPhone && (
          <div className={'sh-edsplit__drop' + (over ? ' is-over' : '')} aria-hidden="true"
            onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); const k = e.dataTransfer.getData(TAB_MIME); setDragOn(false); setOver(false); if (k) openRight(k); }}>
            <span>{t('Upuść tutaj, aby otworzyć obok', 'Drop here to open side by side')}</span>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="sh-edsplit is-split" ref={box}>
      <div className="sh-edsplit__pane" data-split-pane={`${ws}/${id}`} style={{ flexBasis: `${ratio * 100}%` }}><EditorHost ws={ws} id={id} params={params} /></div>
      <div className="sh-edsplit__divider" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('Podział edytorów – strzałki zmieniają szerokość', 'Editor split – arrows resize')}
        aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(ratio * 100)} onPointerDown={startResize}
        onKeyDown={e => { if (e.key === 'ArrowLeft') setRatio(r => clampRatio(r - 0.05)); if (e.key === 'ArrowRight') setRatio(r => clampRatio(r + 0.05)); if (e.key === 'Escape') close(); }} />
      <div className="sh-edsplit__pane" data-split-pane={`${ws}/${split}`} style={{ flexBasis: `${(1 - ratio) * 100}%` }}>
        <EditorHost key={split} ws={ws} id={split} params={{}} secondary={{ primaryId: id, primaryParams: params, onClose: close }} />
      </div>
    </div>
  );
}
