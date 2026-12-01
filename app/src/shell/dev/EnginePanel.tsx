// Engine dev panel (E38-F03-S04): hidden behind developer mode (Settings → Dla programistów, or Ctrl Shift D once
// enabled). Lists the last engine runs (full / preview) with total time, per-port timings sorted by cost, memo hits,
// compute logs and errors; "Export JSON" downloads all runs. Reads runtime.engineJobs() (runtime/runtime.ts).
import { useEffect, useMemo, useState } from 'react';
import { Button, I, IconButton, Sheet, cx } from '../../ds';
import { useShell } from '../context';
import { ext } from '../rt';
import type { EngineJob } from '../../runtime/runtime';

export function engineJobsJson(jobs: EngineJob[]): string {
  return JSON.stringify({ schema: 'myhouse.engine-timings/1', exported: jobs.length, jobs }, null, 2);
}

export function EnginePanelHost() {
  const { prefsState } = useShell();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!prefsState.devMode) return;
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) { e.preventDefault(); setOpen(o => !o); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, [prefsState.devMode]);
  if (!prefsState.devMode) return null;
  return <>
    <div className="sh-devfab"><IconButton icon={I.info} label="Silnik obliczeń (Ctrl Shift D)" onClick={() => setOpen(true)} aria-keyshortcuts="Control+Shift+D" /></div>
    {open && <EnginePanel onClose={() => setOpen(false)} />}
  </>;
}

function EnginePanel({ onClose }: { onClose(): void }) {
  const { t, runtime, snap, locale } = useShell();
  const rx = ext(runtime);
  const [tick, setTick] = useState(0);
  useEffect(() => { const h = setInterval(() => setTick(x => x + 1), 1000); return () => clearInterval(h); }, []);
  const jobs = useMemo(() => rx.engineJobs?.() ?? [], [tick, snap]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pick, setPick] = useState<number | null>(null);
  const job = jobs.find(j => j.seq === pick) ?? jobs.at(-1);
  const name = (id: string) => snap.current?.components[id]?.component.name ?? id;
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([engineJobsJson(jobs)], { type: 'application/json' }));
    a.download = 'engine-timings.json'; a.click();
  };
  const fmt = (ms: number) => ms.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 2 });
  return (
    <Sheet open onClose={onClose} title={t('dev.panel')} width={640} footer={<Button icon={I.download} onClick={download} disabled={!jobs.length}>{t('dev.export')}</Button>}>
      {!job ? <p className="ds-hint">{t('dev.empty')}</p> : <div className="sh-devpanel">
        <label className="ds-field"><span className="ds-label">{t('dev.jobs')}</span>
          <select className="ds-input" value={job.seq} onChange={e => setPick(Number(e.target.value))}>
            {[...jobs].reverse().map(j => <option key={j.seq} value={j.seq}>#{j.seq} · {j.kind === 'full' ? 'pełny' : 'podgląd'} · {fmt(j.totalMs)} ms · {j.at.slice(11, 19)}</option>)}
          </select></label>
        <p className="ds-num">{t('dev.total', { ms: fmt(job.totalMs), ports: job.ports, computed: job.computed, memo: job.memo })}</p>
        <h3 className="ds-caps">{t('dev.slowest')}</h3>
        <table className="ds-table ds-table--dense" aria-label={t('dev.slowest')}>
          <thead><tr><th scope="col">Składnik › wyjście</th><th scope="col" style={{ textAlign: 'right' }}>ms</th><th scope="col">stan</th><th scope="col">{t('dev.logs')}</th></tr></thead>
          <tbody>
            {[...job.timings].sort((a, b) => b.ms - a.ms).map(x => (
              <tr key={`${x.component}:${x.port}`} className={cx(x.error && 'is-error')}>
                <td>{name(x.component)} › {x.port}</td>
                <td className="ds-num" style={{ textAlign: 'right' }}>{x.memo ? '⟲ ' : ''}{fmt(x.ms)}</td>
                <td>{x.freshness}</td>
                <td>{x.error ? <span className="sh-inline-err">{x.error}</span> : x.logs.length ? <details><summary>{x.logs.length}</summary><pre className="sh-devpanel__log">{x.logs.join('\n')}</pre></details> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </Sheet>
  );
}
