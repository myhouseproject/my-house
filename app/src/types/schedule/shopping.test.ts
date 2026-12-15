// Interior 4: shopping list – quantities of the interior parts split by room, with shop, link, price and cost.
import { describe, expect, it } from 'vitest';
import { outputs, schedule } from './compute';
import scheduleType from './index';
import { emptySchedule } from './model';
import { HOUSE, SEVERAL, shoppingRows } from './shopping';

const one = (id: string, payload: unknown) => [{ connectorId: id, payload }];
const q = { lines: [
  { id: 'furn.chair', item: 'Krzesło', product: 'lib#chair', unit: 'pcs', qty: 6, scope: ['d/f#C1', 'd/f#C2', 'd/f#C3', 'd/f#C4', 'd/f#C5', 'd/f#C6'], status: 'project', derivation: '6 szt.' },
  { id: 'el.track', item: 'Szynoprzewód', unit: 'm', qty: 19, scope: ['d/l#L1', 'd/l#L2'], status: 'project', derivation: '9 + 10 m' },
  { id: 'furn.fronts.black', item: 'Built-in fronts – black', unit: 'm2', qty: 6.2, scope: ['d/f#W1'], status: 'project', derivation: '' },
  { id: 'paint', item: 'Farba', unit: 'l', qty: 10, scope: ['d/c#S1'], status: 'project', derivation: '' },
] };
const located = [
  ...['C1', 'C2', 'C3', 'C4'].map(c => ({ urn: `d/f#${c}`, room: 'd/p#R01' })), ...['C5', 'C6'].map(c => ({ urn: `d/f#${c}`, room: 'd/p#R02' })),
  { urn: 'd/l#L1', room: 'd/p#R01' }, { urn: 'd/l#L2', room: 'd/p#R02' }, { urn: 'd/f#W1', room: 'd/p#R02' },
];
const products = [{ urn: 'lib#chair', name: 'Krzesło Alaska', supplier: 'Sklep A', source: { url: 'https://example.com/chair' }, prices: [{ amount: 400, unit: 'pcs' as const, date: '2025-01-01' }, { amount: 450, unit: 'pcs' as const, date: '2026-05-01' }] }];

describe('shopping rows', () => {
  const rows = shoppingRows([q as never], located, products);
  it('pieces are split by the room of each item; the newest price in the line unit gives the cost', () => {
    const chairs = rows.filter(r => String(r.urn).startsWith('q0:furn.chair'));
    expect(chairs.map(r => [r.room, r.qty, r.cost])).toEqual([['d/p#R01', 4, 1800], ['d/p#R02', 2, 900]]);
    expect(chairs[0]).toMatchObject({ item: 'Krzesło', product: 'Krzesło Alaska', supplier: 'Sklep A', link: 'https://example.com/chair', price: 450 });
  });
  it('metres over several rooms stay one row; one known room keeps it; unknown means the whole house', () => {
    expect(rows.find(r => String(r.urn).startsWith('q0:el.track'))).toMatchObject({ room: SEVERAL, qty: 19, unit: 'm' });
    expect(rows.find(r => String(r.urn).startsWith('q0:furn.fronts'))).toMatchObject({ room: 'd/p#R02', unit: 'm²' });
    expect(rows.find(r => String(r.urn).startsWith('q0:paint'))).toMatchObject({ room: HOUSE });
  });
});

describe('shopping rows – review fixes', () => {
  const tile = { urn: 'lib#tile', name: 'Tile', prices: [{ amount: 100, unit: 'm2' as const, date: '2026-01-01' }, { amount: 120, unit: 'pack' as const, date: '2025-01-01' }] };
  const tq = { lines: [
    { id: 'A:tile:m2', item: 'Tile – area', product: 'lib#tile', unit: 'm2', qty: 11, waste: 0.1, scope: ['d/c#S1'], status: 'project', derivation: '' },
    { id: 'A:tile:pack', item: 'Tile – packs', product: 'lib#tile', unit: 'pack', qty: 8, waste: 0.1, scope: ['d/c#S1'], status: 'project', derivation: '' },
    { id: 'A:tile:adhesive', item: 'Tile adhesive (Tile)', product: 'lib#tile', unit: 'kg', qty: 25, scope: ['d/c#S1'], status: 'project', derivation: '' },
  ] };
  it('waste is not applied again; one product is costed once, in the unit of its newest price; line labels stay', () => {
    const rows = shoppingRows([tq as never], [], [tile]);
    expect(rows.map(r => [r.item, r.qty, r.cost])).toEqual([['Tile – area', 11, 1100], ['Tile – packs', 8, null], ['Tile adhesive (Tile)', 25, null]]);
  });
  it('rows always carry price and cost, so an unpriced first row does not hide the columns', () => {
    const t = schedule({ ...emptySchedule(), template: 'shopping', hidden: [], groupBy: [] }, { quantities: [{ connectorId: 'a', payload: { lines: [{ id: 'x', item: 'Chair', unit: 'pcs', qty: 1, scope: [], status: 'project', derivation: '' }] } }, { connectorId: 'b', payload: tq }], products: one('pr', { products: [tile] }) } as never);
    expect(t.errors).toEqual([]);
    expect(t.table.totals?.cost).toBe(1100);
  });
  it('two parts with the same line id give distinct rows; no short-id room guessing; source is the owning part', () => {
    const line = (c: string) => ({ lines: [{ id: 'furn.chair', item: 'Chair', unit: 'pcs', qty: 1, scope: [`ws/${c}#C9`], status: 'project', derivation: '' }] });
    const rows = shoppingRows([line('furn-a') as never, line('furn-b') as never], [{ urn: 'ws/furn-a#C9', room: 'ws/plan#R05' }], []);
    expect(new Set(rows.map(r => r.urn)).size).toBe(2);
    expect(rows.map(r => r.room)).toEqual(['ws/plan#R05', HOUSE]);
    expect(rows[1]._source).toEqual({ component: 'furn-b', element: 'ws/furn-b#C9' });
  });
  it('a line on a room surface belongs to that room; in a one-room workspace every line does (round 8)', () => {
    const tiles = { lines: [{ id: 't', item: 'Tile', unit: 'm2', qty: 5, scope: ['ws/plan#R02.S1', 'ws/plan#R02.F'], status: 'project', derivation: '' }, { id: 'b', item: 'Bath', unit: 'pcs', qty: 1, scope: ['ws/bath#F1'], status: 'project', derivation: '' }] };
    expect(shoppingRows([tiles as never], [], [], [], ['ws/plan#R01', 'ws/plan#R02']).map(r => r.room)).toEqual(['ws/plan#R02', HOUSE]);
    expect(shoppingRows([tiles as never], [], [], [], ['ws/plan#R02']).map(r => r.room)).toEqual(['ws/plan#R02', 'ws/plan#R02']);
    // the same room number on another floor plan is another room
    expect(shoppingRows([tiles as never], [], [], [], ['ws/plan-l1#R02', 'ws/plan#R02'])[0].room).toBe('ws/plan#R02');
  });
  it('a short room id from a point joins the full room URN', () => {
    const l = { lines: [{ id: 'el.s', item: 'Socket', unit: 'pcs', qty: 2, scope: ['ws/l#P1', 'ws/f#C1'], status: 'project', derivation: '' }] };
    expect(shoppingRows([l as never], [{ urn: 'ws/l#P1', room: 'R01' }, { urn: 'ws/f#C1', room: 'ws/plan#R01' }], []).map(r => [r.room, r.qty])).toEqual([['ws/plan#R01', 2]]);
  });
});

describe('Shopping list schedule', () => {
  it('groups by room with names from the room set, and sums the cost', () => {
    const rooms = { rooms: [{ urn: 'd/p#R01', id: 'R01', number: 1, name: 'Salon', polygon: [[0, 0], [1, 0], [1, 1]], area_m2: 1, openings: [], status: 'project' }, { urn: 'd/p#R02', id: 'R02', number: 2, name: 'Kuchnia', polygon: [[0, 0], [1, 0], [1, 1]], area_m2: 1, openings: [], status: 'project' }] };
    const t = schedule({ ...emptySchedule(), template: 'shopping', hidden: [], groupBy: ['room'] }, {
      quantities: one('q', q), placements: one('p', { placements: located.filter(l => l.urn.includes('/f#')) }), points: one('s', { points: located.filter(l => l.urn.includes('/l#')) }),
      products: one('pr', { products }), rooms: one('r', rooms),
    } as never).table;
    expect(t.columns.map(c => c.id)).toEqual(['room', 'item', 'product', 'supplier', 'link', 'qty', 'unit', 'price', 'cost']);
    expect(t.rows.some(r => r.cells.room === 'R01 Salon')).toBe(true);   // #856: the room as the plan names it
    expect(t.totals?.cost).toBe(2700);
  });
});

describe('shopping rows – kitchen order list (round 10, INT-KITCH-009)', () => {
  it('units and the run-wide worktop line name the kitchen room through its placements, not the whole house', () => {
    const kq = { lines: [
      { id: 'kit.sink-800', item: 'Sink unit 800', unit: 'pcs', qty: 1, scope: ['d/k#D5'], status: 'project', derivation: '' },
      { id: 'kit.worktop', item: 'Worktop 38 mm', unit: 'm', qty: 3, scope: ['d/k#C1'], status: 'project', derivation: '' },
    ] };
    const placed = [{ urn: 'd/k#D5', room: 'd/p#R02' }, { urn: 'd/k#C1.worktop1', room: 'd/p#R02' }];
    const r = shoppingRows([kq as never], placed, []);
    expect(r.map(x => x.room)).toEqual(['d/p#R02', 'd/p#R02']);
  });
});

describe('LIB-CAT-010: order list names own products', () => {
  it('a product missing from the products input shows a readable name, not its address', () => {
    const own = { lines: [{ id: 't', item: 'Floor tile – area', product: 'renovation/catalog#new-product', unit: 'm2', qty: 3, scope: ['d/c#S1'], status: 'project', derivation: '' }] };
    expect(shoppingRows([own as never], [], products)[0]).toMatchObject({ product: 'New product' });
  });
});

describe('#873: a line left out of the estimate is left out of the shopping list', () => {
  it('the estimate (Budget@1.2 excluded) drops the line; without it the list is unchanged', () => {
    const def = { ...emptySchedule(), template: 'shopping' as const, hidden: [], groupBy: [] };
    const base = { quantities: one('q', q), placements: one('p', { placements: located.filter(l => l.urn.includes('/f#')) }), products: one('pr', { products }) };
    const all = schedule(def, base as never).table;
    expect(all.rows.some(r => r.cells.item === 'Krzesło')).toBe(true);
    expect(all.totals?.cost).toBe(2700);
    const left = schedule(def, { ...base, budget: one('b', { lines: [], totals: { net: 0, currency: 'PLN' }, excluded: ['f#furn.chair'] }) } as never).table;
    expect(left.rows.some(r => r.cells.item === 'Krzesło')).toBe(false);
    expect(left.rows.some(r => r.cells.item === 'Szynoprzewód')).toBe(true);
    expect(left.totals?.cost ?? 0).toBe(0);
  });
});

describe('#858: worktop and plinth lines take the room of their run', () => {
  it('a whole-run line over a placed run and a run with nothing placed is in the placed run\'s room', () => {
    const k = { lines: [{ id: 'kit.worktop', item: 'Worktop 38 mm', unit: 'm', qty: 1.4, scope: ['d/k#C1', 'd/k#C2'], status: 'project', derivation: '', unitPrice: { amount: 600, currency: 'PLN' } }] };
    const placed = [{ urn: 'd/k#C1.worktop1', room: 'd/plan#R01' }, { urn: 'd/k#U1', room: 'd/plan#R01' }];
    const rows = shoppingRows([k as never], placed, [], [], ['d/plan#R01', 'd/plan#R02']);
    expect(rows[0].room).toBe('d/plan#R01');
  });
});
describe('#873/#953: a left-out Finishes line (free surface, no owner in its scope) is left out too', () => {
  it('matches the estimate key by line id when the scope names no component', () => {
    const def = { ...emptySchedule(), template: 'shopping' as const, hidden: [], groupBy: [] };
    const fin = { lines: [
      { id: 'A:tile-600x600:pcs', item: 'Tile – pieces', product: 'tile-600x600', unit: 'pcs', qty: 14, scope: ['free:s1'], status: 'project', derivation: '' },
      { id: 'A:tile-600x600:grout', item: 'Grout (Tile)', product: 'tile-600x600', unit: 'kg', qty: 0.4, scope: ['free:s1'], status: 'project', derivation: '', unitPrice: { amount: 15, currency: 'PLN' } },
    ] };
    const base = { quantities: one('k-schedule', fin) };
    expect(schedule(def, base as never).table.rows.some(r => String(r.cells.item).startsWith('Grout'))).toBe(true);
    // the estimate keys a line with no owner in its scope by ITS connector id, which the shopping list never sees
    const left = schedule(def, { ...base, budget: one('b', { lines: [], totals: { net: 0, currency: 'PLN' }, excluded: ['k-costs#A:tile-600x600:grout'] }) } as never).table;
    expect(left.rows.some(r => String(r.cells.item).startsWith('Grout'))).toBe(false);
    expect(left.rows.some(r => String(r.cells.item).startsWith('Tile'))).toBe(true);
  });
});

describe('#953: the engine hands every input port to the table output', () => {
  it('dependsOn lists each declared input (else the engine never passes it, e.g. the estimate\'s budget)', () => {
    const declared = scheduleType.manifest.ports.inputs.map(i => i.name);
    expect([...(outputs.table.dependsOn.inputs ?? [])].sort()).toEqual([...declared].sort());
  });
});
