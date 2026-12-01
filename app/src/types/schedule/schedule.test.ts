import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import type { SemanticTables } from '../../kernel/api';
import { evaluateMeasure, standardMeasures } from '../../kernel/measure';
import { applyCommand, computeOutput, loadParts, type Json } from '../../sdk';
import schedule from './index';
import { schedule as run, toCsv, toXlsx } from './compute';
import { emptySchedule, type Table } from './model';
import semantic from './fixture-semantic.json';
import { crc32 } from './xlsx';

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
      expect(r.cells.usable_m2).toBeCloseTo(evaluateMeasure(m('room.areaAttic'), T, f).value, 4);
    }
    expect(t.totals.area_m2).toBeCloseTo(evaluateMeasure(m('room.area'), T).value, 4);
  });
  it('templates, filter and calculated columns (expression or standard measure); rows carry status', async () => {
    const c = (await cases())[3];
    const t = computeOutput(schedule, c.component, 'table', c.inputs) as Table;
    expect(t.rows.every(r => r.cells.kind === 'window')).toBe(true);
    expect(t.rows.map(r => r.cells.glass_m2)).toEqual(t.rows.map(r => Math.round((r.cells.area_m2 as number) * 0.8 * 1e4) / 1e4));
    expect(t.rows.every(r => r.status)).toBe(true);
    const withMeasure = applyCommand(schedule, (await cases())[0].component, 'schedule.addColumn', { id: 'attic', label: { pl: 'A', en: 'A' }, measure: 'room.areaAttic', total: 'sum' });
    const t2 = computeOutput(schedule, { ...(await cases())[0].component, parts: withMeasure }, 'table', (await cases())[0].inputs) as Table;
    expect(t2.rows.map(r => r.cells.attic)).toEqual(t2.rows.map(r => r.cells.usable_m2));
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
    const r = loadParts(schedule, (await cases())[4].component);
    expect(r.errors).toEqual([]);
    expect(r.parts['schedule.yaml']).toMatchObject({ template: 'rooms', sort: { column: 'area_m2', dir: 'desc' }, title: 'Stare zestawienie' });
  });
  it('exports CSV for Polish spreadsheets', async () => {
    const c = (await cases())[0];
    const csv = toCsv(computeOutput(schedule, c.component, 'table', c.inputs) as Table, 'pl').split('\n');
    expect(csv[0]).toBe('Pomieszczenie;Nazwa;Pole [m²];Obwód [m];Wysokość [mm];Ściany netto [m²];Otwory;Listwy [m];Okna / podłoga [%];Pow. użytkowa (wysokość) [m²];Kubatura [m³]');
    expect(csv[1]).toBe('R01;Pokój dzienny;27,30;20,98;2600;51,26;2;20,08;5,3;27,30;70,99');
    expect(toCsv({ title: 't', columns: [{ id: 'a', label: { pl: 'A', en: 'A' }, type: 'string' }], rows: [{ id: '1', cells: { a: 'x;"y"\nz' } }], totals: {} })).toBe('A\n"x;""y""\nz"');
  });
  it('exports a well-formed XLSX (stored zip, CRCs, sheet with header, numbers and totals)', async () => {
    const c = (await cases())[0];
    const t = computeOutput(schedule, c.component, 'table', c.inputs) as Table;
    const files = unzip(toXlsx(t, 'pl'));
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    const ws = files['xl/worksheets/sheet1.xml'];
    expect(ws).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Pomieszczenie</t></is></c>');
    expect(ws).toContain('<c r="C2" s="4"><v>27.303</v></c>');
    expect(ws).toContain('<t xml:space="preserve">Razem</t>');
    expect(files['xl/workbook.xml']).toContain('name="Zestawienie powierzchni"');
    expect(toXlsx(t, 'pl')).toEqual(toXlsx(t, 'pl'));                          // deterministic
  });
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
