// Schedule of areas (ported from ui/editors.tsx roomRows/ScheduleEditor): one row per room with area,
// perimeter, clear height, net wall area and openings. Prefers the semantic model; falls back to a RoomSet.
import type { OutputDef, ReadingStatus, ResolvedInputs } from '../../sdk';
import { inputPayloads, readPart, weakest } from '../../sdk';
import { SCHEDULE, type RoomSet, type SchedulePart, type SemanticModel, type Table } from './model';

const COLUMNS: Table['columns'] = [
  { id: 'room', label: { pl: 'Pomieszczenie', en: 'Room' }, type: 'string' },
  { id: 'name', label: { pl: 'Nazwa', en: 'Name' }, type: 'string' },
  { id: 'area_m2', label: { pl: 'Pole', en: 'Area' }, type: 'number', unit: 'm²', digits: 2 },
  { id: 'perimeter_m', label: { pl: 'Obwód', en: 'Perimeter' }, type: 'number', unit: 'm', digits: 2 },
  { id: 'height_mm', label: { pl: 'Wysokość', en: 'Height' }, type: 'number', unit: 'mm', digits: 0 },
  { id: 'netWall_m2', label: { pl: 'Ściany netto', en: 'Net walls' }, type: 'number', unit: 'm²', digits: 2 },
  { id: 'openings', label: { pl: 'Otwory', en: 'Openings' }, type: 'number', digits: 0 },
];
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

interface Row { urn: string; room: string; name: string; number: number; area_m2: number; perimeter_m: number; height_mm: number; netWall_m2: number; openings: number; status: ReadingStatus }

function fromSemantic(sm: SemanticModel): Row[] {
  return sm.tables.Rooms.map(r => ({
    urn: r.urn, room: r.urn.split('#').pop() ?? r.urn, name: r.name, number: r.number, area_m2: round(r.area_m2), perimeter_m: round(r.perimeter_m), height_mm: r.clearHeight_mm,
    netWall_m2: round(sm.tables.Surfaces.filter(s => s.room === r.urn && s.kind === 'wall').reduce((a, s) => a + s.netArea_m2, 0)),
    openings: sm.tables.Openings.filter(o => o.rooms.includes(r.urn)).length, status: r.status,
  }));
}

function fromRooms(rs: RoomSet): Row[] {
  return rs.rooms.map(r => {
    // RoomSet@1.1 carries the clear height; a 1.0 producer only head/sill
    const open = r.openings.reduce((s, o) => s + o.width_mm * (o.height_mm ?? Math.max(0, (o.head_mm ?? 0) - (o.sill_mm ?? 0))), 0);
    return { urn: r.urn, room: r.id, name: r.name, number: r.number, area_m2: round(r.area_m2), perimeter_m: round(r.perimeter_mm / 1000), height_mm: r.clearHeight_mm,
      netWall_m2: round((r.perimeter_mm * r.clearHeight_mm - open) / 1e6), openings: r.openings.length, status: r.status };
  });
}

export function table(settings: SchedulePart, inputs: ResolvedInputs): Table {
  const sm = inputPayloads<SemanticModel>(inputs, 'semantic')[0], rs = inputPayloads<RoomSet>(inputs, 'rooms')[0];
  const rows = sm ? fromSemantic(sm) : rs ? fromRooms(rs) : [];
  rows.sort((a, b) => (settings.sort === 'area' ? b.area_m2 - a.area_m2 || a.number - b.number : a.number - b.number));
  const sum = (k: 'area_m2' | 'perimeter_m' | 'netWall_m2' | 'openings') => round(rows.reduce((s, r) => s + r[k], 0));
  const status = weakest(rows.map(r => r.status));
  return {
    title: settings.title, columns: COLUMNS,
    rows: rows.map(({ urn, status: s, number: _n, ...cells }) => ({ id: urn, cells, status: s })),
    totals: { room: '', name: '', area_m2: sum('area_m2'), perimeter_m: sum('perimeter_m'), netWall_m2: sum('netWall_m2'), openings: sum('openings') },
    ...(status ? { status } : {}),
  };
}

export const outputs: Record<string, OutputDef> = {
  table: { dependsOn: { parts: [SCHEDULE], inputs: ['semantic', 'rooms'] }, compute: (_ctx, parts, inputs) => table(readPart<SchedulePart>(parts, SCHEDULE), inputs) },
};

const fmt = (v: number, digits: number, locale: 'pl' | 'en') => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });

/** CSV for spreadsheets (Polish Excel: ';' separator, decimal comma, BOM added by the caller). */
export function toCsv(t: Table, locale: 'pl' | 'en' = 'pl'): string {
  const sep = locale === 'pl' ? ';' : ',';
  const esc = (s: string) => (/[;,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = t.columns.map(c => esc(c.label[locale] + (c.unit ? ` [${c.unit}]` : ''))).join(sep);
  const line = (r: Table['rows'][number]) => t.columns.map(c => { const v = r.cells[c.id]; return typeof v === 'number' ? fmt(v, c.digits ?? 2, locale) : esc(String(v ?? '')); }).join(sep);
  return [head, ...t.rows.map(line)].join('\n');
}
