// Schedules (E26-F01-S01..S06): a template picks the base table (semantic model, or the FinishLayout for finishes and
// tiles) and its standard columns; calculated fields are measure-language expressions with units checking (or
// standard measures at the row's grain); an expression filter, field-list filters, column order, grouping with
// subtotals (Level ▸ Room), sorting and totals – all stored in the definition. Every cell is consumed (read-only):
// rows carry their source element and owner component ('Edit at source') and per-cell provenance. Falls back to a
// RoomSet when no semantic model is connected. Publishes Table (1.2 superset); CSV and XLSX read the same Table.
import type { SemanticTables } from '../../kernel/api';
import { evaluateMeasure, standardMeasures } from '../../kernel/measure';
import { compileFilter, compileRow, evalRow, rowEvaluator } from '../../kernel/measure/measure';
import { MeasureError } from '../../kernel/measure/lang';
import type { CheckDef, ComponentId, OutputDef, Problem, ReadingStatus, ResolvedInputs } from '../../sdk';
import { inputPayloads, readPart, weakest } from '../../sdk';
import { roomCode, roomTitle } from '../../sdk/roomCode';
import { SCHEDULE, SchedulePart, emptySchedule, migrateSchedulePart, type Cell, type FieldFilter, type RoomSet, type ScheduleColumn, type SemanticModel, type Table, type Template } from './model';
import { checkUnits, unitOfColumn } from './units';
import { VIRTUAL_UNITS, compileVirtual, finishRows, tileRows, type FinishLayoutIn, type ProductIn, type Row } from './virtual';
import { productsOf } from '../../contracts/r2b';
import { classifyRoom, daylightOkPct, needsDaylight } from '../../kernel/rules';
import { AREA_CLASS_NAME, areaClass, joineryRows, levelUsableArea, usableArea } from './joinery';
import { vt } from './strings';
import { type QuantitiesIn, type ShopProduct, shoppingRows } from './shopping';

/** 1:8 daylight (wt26.spaces.daylight-ratio; WT 2026 §53 ust. 2, formerly WT 2002 §57 ust. 2) on the row's own "Okna / podłoga [%]"
 *  value – or, for a room open to others (`space`), the whole open space's windows against its floor, as the check
 *  judges it: '✓' / '✗' for habitable rooms (by room use), '–' for the others. */
export function daylightCell(room: Record<string, unknown>, windowFloor_pct: unknown, spacePct?: ReadonlyMap<string, number>): string {
  if (!needsDaylight(classifyRoom(String(room.name ?? '')).uses)) return '–';
  // a room open to others (kitchen split off by a separator): the windows of the whole space against its floor
  const sp = typeof room.space === 'string' ? spacePct?.get(room.space) : undefined;
  if (sp !== undefined) return daylightOkPct(sp) ? '✓' : '✗';
  return daylightOkPct(typeof windowFloor_pct === 'number' && Number.isFinite(windowFloor_pct) ? windowFloor_pct : 0) ? '✓' : '✗';
}

type Col = { id: string; label: { pl: string; en: string }; type: 'string' | 'number'; unit?: string; digits?: number; total?: 'sum' | 'none'; expr?: string; measure?: string; custom?: boolean; rule?: 'daylight' | 'roomClass' | 'floorFinish' | 'usable' | 'roomCode' };
const s = (id: string, pl: string, en: string, expr: string): Col => ({ id, label: { pl, en }, type: 'string', expr, total: 'none' });
const n = (id: string, pl: string, en: string, expr: string, unit?: string, digits = 2, total: 'sum' | 'none' = 'sum'): Col => ({ id, label: { pl, en }, type: 'number', expr, ...(unit ? { unit } : {}), digits, total });

/** Templates: base table + standard columns (each column is itself an expression on the base row). */
export interface TemplateDef {
  table: string; label: { pl: string; en: string }; title: { pl: string; en: string }; grain?: 'room' | 'level'; columns: Col[];
  /** Where rows come from: the semantic model (default), or the FinishLayout (finishes per surface / tiles per product). */
  source?: 'semantic' | 'finishes' | 'tiles' | 'joinery' | 'shopping';
  /** Fixed condition of the template (measure language), e.g. doors only. */
  baseFilter?: string;
  /** Default grouping and sort applied when the template is chosen. */
  groupBy?: string[]; sort?: { column: string; dir: 'asc' | 'desc' };
  /** Columns hidden when the template is chosen (still available to group and filter by). */
  hidden?: string[];
}
export const TEMPLATE_DEFS: Record<Template, TemplateDef> = {
  rooms: {
    table: 'Rooms', grain: 'room', groupBy: ['level', 'class'],
    // acceptance-5: the room schedule opens with 7 columns (the others are one tick away in Properties › More fields)
    hidden: ['level', 'perimeter_m', 'netWall_m2', 'openings', 'skirting_m', 'windowFloor_pct', 'daylight', 'volume_m3'], label: { pl: 'Pomieszczenia', en: 'Rooms' }, title: { pl: 'Zestawienie powierzchni', en: 'Room schedule' },
    columns: [
      // #856: the room as the plan shows it – a room created as R01 and renumbered to 7 reads R07
      { id: 'room', label: { pl: 'Pomieszczenie', en: 'Room' }, type: 'string', total: 'none', rule: 'roomCode' }, s('name', 'Nazwa', 'Name', 'name'), s('level', 'Kondygnacja', 'Level', 'level'),
      // PN-ISO 9836 split (E20-F02-S01, architect finding m5): usable / service (garage, boiler and plant rooms) / circulation
      { id: 'class', label: { pl: 'Rodzaj powierzchni (PN-ISO 9836)', en: 'Area class (PN-ISO 9836 – verify)' }, type: 'string', total: 'none', rule: 'roomClass' },
      { id: 'floorFinish', label: { pl: 'Posadzka', en: 'Floor finish' }, type: 'string', total: 'none', rule: 'floorFinish' },
      n('area_m2', 'Pole', 'Area', 'area_m2', 'm²'), n('perimeter_m', 'Obwód', 'Perimeter', 'perimeter_m', 'm'),
      n('height_mm', 'Wysokość', 'Height', 'clearHeight_mm', 'mm', 0, 'none'),
      n('netWall_m2', 'Ściany netto', 'Net walls', "sum(Surfaces.netArea_m2 where kind = 'wall')", 'm²'),
      n('openings', 'Otwory', 'Openings', 'count(Openings)', undefined, 0),
      n('skirting_m', 'Listwy', 'Skirting', "perimeter_m - sum(Openings.width_mm where kind in ('door', 'passage')) / 1000", 'm'),
      n('windowFloor_pct', 'Okna / podłoga', 'Window / floor', "sum(Openings.area_m2 where kind = 'window') / area_m2 * 100", '%', 1, 'none'),
      { id: 'daylight', label: { pl: 'Oświetlenie dzienne 1:8', en: 'Daylight 1:8' }, type: 'string', total: 'none', rule: 'daylight' },
      { id: 'usable_m2', label: { pl: 'Pow. użytkowa (PN-ISO 9836)', en: 'Usable area (PN-ISO 9836 – verify)' }, type: 'number', unit: 'm²', digits: 2, total: 'sum', rule: 'usable' },
      n('volume_m3', 'Kubatura', 'Volume', 'volume_m3', 'm³'),
    ],
  },
  openings: {
    table: 'Openings', label: { pl: 'Okna i drzwi (każde osobno)', en: 'Windows and doors (one row each)' }, title: { pl: 'Wykaz otworów', en: 'Opening list' },
    columns: [s('opening', 'Otwór', 'Opening', 'id'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('level', 'Kondygnacja', 'Level', 'level'),
      n('width_mm', 'Szerokość', 'Width', 'width_mm', 'mm', 0, 'none'), n('height_mm', 'Wysokość', 'Height', 'height_mm', 'mm', 0, 'none'),
      n('sill_mm', 'Parapet', 'Sill', 'sill_mm', 'mm', 0, 'none'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('count', 'Szt.', 'Pcs', '1', undefined, 0)],
  },
  joinery: {
    table: 'Joinery', source: 'joinery', groupBy: ['category'], sort: { column: 'type', dir: 'asc' },
    label: { pl: 'Stolarka wg typów', en: 'Door and window schedule (by type)' }, title: { pl: 'Zestawienie stolarki', en: 'Door and window schedule' },
    columns: [s('type', 'Typ', 'Type', 'type'), s('symbol', 'Symbol', 'Symbol', 'symbol'), s('category', 'Rodzaj', 'Category', 'category'),
      n('width_mm', 'Szerokość otworu', 'Opening width', 'width_mm', 'mm', 0, 'none'), n('clear_width_mm', 'Szerokość w świetle', 'Clear width', 'clear_width_mm', 'mm', 0, 'none'),
      n('height_mm', 'Wysokość otworu', 'Opening height', 'height_mm', 'mm', 0, 'none'),
      n('sill_mm', 'Parapet', 'Sill', 'sill_mm', 'mm', 0, 'none'), s('hand', 'Kierunek', 'Hand (L/R)', 'hand'), s('uw', 'Uw', 'Uw [W/m²K]', 'uw'),
      n('count', 'Szt.', 'Quantity', 'count', undefined, 0), s('marks', 'Oznaczenia', 'Openings', 'marks'), s('levels', 'Kondygnacje', 'Levels', 'levels')],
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
      n('area_m2', 'Pow. pomieszczeń', 'Room area', 'sum(Rooms.area_m2)', 'm²'), { id: 'usable_m2', label: { pl: 'Pow. użytkowa (PN-ISO 9836)', en: 'Usable area (PN-ISO 9836 – verify)' }, type: 'number', unit: 'm²', digits: 2, total: 'sum', rule: 'usable' },
      n('rooms', 'Pomieszczenia', 'Rooms', 'count(Rooms)', undefined, 0), n('walls_m2', 'Ściany netto', 'Net walls', 'sum(Walls.netArea_m2)', 'm²'), n('slab_m2', 'Strop', 'Slab', 'sum(Slabs.area_m2)', 'm²')],
  },
  doors: {
    table: 'Openings', baseFilter: "kind in ('door', 'passage')", groupBy: ['level'], sort: { column: 'opening', dir: 'asc' },
    label: { pl: 'Drzwi', en: 'Doors' }, title: { pl: 'Zestawienie drzwi', en: 'Door schedule' },
    columns: [s('opening', 'Drzwi', 'Door', 'id'), s('label', 'Oznaczenie', 'Mark', 'label'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('level', 'Kondygnacja', 'Level', 'level'), s('rooms', 'Pomieszczenia', 'Rooms', 'rooms'),
      n('width_mm', 'Szerokość', 'Width', 'width_mm', 'mm', 0, 'none'), n('height_mm', 'Wysokość', 'Height', 'height_mm', 'mm', 0, 'none'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('count', 'Szt.', 'Pcs', '1', undefined, 0)],
  },
  windows: {
    table: 'Openings', baseFilter: "kind = 'window'", groupBy: ['level'], sort: { column: 'opening', dir: 'asc' },
    label: { pl: 'Okna', en: 'Windows' }, title: { pl: 'Zestawienie okien', en: 'Window schedule' },
    columns: [s('opening', 'Okno', 'Window', 'id'), s('label', 'Oznaczenie', 'Mark', 'label'), s('level', 'Kondygnacja', 'Level', 'level'), s('rooms', 'Pomieszczenia', 'Rooms', 'rooms'),
      n('width_mm', 'Szerokość', 'Width', 'width_mm', 'mm', 0, 'none'), n('height_mm', 'Wysokość', 'Height', 'height_mm', 'mm', 0, 'none'), n('sill_mm', 'Parapet', 'Sill', 'sill_mm', 'mm', 0, 'none'),
      n('head_mm', 'Nadproże', 'Head', 'head_mm', 'mm', 0, 'none'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('count', 'Szt.', 'Pcs', '1', undefined, 0)],
  },
  // OUT-SCHED-008 (usability round 8b): one row per roof plane – pitch, plan and sloped area, build-up where modelled
  roofs: {
    table: 'RoofPlanes', groupBy: ['roof'], sort: { column: 'plane', dir: 'asc' },
    label: { pl: 'Dachy (połacie)', en: 'Roofs (one row per roof plane)' }, title: { pl: 'Zestawienie dachów', en: 'Roof schedule' },
    columns: [s('plane', 'Połać', 'Roof plane', 'id'), s('roof', 'Dach', 'Roof', 'Roof.id'), s('kind', 'Rodzaj', 'Kind', 'kind'), s('level', 'Kondygnacja', 'Level', 'level'),
      n('pitchDeg', 'Kąt', 'Pitch', 'pitchDeg', '°', 1, 'none'), n('area_m2', 'Rzut', 'Plan area', 'area_m2', 'm²'), n('slopeArea_m2', 'Połać', 'Sloped area', 'slopeArea_m2', 'm²'),
      n('buildup_mm', 'Warstwy', 'Build-up', 'buildup_mm', 'mm', 0, 'none')],
  },
  finishes: {
    table: 'Finishes', source: 'finishes', groupBy: ['room'], sort: { column: 'surface', dir: 'asc' },
    label: { pl: 'Wykończenia (powierzchnie)', en: 'Finishes (surfaces)' }, title: { pl: 'Zestawienie wykończeń', en: 'Finish schedule' },
    columns: [s('surface', 'Powierzchnia', 'Surface', 'surface'), s('room', 'Pomieszczenie', 'Room', 'room'), s('option', 'Opcja', 'Option', 'option'), s('kinds', 'Wykończenie', 'Finish', 'kinds'),
      s('products', 'Produkty', 'Products', 'products'), s('patterns', 'Układ', 'Pattern', 'patterns'), n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'),
      n('pieces', 'Płytki', 'Tiles', 'pieces', 'szt.', 0), n('cutPieces', 'Docinki', 'Cuts', 'cutPieces', 'szt.', 0), n('smallCuts', 'Małe docinki', 'Small cuts', 'smallCuts', 'szt.', 0),
      n('boxes', 'Kartony', 'Boxes', 'boxes', 'szt.', 0), n('wastePct', 'Odpad', 'Waste', 'wastePct', '%', 1, 'none')],
  },
  tiles: {
    table: 'Tiles', source: 'tiles', sort: { column: 'product', dir: 'asc' },
    label: { pl: 'Materiały wykończeniowe (produkty)', en: 'Finish materials (products)' }, title: { pl: 'Zestawienie materiałów wykończeniowych', en: 'Finish materials schedule' },
    columns: [s('product', 'Produkt', 'Product', 'product'), s('nominal', 'Format', 'Size', 'nominal'), s('surfaces', 'Powierzchnie', 'Surfaces', 'surfaces'),
      n('area_m2', 'Powierzchnia', 'Area', 'area_m2', 'm²'), n('pieces', 'Płytki', 'Tiles', 'pieces', 'szt.', 0), n('fullPieces', 'Całe', 'Full', 'fullPieces', 'szt.', 0),
      n('cutPieces', 'Docinki', 'Cuts', 'cutPieces', 'szt.', 0), n('smallCuts', 'Małe docinki', 'Small cuts', 'smallCuts', 'szt.', 0), n('boxes', 'Kartony', 'Boxes', 'boxes', 'szt.', 0),
      n('wastePct', 'Odpad', 'Waste', 'wastePct', '%', 1, 'none'), n('buy_m2', 'Do zakupu', 'To buy', 'buy_m2', 'm²'), s('buy', 'Zakup', 'Purchase', 'buy'), n('price_PLNm2', 'Cena', 'Price', 'price_PLNm2', 'zł/m²', 2, 'none'), n('cost_PLN', 'Koszt', 'Cost', 'cost_PLN', 'zł')],
  },
  shopping: {
    table: 'Shopping', source: 'shopping', groupBy: ['room'], sort: { column: 'item', dir: 'asc' },
    label: { pl: 'Lista zakupów', en: 'Shopping list' }, title: { pl: 'Lista zakupów', en: 'Shopping list' },
    columns: [s('room', 'Pomieszczenie', 'Room', 'room'), s('item', 'Pozycja', 'Item', 'item'), s('product', 'Produkt', 'Product', 'product'), s('supplier', 'Sklep', 'Shop', 'supplier'), s('link', 'Link', 'Link', 'link'),
      n('qty', 'Ilość', 'Quantity', 'qty', undefined, 2, 'none'), s('unit', 'Jedn.', 'Unit', 'unit'), n('price', 'Cena', 'Price', 'price', 'zł', 2, 'none'), n('cost', 'Koszt', 'Cost', 'cost', 'zł')],
  },
};

/** English names of the stored codes a person reads in a schedule (ux-v2: English UI; the data keeps the codes). */
export const KIND_EN: Record<string, string> = {
  gable: 'gable', hip: 'hip', mono: 'mono-pitch', flat: 'flat',
  door: 'door', window: 'window', passage: 'passage', opening: 'opening', 'french-window': 'French window', skylight: 'roof window',
  exterior: 'exterior', interior: 'interior', partition: 'partition', bearing: 'load-bearing', curtain: 'curtain wall',
  wall: 'wall', floor: 'floor', ceiling: 'ceiling', roof: 'roof',
  tiles: 'tiles', boards: 'boards / laminate', paint: 'paint', plaster: 'plaster', panel: 'panels', veneer: 'stone / brick veneer', resin: 'microcement / resin',
  wallpaper: 'wallpaper', slats: 'slats', carpet: 'carpet', none: 'no finish',
};
const DISPLAY_COLS = new Set(['kind', 'kinds', 'level', 'rooms', 'room']);
/** Display names for codes and ids: kinds in English, level ids → level names, room urns/ids → "R07 Bathroom". */
export function displayNames(tables: Record<string, Record<string, unknown>[]>) {
  const levels = new Map<string, string>(), rooms = new Map<string, string>();
  for (const l of tables.Levels ?? []) { const n = typeof l.name === 'string' && l.name ? l.name : undefined; if (n) { if (l.id) levels.set(String(l.id), n); if (l.urn) levels.set(String(l.urn), n); } }
  for (const r of tables.Rooms ?? []) {
    // #856: a drawn room (id R01, number 7) reads "R07 Bathroom", as on the plan and the room sheet; an imported
    // house numbering ("1.08") stays as it is
    const drawn = typeof r.number === 'number' && Number.isInteger(r.number) && /^R\d+$/.test(String(r.id ?? ''));
    const label = drawn ? roomTitle({ id: String(r.id), number: r.number as number, name: typeof r.name === 'string' ? r.name : undefined })
      : [r.number ?? '', r.name ?? ''].map(String).filter(Boolean).join(' ').trim();
    if (!label) continue;
    for (const k of [r.urn, r.id]) if (k) { rooms.set(String(k), label); rooms.set(String(k).split('#').pop()!, label); }
  }
  const kind = (v: string) => v.split(/,\s*/).map(x => KIND_EN[x] ?? x).join(', ');
  const level = (v: string) => levels.get(v) ?? levels.get(v.split('#').pop()!) ?? v;
  const room = (v: string) => v.split(/,\s*/).map(x => rooms.get(x) ?? rooms.get(x.split('#').pop()!) ?? x.split('#').pop()!).join(', ');
  return {
    cell(col: string, v: Cell, _row: Record<string, unknown>, table?: string): Cell {
      if (typeof v !== 'string') return v;
      if (table === 'Rooms' && col === 'room') return v;   // the room's own mark – the next columns hold number and name
      return col === 'kind' || col === 'kinds' ? kind(v) : col === 'level' ? level(v) : room(v);
    },
  };
}

const round = (v: number, d = 4) => { const r = Math.round(v * 10 ** d) / 10 ** d; return Object.is(r, -0) ? 0 : r; };

/** RoomSet → minimal semantic tables (Rooms, Openings, one net wall surface per room) so templates work the same. */
type LevelInfo = { levelName?: string; levelElevation_mm?: number };
/** Storeys of a room set: name and elevation as the floor plan reported them (the id when it did not). */
function levelsOf(rs: RoomSet): Record<string, unknown>[] {
  const m = new Map<string, { id: string; name: string; elevation_mm: number; status: 'derived' }>();
  for (const r of rs.rooms) if (!m.has(r.level)) { const i = r as LevelInfo; m.set(r.level, { id: r.level, name: i.levelName || r.level, elevation_mm: i.levelElevation_mm ?? 0, status: 'derived' }); }
  return [...m.values()].sort((a, b) => a.elevation_mm - b.elevation_mm);
}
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
  return { Rooms, Openings: [...openings.values()], Surfaces, Levels: levelsOf(rs) };
}

/** Floor finish per room (architect finding m5): the finish layout's floor surfaces of the room – finish kind and
 *  product names – or "not set" when no finish layout covers the room's floor. */
function floorFinishes(tables: Record<string, Record<string, unknown>[]>, inputs: ResolvedInputs, products: () => ProductIn[]) {
  const fl = inputPayloads<FinishLayoutIn>(inputs, 'finishes')[0];
  const floors = new Set((tables.Surfaces ?? []).filter(x => x.kind === 'floor').map(x => String(x.urn)));
  const byRoom = new Map<string, string[]>();
  if (fl) {
    const opt = fl.options?.find(o => o.active)?.id ?? fl.options?.[0]?.id ?? 'A';
    const ps = products(), name = (id?: string) => (id ? ps.find(p => p.id === id || p.urn === id || p.urn.endsWith(`/${id}`) || p.urn.endsWith(`#${id}`))?.name ?? id : undefined);
    for (const f of fl.finishes.filter(x => (x.option ?? 'A') === opt)) {
      const isFloor = floors.has(f.surface) || [...floors].some(u => u.split('#').pop() === f.surface.split('#').pop()) || /(^|[.#])F\d*$/.test(f.surface);
      if (!isFloor) continue;
      const txt = [...new Set(f.bands.map(b => [KIND_EN[b.kind] ?? b.kind, name(b.product)].filter(Boolean).join(' – ')))].join(', ');
      for (const k of [f.room, f.room.split('#').pop()!]) byRoom.set(k, [...(byRoom.get(k) ?? []), txt]);
    }
  }
  return (urn: string, id: string) => { const v = byRoom.get(urn) ?? byRoom.get(id) ?? byRoom.get(urn.split('#').pop()!); return v?.length ? [...new Set(v)].join('; ') : vt('v.notSet'); };
}

/** Unit of a base column (name suffix, or the virtual table's explicit units). */
export const columnUnit = (tpl: TemplateDef) => (name: string) => unitOfColumn(name, tpl.source && tpl.source !== 'semantic' ? VIRTUAL_UNITS : undefined);

export interface ScheduleResult { table: Table; errors: { column?: string; filter?: boolean; en: string; pl: string; at: number }[] }

const cellText = (v: Cell | undefined) => (v === null || v === undefined ? '' : String(v));
function passes(f: FieldFilter, v: Cell | undefined): boolean {
  if (f.op === 'contains') return cellText(v).toLowerCase().includes(String(f.value).toLowerCase());
  if (typeof f.value === 'number' || (typeof v === 'number' && f.value !== '' && Number.isFinite(Number(f.value)))) {
    const a = typeof v === 'number' ? v : Number(v), b = Number(f.value);
    if (!Number.isFinite(a)) return f.op === '!=';
    return f.op === '=' ? a === b : f.op === '!=' ? a !== b : f.op === '<' ? a < b : f.op === '<=' ? a <= b : f.op === '>' ? a > b : a >= b;
  }
  const a = cellText(v), b = String(f.value);
  const c = a.localeCompare(b, 'pl', { numeric: true, sensitivity: 'base' });
  return f.op === '=' ? c === 0 : f.op === '!=' ? c !== 0 : f.op === '<' ? c < 0 : f.op === '<=' ? c <= 0 : f.op === '>' ? c > 0 : c >= 0;
}

/** Owner component of a row: the component part of a '<ws>/<component>#<id>' URN, else the input's source. */
function sourceOf(urn: string, fallback: string | undefined): { component: string; element: string } | undefined {
  const m = urn.match(/^[^/#]+\/([^/#]+)#/);
  const component = m?.[1] ?? fallback;
  return component ? { component, element: urn } : undefined;
}

/** Tolerant read of a definition: older part versions (when a caller hands unmigrated parts) are migrated here. */
export function normalizeDef(raw: unknown): SchedulePart {
  let v = raw as Record<string, unknown> | undefined;
  if (v && typeof v.sort === 'string') v = migrateSchedulePart[1](v) as Record<string, unknown>;
  if (v && !Array.isArray(v.groupBy)) v = migrateSchedulePart[2](v) as Record<string, unknown>;
  const r = SchedulePart.safeParse(v);
  return r.success ? r.data : { ...emptySchedule(), ...(typeof v?.title === 'string' ? { title: v.title } : {}) };
}

export function schedule(defIn: SchedulePart, inputs: ResolvedInputs, connectors: { port: string; component: string }[] = []): ScheduleResult {
  // usability round 3: every connected floor plan's rooms (a flat plan plus a bathroom drawn on its own) – one table
  const mergedRooms = (ins: typeof inputs): RoomSet | undefined => {
    const all = inputPayloads<RoomSet>(ins, 'rooms');
    if (all.length <= 1) return all[0];
    const seen = new Set<string>(), storey = new Map<string, string>();
    // two plans that share a storey id but are different storeys (older workspaces made every plan "L0") stay apart
    const rooms = all.flatMap((set, k) => (set.rooms ?? []).map(r => {
      const sig = `${(r as LevelInfo).levelName ?? ''}|${(r as LevelInfo).levelElevation_mm ?? ''}`, was = storey.get(r.level);
      if (was === undefined) storey.set(r.level, sig);
      return was === undefined || was === sig ? r : { ...r, level: `${r.level}-${k + 1}` };
    }));
    return { ...all[0], rooms: rooms.filter(r => !seen.has(r.urn) && !!seen.add(r.urn)) };
  };
  const def = normalizeDef(defIn);
  const tpl = TEMPLATE_DEFS[def.template] ?? TEMPLATE_DEFS.rooms;
  const src = tpl.source ?? 'semantic';
  const errors: ScheduleResult['errors'] = [];
  const srcComponent = (port: string) => connectors.find(k => k.port === port)?.component;

  // ---- base rows ----
  let tables: Record<string, Record<string, unknown>[]> = {};
  let fallback: string | undefined;
  const products = () => inputPayloads<{ product?: ProductIn; products?: ProductIn[] }>(inputs, 'products').flatMap(p => productsOf(p as never) as unknown as ProductIn[]);
  if (src === 'semantic' || src === 'joinery') {
    const sm = inputPayloads<SemanticModel>(inputs, 'semantic')[0], rs = mergedRooms(inputs);
    tables = sm?.tables ?? (rs ? tablesFromRoomSet(rs) : {});
    fallback = sm ? srcComponent('semantic') : srcComponent('rooms');
    if (src === 'joinery') tables = { ...tables, Joinery: joineryRows(tables) };
  } else if (src === 'shopping') {
    const sm = inputPayloads<SemanticModel>(inputs, 'semantic')[0], rs = mergedRooms(inputs);
    const located = [
      ...inputPayloads<{ placements?: { urn: string; room: string }[] }>(inputs, 'placements').flatMap(p => p.placements ?? []),
      ...inputPayloads<{ points?: { urn: string; room: string }[] }>(inputs, 'points').flatMap(p => p.points ?? []),
    ];
    // room tables only for the room names (number + name) of the Room column
    const Rooms = sm?.tables ? sm.tables.Rooms ?? [] : rs ? tablesFromRoomSet(rs).Rooms ?? [] : null;
    tables = { ...(Rooms ? { Rooms } : {}), Shopping: shoppingRows(inputPayloads<QuantitiesIn>(inputs, 'quantities'), located, products() as ShopProduct[], connectors.filter(k => k.port === 'quantities').map(k => k.component), (Rooms ?? []).map(r => String(r.urn)),
      new Set(inputPayloads<{ excluded?: string[] }>(inputs, 'budget').flatMap(b => b.excluded ?? []))) };
    fallback = srcComponent('quantities');
  } else {
    const fl = inputPayloads<FinishLayoutIn>(inputs, 'finishes')[0];
    tables = { [tpl.table]: src === 'finishes' ? finishRows(fl, products(), def.option) : tileRows(fl, products(), def.option) };
    fallback = srcComponent('finishes');
  }

  const display = displayNames(tables);
  const floorOf = def.template === 'rooms' ? floorFinishes(tables, inputs, products) : null;
  // ---- columns: template + custom, all computed (hidden ones too, for filters), then ordered/visible ----
  const custom: Col[] = def.columns.map((c: ScheduleColumn) => ({ id: c.id, label: c.label, type: 'number', ...(c.unit ? { unit: c.unit } : {}), digits: c.digits ?? 2, total: c.total ?? 'sum', ...(c.expr ? { expr: c.expr } : {}), ...(c.measure ? { measure: c.measure } : {}), custom: true }));
  const all: Col[] = [...tpl.columns.map(c => ({ ...c })), ...custom.filter(c => !tpl.columns.some(t => t.id === c.id))];
  const ev = rowEvaluator(tables);
  type Compiled = { kind: 'kernel'; k: ReturnType<typeof compileRow> } | { kind: 'virtual'; f: (r: Row) => number | string | null };
  const compiled = new Map<string, Compiled>();
  const measures = new Map(standardMeasures().map(m => [m.id, m]));
  // every key any row has (a first row without a price must not hide the price column), plus the template's own names
  const virtualCols = src === 'semantic' ? [] : [...new Set([...(tables[tpl.table] ?? []).flatMap(r => Object.keys(r)), ...tpl.columns.flatMap(c => (c.expr ? [c.expr] : []))])].filter(k => !k.startsWith('_'));
  for (const c of all) {
    if (c.rule) continue;
    if (c.measure) {
      if (!measures.has(c.measure)) errors.push({ column: c.id, en: `Unknown measure ${c.measure}`, pl: `Nieznana miara ${c.measure}`, at: 0 });
      else if (!tpl.grain) errors.push({ column: c.id, en: `Measures need a room or level schedule`, pl: 'Miary wymagają zestawienia pomieszczeń lub kondygnacji', at: 0 });
      continue;
    }
    try {
      if (src === 'semantic') {
        const k = compileRow(c.expr!, tpl.table);
        if (c.type === 'number' && k.type !== 'number') c.type = 'string';
        compiled.set(c.id, { kind: 'kernel', k });
      } else compiled.set(c.id, { kind: 'virtual', f: compileVirtual(c.expr!, virtualCols.length ? virtualCols : tpl.columns.map(x => x.expr!)) });
      if (c.custom) { const u = checkUnits(c.expr!, columnUnit(tpl), c.unit); if (!u.ok) errors.push({ column: c.id, ...u.error }); }
    } catch (e) { if (e instanceof MeasureError) errors.push({ column: c.id, ...e.error }); else throw e; }
  }
  let filter: ReturnType<typeof compileFilter> | undefined, base: ReturnType<typeof compileFilter> | undefined;
  if (def.filter?.trim()) {
    if (src !== 'semantic') errors.push({ filter: true, en: 'Use the field filters on this schedule', pl: 'W tym zestawieniu użyj filtrów pól', at: 0 });
    else try { filter = compileFilter(def.filter, tpl.table); } catch (e) { if (e instanceof MeasureError) errors.push({ filter: true, ...e.error }); else throw e; }
  }
  if (tpl.baseFilter) base = compileFilter(tpl.baseFilter, tpl.table);
  const baseRows = (Array.isArray(tables[tpl.table]) ? tables[tpl.table] : []).filter(r => (!base || ev.test(base, r)) && (!filter || ev.test(filter, r)));

  // window / floor of each open-plan space, over all its rooms (filters and the row's own cell aside)
  const spacePct = new Map<string, number>();
  if (tpl.table === 'Rooms') {
    const rs = (Array.isArray(tables.Rooms) ? tables.Rooms : []) as Record<string, unknown>[], ops = (Array.isArray(tables.Openings) ? tables.Openings : []) as Record<string, unknown>[];
    for (const key of new Set(rs.map(r => r.space).filter((x): x is string => typeof x === 'string'))) {
      const urns = new Set(rs.filter(r => r.space === key).map(r => String(r.urn)));
      const floor = rs.filter(r => r.space === key).reduce((s, r) => s + (Number(r.area_m2) || 0), 0);
      const win = ops.filter(o => o.kind === 'window' && Array.isArray(o.rooms) && (o.rooms as string[]).some(u => urns.has(u))).reduce((s, o) => s + (Number(o.area_m2) || 0), 0);
      if (floor > 0) spacePct.set(key, (win / floor) * 100);
    }
  }
  const rows = baseRows.map(r => {
    const cells: Record<string, Cell> = {}, rowSt = r.status as ReadingStatus | undefined, st: (ReadingStatus | undefined)[] = [rowSt];
    const cellStatus: Record<string, ReadingStatus> = {};
    for (const c of all) {
      if (c.rule) continue;                    // after the row's other cells (daylight reads windowFloor_pct)
      if (c.measure) {
        const m = measures.get(c.measure);
        if (!m || !tpl.grain) { cells[c.id] = null; continue; }
        const key = String(tpl.grain === 'room' ? r.urn : r.id);
        try { const v = evaluateMeasure(m.expr, tables as unknown as SemanticTables, { by: tpl.grain, key }); cells[c.id] = round(v.value); st.push(v.status); if (v.status && v.status !== rowSt) cellStatus[c.id] = v.status as ReadingStatus; }
        catch { cells[c.id] = null; }
        continue;
      }
      const k = compiled.get(c.id);
      if (!k) { cells[c.id] = null; continue; }
      if (k.kind === 'virtual') { const v = k.f(r as Row); cells[c.id] = typeof v === 'number' ? (Number.isFinite(v) ? round(v) : null) : v; continue; }
      const v = evalRow(ev, k.k, r);
      cells[c.id] = typeof v.value === 'number' ? (Number.isFinite(v.value) ? round(v.value) : null) : Array.isArray(v.value) ? v.value.map(x => String(x).split('#').pop()).join(', ') : v.value;
      if (v.status) { st.push(v.status as ReadingStatus); if (v.status !== rowSt) cellStatus[c.id] = weakest([v.status as ReadingStatus, rowSt]) as ReadingStatus; }
    }
    for (const c of all) {
      if (c.rule === 'daylight') cells[c.id] = tpl.table === 'Rooms' ? daylightCell(r, cells.windowFloor_pct, spacePct) : null;
      else if (c.rule === 'roomCode') cells[c.id] = roomCode({ id: String(r.id ?? ''), number: typeof r.number === 'number' ? r.number : undefined }) ?? null;
      else if (c.rule === 'roomClass') cells[c.id] = tpl.table === 'Rooms' ? AREA_CLASS_NAME[areaClass(r.name)] : null;
      else if (c.rule === 'usable') cells[c.id] = tpl.table === 'Rooms' ? round(usableArea(r)) : tpl.table === 'Levels' ? round(levelUsableArea(tables.Rooms, r.id)) : null;
      else if (c.rule === 'floorFinish') cells[c.id] = floorOf ? floorOf(String(r.urn ?? ''), String(r.id ?? '')) : null;
    }
    if (def.template === 'surfaces' && typeof cells.surface === 'string') cells.surface = cells.surface.split('#').pop()!;
    if (def.template === 'layers' && typeof cells.layer === 'string') cells.layer = cells.layer.split('#').pop()!;
    const raw: Record<string, Cell> = {};
    for (const c of all) if (!c.custom && DISPLAY_COLS.has(c.id) && cells[c.id] !== null && cells[c.id] !== undefined) { raw[c.id] = cells[c.id]; cells[c.id] = display.cell(c.id, cells[c.id], r, tpl.table); }
    const id = String(r.urn ?? r.id);
    return { id, cells, raw, sortNumber: typeof r.number === 'number' ? r.number : undefined, status: weakest(st), source: (r._source as ReturnType<typeof sourceOf>) ?? sourceOf(id, fallback), cellStatus };
  }).filter(r => def.filters.every(f => passes(f, r.cells[f.column]) || (f.column in r.raw && passes(f, r.raw[f.column]))));

  // ---- sort (groups first) ----
  // usability round 5: rooms group by storey first (the default); with a single storey that level is dropped
  const oneStorey = new Set(rows.map(r => r.raw.level ?? r.cells.level)).size <= 1;
  const groupBy = def.groupBy.filter(g => all.some(c => c.id === g) && !(g === 'level' && oneStorey && def.template === 'rooms'));
  const sortCol = def.sort?.column ?? 'number', dir = def.sort?.dir === 'desc' ? -1 : 1;
  const keyOf = (x: (typeof rows)[number]): Cell | undefined => (sortCol === 'number' ? x.sortNumber : x.cells[sortCol]);
  const cmp = (p: Cell | undefined, q: Cell | undefined) => (typeof p === 'number' && typeof q === 'number' ? p - q : String(p ?? '').localeCompare(String(q ?? ''), 'pl', { numeric: true }));
  rows.sort((a, b) => {
    for (const g of groupBy) { const c = g === 'level' ? cmp(a.raw.level ?? a.cells[g], b.raw.level ?? b.cells[g]) : cmp(a.cells[g], b.cells[g]); if (c) return c; }   // storeys bottom-up (L0, L1 …), not by name
    return cmp(keyOf(a), keyOf(b)) * dir || (a.sortNumber ?? 0) - (b.sortNumber ?? 0) || a.id.localeCompare(b.id);
  });

  // ---- visible columns in field-list order ----
  const visible = all.filter(c => !def.hidden.includes(c.id));
  const rank = (id: string) => { const i = def.order.indexOf(id); return i < 0 ? def.order.length + all.findIndex(c => c.id === id) : i; };
  visible.sort((a, b) => rank(a.id) - rank(b.id));
  const totalOf = (rs: typeof rows) => {
    const t: Record<string, Cell> = {};
    for (const c of visible) t[c.id] = c.type === 'number' && c.total !== 'none' ? round(rs.reduce((a, r) => a + (typeof r.cells[c.id] === 'number' ? (r.cells[c.id] as number) : 0), 0)) : '';
    return t;
  };
  const totals: Record<string, Cell> = def.totals !== false ? totalOf(rows) : {};
  const groups: NonNullable<Table['groups']> = [];
  const groupKey = (r: (typeof rows)[number], depth: number) => groupBy.slice(0, depth + 1).map(g => cellText(r.cells[g]) || '–').join(' ▸ ');
  for (let d = 0; d < groupBy.length; d++) {
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) { const k = groupKey(r, d); (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(r); }
    for (const [key, rs] of byKey) groups.push({ key, label: key.split(' ▸ ').pop()!, depth: d, rows: rs.map(r => r.id), totals: totalOf(rs) });
  }
  groups.sort((a, b) => rows.findIndex(r => r.id === a.rows[0]) - rows.findIndex(r => r.id === b.rows[0]) || a.depth - b.depth);
  const status = weakest(rows.map(r => r.status));
  const visIds = new Set(visible.map(c => c.id));
  return {
    table: {
      title: def.title, columns: visible.map(c => ({ id: c.id, label: c.label, type: c.type, ...(c.unit ? { unit: c.unit } : {}), ...(c.digits !== undefined ? { digits: c.digits } : {}) })),
      rows: rows.map(r => {
        const cs = Object.fromEntries(Object.entries(r.cellStatus).filter(([k]) => visIds.has(k)));
        return { id: r.id, cells: Object.fromEntries(visible.map(c => [c.id, r.cells[c.id] ?? null])), ...(r.status ? { status: r.status } : {}),
          ...(groupBy.length ? { group: groupKey(r, groupBy.length - 1) } : {}), ...(r.source ? { source: r.source } : {}), ...(Object.keys(cs).length ? { cellStatus: cs } : {}) };
      }),
      totals, ...(def.totalsTop && def.totals !== false ? { totalsAt: 'top' as const } : {}), ...(groups.length ? { groups } : {}), ...(status ? { status } : {}),
    },
    errors,
  };
}

/** Source component per input port (from the component's connectors). */
export const connectorSources = (connectors: { target: { port: string }; source: { component: ComponentId | string } }[] = []) =>
  connectors.map(k => ({ port: k.target.port, component: String(k.source.component).split('/').pop()! }));

export const table = (def: SchedulePart, inputs: ResolvedInputs, connectors: { port: string; component: string }[] = []): Table => schedule(def, inputs, connectors).table;

export const outputs: Record<string, OutputDef> = {
  table: { dependsOn: { parts: [SCHEDULE], inputs: ['semantic', 'rooms', 'finishes', 'products', 'quantities', 'placements', 'points', 'budget'] }, compute: (_ctx, parts, inputs) => table(readPart<SchedulePart>(parts, SCHEDULE), inputs) },
  // rows whose URN names no component (virtual finish/tile rows) get their 'Edit at source' target in the editor (connectors)
};

/** What feeds each template's rows (for the "no rows" remark). */
const SOURCE_TEXT: Record<NonNullable<TemplateDef['source']>, string> = {
  semantic: 'the building model or the floor plans', joinery: 'the building model or the floor plans',
  finishes: 'a Finishes item', tiles: 'a Finishes item', shopping: 'furniture, lighting or finishes items',
};
export const checks: CheckDef[] = [{
  // OUT-SCHED-011 (usability round 3): a schedule wired to the wrong sources gave 0 rows and still read "Up to date"
  id: 'schedule.noRows',
  run: (ctx, parts, outs) => {
    const t = outs?.table as Table | undefined;
    if (!t || t.rows.length) return [];
    const def = normalizeDef(readPart<SchedulePart>(parts, SCHEDULE));
    const en = def.filter.trim() || def.filters.length ? 'This schedule has no rows: its filters leave none.\nChange the filters in Properties › More settings.'
      : `This schedule has no rows: its sources give nothing.\nConnect ${SOURCE_TEXT[(TEMPLATE_DEFS[def.template] ?? TEMPLATE_DEFS.rooms).source ?? 'semantic']} in Dependencies.`;
    return [{ id: `${ctx.componentId}:noRows`, severity: 'warning', component: ctx.componentId, message: en.split('\n')[0], text: { en } }];
  },
}, {
  id: 'schedule.expressions',
  run: (ctx, parts) => schedule(readPart<SchedulePart>(parts, SCHEDULE), {}).errors.map((e, i): Problem => ({
    id: `${ctx.componentId}:expr:${e.column ?? 'filter'}:${i}`, severity: 'error', component: ctx.componentId,
    message: `${e.filter ? 'Filtr' : `Kolumna ${e.column}`}: ${e.pl} (znak ${e.at + 1})`,
    text: { en: `${e.filter ? 'Row filter' : `Column ${e.column}`}: ${e.en} (character ${e.at + 1})\nFix the expression in Properties › More settings.`, pl: `${e.filter ? 'Filtr' : `Kolumna ${e.column}`}: ${e.pl} (znak ${e.at + 1})` },
  })),
}];

// toXlsx lives in xlsx.ts, toCsv in csv.ts and availableFields in fields.ts: only the editor uses them, and a
// re-export here would pull them into boot.
