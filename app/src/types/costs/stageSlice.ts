// #849: the stage slicer (top bar) on the cost estimate – the rows of the chosen construction stage and their totals.
// A row's stage is its own (model lines, your lines with a stage), else the stage of the item it comes from (own
// setting or type default), as on the Stages page, so a slice adds up to that page's cost. Editor-only: a view, the
// Budget output stays whole.
import { isBuildStage, itemStage, stageIndex, type BuildStage, type StageFilter } from '../../contracts/stages';
import { totalsOf, type CostRow, type Estimate } from './compute';

export type ItemOf = (id: string) => { type: string; settings?: Record<string, unknown> } | undefined;

export function rowStage(r: CostRow, itemOf: ItemOf): BuildStage | null {
  if (isBuildStage(r.stage)) return r.stage;
  const it = r.extra ? undefined : itemOf(r.source);
  return it ? itemStage(it.type, it.settings) : null;
}

/** Only the rows in the filter's stage (a row in no stage is hidden while a filter is on), totals summed again. */
export function sliceByStage<E extends Estimate>(e: E, f: StageFilter | null, itemOf: ItemOf): E & { hidden: number } {
  if (!f) return { ...e, hidden: 0 };
  const keep = (s: BuildStage | null) => !!s && (f.mode === 'only' ? s === f.stage : stageIndex(s) <= stageIndex(f.stage));
  const rows = e.rows.filter(r => keep(rowStage(r, itemOf)));
  return { ...e, rows, ...totalsOf(rows), hidden: e.rows.length - rows.length };
}
