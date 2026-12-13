// The stage slicer in a schedule (construction stages, 2026-12-12): a view filter, so the stored Table output does not
// change – the editor shows only the rows of the chosen stage and sums them again. A row's stage comes from the
// semantic model (`stage` column of walls, layers, openings, slabs, roofs, stairs); finish, tile and shopping rows are
// interior; rows of no stage (rooms, levels, surfaces) always show.
import { inStage, isBuildStage, type BuildStage, type StageFilter } from '../../contracts/stages';
import type { Table } from './model';

type Tables = Record<string, Record<string, unknown>[]>;
/** urn → stage of every semantic row that has one. */
export function stagesOf(semantic: unknown): Map<string, BuildStage> {
  const out = new Map<string, BuildStage>();
  const tables = (semantic as { tables?: Tables } | undefined)?.tables ?? {};
  for (const rows of Object.values(tables)) for (const r of rows ?? []) if (typeof r.urn === 'string' && isBuildStage(r.stage)) out.set(r.urn, r.stage);
  return out;
}
const INTERIOR_TEMPLATES = new Set(['finishes', 'tiles', 'shopping']);

/** The table as the slicer shows it: kept rows, totals and group subtotals summed again over them. */
export function sliceTable(table: Table, filter: StageFilter | null, template: string, stages: ReadonlyMap<string, BuildStage>): Table {
  if (!filter) return table;
  const fallback: BuildStage | null = INTERIOR_TEMPLATES.has(template) ? 'interior' : null;
  const rows = table.rows.filter(r => inStage(filter, stages.get(r.id) ?? fallback));
  if (rows.length === table.rows.length) return table;
  const keep = new Set(rows.map(r => r.id));
  const sum = (keys: string[], rs: Table['rows']) => Object.fromEntries(keys.map(k => [k, rs.reduce<number | null>((a, r) => (typeof r.cells[k] === 'number' ? (a ?? 0) + (r.cells[k] as number) : a), null)]));
  const byId = new Map(rows.map(r => [r.id, r]));
  const groups = table.groups?.map(g => ({ ...g, rows: g.rows.filter(id => keep.has(id)) })).filter(g => g.rows.length)
    .map(g => ({ ...g, totals: sum(Object.keys(g.totals), g.rows.map(id => byId.get(id)!)) }));
  return { ...table, rows, ...(table.totals ? { totals: sum(Object.keys(table.totals), rows) } : {}), ...(table.groups ? { groups } : {}) } as Table;
}
