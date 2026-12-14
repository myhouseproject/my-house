// Schedule on the v2 editor contract (ux-v2 plan S6d, E02-F06-S07): the data grid IS the canvas (WAI-ARIA grid pattern:
// one tab stop, arrows / Home / End / Ctrl Home / Ctrl End / Page Up / Page Down move the active cell, Enter on a column
// header sorts, Enter on a row selects its element, Shift Enter or double-click opens it at the source). Column, grouping
// and filter settings live in the Properties pane. Declared chrome:
//   Schedule  Template ▾ │ Sort by this column · Group by this column · Hide this column │ Totals
//   Check     Check the schedule
//   Trailing  Export ▾ (CSV, Excel XLSX – the XLSX writer loads only when used)
//   Panes     Properties (template, title, grouping, totals; columns, filters and calculated fields under More settings;
//             the expressions behind the columns in Technical data)
import { useStageFilter } from '../../sdk/stageFilter';
import { sliceTable, stagesOf } from './stage';
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import './commands.impl';   // command bodies (lazy chunk): an open editor always has them
import type { EditorProps } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { useEditorChrome } from '../../sdk/frame';
import { ProvenanceGlyph } from '../../sdk/ui';
import { Button, Checkbox, FieldList, Input, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { checkFilter, checkRow } from '../../kernel/measure/measure';
import { englishLibraryName } from '../../kernel';
import { displayOpeningName } from '../../kernel/doors';
import { SCHEDULE, TEMPLATES, type SchedulePart, type FieldFilter, type Table, type Template } from './model';
import { TEMPLATE_DEFS, columnUnit, normalizeDef } from './compute';
import { toCsv } from './csv';
import { nameForTemplate } from './naming';
import { availableFields } from './fields';
import { fieldLabel } from './labels';
import { checkUnits, formatUnit } from './units';
import { compileVirtual } from './virtual';
import './schedule.css';
import { tr, type ScKey } from './editorStrings';
import type { Locale } from '../../sdk/i18n';

type T = (k: ScKey, v?: Record<string, string | number>) => string;

const ICON = {
  template: 'M4 4h16v16H4zM4 9h16M10 4v16', sortAsc: 'M7 4v16M7 4l-3 3M7 4l3 3M13 8h7M13 12h5M13 16h3', group: 'M4 5h16M7 10h13M7 15h13M4 5v14',
  hide: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 4l16 16', totals: 'M6 4h12l-7 8 7 8H6', totalsTop: 'M4 4h16M6 8h12l-7 6 7 6H6', export: 'M12 3v12M7 10l5 5 5-5M5 21h14', check: 'M5 12l5 5 9-10',
  columns: 'M4 4h16v16H4zM9 4v16M15 4v16',
};
const STATUS_KEYS = ['measured', 'ordered', 'project', 'assumed', 'to_verify', 'derived'];
const statusLabel = (t: T, st: string) => (STATUS_KEYS.includes(st) ? t(`s.${st}` as ScKey) : st);
const INPUT_OF: Record<string, string> = { semantic: 'semantic', joinery: 'semantic', finishes: 'finishes', tiles: 'finishes', shopping: 'quantities' };
const rowsTxt = (t: T, n: number) => t(n === 1 ? 'g.rows1' : 'g.rowsN', { n });
const weak = (s?: string) => s === 'assumed' || s === 'to_verify';
const num = (v: unknown, d = 2) => (typeof v === 'number' ? v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : String(v ?? ''));
/** Stored titles from before ux-v2 (Polish template titles) are shown in English. */
const TITLE_EN = new Map<string, string>(Object.values(TEMPLATE_DEFS).map(t => [t.title.pl, t.title.en]));
TITLE_EN.set('Zestawienie', 'Schedule');
export const displayTitle = (t: string) => TITLE_EN.get(t) ?? t;

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The drawn symbol of a joinery type (door swing, gate, window, passage). */
function Symbol({ kind }: { kind: string }) {
  const d = kind === 'window' ? 'M2 8h20M2 12h20M2 8v4M22 8v4M12 8v4' : kind === 'gate' ? 'M2 16h20M2 16V8h20v8M7 8v8M12 8v8M17 8v8' : kind === 'passage' ? 'M3 16h5M16 16h5M8 16V8M16 16V8' : 'M3 18h4M17 18h4M7 18V6a12 12 0 0 1 10 12';
  return <svg className="sc-sym" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

type GridRow =
  | { kind: 'header' }
  | { kind: 'group'; key: string; label: string; depth: number }
  | { kind: 'row'; row: Table['rows'][number] }
  | { kind: 'sub'; key: string; label: string; depth: number; totals: Table['rows'][number]['cells'] }
  | { kind: 'total' };

interface GridProps {
  t: T; table: Table; title: string; label: string; sort: SchedulePart['sort']; totals: boolean; /** totals above the rows */ top?: boolean; selected: string | null;
  onSort(col: string): void; onSelect(id: string): void; onOpen(id: string): void; onActiveColumn(col: string | null): void; cellTitle(r: Table['rows'][number], col: string): string;
  /** acceptance-5: status dots only in Pro (Basic reads the values; the reason stays in the cell title) */
  marks?: boolean;
}
/** WAI-ARIA data grid (https://www.w3.org/WAI/ARIA/apg/patterns/grid/): one tab stop, the active cell moves by keyboard. */
const Grid = memo(function Grid({ t, table, title, label, sort, totals, top = false, selected, onSort, onSelect, onOpen, onActiveColumn, cellTitle, marks }: GridProps) {
  if (typeof window !== 'undefined') { const w = window as unknown as { __mhCount?: Record<string, number> }; if (w.__mhCount) w.__mhCount.scGrid = (w.__mhCount.scGrid ?? 0) + 1; }
  const cols = table.columns;
  const rows = useMemo<GridRow[]>(() => {
    const out: GridRow[] = [{ kind: 'header' }];
    const groups = table.groups ?? [];
    // OUT-SCHED-010: totals above the rows – the total under the headings, each subtotal under its group heading
    if (totals && top) out.push({ kind: 'total' });
    for (const r of table.rows) {
      for (const g of groups.filter(x => x.rows[0] === r.id).sort((a, b) => a.depth - b.depth)) {
        out.push({ kind: 'group', key: g.key, label: g.label, depth: g.depth });
        if (top) out.push({ kind: 'sub', key: g.key, label: g.label, depth: g.depth, totals: g.totals });
      }
      out.push({ kind: 'row', row: r });
      if (!top) for (const g of groups.filter(x => x.rows[x.rows.length - 1] === r.id).sort((a, b) => b.depth - a.depth)) out.push({ kind: 'sub', key: g.key, label: g.label, depth: g.depth, totals: g.totals });
    }
    if (totals && !top) out.push({ kind: 'total' });
    return out;
  }, [table, totals, top]);
  const totalAt = rows.findIndex(x => x.kind === 'total');
  const [at, setAt] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);
  const r = Math.min(at.r, rows.length - 1), c = Math.min(at.c, cols.length - 1);
  const colsOf = (gr: GridRow) => (gr.kind === 'group' ? 1 : cols.length);
  useEffect(() => {
    if (!focusInside.current) return;
    ref.current?.querySelector<HTMLElement>(`[data-cell="${r}:${Math.min(c, colsOf(rows[r]) - 1)}"]`)?.focus();
  });
  useEffect(() => { onActiveColumn(rows[r]?.kind === 'group' ? null : cols[c]?.id ?? null); }, [r, c, cols, rows, onActiveColumn]);
  const move = (nr: number, nc: number) => { const rr = Math.max(0, Math.min(rows.length - 1, nr)); setAt({ r: rr, c: Math.max(0, Math.min(cols.length - 1, nc)) }); };
  const onKey = (e: KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    switch (e.key) {
      case 'ArrowRight': handled(); return move(r, c + 1);
      case 'ArrowLeft': handled(); return move(r, c - 1);
      case 'ArrowDown': handled(); return move(r + 1, c);
      case 'ArrowUp': handled(); return move(r - 1, c);
      case 'Home': handled(); return move(ctrl ? 0 : r, 0);
      case 'End': handled(); return move(ctrl ? rows.length - 1 : r, cols.length - 1);
      case 'PageDown': handled(); return move(r + 10, c);
      case 'PageUp': handled(); return move(r - 10, c);
      case 'Enter': {
        const gr = rows[r];
        if (gr.kind === 'header') { handled(); onSort(cols[c].id); }
        else if (gr.kind === 'row') { handled(); if (e.shiftKey) onOpen(gr.row.id); else onSelect(gr.row.id); }
        return;
      }
    }
  };
  const cellProps = (ri: number, ci: number) => ({
    'data-cell': `${ri}:${ci}`, tabIndex: ri === r && ci === Math.min(c, colsOf(rows[ri]) - 1) ? 0 : -1,
    onFocus: () => { focusInside.current = true; if (ri !== r || ci !== c) setAt({ r: ri, c: ci }); },
  });
  const value = (col: Table['columns'][number], v: unknown, cells?: Record<string, unknown>) => (col.id === 'symbol' && typeof v === 'string' ? <><Symbol kind={v} /><span className="ds-sr">{v}</span></> : col.type === 'number' ? (v === null || v === undefined ? '' : num(v, col.digits)) : labelText(col.id, v, cells));
  // stored Polish default names shown in English; an opening's library / size-form name follows its CURRENT size
  // (acceptance-5 C, display only – kernel/doors.ts)
  const labelText = (id: string, v: unknown, cells?: Record<string, unknown>) => {
    const t = String(v ?? '');
    if (id !== 'label' || !cells || typeof cells.width_mm !== 'number' || typeof cells.height_mm !== 'number') return englishLibraryName(t);
    // the semantic table has no swing: a stored garage-door name keeps the garage reading
    const kind = String(cells.kind ?? cells.type ?? ''), garage = /brama|garage/i.test(t);
    return displayOpeningName({ kind, swing: garage ? 'none' : undefined, width: cells.width_mm, height: cells.height_mm, label: t }, garage ? ['garage'] : []);
  };
  const totalRow = totalAt < 0 ? null : <tr role="row" aria-rowindex={totalAt + 1} className="sc-total" data-testid="sc-total">{cols.map((col, ci) => <td key={col.id} role="gridcell" className={col.type === 'number' ? 'r num' : ''} {...cellProps(totalAt, ci)}>
    {typeof table.totals[col.id] === 'number' ? num(table.totals[col.id], col.digits) : ci === 0 ? t('g.total') : ''}</td>)}</tr>;
  return (
    <div ref={ref} className="sc-grid-wrap" onBlur={e => { if (!ref.current?.contains(e.relatedTarget as Node)) focusInside.current = false; }}>
      <div className="sc-grid-title"><span className="sc-title" data-testid="sc-title">{title}</span><span className="ds-hint">{label}</span></div>
      <table role="grid" className="sc-grid" aria-label={title} aria-rowcount={rows.length} aria-colcount={cols.length} data-testid="sc-grid" onKeyDown={onKey}>
        <thead><tr role="row" aria-rowindex={1}>{cols.map((col, ci) => (
          <th key={col.id} role="columnheader" className={col.type === 'number' ? 'r' : ''} {...cellProps(0, ci)} data-col={col.id}
            aria-sort={sort.column === col.id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} onClick={() => onSort(col.id)}>
            {col.label.en}{col.unit ? ` [${col.unit}]` : ''}{sort.column === col.id ? <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span> : null}
          </th>))}</tr></thead>
        {totals && top && <tbody className="sc-top">{totalRow}</tbody>}
        <tbody>{rows.map((gr, ri) => {
          if (gr.kind === 'header' || gr.kind === 'total') return null;
          if (gr.kind === 'group') return <tr key={`g${gr.key}`} role="row" aria-rowindex={ri + 1} className={`sc-group d${gr.depth}`}>
            <td role="gridcell" colSpan={cols.length} aria-colspan={cols.length} {...cellProps(ri, 0)}>{gr.label}</td></tr>;
          if (gr.kind === 'sub') return <tr key={`s${gr.key}`} role="row" aria-rowindex={ri + 1} className={`sc-sub d${gr.depth}`}>
            {cols.map((col, ci) => <td key={col.id} role="gridcell" className={col.type === 'number' ? 'r num' : ''} {...cellProps(ri, ci)}>
              {typeof gr.totals[col.id] === 'number' ? num(gr.totals[col.id], col.digits) : ci === 0 ? t('g.totalOf', { label: gr.label }) : ''}</td>)}</tr>;
          const row = gr.row;
          return <tr key={row.id} role="row" aria-rowindex={ri + 1} aria-selected={selected === row.id} className={selected === row.id ? 'is-selected' : ''}
            onClick={() => onSelect(row.id)} onDoubleClick={() => onOpen(row.id)} data-row={row.id}>
            {cols.map((col, ci) => {
              const st = row.cellStatus?.[col.id] ?? row.status;
              return <td key={col.id} role="gridcell" aria-readonly="true" className={(col.type === 'number' ? 'r num' : '') + (weak(st) ? ' sc-assumed' : '')} title={cellTitle(row, col.id)} {...cellProps(ri, ci)}>
                {marks && ci === 0 && row.status && <ProvenanceGlyph status={row.status} locale="en" variant="dot" />}
                {marks && weak(st) && <span className="sc-dot" aria-label={statusLabel(t, st!)}>●</span>}{value(col, row.cells[col.id], row.cells)}</td>;
            })}</tr>;
        })}</tbody>
        {totals && !top && <tfoot>{totalRow}</tfoot>}
      </table>
    </div>);
});

export default function ScheduleEditor(props: EditorProps) {
  const { component, outputs, dispatch, select, openComponent, project } = props;
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const def = normalizeDef(readPart<SchedulePart>(component.parts, SCHEDULE));
  const tpl = TEMPLATE_DEFS[def.template];
  // the stage slicer (top bar): only the rows of the chosen construction stage, summed again (a view; the output stays)
  const stageF = useStageFilter();
  const semanticIn = props.inputs?.semantic?.[0]?.payload;
  const stageOfRow = useMemo(() => (stageF ? stagesOf(semanticIn) : new Map()), [stageF, semanticIn]);
  const fullTable = outputs.table as Table | undefined;
  const table = useMemo(() => fullTable && sliceTable(fullTable, stageF, def.template, stageOfRow), [fullTable, stageF, def.template, stageOfRow]);
  const title = displayTitle(def.title);
  const [activeCol, setActiveCol] = useState<string | null>(null);
  const run = (type: string, payload: unknown) => {
    if (ro) return;
    // OUT-SCHED-009: a template switch also renames an item that still has a default name – one changeset, one undo
    const next = type === 'schedule.setTemplate' ? nameForTemplate(component.component.name, (payload as { template: Template }).template) : null;
    if (next && props.transact) props.transact(`Schedule template: ${TEMPLATE_DEFS[(payload as { template: Template }).template].label.en}`, [{ type, payload: payload as never }, { type: 'core.renameComponent', payload: { name: next } }]);
    else dispatch(type, payload as never);
  };
  const L = (props.locale ?? 'en') as Locale;
  const t = useCallback<T>((k, v) => tr(L, k, v), [L]);
  const READ_ONLY = { reason: t('c.readOnly') };

  // 'Edit at source': the row's owner, else the component connected to the template's input
  const inputSource = component.component.connectors.find(k => k.target.port === INPUT_OF[tpl.source ?? 'semantic'])?.source.component;
  const sourceOf = (r: Table['rows'][number]) => r.source ?? (inputSource ? { component: String(inputSource).split('/').pop()!, element: r.id } : undefined);
  const nameOf = (id: string) => project.components[id]?.component.name ?? id;
  const latest = useRef({ table, def, tpl, sourceOf, nameOf, ro, t }); latest.current = { table, def, tpl, sourceOf, nameOf, ro, t };
  const onSort = useCallback((column: string) => { const { def: d, ro: r } = latest.current; if (!r) dispatch('schedule.sortBy', { column, dir: d.sort.column === column && d.sort.dir === 'asc' ? 'desc' : 'asc' } as never); }, [dispatch]);
  const onSelect = useCallback((id: string) => select([id]), [select]);
  const onOpen = useCallback((id: string) => {
    const r = latest.current.table?.rows.find(x => x.id === id); const s = r && latest.current.sourceOf(r);
    if (s && openComponent) openComponent(s.component, [s.element]);
  }, [openComponent]);
  const cellTitle = useCallback((r: Table['rows'][number], colId: string) => {
    const { tpl: tp, def: d, sourceOf: so, nameOf: no, t } = latest.current;
    const c = [...tp.columns, ...d.columns].find(x => x.id === colId) as { label?: { en: string }; unit?: string } | undefined;
    const s = so(r), st = r.cellStatus?.[colId] ?? r.status;
    return [`${c?.label?.en ?? colId}${c?.unit ? ` [${c.unit}]` : ''}`, s ? t('g.cellSource', { part: no(s.component), element: s.element.split('#').pop()! }) : '', st ? t('g.cellStatus', { status: statusLabel(t, st) }) : '', t('g.cellOpen')].filter(Boolean).join('\n');
  }, []);

  const fileName = (ext: string) => title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() + '.' + ext;
  const exportCsv = () => { if (!table) return; download(fileName('csv'), '﻿' + toCsv(table, 'en'), 'text/csv;charset=utf-8'); frame?.report?.(t('c.exportedCsv', { rows: rowsTxt(t, table.rows.length) })); };
  const exportXlsx = async () => {
    if (!table) return;
    let toXlsx: typeof import('./xlsx').toXlsx;
    try { ({ toXlsx } = await import('./xlsx')); }        // lazy: the writer stays out of the editor chunk
    catch (e) { console.error(e); frame?.notify?.(t('c.xlsxFailed'), 'warning'); return; }
    download(fileName('xlsx'), toXlsx(table, 'en') as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    frame?.report?.(t('c.exportedXlsx', { rows: rowsTxt(t, table.rows.length) }));
  };
  const colLabel = (id: string | null) => (id ? table?.columns.find(c => c.id === id)?.label.en ?? id : '');
  const noCol = !activeCol ? { reason: t('c.noCol') } : undefined;
  const empty = !table?.rows.length ? { reason: t('c.noRows') } : undefined;

  useEditorChrome(props, () => ({
    tabs: [
      { id: 'schedule', label: t('c.tab'), commands: [
        { id: 'schedule.template', label: t('c.template'), icon: ICON.template, kind: 'menu', ...(ro ? { disabled: READ_ONLY } : {}),
          items: TEMPLATES.map(k => ({ id: `schedule.tpl-${k}`, label: TEMPLATE_DEFS[k].label[L], icon: ICON.template, active: k === def.template, run: () => run('schedule.setTemplate', { template: k as Template }) })) },
        { id: 'schedule.sort', label: t('c.sort'), keywords: ['sort by this column'], icon: ICON.sortAsc, groupStart: true, run: () => activeCol && onSort(activeCol), ...(ro ? { disabled: READ_ONLY } : noCol ? { disabled: noCol } : {}) },
        { id: 'schedule.group', label: t('c.group'), keywords: ['group by this column'], icon: ICON.group, run: () => activeCol && run('schedule.setGroupBy', { columns: [...def.groupBy.filter(g => g !== activeCol), activeCol].slice(-3) }), ...(ro ? { disabled: READ_ONLY } : noCol ? { disabled: noCol } : {}) },
        { id: 'schedule.hide', label: t('c.hide'), keywords: ['hide this column'], icon: ICON.hide, run: () => { if (activeCol) { run('schedule.showColumn', { id: activeCol, visible: false }); frame?.report?.(t('c.hidden', { name: colLabel(activeCol) }), { undo: true }); } }, ...(ro ? { disabled: READ_ONLY } : noCol ? { disabled: noCol } : {}) },
        { id: 'schedule.totals', label: t('c.totals'), icon: ICON.totals, kind: 'tool', active: def.totals, groupStart: true, run: () => run('schedule.setTotals', { on: !def.totals }), ...(ro ? { disabled: READ_ONLY } : {}) },
        { id: 'schedule.totalsTop', label: t('c.totalsTop'), keywords: ['subtotals at the top', 'totals above', 'summary rows above'], icon: ICON.totalsTop, kind: 'tool', active: def.totalsTop, run: () => run('schedule.setTotalsTop', { top: !def.totalsTop }), ...(ro ? { disabled: READ_ONLY } : !def.totals ? { disabled: { reason: t('c.totalsOff') } } : {}) },
        { id: 'schedule.columns', label: t('c.columns'), icon: ICON.columns, run: () => frame?.openPane?.('props'), keywords: ['columns and filters', 'fields', 'filter', 'calculated field'] },
      ] },
      { id: 'check', label: t('c.tabCheck'), commands: [{ id: 'schedule.check', label: t('c.check'), icon: ICON.check, run: () => frame?.openPane?.('check'), keywords: ['remarks', 'errors'] }] },
    ],
    trailing: [{ id: 'schedule.export', label: t('c.export'), icon: ICON.export, kind: 'menu', keywords: ['csv', 'excel', 'xlsx'], items: [
      { id: 'schedule.exportCsv', label: t('c.csv'), icon: ICON.export, run: exportCsv, ...(empty ? { disabled: empty } : {}) },
      { id: 'schedule.exportXlsx', label: t('c.xlsx'), icon: ICON.export, run: () => { void exportXlsx(); }, ...(empty ? { disabled: empty } : {}) },
    ] }],
    panes: {
      props: { subtitle: `${tpl.label[L]} · ${title}`, render: c => <ScheduleProps t={t} L={L} def={def} readOnly={ro || c.readOnly} mode={c.mode} run={run} /> },
    },
    status: {
      hint: !table?.rows.length ? t('c.hintEmpty')
        : activeCol ? t('c.hintCol', { name: colLabel(activeCol) }) : t('c.hintGrid'),
      facts: [{ id: 'rows', text: rowsTxt(t, table?.rows.length ?? 0) }, ...(ro ? [{ id: 'ro', text: t('c.factRo'), tone: 'warning' as const }] : [])],
    },
    canvasSummary: table?.rows.length ? t(table.groups?.length ? 'c.summaryGrouped' : 'c.summary', { title, rows: rowsTxt(t, table.rows.length), cols: table.columns.length, by: def.groupBy.map(colLabel).join(', ') }) : t('c.summaryEmpty', { title }),
    elementLabel: urn => { const r = table?.rows.find(x => x.id === urn); return r ? String(r.cells[table!.columns[0]?.id] ?? '') : undefined; },
  }));

  const regionProps = { 'data-canvas-focus': '', tabIndex: -1, role: 'region', 'aria-label': t('c.region', { title }) } as const;
  const virtual = !!tpl.source && tpl.source !== 'semantic' && tpl.source !== 'joinery';
  return (
    <div className="sc" {...regionProps} onFocus={e => { if (e.target === e.currentTarget) e.currentTarget.querySelector<HTMLElement>('[role=grid] [tabindex="0"]')?.focus(); }}>
      {!table || !table.rows.length
        ? <StateView kind="empty" title={title} text={t(tpl.source === 'shopping' ? 'c.emptyShopping' : virtual ? 'c.emptyVirtual' : 'c.emptySemantic')} />
        : <Grid t={t} table={table} title={title} label={t('g.label', { template: tpl.label[L], rows: rowsTxt(t, table.rows.length) })} sort={def.sort} totals={def.totals} top={def.totalsTop}
          selected={props.selection[0] ?? null} onSort={onSort} onSelect={onSelect} onOpen={onOpen} onActiveColumn={setActiveCol} cellTitle={cellTitle} marks={frame?.mode === 'pro'} />}
    </div>);
}

function ExprError({ t, L, error }: { t: T; L: Locale; error: { en: string; pl: string; at: number } | null }) {
  if (!error) return null;
  return <p className="sc-err" role="alert">{L === 'pl' ? error.pl : error.en}{error.at ? ` · ${t('p.char', { n: error.at + 1 })}` : ''}</p>;
}

/** A text field that writes only what was typed (Enter or leaving it); Esc restores. */
function DraftText({ label, stored, onSave, disabled }: { label: string; stored: string; onSave(v: string): void; disabled: boolean }) {
  const st = useRef({ v: stored, typed: false }), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { if (!st.current.typed) { st.current.v = stored; redraw(); } }, [stored]);
  return <Input label={label} value={st.current.v} disabled={disabled} maxLength={200}
    onChange={e => { st.current = { v: e.target.value, typed: true }; redraw(); }}
    onBlur={() => { const { v, typed } = st.current; st.current = { v: stored, typed: false }; if (typed && v.trim() && v !== stored) { st.current.v = v; onSave(v.trim()); } redraw(); }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); st.current = { v: stored, typed: false }; redraw(); } }} />;
}

function ScheduleProps({ t, L, def, readOnly, mode, run }: { t: T; L: Locale; def: SchedulePart; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, payload: unknown): void }) {
  const tpl = TEMPLATE_DEFS[def.template];
  const virtual = !!tpl.source && tpl.source !== 'semantic';
  const [filter, setFilter] = useState(def.filter);
  useEffect(() => setFilter(def.filter), [def.filter]);
  const [colName, setColName] = useState(''), [colExpr, setColExpr] = useState(''), [colUnit, setColUnit] = useState('');
  const [nf, setNf] = useState<FieldFilter>({ column: tpl.columns[0].id, op: '=', value: '' });
  const filterCheck = useMemo(() => (!filter.trim() || virtual ? { ok: true as const } : checkFilter(filter, tpl.table)), [filter, tpl.table, virtual]);
  const colCheck = useMemo(() => {
    if (!colExpr.trim()) return null;
    if (virtual) { try { compileVirtual(colExpr, tpl.columns.map(c => c.expr!)); } catch (e) { const err = (e as { error?: { pl: string; en: string; at: number } }).error; if (err) return { ok: false as const, error: err }; } }
    else { const c = checkRow(colExpr, tpl.table); if (!c.ok) return c; }
    return checkUnits(colExpr, columnUnit(tpl), colUnit.trim() || undefined);
  }, [colExpr, colUnit, tpl, virtual]);
  const allCols = [...tpl.columns.map(c => ({ id: c.id, label: c.label[L], custom: false })), ...def.columns.filter(c => !tpl.columns.some(x => x.id === c.id)).map(c => ({ id: c.id, label: c.label[L], custom: true }))];
  const rank = (id: string) => { const i = def.order.indexOf(id); return i < 0 ? def.order.length + allCols.findIndex(c => c.id === id) : i; };
  const ordered = [...allCols].sort((a, b) => rank(a.id) - rank(b.id));
  const move = (id: string, to: number) => { const ids = ordered.map(c => c.id).filter(x => x !== id); ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id); run('schedule.setOrder', { order: ids }); };
  const usedExprs = new Set([...tpl.columns.map(c => c.expr), ...def.columns.map(c => c.expr)]);
  const extraFields = availableFields(tpl).filter(f => !usedExprs.has(f.id) && !allCols.some(c => c.id === f.id));
  const addColumn = (label: string, expr: string, unit?: string) => {
    const id = 'c_' + label.normalize('NFD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 30);
    run('schedule.addColumn', { id, label: { pl: label, en: label }, expr, ...(unit ? { unit } : {}), digits: 2, total: 'sum' });
  };
  const colOpts = allCols.map(c => ({ value: c.id, label: c.label }));
  return <div className="sc-props">
    <PropsSection tier="main">
      <Select label={t('p.template')} value={def.template} disabled={readOnly} onChange={v => run('schedule.setTemplate', { template: v as Template })} options={TEMPLATES.map(k => ({ value: k, label: TEMPLATE_DEFS[k].label[L] }))} />
      <DraftText label={t('p.title')} stored={displayTitle(def.title)} disabled={readOnly} onSave={v => run('schedule.setTitle', { title: v })} />
      <Select label={t('p.groupBy')} value={def.groupBy[0] ?? ''} disabled={readOnly} onChange={v => run('schedule.setGroupBy', { columns: v ? [v, ...def.groupBy.slice(1).filter(g => g !== v)] : [] })} options={[{ value: '', label: t('p.noGroup') }, ...colOpts]} />
      <Checkbox label={t('p.totals')} checked={def.totals} disabled={readOnly} onChange={v => run('schedule.setTotals', { on: v })} />
      <Checkbox label={t('p.totalsTop')} checked={def.totalsTop} disabled={readOnly || !def.totals} onChange={v => run('schedule.setTotalsTop', { top: v })} />
      {(tpl.source === 'finishes' || tpl.source === 'tiles') && <DraftText label={t('p.option')} stored={def.option ?? ''} disabled={readOnly} onSave={v => run('schedule.setOption', { option: v || null })} />}
    </PropsSection>
    <PropsSection tier="more" kind="schedule-fields" title={t('p.more')} marked={def.hidden.length > (tpl.hidden?.length ?? 0) || def.filters.length > 0 || !!def.filter || def.columns.length > 0}>
      <fieldset className="sc-fs"><legend>{t('p.columns')}</legend>
        <ul className="sc-list">{ordered.map((c, i) => <li key={c.id}>
          <Checkbox label={c.custom ? t('p.calculated', { name: c.label }) : c.label} checked={!def.hidden.includes(c.id)} disabled={readOnly} onChange={v => run('schedule.showColumn', { id: c.id, visible: v })} />
          <span className="sc-acts">
            <Button size="sm" variant="ghost" disabled={readOnly || i === 0} aria-label={t('p.up', { name: c.label })} onClick={() => move(c.id, i - 1)}>↑</Button>
            <Button size="sm" variant="ghost" disabled={readOnly || i === ordered.length - 1} aria-label={t('p.down', { name: c.label })} onClick={() => move(c.id, i + 1)}>↓</Button>
            {c.custom && <Button size="sm" variant="ghost" disabled={readOnly} aria-label={t('p.removeCol', { name: c.label })} onClick={() => run('schedule.removeColumn', { id: c.id })}>{t('p.remove')}</Button>}
          </span></li>)}</ul>
        {extraFields.length > 0 && <Select label={t('p.addField')} value="" disabled={readOnly} placeholder={t('p.chooseField')}
          onChange={v => { if (!v) return; const u = columnUnit(tpl)(v); addColumn(fieldLabel(v).replace(/ \[[^\]]+\]$/, ''), v, u ? formatUnit(u) : undefined); }}
          options={extraFields.map(f => ({ value: f.id, label: fieldLabel(f.id) }))} />}
      </fieldset>
      {[1, 2].map(level => def.groupBy[level - 1] ? <Select key={level} label={t('p.thenGroup', { n: level + 1 })} value={def.groupBy[level] ?? ''} disabled={readOnly}
        onChange={v => run('schedule.setGroupBy', { columns: [...def.groupBy.slice(0, level), ...(v ? [v] : [])] })} options={[{ value: '', label: '–' }, ...colOpts]} /> : null)}
      <fieldset className="sc-fs"><legend>{t('p.filters')}</legend>
        {def.filters.map((f, i) => <div key={i} className="sc-filter"><span>{allCols.find(c => c.id === f.column)?.label ?? fieldLabel(f.column)} {f.op} {String(f.value)}</span>
          <Button size="sm" variant="ghost" disabled={readOnly} aria-label={t('p.removeFilter')} onClick={() => run('schedule.setFieldFilters', { filters: def.filters.filter((_, j) => j !== i) })}>{t('p.remove')}</Button></div>)}
        <form className="sc-filter-new" onSubmit={e => { e.preventDefault(); const v = typeof nf.value === 'string' && nf.value.trim() !== '' && Number.isFinite(Number(nf.value.replace(',', '.'))) ? Number(nf.value.replace(',', '.')) : nf.value; run('schedule.setFieldFilters', { filters: [...def.filters, { ...nf, value: v }] }); setNf({ ...nf, value: '' }); }}>
          <Select label={t('p.fColumn')} value={nf.column} disabled={readOnly} onChange={v => setNf({ ...nf, column: v })} options={colOpts} />
          <Select label={t('p.fCond')} value={nf.op} disabled={readOnly} onChange={v => setNf({ ...nf, op: v as FieldFilter['op'] })} options={(['=', '!=', '<', '<=', '>', '>=', 'contains'] as const).map(o => ({ value: o, label: o === 'contains' ? t('p.contains') : o === '!=' ? '≠' : o }))} />
          <Input label={t('p.fValue')} value={String(nf.value)} disabled={readOnly} onChange={e => setNf({ ...nf, value: e.target.value })} />
          <Button size="sm" type="submit" disabled={readOnly || String(nf.value).trim() === ''}>{t('p.addFilter')}</Button>
        </form>
      </fieldset>
      {!virtual && <form className="sc-fs" onSubmit={e => { e.preventDefault(); if (filterCheck.ok) run('schedule.setFilter', { filter }); }}>
        <Input label={t('p.rowFilter')} hint={t('p.eg', { ex: def.template === 'rooms' ? "level = 'L0' and area_m2 > 5" : 'width_mm > 800' })} value={filter} disabled={readOnly} spellCheck={false} aria-invalid={!filterCheck.ok} onChange={e => setFilter(e.target.value)} />
        <ExprError t={t} L={L} error={filterCheck.ok ? null : filterCheck.error} />
        <Button size="sm" type="submit" disabled={readOnly || !filterCheck.ok || filter === def.filter}>{t('p.applyFilter')}</Button>
      </form>}
      <form className="sc-fs" onSubmit={e => { e.preventDefault(); if (colCheck?.ok && colName.trim()) { addColumn(colName.trim(), colExpr.trim(), colUnit.trim() || undefined); setColName(''); setColExpr(''); setColUnit(''); } }}>
        <Input label={t('p.calcName')} value={colName} disabled={readOnly} maxLength={80} onChange={e => setColName(e.target.value)} />
        <Input label={t('p.expr')} hint={t('p.eg', { ex: virtual ? 'buy_m2 - area_m2' : def.template === 'rooms' ? "sum(Surfaces.netArea_m2 where kind = 'wall') * 1.1" : 'width_mm * height_mm / 1000000' })} value={colExpr} disabled={readOnly} spellCheck={false} aria-invalid={colCheck ? !colCheck.ok : undefined} onChange={e => setColExpr(e.target.value)} />
        <Input label={t('p.unit')} value={colUnit} disabled={readOnly} placeholder="m², mm, %" onChange={e => setColUnit(e.target.value)} />
        {colCheck?.ok && 'unit' in colCheck && colCheck.unit && <p className="ds-hint">{t('p.resultIn', { unit: formatUnit(colCheck.unit, L) })}</p>}
        <ExprError t={t} L={L} error={colCheck && !colCheck.ok ? colCheck.error : null} />
        <Button size="sm" type="submit" disabled={readOnly || !colCheck?.ok || !colName.trim()}>{t('p.addCalc')}</Button>
      </form>
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[[t('p.baseTable'), tpl.table], ...tpl.columns.filter(c => !def.hidden.includes(c.id)).map(c => [c.label[L], c.rule ? t('p.rule', { rule: c.rule }) : c.expr ?? ''] as [string, string]), ...def.columns.map(c => [c.label[L], c.expr ?? c.measure ?? ''] as [string, string])]} />
    </PropsSection>
  </div>;
}

