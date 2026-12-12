// Impact summary rendering (impact modal, "Show what changed", Update all preview, history entries).
import type { ImpactReport } from '../core/runtime';
import type { ImpactSummary } from '../runtime/history';
import { Pill, StatusPill } from '../sdk/ui/kit';
import { useShell } from './context';
import { useEffect, useState } from 'react';
import { ext } from './rt';
import { problemLine } from './common';

export function ImpactSummaryView({ summary }: { summary: ImpactSummary }) {
  const { t, snap, locale } = useShell();
  const name = (id: string) => snap.current?.components[id]?.component.name ?? id;
  if (!summary.items.length && !summary.measures.length && !summary.problemsAdded.length) return <p className="ds-hint">{t('imp.none')}</p>;
  return (
    <div className="sh-impact">
      {summary.items.length > 0 && (
        <table className="sh-impact__table">
          <thead><tr><th scope="col">{t('imp.component')}</th><th scope="col">{t('c.output')}</th><th scope="col">{t('imp.change')}</th><th scope="col">{t('imp.details')}</th></tr></thead>
          <tbody>{summary.items.map((i, k) => (
            <tr key={k}><td>{i.name ?? name(i.component)}</td><td>{i.port ?? ''}</td><td>{t(`k.change.${i.change}` as 'k.change.recomputed')}</td><td>{i.summary}</td></tr>
          ))}</tbody>
        </table>
      )}
      {summary.measures.length > 0 && <ul className="sh-plainlist">{summary.measures.map((m, k) => <li key={k}>Σ {m.label} ({name(m.component)}): {m.before ?? '—'} → {m.after ?? '—'} {m.unit}</li>)}</ul>}
      {summary.problemsAdded.length > 0 && <ul className="sh-plainlist">{summary.problemsAdded.map((p, k) => <li key={k}><Pill tone={p.severity === 'error' ? 'danger' : 'warning'} glyph="⚠">{name(p.component)}</Pill> {problemLine(p, locale)}</li>)}</ul>}
      {summary.problemsRemoved > 0 && <p className="ds-hint">{t('imp.resolved', { n: summary.problemsRemoved })}</p>}
    </div>
  );
}

export function ImpactReportView({ report }: { report: ImpactReport }) {
  const { t, snap, locale } = useShell();
  const items = report.items.filter(i => i.change !== 'unchanged');
  if (!items.length && !report.problemsAdded.length) return <p className="ds-hint">{t('imp.none')}</p>;
  return (
    <div className="sh-impact">
      <table className="sh-impact__table">
        <thead><tr><th scope="col">{t('imp.component')}</th><th scope="col">{t('c.output')}</th><th scope="col">{t('imp.change')}</th><th scope="col">{t('imp.details')}</th></tr></thead>
        <tbody>{items.map((i, k) => (
          <tr key={k}><td>{snap.current?.components[i.component]?.component.name ?? i.component}</td><td>{i.port ?? ''}</td>
            <td><StatusPill compact locale={locale} freshness={i.change === 'needs-update' ? 'stale' : i.change === 'pinned-behind' ? 'pinned-behind' : i.change === 'blocked' ? 'blocked' : 'fresh'} /> {t(`k.change.${i.change}` as 'k.change.recomputed')}</td><td>{i.summary}</td></tr>
        ))}</tbody>
      </table>
      {report.problemsAdded.length > 0 && <ul className="sh-plainlist">{report.problemsAdded.map((p, k) => <li key={k}><Pill tone="warning" glyph="⚠">{p.severity}</Pill> {problemLine(p, locale)}</li>)}</ul>}
    </div>
  );
}

/** E05-F01-S02: components of OTHER workspaces that consume this component – listed in impact analysis, never drawn. */
export function ExternalConsumers({ component }: { component: string }) {
  const { runtime, locale } = useShell();
  const [list, setList] = useState<{ workspace: string; component: string; name: string; port: string; policy: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    const rx = ext(runtime);
    if (!rx.externalConsumers) { setList([]); return; }
    rx.externalConsumers(component).then(l => { if (live) setList(l); }, () => { if (live) setList([]); });
    return () => { live = false; };
  }, [component, runtime]);
  if (!list?.length) return null;
  const pl = locale === 'pl';
  return (
    <section className="sh-extcons" aria-label={pl ? 'Odbiorcy w innych obszarach roboczych' : 'Consumers in other workspaces'}>
      <h4 className="ds-caps">{pl ? 'W innych obszarach roboczych' : 'In other workspaces'}</h4>
      <ul className="sh-plainlist">{list.map(x => <li key={x.workspace + x.component}>↗ {x.workspace} · <strong>{x.name}</strong> <span className="ds-muted">({x.port}, {x.policy === 'pinned' ? (pl ? 'przypięte – zmiana dotrze po ich aktualizacji' : 'pinned – they update when they choose') : x.policy})</span></li>)}</ul>
    </section>
  );
}
