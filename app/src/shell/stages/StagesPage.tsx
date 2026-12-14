// The Stages page (construction stages, 2026-12-12): a stage-first view over the one workspace – for each stage what is
// in it, what is missing and what it costs so far. Navigation stays by item: every row links to its item, and "Show
// in views" sets the stage slicer. An item's stage can be changed here (its type default is used until then).
import { useMemo } from 'react';
import { BUILD_STAGES, STAGE_SETTING, defaultItemStage, type BuildStage } from '../../contracts/stages';
import { STAGE_HINT, STAGE_LABEL, stageOptions } from '../../contracts/stageLabels';
import { setStageFilter, useStageFilter } from '../../sdk/stageFilter';
import { Button, Select } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { TypeIcon } from '../common';
import { R, href } from '../router';
import type { ProjectSummary } from '../pages/project';
import { stageOverview, type StageItem } from './overview';

const pln = (v: number) => `${v.toLocaleString('en-GB', { maximumFractionDigits: 2 })} PLN`;

export function StagesTab({ summary }: { summary: ProjectSummary }) {
  const { snap, runtime } = useShell();
  const ws = summary.state.workspace.id;
  const ov = useMemo(() => stageOverview(summary.live, snap.outputs as never), [summary.live, snap.outputs]);
  const f = useStageFilter();
  const setItemStage = (it: StageItem, v: string) => runtime.dispatch({ type: 'core.updateSettings', target: `${ws}/${it.id}`, payload: { settings: { [STAGE_SETTING]: v || null } } } as never);
  const itemRow = (it: StageItem) => (
    <li key={it.id} className="pj-stg__item">
      <a href={href(R.component(ws, it.id))}><TypeIcon typeId={it.type} size={16} /> {it.name}</a>
      {defaultItemStage(it.type) !== null || it.own
        ? <Select label={`Stage of ${it.name}`} hideLabel value={it.own ? it.stage ?? '' : ''} options={stageOptions(defaultItemStage(it.type) ?? undefined)} onChange={v => setItemStage(it, v)} />
        : null}
    </li>);
  return <div className="pj-stg" data-testid="stages-page">
    <p className="pj-stg__lead">Phases are a filter, not a container: one wall has its core in the raw open state, its plaster in the developer state.
      Pick a stage in the top bar to see the plan, 3D and schedules as they stand at that stage.</p>
    {ov.estimate && <p className="pj-stg__lead" data-testid="stages-estimate">Costs are gross, from the cost estimate: {pln(ov.estimate.gross)} in all
      {ov.estimate.unstaged ? `, of which ${pln(ov.estimate.unstaged)} (${ov.estimate.unstagedLines} of your own line${ov.estimate.unstagedLines === 1 ? '' : 's'}) is in no stage – give those lines a stage in the estimate` : ''}.</p>}
    {BUILD_STAGES.map((s: BuildStage) => {
      const row = ov.stages.find(r => r.stage === s)!;
      const on = f?.mode === 'only' && f.stage === s;
      return <section key={s} className="pj-stg__card" aria-labelledby={`stg-${s}`} data-testid={`stage-${s}`}>
        <header className="pj-stg__head">
          <div className="ds-grow">
            <h2 id={`stg-${s}`} className="pj-stg__title">{STAGE_LABEL[s].en}</h2>
            <p className="pj-stg__hint">{STAGE_HINT[s]}</p>
          </div>
          <div className="pj-stg__cost" aria-label={ov.estimate ? 'Cost in the estimate (gross)' : 'Cost so far'}>{row.cost ? pln(row.cost) : '—'}{row.unpriced ? <span className="pj-stg__note"> · {row.unpriced} line{row.unpriced === 1 ? '' : 's'} without a price</span> : null}</div>
          <Button size="sm" onClick={() => setStageFilter(on ? null : { stage: s, mode: 'only' })}>{on ? 'Show all stages' : 'Show in views'}</Button>
        </header>
        <div className="pj-stg__cols">
          <div>
            <h3 className="pj-stg__sub">Items</h3>
            {row.items.length ? <ul className="pj-stg__list">{row.items.map(itemRow)}</ul> : <p className="pj-stg__note">No items of this stage.</p>}
          </div>
          <div>
            <h3 className="pj-stg__sub">Quantities</h3>
            {row.quantities.length ? <ul className="pj-stg__list">{row.quantities.map(q => <li key={q.label}><span>{q.label}</span> <b>{q.unit === 'pcs' ? q.value : q.value.toLocaleString('en-GB')} {q.unit === 'pcs' ? '' : q.unit}</b></li>)}</ul> : <p className="pj-stg__note">Nothing measured yet.</p>}
          </div>
          <div>
            <h3 className="pj-stg__sub">Missing</h3>
            {row.missing.length ? <ul className="pj-stg__list pj-stg__miss">{row.missing.map(m => <li key={m}>{m}</li>)}</ul> : <p className="pj-stg__note">Nothing obvious.</p>}
          </div>
        </div>
      </section>;
    })}
    {ov.mixed.length > 0 && <section className="pj-stg__card" aria-labelledby="stg-mixed">
      <h2 id="stg-mixed" className="pj-stg__title">Items with elements of several stages</h2>
      <p className="pj-stg__hint">Floor plans and the building model: each wall, layer, opening, slab and roof has its own stage (set it in the item's Properties).</p>
      <ul className="pj-stg__list">{ov.mixed.map(itemRow)}</ul>
    </section>}
  </div>;
}
