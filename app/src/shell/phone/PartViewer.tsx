// Phone part viewer (spec §11, E27-F01-S02): a part opens view-only with zoom/pan; a line says drawing works on a
// computer or tablet; tapping an element opens a bottom sheet with its Basic properties and its comments. The editor
// is rendered inside PhoneViewerContext, so it draws its framed (non-phone) layout and no tools of its own; the host
// forces frame.readOnly (EditorHost). No ribbon, pane switcher, status bar or phone toolbar.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Button, I, Icon, IconButton, cx } from '../../sdk/ui/kit';
import { PhoneViewerContext } from '../../sdk/ui/Overlays';
import { useShell } from '../context';
import { R } from '../router';
import { MODEL_TYPE, SURVEY_TYPE } from './routes';
import { PH_ICON } from './PhoneNav';

export interface PartViewerProps {
  name: string;
  typeId: string;
  canvas: ReactNode;
  banners?: ReactNode;
  /** Basic properties of the selection (the editor's Properties slot, or the host's part properties). */
  details: ReactNode;
  selection: string[];
  /** Readable name of the selected element(s). */
  selectionLabel: string;
  summary?: string;
  onClearSelection(): void;
}

export default function PartViewer({ name, typeId, canvas, banners, details, selection, selectionLabel, summary, onClearSelection }: PartViewerProps) {
  const { t, navigate } = useShell();
  const [full, setFull] = useState(false);
  const open = selection.length > 0;
  useEffect(() => { if (!open) setFull(false); }, [open]);
  const is3d = typeId === MODEL_TYPE;
  const canvasRef = useRef<HTMLDivElement>(null);
  /** Close the sheet: clear the selection and put focus back on the drawing (never lost on the removed sheet). */
  const close = () => { onClearSelection(); canvasRef.current?.focus({ preventScroll: true }); };
  const onSheetKey = (e: ReactKeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  // The sheet is not modal (the drawing stays usable above it, also when expanded): no dialog role, no focus trap.
  // Opening it is announced politely instead of moving focus.
  return (
    <div className={cx('sh-pv', open && 'has-sheet', full && 'is-full')} data-testid="phone-viewer">
      <p className="sh-pv__line" role="note" data-testid="phone-viewer-line">
        <span>{is3d ? t('ph.viewer.line3d') : t('ph.viewer.line')}</span>
        {typeId === SURVEY_TYPE && <Button size="sm" icon={PH_ICON.measure} onClick={() => navigate(R.capture())}>{t('ph.viewer.measure')}</Button>}
      </p>
      {banners}
      <p className="sh-pv__sr" role="status" aria-live="polite" data-testid="phone-sheet-announce">{open ? t('ph.sheet.announce', { name: selectionLabel }) : ''}</p>
      <div ref={canvasRef} tabIndex={-1} className="sh-pv__canvas" role="region" aria-label={t('ph.viewer.canvas', { name })} aria-describedby={summary ? 'sh-pv-summary' : undefined}>
        <PhoneViewerContext.Provider value={true}>{canvas}</PhoneViewerContext.Provider>
        {summary && <span id="sh-pv-summary" className="sh-pv__sr">{summary}</span>}
      </div>
      {open && (
        <section className="sh-pv__sheet" aria-label={t('ph.sheet.label')} onKeyDown={onSheetKey} data-testid="phone-sheet">
          <div className="sh-pv__sheethead">
            <button type="button" className="sh-pv__grab" aria-expanded={full} onClick={() => setFull(f => !f)} aria-label={full ? t('ph.sheet.collapse') : t('ph.sheet.expand')}><span /></button>
            <h2 className="sh-pv__sheettitle">{selectionLabel}</h2>
            <IconButton icon={I.close} label={t('ph.sheet.close')} onClick={close} tipSide="top" />
          </div>
          <div className="sh-pv__sheetbody">
            <h3 className="sh-pv__h3">{t('ph.sheet.props')}</h3>
            {details}
            <h3 className="sh-pv__h3">{t('ph.sheet.comments')}</h3>
            <p className="sh-pv__empty"><Icon d={PH_ICON.comments} size={18} />{t('ph.sheet.noComments')}</p>
          </div>
        </section>
      )}
    </div>
  );
}
