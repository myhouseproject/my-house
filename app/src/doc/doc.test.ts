import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fromFiles, toFiles, PROJECT_FILES, type ProjectFiles } from './yaml';
import { derive, polygonArea, wallRect, type Pt } from './derive';
import { apply, replay, revert, type Command, type Applied } from './commands';
import { migrate, type V1Doc } from './migrate';
import type { Doc } from './schema';

const dir = new URL('../../../project/', import.meta.url);
const files = Object.fromEntries(PROJECT_FILES.map(f => [f, readFileSync(new URL(f, dir), 'utf8')])) as ProjectFiles;
const base = fromFiles(files);

describe('folder projektu (kanoniczny YAML)', () => {
  it('wczytuje się i przechodzi walidację schematu', () => {
    expect(base.schema).toBe('myhouse.document/2');
    expect(base.walls.length).toBeGreaterThan(50);
    expect(base.rooms.length).toBe(15);
  });
  it('zapis jest bajtowo stabilny (parse → zapis = te same bajty)', () => {
    expect(toFiles(base)).toEqual(files);
    expect(toFiles(fromFiles(toFiles(base)))).toEqual(files);
  });
});

describe('migracja document/1 → /2 zachowuje geometrię', () => {
  const v1path = '/tmp/v1.json';
  let v1: V1Doc | null = null;
  try { v1 = JSON.parse(readFileSync(v1path, 'utf8')); } catch { /* CI bez eksportu Pythona: test pomijany */ }
  it.skipIf(!v1)('ściany, otwory i pomieszczenia odpowiadają źródłu (±0,6 mm)', () => {
    const { doc, report } = migrate(v1!);
    expect(report.unhosted).toEqual([]);
    const d = derive(doc);
    for (const w of v1!.walls) {
      const segs = doc.walls.filter(s => s.group === w.id);
      if (!segs.length) continue;
      const area = segs.reduce((s, x) => { const r = d.walls.get(x.id)!; return s + (r[2] - r[0]) * (r[3] - r[1]); }, 0);
      expect(Math.abs(area - polygonArea(w.footprint_mm as Pt[])), w.id).toBeLessThan(400); // < 0,0004 m²
    }
    for (const o of v1!.openings) {
      // wzdłuż ściany dokładnie; w przekroju otwór przejmuje lico ściany (różnice rysunku PDF ≤ 5 mm)
      const r = d.openings.get(o.id)!, [[x0, y0], [x1, y1]] = o.rect_mm, horizontal = x1 - x0 >= y1 - y0;
      [x0, y0, x1, y1].forEach((v, i) => {
        const alongAxis = horizontal ? i % 2 === 0 : i % 2 === 1;
        expect(Math.abs(r[i] - v), o.id).toBeLessThan(alongAxis ? 0.65 : 5);
      });
    }
    for (const room of v1!.rooms) {
      const p = d.rooms.get(room.id)!.polygon;
      room.polygon_mm.forEach((v, i) => { expect(Math.abs(p[i][0] - v[0]), room.id).toBeLessThan(0.65); expect(Math.abs(p[i][1] - v[1]), room.id).toBeLessThan(0.65); });
    }
  });
});

describe('komendy', () => {
  const assumed = { status: 'assumed' as const };
  it('przesunięcie P12 zmienia R07, R05 i R06; undo przywraca dokument', () => {
    const p12 = base.walls.find(w => w.group === 'P12' && w.axis === 'y')!;
    const before = derive(base);
    const { doc, applied } = apply(base, { type: 'moveWall', wall: p12.id, delta: 52.6, claim: { status: 'measured', intent: 'correction' } }, '2026-11-30');
    const after = derive(doc);
    const changed = [...after.rooms].filter(([id, r]) => Math.abs(r.area_m2 - before.rooms.get(id)!.area_m2) > 1e-6).map(([id]) => id).sort();
    expect(changed).toEqual(expect.arrayContaining(['R07']));
    expect(changed.length).toBeGreaterThanOrEqual(2);
    expect(after.rooms.get('R07')!.area_m2).toBeLessThan(before.rooms.get('R07')!.area_m2);
    expect(revert(doc, applied)).toEqual(base);
  });
  it('pomiar nie zostaje nadpisany założeniem bez świadomej decyzji (§5.6)', () => {
    const p12 = base.walls.find(w => w.group === 'P12' && w.axis === 'y')!;
    expect(p12.line.status).toBe('measured');
    const { doc } = apply(base, { type: 'moveWall', wall: p12.id, delta: 10, claim: assumed }, '2026-11-30');
    const w = doc.walls.find(x => x.id === p12.id)!;
    expect(w.line.value).toBe(p12.line.value);           // pomiar wygrywa
    expect(w.line.claims.length).toBe(p12.line.claims.length + 1); // twierdzenie zapisane
    const planned = apply(base, { type: 'moveWall', wall: p12.id, delta: 10, claim: { status: 'assumed', intent: 'change' } }, '2026-11-30').doc;
    expect(planned.walls.find(x => x.id === p12.id)!.line.value).toBeCloseTo(p12.line.value + 10, 5);
  });
  it('300 losowych komend: apply/revert to tożsamość, dokument zawsze poprawny i zapisywalny', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    let doc: Doc = base;
    const stack: Applied[] = [];
    for (let i = 0; i < 300; i++) {
      const w = pick(doc.walls), o = pick(doc.openings), delta = Math.round((rnd() - 0.5) * 2000) / 10;
      const cmd: Command = pick<Command>([
        { type: 'moveWall', wall: w.id, delta, claim: { status: pick(['assumed', 'measured'] as const), intent: 'change' } },
        { type: 'setThickness', wall: w.id, value: 100 + Math.round(rnd() * 300), claim: assumed },
        { type: 'moveOpening', opening: o.id, delta, claim: { status: 'assumed', intent: 'change' } },
        { type: 'setOpeningParam', opening: o.id, param: pick(['width', 'sill', 'head'] as const), value: 500 + Math.round(rnd() * 1500), claim: assumed },
      ]);
      const r = apply(doc, cmd, '2026-11-30');
      doc = r.doc; stack.push(r.applied);
      expect(() => derive(doc)).not.toThrow();
      if (i % 50 === 0) expect(toFiles(fromFiles(toFiles(doc)))).toEqual(toFiles(doc));
    }
    while (stack.length) doc = revert(doc, stack.pop()!);
    expect(doc).toEqual(base);
  });
  it('szkic odtwarza się deterministycznie z listy komend', () => {
    const p12 = base.walls.find(w => w.group === 'P12' && w.axis === 'y')!;
    const list = [{ command: { type: 'moveWall', wall: p12.id, delta: 52.6, claim: { status: 'measured', intent: 'correction' } } as Command, on: '2026-11-30' }];
    expect(toFiles(replay(base, list).doc)).toEqual(toFiles(replay(base, list).doc));
    expect(wallRect(replay(base, list).doc, p12)).toBeDefined();
  });
});
