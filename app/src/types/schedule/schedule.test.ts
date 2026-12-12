import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import type { SemanticTables } from '../../kernel/api';
import { evaluateMeasure, standardMeasures } from '../../kernel/measure';
import { applyCommand, computeOutput, loadParts, type Json } from '../../sdk';
import schedule from './index';
import { schedule as run, daylightCell, displayNames } from './compute';
import { toCsv } from './csv';
import { emptySchedule, type Table } from './model';
import semantic from './fixture-semantic.json';
import { crc32, toXlsx } from './xlsx';
import { TableV1_2 } from '../../contracts';
import { checkUnits, unitOfColumn } from './units';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';

const cases = async () => (await schedule.fixtures!()).cases;

/** Read a STORED zip back (local headers) – enough to prove the archive is well-formed. */
function unzip(b: Uint8Array): Record<string, string> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Record<string, string> = {}, dec = new TextDecoder();
  let p = 0;
  while (dv.getUint32(p, true) === 0x04034b50) {
    const size = dv.getUint32(p + 18, true), crc = dv.getUint32(p + 14, true), nl = dv.getUint16(p + 26, true), xl = dv.getUint16(p + 28, true);
    const name = dec.decode(b.subarray(p + 30, p + 30 + nl)), data = b.subarray(p + 30 + nl + xl, p + 30 + nl + xl + size);
    expect(crc32(data), name).toBe(crc);
    out[name] = dec.decode(data); p += 30 + nl + xl + size;
  }
  expect(dv.getUint32(b.length - 22, true)).toBe(0x06054b50);
  expect(dv.getUint16(b.length - 22 + 10, true)).toBe(Object.keys(out).length);
  return out;
}

describe('schedule (E26-F01-S01..S02)', () => {
  it('semantic model and room set give the same areas; sorting by area', async () => {
    const cs = await cases();
    const a = computeOutput(schedule, cs[0].component, 'table', cs[0].inputs) as Table;
    const b = computeOutput(schedule, cs[1].component, 'table', cs[1].inputs) as Table;
    expect(a.rows.map(r => r.cells.area_m2)).toEqual(b.rows.map(r => r.cells.area_m2));
    expect(a.rows.map(r => r.cells.netWall_m2)).toEqual(b.rows.map(r => r.cells.netWall_m2));
    expect(a.rows.map(r => r.id)).toEqual(b.rows.map(r => r.id));
    expect(Object.keys(a.totals).every(k => a.columns.some(c => c.id === k))).toBe(true);
    expect(a.totals.area_m2).toBeCloseTo(27.303 + 21.603, 3);
    const byArea = computeOutput(schedule, { ...cs[0].component, parts: applyCommand(schedule, cs[0].component, 'schedule.setSort', { sort: 'area' }) }, 'table', cs[0].inputs) as Table;
    expect(byArea.rows.map(r => r.cells.room)).toEqual(['R01', 'R02']);
  });
  it('values match the semantic model measures (room grain)', () => {
    const t = run(emptySchedule(), { semantic: [{ connectorId: 'x', payload: semantic }] }).table;
    const T = semantic.tables as unknown as SemanticTables, m = (id: string) => standardMeasures().find(x => x.id === id)!.expr;
    for (const r of t.rows) {
      const f = { by: 'room' as const, key: r.id };
      expect(r.cells.netWall_m2).toBeCloseTo(evaluateMeasure(m('room.netWallArea'), T, f).value, 4);
      expect(r.cells.skirting_m).toBeCloseTo(evaluateMeasure(m('room.skirting'), T, f).value, 4);
      expect(r.cells.windowFloor_pct).toBeCloseTo(evaluateMeasure(m('room.windowToFloor'), T, f).value, 4);
      // usable area (PN-ISO 9836) = the headroom-rule measure for main and auxiliary rooms, 0 for service / circulation
      expect(r.cells.usable_m2).toBeCloseTo(String(r.cells.class).startsWith('Usable') ? evaluateMeasure(m('room.areaAttic'), T, f).value : 0, 4);
    }
    expect(t.totals.area_m2).toBeCloseTo(evaluateMeasure(m('room.area'), T).value, 4);
  });
  it('templates, filter and calculated columns (expression or standard measure); rows carry status', async () => {
    const c = (await cases())[3];
    const t = computeOutput(schedule, c.component, 'table', c.inputs) as Table;
    expect(t.rows.every(r => r.cells.kind === 'window')).toBe(true);   // stored 'window', shown in English (ux-v2)
    expect(t.rows.map(r => r.cells.glass_m2)).toEqual(t.rows.map(r => Math.round((r.cells.area_m2 as number) * 0.8 * 1e4) / 1e4));
    expect(t.rows.every(r => r.status)).toBe(true);
    const withMeasure = applyCommand(schedule, (await cases())[0].component, 'schedule.addColumn', { id: 'attic', label: { pl: 'A', en: 'A' }, measure: 'room.areaAttic', total: 'sum' });
    const t2 = computeOutput(schedule, { ...(await cases())[0].component, parts: withMeasure }, 'table', (await cases())[0].inputs) as Table;
    expect(t2.rows.map(r => r.cells.attic)).toEqual(t2.rows.map(r => (String(r.cells.class).startsWith('Usable') ? r.cells.usable_m2 : r.cells.attic)));
    for (const tpl of ['rooms', 'openings', 'walls', 'surfaces', 'layers', 'levels']) {
      const p = applyCommand(schedule, (await cases())[0].component, 'schedule.setTemplate', { template: tpl });
      const out = computeOutput(schedule, { ...(await cases())[0].component, parts: p }, 'table', (await cases())[0].inputs);
      expect(contracts.get('Table')!.schema.safeParse(out).success, tpl).toBe(true);
    }
  });
  it('invalid expressions are refused by the command with a positioned Polish message', async () => {
    const c = (await cases())[0].component;
    expect(() => applyCommand(schedule, c, 'schedule.addColumn', { id: 'x', label: { pl: 'x', en: 'x' }, expr: 'sum(Surfaces.netAre_m2)' })).toThrow(/Tabela Surfaces nie ma kolumny ani relacji „netAre_m2” – czy chodziło o „netArea_m2”\? \(znak 14\)/);
    expect(() => applyCommand(schedule, c, 'schedule.setFilter', { filter: "area_m2 > 'x'" })).toThrow(/Nie można porównać/);
  });
  it('v1 definition migrates on load', async () => {
    const r = loadParts(schedule, (await cases()).find(c => c.name.startsWith('schedule.yaml v1'))!.component);
    expect(r.errors).toEqual([]);
    expect(r.parts['schedule.yaml']).toMatchObject({ template: 'rooms', sort: { column: 'area_m2', dir: 'desc' }, title: 'Stare zestawienie', hidden: ['level'], groupBy: [], filters: [], order: [] });
  });
  it('exports CSV for Polish spreadsheets', async () => {
    const c = (await cases())[0];
    const csv = toCsv(computeOutput(schedule, c.component, 'table', c.inputs) as Table, 'pl').split('\n');
    expect(csv[0]).toBe('Pomieszczenie;Nazwa;Rodzaj powierzchni (PN-ISO 9836);Posadzka;Pole [m²];Obwód [m];Wysokość [mm];Ściany netto [m²];Otwory;Listwy [m];Okna / podłoga [%];Oświetlenie dzienne 1:8;Pow. użytkowa (PN-ISO 9836) [m²];Kubatura [m³]');
    expect(csv[1]).toBe('R01;Pokój dzienny;Usable – main;not set;27,30;20,98;2600;49,22;2;20,08;12,7;✓;27,30;70,99');
    // WT 2026 §53 ust. 2: 12,7 % ≥ 1:8 (12,5 %) → ✓ (the synthetic demo is sized to pass; nightly treats a fail as a finding)
    const t = computeOutput(schedule, c.component, 'table', c.inputs) as Table;
    expect(t.rows.map(r => r.cells.daylight)).toContain('✓');
    expect(daylightCell({ name: 'Hol' }, 3)).toBe('–');
    expect(daylightCell({ name: 'Kuchnia' }, 3)).toBe('–');                 // only habitable rooms are flagged
    expect(daylightCell({ name: 'Sypialnia' }, 12.5)).toBe('✓');
    expect(daylightCell({ name: 'Sypialnia' }, 12.4)).toBe('✗');
    expect(daylightCell({ name: 'Sypialnia' }, null)).toBe('✗');
    // an open-plan space (kitchen split off by a separator) is judged as a whole: 13,3 % alone, 10 % with the kitchen
    expect(daylightCell({ name: 'Pokój dzienny', space: 'L0:R1+R2' }, 13.3, new Map([['L0:R1+R2', 10]]))).toBe('✗');
    expect(daylightCell({ name: 'Pokój dzienny' }, 13.3, new Map([['L0:R1+R2', 10]]))).toBe('✓');
    expect(toCsv({ title: 't', columns: [{ id: 'a', label: { pl: 'A', en: 'A' }, type: 'string' }], rows: [{ id: '1', cells: { a: 'x;"y"\nz' } }], totals: {} })).toBe('A\n"x;""y""\nz"');
  });
  it('exports a well-formed XLSX (stored zip, CRCs, sheet with header, numbers and totals)', async () => {
    const c = (await cases())[0];
    const t = computeOutput(schedule, c.component, 'table', c.inputs) as Table;
    const files = unzip(toXlsx(t, 'pl'));
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    const ws = files['xl/worksheets/sheet1.xml'];
    expect(ws).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Pomieszczenie</t></is></c>');
    expect(ws).toContain('<c r="E2" s="4"><v>27.303</v></c>');
    expect(ws).toContain('<t xml:space="preserve">Razem</t>');
    expect(files['xl/workbook.xml']).toContain('name="Room schedule"');
    expect(toXlsx(t, 'pl')).toEqual(toXlsx(t, 'pl'));                          // deterministic
  });
});

describe('schedule – field list, groups, units, consumed cells, templates (E26-F01-S03..S06)', () => {
  const sem = async () => (await cases())[0];
  const with_ = (c: Awaited<ReturnType<typeof sem>>, ...cmds: [string, unknown][]) => {
    let comp = c.component;
    for (const [t, p] of cmds) comp = { ...comp, parts: applyCommand(schedule, comp, t, p as never) };
    return computeOutput(schedule, comp, 'table', c.inputs) as Table;
  };
  it('groups by Level ▸ Room with totals per group; config stored in the definition', async () => {
    const c = await sem();
    const t = with_(c, ['schedule.setGroupBy', { columns: ['level', 'room'] }]);
    expect(TableV1_2.schema.safeParse(t).success).toBe(true);
    const lv = t.groups!.filter(g => g.depth === 0);
    expect(lv.length).toBeGreaterThan(0);
    for (const g of lv) expect(g.totals.area_m2).toBeCloseTo(t.rows.filter(r => g.rows.includes(r.id)).reduce((s, r) => s + (r.cells.area_m2 as number), 0), 4);
    expect(t.groups!.filter(g => g.depth === 1).every(g => g.key.includes(' ▸ '))).toBe(true);
    expect(t.rows.every(r => r.group)).toBe(true);
    const def = applyCommand(schedule, c.component, 'schedule.setGroupBy', { columns: ['level', 'room'] })['schedule.yaml'] as { groupBy: string[] };
    expect(def.groupBy).toEqual(['level', 'room']);
    expect(() => applyCommand(schedule, c.component, 'schedule.setGroupBy', { columns: ['nope'] })).toThrow(/Brak kolumny/);
  });
  it('field filters and column order', async () => {
    const c = await sem();
    const all = with_(c);
    const t = with_(c, ['schedule.setFieldFilters', { filters: [{ column: 'area_m2', op: '>', value: 22 }] }], ['schedule.setOrder', { order: ['area_m2', 'room'] }]);
    expect(t.rows.length).toBe(all.rows.filter(r => (r.cells.area_m2 as number) > 22).length);
    expect(t.columns.slice(0, 2).map(x => x.id)).toEqual(['area_m2', 'room']);
    const n = with_(c, ['schedule.setFieldFilters', { filters: [{ column: 'name', op: 'contains', value: 'dzien' }] }]);
    expect(n.rows.map(r => r.cells.room)).toEqual(['R01']);
  });
  it('calculated fields check units: mismatch is an inline (positioned) error; mm ÷ 1000 → m', async () => {
    const c = await sem();
    expect(() => applyCommand(schedule, c.component, 'schedule.addColumn', { id: 'x', label: { pl: 'x', en: 'x' }, expr: 'area_m2 + perimeter_m', unit: 'm²' })).toThrow(/Nie można dodać m do m² \(znak 9\)/);
    expect(() => applyCommand(schedule, c.component, 'schedule.addColumn', { id: 'x', label: { pl: 'x', en: 'x' }, expr: 'perimeter_m - clearHeight_mm', unit: 'm' })).toThrow(/Różne skale: m i mm/);
    expect(() => applyCommand(schedule, c.component, 'schedule.addColumn', { id: 'x', label: { pl: 'x', en: 'x' }, expr: 'perimeter_m * clearHeight_mm / 1000', unit: 'm' })).toThrow(/daje m², a kolumna ma jednostkę m/);
    const t = with_(c, ['schedule.addColumn', { id: 'walls_m2', label: { pl: 'Ściany', en: 'Walls' }, expr: 'perimeter_m * clearHeight_mm / 1000', unit: 'm²', digits: 2, total: 'sum' }]);
    expect(t.rows[0].cells.walls_m2).toBeCloseTo((t.rows[0].cells.perimeter_m as number) * 2.6, 3);
    expect(checkUnits("sum(Surfaces.netArea_m2 where kind = 'wall') * 1.1", n => unitOfColumn(n), 'm²').ok).toBe(true);
    expect(checkUnits('count(Openings) * 2', n => unitOfColumn(n), 'szt.').ok).toBe(true);
  });
  it('calculated fields inherit the weakest status; rows name their source for "Edit at source"', async () => {
    const c = await sem();
    const t = with_(c, ['schedule.addColumn', { id: 'k', label: { pl: 'k', en: 'k' }, expr: "sum(Surfaces.netArea_m2 where kind = 'wall')", unit: 'm²', total: 'sum' }]);
    const weakestOf = (xs: string[]) => ['to_verify', 'assumed', 'project', 'ordered', 'measured', 'derived'].find(s => xs.includes(s));
    for (const r of t.rows) {
      const surf = (semantic.tables.Surfaces as { room: string; kind: string; status: string }[]).filter(s => s.room === r.id && s.kind === 'wall').map(s => s.status);
      const room = (semantic.tables.Rooms as { urn: string; status: string }[]).find(x => x.urn === r.id)!.status;
      expect(r.status).toBe(weakestOf([...surf, room, ...Object.values(r.cellStatus ?? {})]) ?? r.status);
      expect(r.source).toEqual({ component: 'plan-l0', element: r.id });
    }
  });
  it('templates: doors, windows, finishes (FinishLayout) and tiles with prices; XLSX exports them', async () => {
    const cs = await cases(), by = (n: string) => cs.find(c => c.name.startsWith(n))!;
    const doors = computeOutput(schedule, by('doors').component, 'table', by('doors').inputs) as Table;
    expect(doors.rows.length).toBeGreaterThan(0);
    expect(doors.rows.every(r => r.cells.kind === 'door' || r.cells.kind === 'passage')).toBe(true);
    expect(doors.rows.every(r => typeof r.cells.level !== 'string' || !/^L\d+$/.test(r.cells.level))).toBe(true);   // level names, not ids
    expect(doors.groups!.length).toBeGreaterThan(0);
    const tiles = computeOutput(schedule, by('tiles').component, 'table', by('tiles').inputs) as Table;
    expect(tiles.rows.map(r => [r.cells.product, r.cells.area_m2, r.cells.boxes, r.cells.buy_m2, r.cells.cost_PLN])).toEqual([
      ['Płytka demo 120×60', 13, 10, 14.4, 1440], ['tile-120x120', 6, 6, 6.9, null]]);
    expect(tiles.rows[0].status).toBe('assumed');                  // weakest of the surfaces (one assumed)
    expect(tiles.totals.cost_PLN).toBe(1440);
    const fin = computeOutput(schedule, by('finishes').component, 'table', by('finishes').inputs) as Table;
    expect(fin.rows.map(r => r.cells.surface)).toEqual(['R02.F', 'R02.S1', 'R02.S2']);
    expect(fin.groups).toEqual([expect.objectContaining({ key: 'R02', depth: 0, totals: expect.objectContaining({ area_m2: 19 }) })]);
    const b = with_(by('finishes'), ['schedule.setOption', { option: 'B' }]);
    expect(b.rows.map(r => [r.cells.surface, r.cells.kinds])).toEqual([['R02.S1', 'paint']]);
    for (const tpl of ['doors', 'windows', 'finishes', 'tiles']) {
      const p = applyCommand(schedule, by('tiles').component, 'schedule.setTemplate', { template: tpl });
      const out = computeOutput(schedule, { ...by('tiles').component, parts: p }, 'table', { ...by('tiles').inputs, ...cs[0].inputs }) as Table;
      expect(contracts.get('Table')!.schema.safeParse(out).success, tpl).toBe(true);
      expect(unzip(toXlsx(out, 'pl'))['xl/worksheets/sheet1.xml']).toContain('<sheetData>');
    }
    expect(() => applyCommand(schedule, by('tiles').component, 'schedule.setFilter', { filter: "kind = 'x'" })).toThrow(/filtrów pól/);
    const calc = with_(by('tiles'), ['schedule.addColumn', { id: 'waste_m2', label: { pl: 'Zapas', en: 'Extra' }, expr: 'buy_m2 - area_m2', unit: 'm²', digits: 2, total: 'sum' }]);
    expect(calc.rows[0].cells.waste_m2).toBeCloseTo(1.4, 6);
    expect(() => applyCommand(schedule, by('tiles').component, 'schedule.addColumn', { id: 'x', label: { pl: 'x', en: 'x' }, expr: 'cost_PLN + area_m2' })).toThrow(/Nie można dodać/);
  });
  it('passes the conformance kit and the shared 300-step fuzz', async () => {
    const r = await runConformance(schedule);
    expect(r.ok, formatReport(r)).toBe(true);
    for (const fx of [(await cases())[0], (await cases()).find(c => c.name.startsWith('tiles'))!]) {
      const f = runFuzz(schedule, { fixture: { component: fx.component, inputs: fx.inputs }, steps: 300, seed: 21 });
      expect(f.ok, formatFuzzReport(f)).toBe(true);
    }
  }, 60_000);
});

describe('schedule – 300-step command fuzz', () => {
  it('random commands + undo/redo keep every invariant', async () => {
    const { fuzzCommands, pick } = await import('./fuzz');
    const c = (await cases())[0];
    const exprs = ['area_m2 * 2', "sum(Surfaces.netArea_m2 where kind = 'wall')", 'count(Openings)', 'bad(', "kind = 'x'", 'width_mm / 1000'];
    const generate = (type: string, _p: unknown, r: () => number): Json[] => {
      switch (type) {
        case 'schedule.addColumn': return [{ id: pick(r, ['c1', 'c2', 'room']), label: { pl: 'K', en: 'C' }, expr: pick(r, exprs), digits: Math.floor(r() * 5), total: pick(r, ['sum', 'none']) }];
        case 'schedule.setFilter': return [{ filter: pick(r, ['', 'area_m2 > 20', "kind = 'window'", 'level = 1', "name = 'Sypialnia' or number = 1"]) }];
        case 'schedule.sortBy': return [{ column: pick(r, ['area_m2', 'name', 'nope', 'number', 'width_mm']), dir: pick(r, ['asc', 'desc']) }];
        case 'schedule.removeColumn': return [{ id: pick(r, ['c1', 'c2']) }];
        case 'schedule.showColumn': return [{ id: pick(r, ['area_m2', 'name', 'kind']), visible: r() < 0.5 }];
        default: return [];
      }
    };
    const rep = fuzzCommands(schedule, c.component, c.inputs, { steps: 300, seed: 5, generate });
    expect(rep.failures).toEqual([]);
    expect(rep.applied).toBeGreaterThan(100);
  }, 60_000);
});

describe('finish materials schedule – every finish kind', () => {
  it('paint, wallpaper and boards get purchase units and costs from the product specs', async () => {
    const { tileRows } = await import('./virtual');
    const sq: [number, number][] = [[0, 0], [1, 0], [1, 1]];
    const fl = { options: [{ id: 'A', name: 'A', active: true }], finishes: [
      { surface: 'w/p#R1.S1', room: 'w/p#R1', option: 'A', outline: sq, bands: [{ kind: 'paint', product: 'farba', from_mm: 0, to_mm: 2600 }], quantities: [{ product: 'farba', area_m2: 40, pieces: 0, fullPieces: 0, cutPieces: 0, smallCuts: 0, wastePct: 0 }], status: 'measured' as const },
      { surface: 'w/p#R1.S2', room: 'w/p#R1', option: 'A', outline: sq, bands: [{ kind: 'panel', product: 'tapeta', from_mm: 0, to_mm: 2600 }], quantities: [{ product: 'tapeta', area_m2: 10.4, pieces: 0, fullPieces: 0, cutPieces: 0, smallCuts: 0, wastePct: 0 }], status: 'measured' as const },
      { surface: 'w/p#R1.F', room: 'w/p#R1', option: 'A', outline: sq, bands: [{ kind: 'boards', product: 'deska', from_mm: 0, to_mm: 0 }], quantities: [{ product: 'deska', area_m2: 20, pieces: 0, fullPieces: 0, cutPieces: 0, smallCuts: 0, wastePct: 8 }], status: 'measured' as const },
    ] };
    const products = [
      { urn: 'w/lib#farba', id: 'farba', name: 'Farba', paint: { system: 'NCS' as const, code: 'S 0502-Y', coverage_m2_per_l: 12, coats: 2, cans_l: [10, 5, 1] }, prices: [{ amount: 30, unit: 'l' as const, date: '2026-01-01' }] },
      { urn: 'w/lib#tapeta', id: 'tapeta', name: 'Tapeta', wallpaper: { roll_width_mm: 530, roll_length_m: 10.05, repeat_mm: 640, match: 'offset' as const }, prices: [{ amount: 200, unit: 'pcs' as const, date: '2026-01-01' }] },
      { urn: 'w/lib#deska', id: 'deska', name: 'Deska', board: { length_mm: 2200, width_mm: 190, layouts: ['straight' as const] }, pack: { pcs: 6, m2: 2.508 }, prices: [{ amount: 600, unit: 'pack' as const, date: '2026-01-01' }] },
    ];
    const rows = tileRows(fl, products);
    expect(rows.map(r => [r.product, r.buy, r.cost_PLN])).toEqual([['Farba', '5 l + 1 l + 1 l', 210], ['Tapeta', '3 rol.', 600], ['Deska', '9 opak. (22.57 m²)', 5400]]);
  });
});

describe('schedule display names (English UI, no raw codes or ids)', () => {
  it('kinds in English, level ids → level names, room urns → number and name', () => {
    const d = displayNames({ Levels: [{ id: 'L0', name: 'Parter' }], Rooms: [{ urn: 'ws/plan#R08', id: 'R08', number: '1.08', name: 'Łazienka' }] });
    expect(d.cell('kind', 'door', {})).toBe('door');
    expect(d.cell('kind', 'window', {})).toBe('window');
    expect(d.cell('kinds', 'tiles, paint', {})).toBe('tiles, paint');
    expect(d.cell('level', 'L0', {})).toBe('Parter');
    expect(d.cell('rooms', 'R08', {})).toBe('1.08 Łazienka');
    expect(d.cell('level', 'L9', {})).toBe('L9');
  });
});

describe('open-plan spaces (rebuild bug 6 follow-up)', () => {
  it('openSpaceKeys groups rooms sharing 300 mm of outline or more', async () => {
    const { openSpaceKeys } = await import('../../kernel/rules');
    const sq = (x0: number, x1: number): [number, number][] => [[x0, 0], [x1, 0], [x1, 4000], [x0, 4000]];
    const k = openSpaceKeys([{ id: 'R2', polygon: sq(0, 3000) }, { id: 'R1', polygon: sq(3000, 9000) }, { id: 'R3', polygon: [[20000, 0], [22000, 0], [22000, 2000], [20000, 2000]] }]);
    expect(k.get('R1')).toBe('R1+R2');
    expect(k.get('R2')).toBe('R1+R2');
    expect(k.has('R3')).toBe(false);
  });
});

describe('rooms from several floor plans (usability round 3)', () => {
  it('lists the rooms of every connected plan in one table, total included', async () => {
    const rooms = (await import('./fixture-rooms.json')).default as { rooms: { urn: string }[] };
    const other = { ...rooms, rooms: rooms.rooms.map(r => ({ ...r, urn: r.urn.replace(/^[^#]*/, 'demo/bath-walls') })) };
    const one = run(emptySchedule(), { rooms: [{ connectorId: 'a', payload: rooms }] }).table;
    const two = run(emptySchedule(), { rooms: [{ connectorId: 'a', payload: rooms }, { connectorId: 'b', payload: other }] }).table;
    expect(two.rows.length).toBe(one.rows.length * 2);
  });
  it('keeps two storeys apart by name, also when both plans call their storey L0 (older workspaces)', async () => {
    const rooms = (await import('./fixture-rooms.json')).default as { rooms: { urn: string; level: string }[] };
    const tag = (set: typeof rooms, name: string, elev: number, prefix: string) => ({ ...set, rooms: set.rooms.map(r => ({ ...r, urn: r.urn.replace(/^[^#]*/, prefix), levelName: name, levelElevation_mm: elev })) });
    const def = { ...emptySchedule(), groupBy: ['level'] };
    const t = run(def as never, { rooms: [{ connectorId: 'a', payload: tag(rooms, 'Ground floor', 0, 'demo/g') }, { connectorId: 'b', payload: tag(rooms, 'First floor', 3000, 'demo/f') }] }).table;
    expect([...new Set(t.rows.map(r => (r as { group?: string }).group))].sort()).toEqual(['First floor', 'Ground floor']);
    const d = run(emptySchedule(), { rooms: [{ connectorId: 'a', payload: tag(rooms, 'Ground floor', 0, 'demo/g') }, { connectorId: 'b', payload: tag(rooms, 'First floor', 3000, 'demo/f') }] }).table;
    expect(String((d.rows[0] as { group?: string }).group)).toMatch(/Ground floor|First floor/);   // the default table groups by storey too
  });
});

describe('Shopping list uses a producer unit price when no product price is known (usability round 4)', () => {
  it('prices and costs the line', async () => {
    const { shoppingRows } = await import('./shopping');
    const rows = shoppingRows([{ lines: [{ id: 'kit.base-600', item: 'Base unit 600', unit: 'pcs', qty: 3, scope: [], status: 'project', derivation: '3 pcs', unitPrice: { amount: 900, currency: 'PLN' } }] } as never], [], []);
    expect(rows[0]).toMatchObject({ price: 900, cost: 2700 });
  });
});

