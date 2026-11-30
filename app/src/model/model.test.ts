import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HouseDocument, elementById, polygonArea } from './schema';
import type { Command } from './store';
import { Store } from './store';
import { buildWallSolids, hostWalls } from '../geometry/walls';

const raw = JSON.parse(readFileSync(new URL('../../public/data/house.document.json', import.meta.url), 'utf8'));

describe('dokument z importera', () => {
  const doc = HouseDocument.parse(raw);
  it('ma ściany, otwory i pomieszczenia z pochodzeniem', () => {
    expect(doc.walls.length).toBeGreaterThan(20);
    expect(doc.openings.length).toBeGreaterThan(20);
    expect(doc.rooms.length).toBe(15);
    expect(doc.rooms.find(r => r.id === 'R07')?.provenance.status).toBe('measured');
  });
  it('pole obrysu pomieszczeń zgadza się z polem z projektu (±3%)', () => {
    for (const r of doc.rooms) if (r.reported_area_m2) {
      if (r.provenance.status === 'measured') continue; // obrys po pomiarze może różnić się od projektu
      expect(Math.abs(polygonArea(r.polygon_mm) / 1e6 - r.reported_area_m2) / r.reported_area_m2).toBeLessThan(0.03);
    }
  });
  it('każdy otwór ma ścianę nośną', () => {
    const host = hostWalls(doc);
    for (const o of doc.openings) expect(host.get(o.id), o.id).toBeTruthy();
  });
  it('odrzuca dokument z powtórzonym id', () => {
    const bad = structuredClone(raw); bad.rooms[1].id = bad.rooms[0].id;
    expect(HouseDocument.safeParse(bad).success).toBe(false);
  });
});

describe('komendy', () => {
  it('undo/redo przywraca dokument', () => {
    const doc = HouseDocument.parse(raw), store = new Store();
    store.load(doc);
    const rename: Command = {
      label: 'Zmień nazwę',
      apply: d => ({ ...d, rooms: d.rooms.map(r => r.id === 'R07' ? { ...r, name: 'Łazienka główna' } : r) }),
      revert: d => ({ ...d, rooms: d.rooms.map(r => r.id === 'R07' ? { ...r, name: doc.rooms.find(x => x.id === 'R07')!.name } : r) }),
    };
    store.execute(rename);
    expect((elementById(store.get().doc!, 'R07') as any).name).toBe('Łazienka główna');
    store.undoLast();
    expect(store.get().doc).toEqual(doc);
    store.redoLast();
    expect((elementById(store.get().doc!, 'R07') as any).name).toBe('Łazienka główna');
  });
});

describe('geometria ścian (manifold)', () => {
  it('buduje zamknięte bryły z wypełnieniami nad otworami', async () => {
    const doc = HouseDocument.parse(raw);
    const solids = await buildWallSolids(doc);
    expect(solids.length).toBe(doc.walls.length);
    for (const s of solids) {
      expect(s.mesh.indices.length % 3).toBe(0);
      expect(s.volume_m3).toBeGreaterThan(0);
    }
    // ściana z drzwiami ma większą objętość niż sam przekrój (wypełnienie nad nadprożem)
    const host = hostWalls(doc), wallId = host.get('DR12')!;
    const wall = doc.walls.find(w => w.id === wallId)!, solid = solids.find(s => s.wallId === wallId)!;
    const bare = polygonArea(wall.footprint_mm) * (wall.z_top_mm - wall.z_bottom_mm) / 1e9;
    expect(solid.volume_m3).toBeGreaterThan(bare);
  }, 30000);
});
