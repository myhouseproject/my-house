// Changes panel (E08-F02-S01) per component (editor pane) and per workspace (Changes tab): unsaved changes, then
// saved versions grouped by day; each entry expands to the element-level diff, the propagation (impact trailer) and
// attribution; actions: open the component at that version (?at=, read-only) and restore it as a new change.
import { problemLine } from '../common';
import { bindUndo } from '../undoBind';
import { Fragment, useEffect, useState } from 'react';
import type { ComponentId } from '../../core/model';
import { Button, EmptyState, I, Pill, Skeleton, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { fmtDate, fmtDateTime } from '../format';
import { R } from '../router';
import { ext, unsavedOf } from '../rt';
import type { HistoryEntry } from '../../runtime/runtime';
import type { ElementChange } from '../../runtime/history';
import { attribution } from '../../runtime/history';

export function ChangesPanel({ id, onShowAt, readOnly }: { id?: ComponentId; onShowAt?(version: string): void; /** View mode: no Restore */ readOnly?: boolean }) {
  const { t, snap, locale, runtime, navigate } = useShell();
  const rx = ext(runtime);
  const ws = snap.current!.workspace.id;
  const mine = unsavedOf(snap).filter(cs => !id || cs.commands.some(c => c.target === `${ws}/${id}`)).reverse();
  const [hist, setHist] = useState<HistoryEntry[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [diff, setDiff] = useState<Record<string, ElementChange[]>>({});
  const toast = useToast();
  const lastSaved = (snap as { lastSaved?: { version: string } }).lastSaved?.version;

  useEffect(() => {
    let live = true;
    if (rx.historyOf) void rx.historyOf({ component: id, limit: 40 }).then(h => { if (live) setHist(h); });
    else void runtime.history(20).then(h => { if (live) setHist(h.map(v => ({ ...v, meta: { title: v.message.split('\n')[0], body: [] }, components: [] }))); });
    return () => { live = false; };
  }, [id, lastSaved, snap.dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const expand = (v: HistoryEntry) => {
    const next = open === v.id ? null : v.id;
    setOpen(next);
    if (next && id && rx.versionDiff && !diff[v.id]) void rx.versionDiff(v.id, id).then(d => setDiff(x => ({ ...x, [v.id]: d })));
  };

  const days = new Map<string, HistoryEntry[]>();
  for (const v of hist ?? []) { const d = v.at.slice(0, 10); days.set(d, [...(days.get(d) ?? []), v]); }
  const kindGlyph = { added: '+', removed: '−', changed: '~' } as const;

  return (
    <div className="sh-props sh-changes-panel">
      <h3 className="ds-caps">{t('chg.unsaved')}</h3>
      {!mine.length ? <p className="ds-hint">{id ? t('ed.noChanges') : t('chg.noUnsaved')}</p> : (
        <ol className="sh-changes">{mine.slice(0, 50).map(cs => (
          <li key={cs.id}><span className="sh-strong">{cs.label}</span><span className="ds-muted ds-num">{attribution(cs.author, locale)} · {fmtDateTime(cs.at, locale)}</span></li>
        ))}</ol>
      )}
      <h3 className="ds-caps">{t('chg.history')}</h3>
      {hist === null && <Skeleton rows={3} />}
      {hist && !hist.length && <EmptyState compact icon={I.history} text={t('chg.noHistory')} />}
      {[...days.entries()].map(([day, list]) => (
        <section key={day} className="sh-chg-day" aria-label={fmtDate(day, locale)}>
          <h4 className="sh-chg-day__title">{fmtDate(day, locale)}</h4>
          <ol className="sh-changes">
            {list.map(v => {
              const m = v.meta, isOpen = open === v.id;
              return (
                <li key={v.id} className={isOpen ? 'is-open' : undefined}>
                  <button type="button" className="sh-chg-entry" aria-expanded={isOpen} onClick={() => expand(v)}>
                    <span className="sh-strong">{m.versionName ? `★ ${m.versionName}` : m.title}</span>
                    <span className="ds-muted ds-num">{m.author ? `${attribution(m.author, locale, m.onBehalf)} · ` : ''}{fmtDateTime(v.at, locale)}{m.auto ? ` · ${t('chg.auto')}` : ''}</span>
                  </button>
                  {isOpen && (
                    <div className="sh-chg-detail">
                      {m.body.length > 1 && <ul className="sh-plainlist">{m.body.map((b, i) => <li key={i}>{b}</li>)}</ul>}
                      {id && (diff[v.id] ? (diff[v.id].length ? (
                        <ul className="sh-plainlist sh-chg-diff" aria-label={t('chg.elements')}>
                          {diff[v.id].slice(0, 40).map((d, i) => <li key={i}><span className={`sh-chg-k sh-chg-k--${d.kind}`} aria-hidden="true">{kindGlyph[d.kind]}</span> <code>{d.element}</code> <span className="ds-muted">{t(`chg.kind.${d.kind}` as 'chg.kind.added')} · {d.part}</span></li>)}
                          {diff[v.id].length > 40 && <li className="ds-muted">… +{diff[v.id].length - 40}</li>}
                        </ul>) : <p className="ds-hint">{t('chg.noElementChanges')}</p>) : rx.versionDiff ? <Skeleton rows={1} /> : null)}
                      {m.impact && (m.impact.items.length > 0 || m.impact.problemsAdded.length > 0) && (
                        <div className="sh-chg-impact">
                          <p className="ds-caps">{t('chg.propagation')}</p>
                          <ul className="sh-plainlist">
                            {m.impact.items.slice(0, 12).map((i, k) => <li key={k}>↳ <span className="sh-strong">{i.name ?? i.component}</span>{i.port ? ` · ${i.port}` : ''} – {i.summary}</li>)}
                            {m.impact.measures.map((x, k) => <li key={`m${k}`}>Σ {x.label}: {x.before ?? '—'} → {x.after ?? '—'} {x.unit}</li>)}
                            {m.impact.problemsAdded.map((p, k) => <li key={`p${k}`}><Pill tone="warning" glyph="⚠">{p.severity}</Pill> {problemLine(p, locale)}</li>)}
                          </ul>
                        </div>
                      )}
                      {!id && v.components.length > 0 && <p className="ds-hint">{t('chg.components')}: {v.components.map((c, k) => <Fragment key={c}>{k ? ', ' : ''}<a className="sh-rowlink" href={`#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(c)}`}>{snap.current!.components[c]?.component.name ?? c}</a></Fragment>)}</p>}
                      {id && (
                        <div className="ds-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <Button size="sm" icon={I.history} onClick={() => (onShowAt ? onShowAt(v.id) : navigate(R.component(ws, id, { at: v.id })))}>{t('chg.showAt')}</Button>
                          {rx.restoreFrom && !readOnly && <Button size="sm" variant="ghost" icon={I.restore} onClick={() => { void rx.restoreFrom!(v.id, id).then(() => toast({ text: t('chg.restored'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }), e => toast({ text: (e as Error).message, tone: 'danger' })); }}>{t('chg.restore')}</Button>}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
