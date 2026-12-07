// Schedule strings – keyed (AGENTS.md rule 6), English source text resolved with sdk msg(). Where the pre-v2 editor had a
// Polish text it is kept as the `pl` overlay. Values written into the Table output (area classes, joinery categories,
// "not set") are resolved in English – the table is data for sheets, exports and other parts.
import { msg, type Locale, type Text } from '../../sdk/i18n';

export const SC = {
  // values in the table
  'v.notSet': { en: 'not set', pl: 'nie podano' },
  'v.door': { en: 'Door', pl: 'Drzwi' }, 'v.entrance': { en: 'Entrance door', pl: 'Drzwi zewnętrzne' }, 'v.interior': { en: 'Interior door', pl: 'Drzwi wewnętrzne' }, 'v.window': { en: 'Window', pl: 'Okno' }, 'v.gate': { en: 'Garage gate', pl: 'Brama garażowa' }, 'v.passage': { en: 'Passage', pl: 'Przejście' },
  'v.main': { en: 'Usable – main', pl: 'Użytkowa – podstawowa' }, 'v.aux': { en: 'Usable – auxiliary', pl: 'Użytkowa – pomocnicza' },
  'v.service': { en: 'Service', pl: 'Usługowa' }, 'v.circulation': { en: 'Circulation', pl: 'Ruchu' },
  // grid
  'g.total': { en: 'Total', pl: 'Razem' }, 'g.totalOf': { en: 'Total {label}', pl: 'Razem {label}' },
  'g.rows1': '{n} row', 'g.rowsN': '{n} rows', 'g.label': '{template} · {rows} · read-only, computed from the sources',
  'g.cellSource': { en: 'Source: {part} → {element}', pl: 'Źródło: {part} → {element}' }, 'g.cellStatus': 'Status: {status}',
  'g.cellOpen': { en: 'Shift Enter or double-click: open at the source', pl: 'Dwuklik: edytuj u źródła' },
  's.measured': { en: 'measured', pl: 'pomiar' }, 's.ordered': { en: 'ordered', pl: 'zamówienie' }, 's.project': { en: 'design', pl: 'projekt' },
  's.assumed': { en: 'assumed', pl: 'założenie' }, 's.to_verify': { en: 'to verify', pl: 'do sprawdzenia' }, 's.derived': { en: 'derived', pl: 'wyliczone' },
  // chrome
  'c.readOnly': 'This is a past version – it cannot be changed.',
  'c.tab': { en: 'Schedule', pl: 'Zestawienie' }, 'c.template': { en: 'Template', pl: 'Szablon' }, 'c.sort': 'Sort', 'c.group': { en: 'Group by', pl: 'Grupuj wg' },
  'c.hide': 'Hide column', 'c.totals': { en: 'Totals', pl: 'Sumy' }, 'c.columns': { en: 'Columns', pl: 'Kolumny' }, 'c.tabCheck': 'Check', 'c.check': 'Check the schedule',
  'c.export': 'Export', 'c.csv': 'CSV (comma separated)', 'c.xlsx': 'Excel (XLSX)',
  'c.noCol': 'Move to a cell of the column first (arrow keys or a click).', 'c.noRows': 'The schedule has no rows yet.',
  'c.hidden': 'Column “{name}” hidden – show it again in Properties › More settings.',
  'c.exportedCsv': 'Exported {rows} as CSV.', 'c.exportedXlsx': 'Exported {rows} as Excel (XLSX).',
  'c.xlsxFailed': 'The Excel export could not be loaded – check the connection and try again, or export CSV.',
  'c.hintEmpty': 'No rows yet – connect the building model in Dependencies, or change the filters.',
  'c.hintCol': 'Column {name}. Enter on a heading sorts; Enter on a row selects it; Shift Enter opens it at the source.',
  'c.hintGrid': 'Arrow keys move between cells. Cells are computed from the sources (read-only).',
  'c.factRo': 'Read-only', 'c.summary': '{title}: {rows}, {cols} columns.', 'c.summaryGrouped': '{title}: {rows}, {cols} columns, grouped by {by}.', 'c.summaryEmpty': '{title}: no rows yet.',
  'c.region': '{title} – data grid',
  'c.emptyVirtual': { en: 'No rows. Connect the tile layout (finishes) and the product catalogue in Dependencies – or change the filters.', pl: 'Brak danych. Podłącz okładziny (układ wykończeń) i bibliotekę produktów – albo zmień filtry.' },
  'c.emptySemantic': { en: 'No rows. Connect the building model in Dependencies – or change the filters in Properties.', pl: 'Brak danych. Podłącz model budynku (model semantyczny) albo zestaw pomieszczeń – albo zmień filtr.' },
  // properties
  'p.template': { en: 'Template', pl: 'Szablon' }, 'p.title': 'Title', 'p.groupBy': { en: 'Group by', pl: 'Grupuj wg' }, 'p.noGroup': { en: 'No grouping', pl: 'bez grupowania' },
  'p.totals': { en: 'Totals', pl: 'Sumy' }, 'p.option': { en: 'Layout variant (empty = the active one)', pl: 'Opcja układu' },
  'p.more': 'Columns and filters', 'p.columns': { en: 'Columns', pl: 'Kolumny' }, 'p.calculated': '{name} (calculated)',
  'p.up': { en: 'Move up: {name}', pl: 'Przesuń w górę: {name}' }, 'p.down': { en: 'Move down: {name}', pl: 'Przesuń w dół: {name}' },
  'p.removeCol': { en: 'Remove column {name}', pl: 'Usuń kolumnę {name}' }, 'p.remove': 'Remove',
  'p.addField': { en: 'Add a field', pl: 'Dodaj pole tabeli' }, 'p.chooseField': 'Choose a field…', 'p.thenGroup': 'Then group by (level {n})',
  'p.filters': { en: 'Field filters', pl: 'Filtry pól' }, 'p.removeFilter': { en: 'Remove filter', pl: 'Usuń filtr' },
  'p.fColumn': { en: 'Column', pl: 'Kolumna' }, 'p.fCond': { en: 'Condition', pl: 'Warunek' }, 'p.fValue': { en: 'Value', pl: 'Wartość' }, 'p.contains': { en: 'contains', pl: 'zawiera' },
  'p.addFilter': 'Add filter', 'p.rowFilter': 'Row filter (expression)', 'p.applyFilter': 'Apply the row filter',
  'p.calcName': 'Calculated field: name', 'p.expr': 'Expression', 'p.unit': { en: 'Unit', pl: 'Jednostka' }, 'p.resultIn': { en: 'Result in {unit}', pl: 'Wynik w {unit}' },
  'p.addCalc': 'Add the calculated field', 'p.eg': 'e.g. {ex}', 'p.char': { en: 'character {n}', pl: 'znak {n}' },
  'p.baseTable': 'Base table', 'p.rule': 'rule: {rule}',
} satisfies Record<string, Text>;

export type ScKey = keyof typeof SC;
export const tr = (locale: Locale, key: ScKey, vars?: Record<string, string | number>) => msg(locale, SC[key], vars);
/** Table values (English data). */
export const vt = (key: ScKey) => msg('en', SC[key]);
