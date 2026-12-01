// Phone Capture ⊕ (E34-F01-S01): route #/capture renders a capture view provided by a plugin through the registry
// (sdk/capture.ts hook – the survey plugin in R1). Without any capture hook it falls back to "New component".
import { Suspense, lazy, useMemo, useState, type ComponentType } from 'react';
import { MappingDialog } from '../mapping';
import type { CaptureProps } from '../../sdk/capture';
import { captureOf } from '../../sdk/capture';
import { Button, EmptyState, I, Skeleton, Segmented, useToast } from '../../ds';
import { useShell } from '../context';
import { R } from '../router';

const cache = new Map<string, ComponentType<CaptureProps>>();

export function CapturePage({ type }: { type?: string }) {
  const { t, registry, snap, runtime, navigate, locale, L, overlays, activeWs } = useShell();
  const toast = useToast();
  const [review, setReview] = useState<{ target: string; connectorId: string } | null>(null);   // D: Capture → mapping dialog
  const hooks = useMemo(() => registry.list().map(p => ({ p, h: captureOf(p) })).filter(x => !!x.h).sort((a, b) => (a.h!.order ?? 50) - (b.h!.order ?? 50)), [registry]);
  const chosen = hooks.find(x => x.p.manifest.id === type) ?? hooks[0];
  const ws = snap.current?.workspace.id;
  if (!ws) return <div className="sh-page"><EmptyState icon={I.capture} text={t('cap.noWorkspace')} primary={<Button variant="primary" onClick={() => navigate(R.home())}>{t('nav.home')}</Button>} /></div>;
  if (!chosen) return <div className="sh-page"><EmptyState icon={I.capture} title={t('nav.capture')} text={t('cap.none')} primary={<Button variant="primary" icon={I.create} onClick={() => overlays.openNew({ ws: activeWs })}>{t('cmd.newComponent')}</Button>} /></div>;
  const typeId = chosen.p.manifest.id;
  let View = cache.get(typeId);
  if (!View) { View = lazy(chosen.h!.view); cache.set(typeId, View); }
  const props: CaptureProps = {
    workspace: ws, locale,
    components: Object.values(snap.current!.components).filter(c => c.component.type.id === typeId && !c.component.lifecycle.deleted),
    dispatch: (component, cmdType, payload, opts) => {
      try { runtime.dispatch({ type: cmdType, target: `${ws}/${component}`, payload, label: opts?.label, claim: opts?.claim }); }
      catch (e) { toast({ text: `${t('err.action')} ${(e as Error).message}`, tone: 'danger' }); }
    },
    createComponent: name => runtime.createComponent({ type: typeId, name }),
    stageFile: f => runtime.stageFile('', f),
    done: () => (history.length > 1 ? history.back() : navigate(R.home())),
  };
  return (
    <div className="sh-page sh-capture">
      {hooks.length > 1 && <Segmented label={t('nav.capture')} value={typeId} onChange={v => navigate(R.capture(v), { replace: true })} options={hooks.map(x => ({ value: x.p.manifest.id, label: L(x.h!.label) }))} />}
      {/* extras for the survey capture (D, types/survey/capture/hooked.tsx): plan geometry, one-change commit, mapping */}
      <Suspense fallback={<Skeleton rows={4} />}><View {...props} {...{ runtime, registry, review: (target: string, connectorId: string) => setReview({ target, connectorId }) }} /></Suspense>
      {review && <MappingDialog runtime={runtime} registry={registry} locale={locale} target={review.target} connectorId={review.connectorId} onClose={() => setReview(null)} />}
    </div>
  );
}
