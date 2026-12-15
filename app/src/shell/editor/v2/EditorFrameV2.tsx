// The v2 editor frame (ux-v2 spec §4, mockup Plan.dc.html): ribbon → [canvas (on-object toolbar, view bar) | one
// pane | pane switcher] → status bar. The editor only renders the canvas; everything else comes from its
// EditorChrome (or the host's own part commands). Layout uses the kit layout tokens only, so it is independent of the
// shell's top bar / rail implementation.
//
// Keyboard: F6 / Shift F6 cycle the regions marked data-f6-region (the shell may mark its top bar and rail too);
// Ctrl . toggles the last pane; Alt F10 focuses the on-object toolbar; Esc in it returns to the drawing surface;
// Shift F10 opens its More menu. Tool keys are handled by the host (EditorHost, ./toolKeys.ts) while focus is in the
// drawing area (the canvas region outside the on-object toolbar and the view bar).
import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { EditorChrome, PaneId, StatusTone } from '../../../sdk/chrome';
import { Icon, IconButton, I, LAYOUT, cx } from '../../../sdk/ui/kit';
import type { T } from '../../i18n';
import { RibbonV2 } from './RibbonV2';
import { ObjectToolbarLayer, type AnchorSource } from './ObjectToolbarLayer';
import { ViewBarHost } from './ViewBarHost';
import { PaneSwitcher } from './PaneSwitcher';
import { StatusBar, type StatusReport } from './StatusBar';
import type { Locale } from './common';

export interface FramePane { id: PaneId; label: string; title: string; subtitle?: string; render(): ReactNode }

export interface EditorFrameV2Props {
  chrome: EditorChrome;
  locale: Locale;
  t: T;
  mode: 'basic' | 'pro';
  onMode(m: 'basic' | 'pro'): void;
  activeTab: string;
  onTab(id: string): void;
  undo: { run(): void; reason?: string };
  redo: { run(): void; reason?: string };
  /** Banners on top of the part (read-only, error, missing source, authoring modes). */
  banners?: ReactNode;
  /** A notice that floats at the top of the canvas (the empty-part strip): it never takes height from the canvas. */
  canvasNotice?: ReactNode;
  canvas: ReactNode;
  canvasLabel: string;
  canvasSummary: string;
  onCanvasKeyDown?(e: ReactKeyboardEvent): void;
  /** On-object toolbar position channel (frame.setObjectAnchor). */
  anchors?: AnchorSource;
  panes: FramePane[];
  pane: PaneId | null;
  onPane(p: PaneId | null): void;
  /** The user's pane width (splitter); undefined = the default (defaultPaneWidth of the window width). */
  paneWidth?: number;
  /** New width from the splitter (pointer, arrows, Home / End); null = back to the default (double-click). */
  onPaneWidth(w: number | null): void;
  status: { hint: string; hintTone?: StatusTone; report: StatusReport | null; impact?: ReactNode; facts: { id: string; text: string; tone?: StatusTone }[]; units: string };
  /** True between frame.beginInteraction and endInteraction: the on-object toolbar hides. */
  interacting: boolean;
  focusMode: boolean;
  /** Full screen: a visible way back (Esc does the same). */
  onExitFocus?(): void;
  readOnly: boolean;
  /** View / Edit mode buttons at the end of the ribbon's tab row (../useEditMode). */
  modeActions?: ReactNode;
  /** View-mode switcher (#824), shown after the ribbon tabs. */
  viewActions?: ReactNode;
  /** Below 1024 px the pane overlays the canvas. */
  overlayPane: boolean;
  /** Secondary frame of a split: no pane switcher; a slim header with Close. */
  secondary?: { title: string; onClose(): void };
  /** data-split-pane key: in a split only the frame holding focus reacts to the shortcuts. */
  splitKey: string;
  /** The part has no chrome of its own (planned / unknown type): no tool letters, no on-object toolbar keys. */
  hostOnly: boolean;
}

const regions = (root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>('[data-f6-region]')].filter(el => el.offsetParent !== null || el === document.activeElement);
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** The drawing surface of the canvas region: an editor marks it with data-canvas-focus (or role="application" /
 *  .mh-canvas); else the first focusable canvas / svg. Never the view bar or the on-object toolbar. */
const SURFACE = ['[data-canvas-focus]', '[role=application]', '.mh-canvas', 'canvas[tabindex]', 'svg[tabindex]'];
function focusRegion(el: HTMLElement) {
  // first candidate that belongs to this region (not to a region nested in it, e.g. the on-object toolbar)
  const own = (sel: string) => [...el.querySelectorAll<HTMLElement>(sel)].find(x => x.closest('[data-f6-region]') === el && !x.closest('.ev2-viewbar') && (x.offsetParent !== null || x instanceof SVGElement));
  const surface = el.getAttribute('data-f6-region') === 'canvas' ? SURFACE.map(own).find(Boolean) : undefined;
  const target = surface ?? own('[role=tab][aria-selected=true]') ?? own('[tabindex="0"]') ?? own(FOCUSABLE) ?? el;
  if (!target.hasAttribute('tabindex') && !target.matches(FOCUSABLE)) target.setAttribute('tabindex', '-1');
  target.focus();
}

/** Default pane width (host-canvas density, E02-F01-S02): 20.5 % of the window, between 260 and 320 px – 295 px at
 *  1440, 262 px at 1280, 320 px from 1561 – so the canvas keeps ≥ 60 % of the window with the pane open. The user's
 *  splitter width wins. */
export const defaultPaneWidth = (windowWidth: number): number => Math.round(Math.min(LAYOUT.paneW, Math.max(LAYOUT.paneMinW, windowWidth * 0.205)));
export const clampPaneWidth = (w: number): number => Math.round(Math.max(LAYOUT.paneMinW, Math.min(LAYOUT.paneMaxW, w)));
const onWindowResize = (l: () => void) => { addEventListener('resize', l); return () => removeEventListener('resize', l); };
const windowWidth = () => (typeof innerWidth === 'number' ? innerWidth : 1440);

export function EditorFrameV2(p: EditorFrameV2Props) {
  const { chrome, t, locale } = p;
  const uid = useId();
  const paneId = `${uid}-pane`;
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const summaryId = `${uid}-summary`;
  const lastPane = useRef<PaneId>(p.pane ?? 'props');
  if (p.pane) lastPane.current = p.pane;
  const pane = p.panes.find(x => x.id === p.pane) ?? null;
  const showPane = !!pane && !p.focusMode;
  const showSwitcher = !p.focusMode && !p.secondary;
  const showRibbon = !p.focusMode;
  const winW = useSyncExternalStore(onWindowResize, windowWidth, () => 1440);
  const paneWidth = p.paneWidth ? clampPaneWidth(p.paneWidth) : defaultPaneWidth(winW);

  // ---- frame shortcuts (window level so they work wherever focus is inside the frame) ----
  const live = useRef(p); live.current = p;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cur = live.current;
      const splitEl = (e.target as HTMLElement | null)?.closest?.('[data-split-pane]');
      if (splitEl ? splitEl.getAttribute('data-split-pane') !== cur.splitKey : !!cur.secondary) return;
      if (e.key === 'F6') {
        const rs = regions();
        if (!rs.length) return;
        e.preventDefault();
        // innermost region holding focus (the on-object toolbar sits inside the canvas region)
        let at = -1; rs.forEach((r, i) => { if (r.contains(document.activeElement)) at = i; });
        const next = rs[(at < 0 ? (e.shiftKey ? rs.length - 1 : 0) : at + (e.shiftKey ? -1 : 1) + rs.length) % rs.length];
        focusRegion(next);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); cur.onPane(cur.pane ? null : lastPane.current); return; }
      if (e.altKey && e.key === 'F10') {
        const ot = rootRef.current?.querySelector<HTMLElement>('.ev2-ot');
        if (ot) { e.preventDefault(); focusRegion(ot); }
      }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = paneWidth;
    const move = (ev: PointerEvent) => live.current.onPaneWidth(clampPaneWidth(w0 + (x0 - ev.clientX)));
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  const focusCanvas = () => { const c = canvasRef.current; if (c) focusRegion(c); };
  // A part that opens while focus is nowhere (after "New house", creating a part, a reload): focus its drawing surface
  // once the editor has loaded (it is lazy), so keyboard and screen reader users start in the part – never on <body>.
  // Never steals focus the user already placed somewhere.
  useEffect(() => {
    if (p.secondary) return;
    let tries = 0;
    const lost = () => !document.activeElement || document.activeElement === document.body || document.activeElement === document.documentElement || document.activeElement.id === 'sh-main';
    const h = setInterval(() => {
      tries++;
      const c = canvasRef.current;
      if (!lost() || !c || tries > 40) { clearInterval(h); return; }
      const surface = SURFACE.map(sel => c.querySelector<HTMLElement>(sel)).find(Boolean);
      if (surface || tries > 20) { focusRegion(c); clearInterval(h); }
    }, 100);
    return () => clearInterval(h);
  }, [p.splitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={rootRef} className={cx('sh-editor', 'ev2', p.focusMode && 'is-focus', p.readOnly && 'is-readonly')} data-mode={p.mode} data-chrome={p.hostOnly ? 'host' : 'v2'}>
      {p.secondary && (
        <div className="ev2-sechead">
          <strong className="ev2-sechead__title">{p.secondary.title}</strong>
          <IconButton size="sm" icon={I.close} label={t('ed2.closeSplit')} onClick={p.secondary.onClose} />
        </div>
      )}
      {showRibbon && (
        // acceptance-5 minor 1: a tool letter pressed while a ribbon button has the focus runs the tool and moves the
        // focus to the drawing (keys typed in fields and menus are left alone)
        <div className="ev2-ribbonkeys" onKeyDown={e => {
          if (p.hostOnly || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || !/[a-z]/i.test(e.key)) return;
          const el = e.target as HTMLElement;
          if (el.closest('input, textarea, select, [contenteditable=true], [role=menu], [role=listbox]')) return;
          p.onCanvasKeyDown?.(e);
          if (e.defaultPrevented) focusCanvas();
        }}>
        <RibbonV2 tabs={chrome.tabs} activeTab={p.activeTab} onTab={p.onTab} trailing={chrome.trailing} locale={locale} actions={p.modeActions} views={p.viewActions}
          undo={p.undo} redo={p.redo}
          labels={{ ribbon: t('ed2.ribbon'), tabs: t('ed2.ribbonTabs'), undo: t('ed2.undo'), redo: t('ed2.redo'), undoRedo: t('ed2.undoRedo'), collapse: t('ed2.ribbonCollapse'), expand: t('ed2.ribbonExpand') }} />
        </div>
      )}
      {p.banners}
      <div className="ev2-body">
        <section ref={canvasRef} className="ev2-canvas sh-edmain" aria-label={p.canvasLabel} aria-describedby={summaryId} data-f6-region="canvas" tabIndex={-1}
          onKeyDown={e => {
            // Shift F10 / the context-menu key opens the on-object toolbar's More menu (= the selection's context menu)
            if (!p.hostOnly && !e.defaultPrevented && ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')) {
              const more = rootRef.current?.querySelector<HTMLElement>('.ev2-ot [data-testid="ocmd-more"]');
              if (more) { e.preventDefault(); more.click(); return; }
            }
            p.onCanvasKeyDown?.(e);
          }}>
          <span id={summaryId} className="ds-sr">{p.canvasSummary}</span>
          {p.canvas}
          {p.canvasNotice && !p.focusMode && <div className="ev2-notice">{p.canvasNotice}</div>}
          {p.focusMode && p.onExitFocus && <button type="button" className="ds-btn ev2-exitfull" data-testid="exit-full" onClick={p.onExitFocus}><Icon d={I.close} size={16} />{t('ed2.exitFull')}</button>}
          {chrome.objectToolbar && !p.interacting && (
            <ObjectToolbarLayer toolbar={chrome.objectToolbar} anchors={p.anchors} locale={locale} moreLabel={t('ed2.more')} onEscape={focusCanvas} />
          )}
          {chrome.viewBar && !p.focusMode && (
            <ViewBarHost bar={chrome.viewBar} locale={locale} labels={{ view: t('ed2.view'), zoomIn: t('ed2.zoomIn'), zoomOut: t('ed2.zoomOut'), fit: t('ed2.fit'), zoom: n => t('ed2.zoom', { n }) }} />
          )}
        </section>
        {showPane && p.overlayPane && <button type="button" className="ev2-scrim" aria-label={t('ed2.pane.close')} onClick={() => p.onPane(null)} />}
        {showPane && pane && (
          <aside id={paneId} className={cx('ev2-pane', 'sh-edpane', p.overlayPane && 'is-overlay')} aria-labelledby={`${paneId}-title`} data-f6-region="pane" data-testid="editor-pane" data-pane={pane.id}
            style={{ width: p.overlayPane ? Math.min(paneWidth, 380) : paneWidth }}>
            {!p.overlayPane && (
              <div className="ev2-pane__resize" role="separator" aria-orientation="vertical" aria-label={t('ed2.pane.resize')} aria-controls={paneId}
                aria-valuenow={paneWidth} aria-valuemin={LAYOUT.paneMinW} aria-valuemax={LAYOUT.paneMaxW} tabIndex={0} title={t('ed2.pane.resize')}
                onPointerDown={startResize} onDoubleClick={() => p.onPaneWidth(null)}
                onKeyDown={e => {
                  // arrows: 20 px (Shift: 80 px); Home / End: narrowest / widest; Enter: back to the default width
                  const step = e.shiftKey ? 80 : 20;
                  const next = e.key === 'ArrowLeft' ? paneWidth + step : e.key === 'ArrowRight' ? paneWidth - step : e.key === 'Home' ? LAYOUT.paneMinW : e.key === 'End' ? LAYOUT.paneMaxW : e.key === 'Enter' ? null : undefined;
                  if (next === undefined) return;
                  e.preventDefault(); p.onPaneWidth(next === null ? null : clampPaneWidth(next));
                }} />
            )}
            <header className="ev2-pane__head">
              <div className="ev2-pane__titles">
                <h2 id={`${paneId}-title`} className="ev2-pane__title">{pane.title}</h2>
                {pane.subtitle && <p className="ev2-pane__sub">{pane.subtitle}</p>}
              </div>
              {(p.overlayPane || !showSwitcher) && <IconButton size="sm" icon={I.close} label={t('ed2.pane.close')} onClick={() => p.onPane(null)} />}
            </header>
            <div className="ev2-pane__body">{pane.render()}
              {/* acceptance-5 minor 1: one tab stop back to the drawing from the tool options (F6 does the same) */}
              {pane.id === 'props' && <button type="button" className="ev2-skipcanvas" data-testid="skip-to-canvas" onClick={focusCanvas}>{t('ed2.backToDrawing')}</button>}
            </div>
          </aside>
        )}
        {showSwitcher && (
          <PaneSwitcher panes={p.panes.map(x => ({ id: x.id, label: x.label }))} open={p.pane} onChange={p.onPane} paneId={paneId} label={t('ed2.panes')} />
        )}
      </div>
      <StatusBar label={t('ed2.status')} hint={p.status.hint} hintTone={p.status.hintTone} report={p.status.report} undoLabel={t('ed2.undo')} impact={p.status.impact} facts={p.status.facts} units={p.status.units} />
    </div>
  );
}
