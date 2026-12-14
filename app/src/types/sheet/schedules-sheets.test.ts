// Backlog items OUT-SHEET-013 (a schedule lands on the sheet on screen), OUT-SHEET-008 (PDF named after the
// workspace) and OUT-SCHED-010 on paper (totals above the rows).
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import { DrawingBuilder } from '../../sdk/drawing';
import sheet from './index';
import { placeOn, placeTable } from './arrange';
import { fileName } from './editor/export';
import { SHEETS, SheetSetSchema, type SheetSetPart, type TableIn } from './model';
import { tableFromContract } from './pages';

const comp = (part: SheetSetPart) => ({ component: { id: 'sheets', workspace: 'demo', connectors: [] } as never, parts: { [SHEETS]: part as never } });
const ctx = { at: '2026-12-01T10:00:00Z', author: 'owner' };
const run = (part: SheetSetPart, type: string, payload: unknown): SheetSetPart => SheetSetSchema.parse(applyCommand(sheet, comp(part), type, payload as never, ctx)[SHEETS]);
const plan = (w: number, h: number) => { const b = new DrawingBuilder('fp'); b.rect('walls', 0, 0, w, h, { pen: 'cut' }); return b.drawing({ title: 'Plan', status: 'project' }); };

describe('a schedule added to a sheet lands on that sheet (OUT-SHEET-013)', () => {
  it('goes next to the plan on the sheet on screen, even when it is long (the rest continues on extra pages)', () => {
    let part = run(SheetSetSchema.parse({ title: 'Sheets' }), 'sheet.addSheet', {});
    const p = placeOn(part, part.sheets[0], plan(18000, 18000), 100);   // a 1:100 plan of 18 × 18 m on A3
    part = run(part, 'sheet.placeView', { ...p, connector: 'c-plan' });
    // 15 rooms: 14 + 15 × 5 = 89 mm tall, 170 mm wide
    const t = placeTable(part, part.sheets[0], 170, 89);
    expect(t.sheet).toBe('A01'); expect(t.newSheet).toBeUndefined();
    // 60 rows (314 mm): taller than the sheet, still on the sheet on screen – its first rows here, the rest continue
    const long = placeTable(part, part.sheets[0], 170, 14 + 60 * 5);
    expect(long.sheet).toBe('A01');
  });
  it('a full sheet on screen grows before the schedule gets a sheet of its own; a sheet not on screen never grows', () => {
    let part = run(SheetSetSchema.parse({ title: 'Sheets' }), 'sheet.addSheet', {});
    // a 1:50 plan filling the A3 sheet on screen (usable area about 382 × 231 mm)
    part = run(part, 'sheet.placeView', { sheet: 'A01', connector: 'c-plan', x: 215, y: 125, w: 370, h: 215, scale: 50 });
    const grown = placeTable(part, part.sheets[0], 170, 89, { canGrow: true });
    expect(grown.sheet).toBe('A01'); expect(grown.resize).toBe('A2');
    const elsewhere = placeTable(part, part.sheets[0], 170, 89);
    expect(elsewhere.newSheet).toBe('A02');
    expect(placeTable(part, undefined, 170, 89).newSheet).toBe('A02');
  });
});

describe('PDF file name (OUT-SHEET-008)', () => {
  it('contains the workspace name and the revision, not "Sheets-rev-draft.pdf"', () => {
    expect(fileName('Dom – Gruszowa', 'Sheets', 'draft')).toBe('Dom-Gruszowa-rev-draft.pdf');
    expect(fileName('Łazienka R07', 'Arkusze', 'A')).toBe('Lazienka-R07-rev-A.pdf');
    expect(fileName('My house', 'Permit set', 'B+')).toBe('My-house-Permit-set-rev-B+.pdf');
    expect(fileName('', 'Sheets', 'draft')).toBe('sheets-rev-draft.pdf');
  });
});

describe('totals above the rows on paper (OUT-SCHED-010)', () => {
  const t: TableIn & { groups: { key: string; label: string; depth: number; rows: string[]; totals: Record<string, number> }[] } = {
    title: 'Room schedule', columns: [{ id: 'room', label: 'Room', type: 'string' }, { id: 'area', label: 'Area', type: 'number', unit: 'm²', digits: 2 }],
    rows: [{ id: 'a', cells: { room: 'R01', area: 10 } }, { id: 'b', cells: { room: 'R02', area: 5 } }],
    groups: [{ key: 'L0', label: 'Ground floor', depth: 0, rows: ['a', 'b'], totals: { area: 15 } }], totals: { area: 15 },
  };
  it("totalsAt 'top': the total under the headings, the subtotal under its group heading", () => {
    const rows = tableFromContract({ ...t, totalsAt: 'top' }, 180, 'en').rows;
    expect(rows.map(r => r.tone ?? 'row')).toEqual(['total', 'group', 'total', 'row', 'row']);
  });
  it('absent: totals after the rows, as before', () => {
    expect(tableFromContract(t, 180, 'en').rows.map(r => r.tone ?? 'row')).toEqual(['group', 'row', 'row', 'total', 'total']);
  });
});
