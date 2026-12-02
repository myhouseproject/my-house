// Measure (phone destination, spec §11; moved from shell/pages/capture.tsx in ux-v2 S6p): route #/capture renders a
// capture view provided by a plugin through the registry (sdk/capture.ts hook – the survey plugin's guided
// wall-by-wall Measure screen, types/survey/capture). The view picks the project itself when none is open.
import { Suspense, lazy, useMemo, useState, type ComponentType } from 'react';
import { MappingDialog } from '../mapping';
import type { CaptureProps } from '../../sdk/capture';
import { captureOf } from '../../sdk/capture';
import { Segmented, Skeleton, StateView } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { notify } from '../notify/notify';
import { R } from '../router';
import { PH_ICON } from './PhoneNav';
import '../css/phone.css';

const cache = new Map<string, ComponentType<CaptureProps>>();

export function MeasurePage({ type }: { type?: string }) {
  const { t, registry, snap, runtime, navigate, locale, L } = useShell();
  const [review, setReview] = useState<{ target: string; connectorId: string } | null>(null);   // Capture → mapping dialog
  const hooks = useMemo(() => registry.list().map(p => ({ p, h: captureOf(p) })).filter(x => !!x.h).sort((a, b) => (a.h!.order ?? 50) - (b.h!.order ?? 50)), [registry]);
  const chosen = hooks.find(x => x.p.manifest.id === type) ?? hooks[0];
  const ws = snap.current?.workspace.id ?? '';
  if (!chosen) return <div className="sh-ph__screen"><StateView kind="empty" icon={PH_ICON.measure} title={t('ph.nav.measure')} text={t('ph.measure.none')} /></div>;
  const typeId = chosen.p.manifest.id;
  let View = cache.get(typeId);
  if (!View) { View = lazy(chosen.h!.view); cache.set(typeId, View); }
  const props: CaptureProps = {
    workspace: ws, locale,
    components: Object.values(snap.current?.components ?? {}).filter(c => c.component.type.id === typeId && !c.component.lifecycle.deleted),
    dispatch: (component, cmdType, payload, opts) => {
      try { runtime.dispatch({ type: cmdType, target: `${ws}/${component}`, payload, label: opts?.label, claim: opts?.claim }); }
      catch (e) { notify({ kind: 'error', text: `${t('err.action')} ${(e as Error).message}` }); }
    },
    createComponent: name => runtime.createComponent({ type: typeId, name }),
    stageFile: f => runtime.stageFile('', f),
    done: () => navigate(ws ? R.ws(ws) : R.projects()),
  };
  return (
    <div className="sh-capture">
      {hooks.length > 1 && <Segmented label={t('ph.nav.measure')} value={typeId} onChange={v => navigate(R.capture(v), { replace: true })} options={hooks.map(x => ({ value: x.p.manifest.id, label: L(x.h!.label) }))} />}
      {/* extras for the survey capture (types/survey/capture/hooked.tsx): runtime (plan geometry, one-change commit), mapping */}
      <Suspense fallback={<Skeleton rows={4} />}><View {...props} {...{ runtime, registry, review: (target: string, connectorId: string) => setReview({ target, connectorId }) }} /></Suspense>
      {review && <MappingDialog runtime={runtime} registry={registry} locale={locale} target={review.target} connectorId={review.connectorId} onClose={() => setReview(null)} />}
    </div>
  );
}
