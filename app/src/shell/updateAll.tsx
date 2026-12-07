// "Update all…" (E02-F02-S05, E06-F02-S08): one consolidated impact preview, then every stale review connector is
// accepted in topological order as ONE changeset (one undo step). Connectors that cannot be updated are listed
// without stopping independent branches.
import { bindUndo } from './undoBind';
import { useEffect, useState } from 'react';
import { Banner, Button, Dialog, Skeleton, useToast } from '../ds';
import { useShell } from './context';
import { ext } from './rt';
import { ImpactReportView } from './impactView';
import type { RefreshPlan } from '../runtime/runtime';

export function UpdateAllDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, runtime, snap } = useShell();
  const rx = ext(runtime);
  const toast = useToast();
  const [plan, setPlan] = useState<RefreshPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setPlan(null); setError(null);
    if (!rx.planRefreshAll) { setError(t('upd.unsupported')); return; }
    let live = true;
    rx.planRefreshAll().then(p => { if (live) setPlan(p); }, e => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string) => snap.current?.components[id]?.component.name ?? id;
  const apply = () => {
    if (!plan || !rx.applyRefreshAll) return;
    try {
      rx.applyRefreshAll(plan, t('upd.label', { n: plan.commands.length }));
      toast({ text: t('upd.done', { n: plan.commands.length }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      onClose();
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <Dialog open={open} onClose={onClose} width={720} title={t('upd.title')} subtitle={t('upd.lead')} closeLabel={t('c.close')}
      footer={<><Button onClick={onClose}>{t('c.cancel')}</Button><Button variant="primary" disabled={!plan?.commands.length} onClick={apply}>{t('upd.apply', { n: plan?.commands.length ?? 0 })}</Button></>}>
      {error && <Banner tone="danger" glyph="✕">{error}</Banner>}
      {!plan && !error && <Skeleton rows={4} />}
      {plan && !plan.commands.length && !plan.failures.length && <p className="ds-hint">{t('upd.nothing')}</p>}
      {plan && plan.commands.length > 0 && <ImpactReportView report={plan.impact} />}
      {plan && plan.failures.length > 0 && (
        <Banner tone="warning" glyph="⚠">
          {t('upd.failures')}
          <ul className="sh-plainlist">{plan.failures.map((f, i) => <li key={i}><strong>{name(f.component)}</strong> · {f.connectorId}: {f.reason}</li>)}</ul>
        </Banner>
      )}
    </Dialog>
  );
}
