// Schedules on the semantic model (E26-F01-S01..S02): a template picks the base table and its standard columns;
// calculated fields are measure-language expressions evaluated per row (or standard measures at the row's grain);
// an optional filter (condition on the base table), sorting and totals. Falls back to a RoomSet when no semantic
// model is connected. Publishes Table@1.1; CSV and XLSX exports read the same Table.
import type { SemanticTables } from '../../kernel/api';
import { evaluateMeasure, standardMeasures } from '../../kernel/measure';
import { compileFilter, compileRow, evalRow, rowEvaluator } from '../../kernel/measure/measure';
import { MeasureError } from '../../kernel/measure/lang';
import type { CheckDef, OutputDef, Problem, ReadingStatus, ResolvedInputs } from '../../sdk';
import { inputPayloads, readPart, weakest } from '../../sdk';
import { SCHEDULE, type Cell, type RoomSet, type ScheduleColumn, type SchedulePart, type SemanticModel, type Table, type Template } from './model';
import { xlsx } from './xlsx';

type Col = { id: string; label: { pl: string; en: string }; type: 'string' | 'number'; unit?: string; digits?: number; total?: 'sum' | 'none'; expr?: string; measure?: string };
const s = (id: string, pl: string, en: string, expr: string): Col => ({ id, label: { pl, en }, type: 'string', expr, total: 'none' });
const n = (id: string, pl: string, en: string, expr: string, unit?: string, digits = 2, total: 'sum' | 'none' = 'sum'): Col => ({ id, label: { pl, en }, type: 'number', expr, ...(unit ? { unit } : {}), digits, total });

/** Templates: base table + standard columns (each column is itself an expression on the base row). */
export const TEMPLATE_DEFS: Record<Template, { table: string; label: { pl: string; en: string }; title: { pl: string; en: string }; grain?: 'room' | 'level'; columns: Col[] }> = {
  rooms: {
    table: 'Rooms', grain: 'room', label: { pl: 'Pomieszczenia', en: 'Rooms' }, title: { pl: 'Zestawienie powierzchni', en: 'Room schedule' },
    columns: [
      s('room', 'Pomieszczenie', 'Room', 'id'), s('name', 'Nazwa', 'Name', 'name'),
      n('area_m2', 'Pole', 'Area', 'area_m2', 'm²'), n('perimeter_m', 'Obwód', 'Perimeter', 'perimeter_m', 'm'),
      n('height_mm', 'Wysokość', 'Height', 'clearHeight_mm', 'mm', 0, 'none'),
      n('netWall_m2', 'Ściany netto', 'Net walls', "sum(Surfaces.netArea_m2 where kind = 'wall')", 'm²'),
      n('openings', 'Otwory', 'Openings', 'count(Openings)', undefined, 0),
      n('skirting_m', 'Listwy', 'Skirting', "perimeter_m - sum(Openings.width_mm where kind in ('door', 'passage')) / 1000", 'm'),
      n('windowFloor_pct', 'Okna / podłoga', 'Window / floor', "sum(Openings.area_m2 where kind = 'window') / area_m2 * 100", '%', 1, 'none'),
      n('usable_m2', 'Pow. użytkowa (wysokość)', 'Usable (height rule)', 'area_h220_m2 + 0.5 * area_h140_220_m2', 'm²'),
      n('volume_m3', 'Kubatura', 'Volume', 'volume_m3', 'm³'),
    ],
  },
  openings: {
    table: 'Openings', label: { pl: 'Okna i drzwi', en: 'Windows and doors' }, title: { pl: 'Zestawienie stolarki', en: 'Door and window schedule' },
    columns: [s('opening', 'Otwór', 'Opening', 'id'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('level', 'Kondygnacja', 'Level', 'level'),
      n('width_mm', 'Szerokość', 'Width', 'width_mm', 'mm', 0, 'none'), n('height_mm', 'Wysokość', 'Height', 'height_mm', 'mm', 0, 'none'),
      n('sill_mm', 'Parapet', 'Sill', 'sill_mm', 'mm', 0, 'none'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('count', 'Szt.', 'Pcs', '1', undefined, 0)],
  },
  walls: {
    table: 'Walls', label: { pl: 'Ściany', en: 'Walls' }, title: { pl: 'Zestawienie ścian', en: 'Wall schedule' },
    columns: [s('wall', 'Ściana', 'Wall', 'id'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('type', 'Typ', 'Type', 'type'), s('level', 'Kondygnacja', 'Level', 'level'),
      n('length_m', 'Długość', 'Length', 'length_m', 'm'), n('height_m', 'Wysokość', 'Height', 'height_m', 'm', 2, 'none'), n('thickness_mm', 'Grubość', 'Thickness', 'thickness_mm', 'mm', 0, 'none'),
      n('grossArea_m2', 'Brutto', 'Gross', 'grossArea_m2', 'm²'), n('netArea_m2', 'Netto', 'Net', 'netArea_m2', 'm²'), n('volume_m3', 'Objętość', 'Volume', 'volume_m3', 'm³', 3)],
  },
  surfaces: {
    table: 'Surfaces', label: { pl: 'Powierzchnie', en: 'Surfaces' }, title: { pl: 'Zestawienie powierzchni wykończenia', en: 'Finish surface schedule' },
    columns: [s('surface', 'Powierzchnia', 'Surface', 'urn'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('room', 'Pomieszczenie', 'Room', 'Room.name'),
      n('grossArea_m2', 'Brutto', 'Gross', 'grossArea_m2', 'm²'), n('openingsArea_m2', 'Otwory', 'Openings', 'openingsArea_m2', 'm²'), n('netArea_m2', 'Netto', 'Net', 'netArea_m2', 'm²'), n('perimeter_m', 'Obwód', 'Perimeter', 'perimeter_m', 'm')],
  },
  layers: {
    table: 'WallLayers', label: { pl: 'Warstwy ścian', en: 'Wall layers' }, title: { pl: 'Zestawienie materiałów ścian', en: 'Wall material schedule' },
    columns: [s('layer', 'Warstwa', 'Layer', 'urn'), s('name', 'Nazwa', 'Name', 'name'), s('material', 'Materiał', 'Material', 'material'),
      n('thickness_mm', 'Grubość', 'Thickness', 'thickness_mm', 'mm', 0, 'none'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('volume_m3', 'Objętość', 'Volume', 'volume_m3', 'm³', 3)],
  },
  levels: {
    table: 'Levels', grain: 'level', label: { pl: 'Kondygnacje', en: 'Levels' }, title: { pl: 'Zestawienie kondygnacji', en: 'Level schedule' },
    columns: [s('level', 'Kondygnacja', 'Level', 'name'), n('elevation_mm', 'Rzędna', 'Elevation', 'elevation_mm', 'mm', 0, 'none'),
      n('area_m2', 'Pow. pomieszczeń', 'Room area', 'sum(Rooms.area_m2)', 'm²'), n('usable_m2', 'Pow. użytkowa (wysokość)', 'Usable (height rule)', 'sum(Rooms.area_h220_m2) + 0.5 * sum(Rooms.area_h140_220_m2)', 'm²'),
      n('rooms', 'Pomieszczenia', 'Rooms', 'count(Rooms)', undefined, 0), n('walls_m2', 'Ściany netto', 'Net walls', 'sum(Walls.netArea_m2)', 'm²'), n('slab_m2', 'Strop', 'Slab', 'sum(Slabs.area_m2)', 'm²')],
  },
};

const round = (v: number, d = 4) => { const r = Math.round(v * 10 ** d) / 10 ** d; return Object.is(r, -0) ? 0 : r; };

/** RoomSet → minimal semantic tables (Rooms, Openings, one net wall surface per room) so templates work the same. */
export function tablesFromRoomSet(rs: RoomSet): Record<string, Record<string, unknown>[]> {
  const openings = new Map<string, Record<string, unknown>>();
  const Rooms = rs.rooms.map(r => ({ urn: r.urn, id: r.id, number: r.number, name: r.name, level: r.level, area_m2: r.area_m2, perimeter_m: round(r.perimeter_mm / 1000), clearHeight_mm: r.clearHeight_mm, volume_m3: round((r.area_m2 * r.clearHeight_mm) / 1000, 3), area_h220_m2: r.clearHeight_mm >= 2200 ? r.area_m2 : 0, area_h140_220_m2: r.clearHeight_mm >= 1400 && r.clearHeight_mm < 2200 ? r.area_m2 : 0, area_h0_140_m2: r.clearHeight_mm < 1400 ? r.area_m2 : 0, status: r.status }));
  const Surfaces = rs.rooms.map(r => {
    // RoomSet@1.1 carries the clear height; a 1.0 producer only head/sill
    const open = r.openings.reduce((a, o) => a + o.width_mm * (o.height_mm ?? Math.max(0, (o.head_mm ?? 0) - (o.sill_mm ?? 0))), 0);
    return { urn: `${r.urn}.W`, room: r.urn, kind: 'wall', grossArea_m2: round((r.perimeter_mm * r.clearHeight_mm) / 1e6), netArea_m2: round((r.perimeter_mm * r.clearHeight_mm - open) / 1e6), openingsArea_m2: round(open / 1e6), status: r.status };
  });
  for (const r of rs.rooms) for (const o of r.openings) {
    const h = o.height_mm ?? Math.max(0, (o.head_mm ?? 0) - (o.sill_mm ?? 0)), prev = openings.get(o.urn);
    if (prev) { (prev.rooms as string[]).push(r.urn); continue; }
    openings.set(o.urn, { urn: o.urn, id: o.id ?? o.urn.split('#').pop(), kind: o.type ?? 'window', level: r.level, width_mm: o.width_mm, height_mm: h, sill_mm: o.sill_mm ?? 0, area_m2: round((o.width_mm * h) / 1e6), rooms: [r.urn], status: r.status });
  }
  return { Rooms, Openings: [...openings.values()], Surfaces, Levels: [...new Set(rs.rooms.map(r => r.level))].map(id => ({ id, name: id, elevation_mm: 0, status: 'derived' })) };
}

export interface ScheduleResult { table: Table; errors: { column?: string; filter?: boolean; en: string; pl: string; at: number }[] }

export function schedule(def: SchedulePart, inputs: ResolvedInputs): ScheduleResult {
  const sm = inputPayloads<SemanticModel>(inputs, 'semantic')[0], rs = inputPayloads<RoomSet>(inputs, 'rooms')[0];
  const tables = sm?.tables ?? (rs ? tablesFromRoomSet(rs) : {});
  const tpl = TEMPLATE_DEFS[def.template] ?? TEMPLATE_DEFS.rooms;
  const errors: ScheduleResult['errors'] = [];
  const custom: Col[] = (def.columns ?? []).map((c: ScheduleColumn) => ({ id: c.id, label: c.label, type: 'number', ...(c.unit ? { unit: c.unit } : {}), digits: c.digits ?? 2, total: c.total ?? 'sum', ...(c.expr ? { expr: c.expr } : {}), ...(c.measure ? { measure: c.measure } : {}) }));
  const cols = [...tpl.columns.filter(c => !def.hidden?.includes(c.id)), ...custom.filter(c => !tpl.columns.some(t => t.id === c.id))];
  const ev = rowEvaluator(tables);
  const compiled = new Map<string, ReturnType<typeof compileRow>>();
  const measures = new Map(standardMeasures().map(m => [m.id, m]));
  for (const c of cols) {
    if (c.measure) {
      if (!measures.has(c.measure)) errors.push({ column: c.id, en: `Unknown measure ${c.measure}`, pl: `Nieznana miara ${c.measure}`, at: 0 });
      else if (!tpl.grain) errors.push({ column: c.id, en: `Measures need a room or level schedule`, pl: 'Miary wymagają zestawienia pomieszczeń lub kondygnacji', at: 0 });
      continue;
    }
    try {
      const k = compileRow(c.expr!, tpl.table);
      if (c.type === 'number' && k.type !== 'number') c.type = 'string';
      compiled.set(c.id, k);
    } catch (e) { if (e instanceof MeasureError) errors.push({ column: c.id, ...e.error }); else throw e; }
  }
  let filter: ReturnType<typeof compileFilter> | undefined;
  if (def.filter?.trim()) {
    try { filter = compileFilter(def.filter, tpl.table); } catch (e) { if (e instanceof MeasureError) errors.push({ filter: true, ...e.error }); else throw e; }
  }
  const base = (Array.isArray(tables[tpl.table]) ? tables[tpl.table] : []).filter(r => !filter || ev.test(filter, r));
  const rows = base.map(r => {
    const cells: Record<string, Cell> = {}, st: (ReadingStatus | undefined)[] = [r.status as ReadingStatus];
    for (const c of cols) {
      if (c.measure) {
        const m = measures.get(c.measure);
        if (!m || !tpl.grain) { cells[c.id] = null; continue; }
        const key = String(tpl.grain === 'room' ? r.urn : r.id);
        try { const v = evaluateMeasure(m.expr, tables as unknown as SemanticTables, { by: tpl.grain, key }); cells[c.id] = round(v.value); st.push(v.status); }
        catch { cells[c.id] = null; }
        continue;
      }
      const k = compiled.get(c.id);
      if (!k) { cells[c.id] = null; continue; }
      const v = evalRow(ev, k, r);
      cells[c.id] = typeof v.value === 'number' ? (Number.isFinite(v.value) ? round(v.value) : null) : Array.isArray(v.value) ? v.value.join(', ') : v.value;
      if (v.status) st.push(v.status as ReadingStatus);
    }
    if (def.template === 'surfaces' && typeof cells.surface === 'string') cells.surface = cells.surface.split('#').pop()!;
    if (def.template === 'layers' && typeof cells.layer === 'string') cells.layer = cells.layer.split('#').pop()!;
    return { id: String(r.urn ?? r.id), cells, sortNumber: typeof r.number === 'number' ? r.number : undefined, status: weakest(st) };
  });
  const sortCol = def.sort?.column ?? 'number', dir = def.sort?.dir === 'desc' ? -1 : 1;
  const keyOf = (x: (typeof rows)[number]): Cell | undefined => (sortCol === 'number' ? x.sortNumber : x.cells[sortCol]);
  rows.sort((a, b) => {
    const p = keyOf(a), q = keyOf(b);
    const c = typeof p === 'number' && typeof q === 'number' ? p - q : String(p ?? '').localeCompare(String(q ?? ''), 'pl', { numeric: true });
    return c * dir || (a.sortNumber ?? 0) - (b.sortNumber ?? 0) || a.id.localeCompare(b.id);
  });
  const totals: Record<string, Cell> = {};
  if (def.totals !== false) for (const c of cols) totals[c.id] = c.type === 'number' && c.total !== 'none' ? round(rows.reduce((a, r) => a + (typeof r.cells[c.id] === 'number' ? (r.cells[c.id] as number) : 0), 0)) : '';
  const status = weakest(rows.map(r => r.status));
  return {
    table: {
      title: def.title, columns: cols.map(c => ({ id: c.id, label: c.label, type: c.type, ...(c.unit ? { unit: c.unit } : {}), ...(c.digits !== undefined ? { digits: c.digits } : {}) })),
      rows: rows.map(r => ({ id: r.id, cells: r.cells, ...(r.status ? { status: r.status } : {}) })), totals, ...(status ? { status } : {}),
    },
    errors,
  };
}

export const table = (def: SchedulePart, inputs: ResolvedInputs): Table => schedule(def, inputs).table;

export const outputs: Record<string, OutputDef> = {
  table: { dependsOn: { parts: [SCHEDULE], inputs: ['semantic', 'rooms'] }, compute: (_ctx, parts, inputs) => table(readPart<SchedulePart>(parts, SCHEDULE), inputs) },
};

export const checks: CheckDef[] = [{
  id: 'schedule.expressions',
  run: (ctx, parts) => schedule(readPart<SchedulePart>(parts, SCHEDULE), {}).errors.map((e, i): Problem => ({
    id: `${ctx.componentId}:expr:${e.column ?? 'filter'}:${i}`, severity: 'error', component: ctx.componentId,
    message: `${e.filter ? 'Filtr' : `Kolumna ${e.column}`}: ${e.pl} (znak ${e.at + 1})`,
  })),
}];

const fmt = (v: number, digits: number, locale: 'pl' | 'en') => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });

/** CSV for spreadsheets (Polish Excel: ';' separator, decimal comma, BOM added by the caller). */
export function toCsv(t: Table, locale: 'pl' | 'en' = 'pl'): string {
  const sep = locale === 'pl' ? ';' : ',';
  const esc = (s: string) => (/[;,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = t.columns.map(c => esc(c.label[locale] + (c.unit ? ` [${c.unit}]` : ''))).join(sep);
  const line = (cells: Record<string, Cell>) => t.columns.map(c => { const v = cells[c.id]; return typeof v === 'number' ? fmt(v, c.digits ?? 2, locale) : esc(String(v ?? '')); }).join(sep);
  return [head, ...t.rows.map(r => line(r.cells))].join('\n');
}

/** XLSX bytes of a Table (header, rows, totals row). */
export function toXlsx(t: Table, locale: 'pl' | 'en' = 'pl'): Uint8Array {
  const hasTotals = Object.values(t.totals ?? {}).some(v => v !== '' && v !== null);
  return xlsx({
    name: t.title || 'Zestawienie',
    columns: t.columns.map(c => ({ header: c.label[locale] + (c.unit ? ` [${c.unit}]` : ''), type: c.type, digits: c.digits })),
    rows: t.rows.map(r => t.columns.map(c => r.cells[c.id])),
    ...(hasTotals ? { totals: t.columns.map((c, i) => (i === 0 && (t.totals[c.id] === '' || t.totals[c.id] === undefined) ? (locale === 'pl' ? 'Razem' : 'Total') : t.totals[c.id])) } : {}),
  });
}
