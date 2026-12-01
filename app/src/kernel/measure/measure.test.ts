import { describe, expect, it } from 'vitest';
import type { SemanticTables } from '../api';
import { assembleBuilding } from '../building/assemble';
import { AUTHORED, twoStoreys } from '../building/fixtures';
import { semanticEx } from '../semantic/semantic';
import type { SemanticTablesEx } from '../semantic/schema';
import { checkMeasure, evaluateMeasure, standardMeasures } from './index';
import { lex, parseCond, parseExpr } from './lang';

const tables: SemanticTablesEx = semanticEx(assembleBuilding(twoStoreys(), AUTHORED), l => `demo/plan-${l.toLowerCase()}`);
const T = tables as unknown as SemanticTables;
const ev = (e: string, f?: { by?: 'level' | 'room'; key?: string }) => evaluateMeasure(e, T, f);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

describe('parser and type checker (E11-F05-S02)', () => {
  it('accepts the documented forms', () => {
    for (const e of [
      "sum(Surfaces.netArea_m2 where kind = 'wall')",
      "sum(Surfaces.netArea_m2 where kind = 'wall' and Room.id = 'R01' and height_mm > 1200)",
      "sum(Rooms.Openings.area_m2 where kind = 'window') / sum(Rooms.area_m2) * 100",
      "count(Rooms where count(Openings where kind = 'window') = 0)",
      "sum(Walls.netArea_m2 by level)", 'round(avg(Rooms.clearHeight_mm), 0)', "count(Openings where kind not in ('door') and not (sill_mm < 100 or sill_mm > 2000))",
      "sum(Surfaces.netArea_m2 where Room.Level.name = 'Parter')", "count(Openings where rooms contains 'R01')", '-sum(Rooms.area_m2) + 1e3',
    ]) expect(checkMeasure(e), e).toMatchObject({ ok: true });
    expect(checkMeasure('sum(Walls.netArea_m2 by level)')).toEqual({ ok: true, resultType: 'table' });
  });
  it('points at the offending token with a readable pl/en message', () => {
    const cases: [string, number, RegExp, RegExp][] = [
      ['sum(Rooms.aera_m2)', 10, /no column or relationship "aera_m2".*did you mean "area_m2"/, /nie ma kolumny ani relacji/],
      ['sum(Romos.area_m2)', 4, /Unknown table "Romos".*"Rooms"/, /Nieznana tabela/],
      ["sum(Rooms.name)", 10, /needs a number column/, /kolumny liczbowej/],
      ["sum(Surfaces.netArea_m2 where kind = 3)", 35, /Cannot compare string with number/, /Nie można porównać/],
      ['sum(Rooms.area_m2', 17, /Expected "\)" before the end/, /Oczekiwano/],
      ['Rooms.area_m2', 0, /aggregate it/, /agregatu/],
      ['median(Rooms.area_m2)', 0, /Unknown function "median"/, /Nieznana funkcja/],
      ["sum(Rooms.area_m2 where name = 'x)", 31, /Unterminated text/, /Niezamknięty/],
      ['sum(Rooms.area_m2 where Surfaces.netArea_m2 > 1)', 24, /many Surfaces rows/, /wielu wierszy/],
      ['count(Rooms.area_m2)', 6, /counts rows/, /liczy wiersze/],
      ['sum(Rooms.area_m2) #', 19, /Unexpected character/, /Nieoczekiwany znak/],
    ];
    for (const [e, at, en, pl] of cases) {
      const r = checkMeasure(e);
      expect(r.ok, e).toBe(false);
      if (!r.ok) { expect(r.error.en, e).toMatch(en); expect(r.error.pl, e).toMatch(pl); expect(r.error.at, e).toBe(at); }
    }
  });
  it('fuzz: random token soup never throws anything but a positioned error', () => {
    const atoms = ['sum', 'count', 'avg', '(', ')', 'Rooms', 'Surfaces', '.', 'area_m2', 'netArea_m2', 'kind', 'where', 'by', 'and', 'or', 'not', 'in', '=', '<', '>=', "'wall'", '12', '+', '-', '*', '/', ',', 'Openings', 'Room', 'level', '"x"', '#', '1.5e2', 'round', '((', 'contains'];
    const rand = rng(42);
    for (let k = 0; k < 3000; k++) {
      const n = 1 + Math.floor(rand() * 14), src = Array.from({ length: n }, () => atoms[Math.floor(rand() * atoms.length)]).join(rand() < 0.5 ? ' ' : '');
      const r = checkMeasure(src);
      if (!r.ok) { expect(r.error.at).toBeGreaterThanOrEqual(0); expect(r.error.at).toBeLessThanOrEqual(src.length); expect(r.error.pl.length).toBeGreaterThan(3); }
      else expect(Number.isFinite(ev(src).value), src).toBe(true);
    }
  });
  it('rejects pathological input safely', () => {
    expect(checkMeasure('('.repeat(500) + '1' + ')'.repeat(500))).toMatchObject({ ok: false });
    expect(checkMeasure('1+'.repeat(3000) + '1')).toMatchObject({ ok: false });
    expect(checkMeasure('sum(Rooms.constructor)')).toMatchObject({ ok: false });
    expect(checkMeasure('sum(Rooms.__proto__)')).toMatchObject({ ok: false });
  });
  it('round trip: lexing is position-exact', () => {
    const src = "sum(Surfaces.netArea_m2 where kind = 'wall')";
    for (const t of lex(src)) if (t.t === 'id') expect(src.slice(t.at, t.at + t.v.length)).toBe(t.v);
    expect(() => parseExpr('')).toThrow();
    expect(parseCond("room = 'R07' and kind in ('wall', 'floor')").t).toBe('and');
  });
});

describe('evaluation over the semantic tables', () => {
  it('area sums agree between tables and measures (house, per level, per room)', () => {
    expect(ev('sum(Rooms.area_m2)').value).toBeCloseTo(sum(tables.Rooms.map(r => r.area_m2)), 9);
    const byLevel = ev('sum(Rooms.area_m2)', { by: 'level' });
    expect(sum(byLevel.rows!.map(r => r.value))).toBeCloseTo(byLevel.value, 9);
    const byRoom = ev("sum(Surfaces.netArea_m2 where kind = 'wall')", { by: 'room' });
    expect(sum(byRoom.rows!.map(r => r.value))).toBeCloseTo(byRoom.value, 9);
    expect(byRoom.value).toBeCloseTo(sum(tables.Surfaces.filter(s => s.kind === 'wall').map(s => s.netArea_m2)), 9);
    // floor finishes = room areas
    expect(ev("sum(Surfaces.netArea_m2 where kind = 'floor')").value).toBeCloseTo(ev('sum(Rooms.area_m2)').value, 6);
  });
  it('relationship traversal: skirting counts a door once per room it touches', () => {
    const r01 = ev(standardMeasures().find(m => m.id === 'room.skirting')!.expr, { by: 'room', key: 'R01' });
    // R01: 4.6 × 7.6 m, doors D0 (1.0) and D1 (0.9)
    expect(r01.value).toBeCloseTo(2 * (4.6 + 7.6) - 1.0 - 0.9, 6);
    expect(r01.unit).toBe('m');
  });
  it('window-to-floor ratio per room', () => {
    const r = ev(standardMeasures().find(m => m.id === 'room.windowToFloor')!.expr, { by: 'room', key: 'R02' });
    expect(r.value).toBeCloseTo(((1.5 * 1.2 + 1.2 * 1.2) / (4.88 * 7.6)) * 100, 6);
    expect(r.unit).toBe('%');
  });
  it('by gives a table; statuses are the weakest of the contributing rows', () => {
    const r = ev('count(Openings by kind)');
    expect(r.rows).toEqual([{ key: 'door', value: 3, status: 'assumed' }, { key: 'window', value: 4, status: 'project' }]);
    expect(r.status).toBe('assumed');
    expect(ev("sum(Openings.area_m2 where kind = 'window' and level = 'L0')").status).toBe('project');
    expect(ev("count(Openings where id = 'D0')").status).toBe('measured');
  });
  it('correlated aggregates and URN element matching', () => {
    expect(ev("count(Rooms where count(Openings where kind = 'window') = 0)").value).toBe(1);        // R12
    expect(ev("sum(Surfaces.netArea_m2 where room = 'R01' and kind = 'floor')").value).toBeCloseTo(4.6 * 7.6, 6);
    expect(ev("count(Openings where rooms contains 'R01')").value).toBe(3);
  });
  it('attic rule as a separate measure', () => {
    const def = standardMeasures().find(m => m.id === 'room.areaAttic')!;
    const full = ev('sum(Rooms.area_m2)', { by: 'level', key: 'L1' }).value, attic = ev(def.expr, { by: 'level', key: 'L1' }).value;
    expect(attic).toBeLessThan(full);
    expect(ev(def.expr, { by: 'level', key: 'L0' }).value).toBeCloseTo(ev('sum(Rooms.area_m2)', { by: 'level', key: 'L0' }).value, 6);
  });
  it('every standard measure checks, evaluates and has PL/EN labels, unit and grain', () => {
    const ms = standardMeasures();
    expect(new Set(ms.map(m => m.id)).size).toBe(ms.length);
    for (const m of ms) {
      expect(checkMeasure(m.expr), m.id).toMatchObject({ ok: true });
      expect(m.label.pl && m.label.en && m.unit && m.grain.length, m.id).toBeTruthy();
      expect(Number.isFinite(ev(m.expr).value), m.id).toBe(true);
    }
    expect(ev('sum(Slabs.area_m2)').value).toBeGreaterThan(0);
    expect(ev('sum(Roofs.slopeArea_m2)').value).toBeGreaterThan(ev('sum(Roofs.area_m2)').value);
  });
  it('missing tables evaluate to zero (consumers of older payloads)', () => {
    expect(evaluateMeasure('sum(WallLayers.volume_m3)', { Rooms: [] } as unknown as SemanticTables).value).toBe(0);
  });
  it('invalid expressions throw a positioned MeasureError', () => {
    expect(() => ev('sum(')).toThrow(/at 4/);
  });
});
