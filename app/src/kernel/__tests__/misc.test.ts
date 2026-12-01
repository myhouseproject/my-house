import { describe, expect, it } from 'vitest';
import { parseBind, resolveBind } from '../bind';
import * as coords from '../coords';
import { twoRoomSolution } from '../fixtures';
import { hitTest } from '../hit';
import { kernel } from '../index';
import { DEFAULT_WALL_TYPES, lookupType } from '../library';

describe('hitTest', () => {
  const s = twoRoomSolution();
  it('openings before walls, walls with the nearer face, surfaces near edges, rooms', () => {
    expect(hitTest(s, [5000, 2900], 0)).toEqual({ kind: 'opening', id: 'D1' });
    expect(hitTest(s, [5030, 1000], 0)).toEqual({ kind: 'wall', id: 'P1', face: { wall: 'P1', side: 1, face: 'finish' } });
    expect(hitTest(s, [4990, 1000], 0)).toMatchObject({ kind: 'wall', id: 'P1', face: { side: -1 } });
    expect(hitTest(s, [4930, 1000], 20)).toMatchObject({ kind: 'surface', id: 'R01.S1' });
    expect(hitTest(s, [-170, 1000], 30)).toMatchObject({ kind: 'wall', id: 'W' });
    expect(hitTest(s, [4900, 1000], 50)).toMatchObject({ kind: 'surface', id: 'R01.S1' });
    expect(hitTest(s, [2000, 2000], 50)).toEqual({ kind: 'room', id: 'R01' });
    expect(hitTest(s, [-5000, -5000], 50)).toBeNull();
    expect(hitTest(s, [NaN, 0], 5)).toBeNull();
  });
});

describe('coordinate systems (E11-F01-S04)', () => {
  const s = twoRoomSolution();
  it('surface frames: "socket 300 mm from N2, 1100 mm high"', () => {
    const hit = coords.fromCorner(s, 'R01', 'N2', 300, 1100)!;
    expect(hit.surface).toBe('R01.S2');
    expect(hit.at).toEqual([4940 - 300, 5850, 1100]);
    const S2 = s.surfaces.find(x => x.urn === 'R01.S2')!;
    expect(coords.levelToSurface(S2.frame, hit.at)).toEqual([300, 1100]);
  });
  it('level ↔ project, scene metres Y-up (right-handed)', () => {
    expect(coords.levelToProject([1, 2, 3], 2800)).toEqual([1, 2, 2803]);
    expect(coords.projectToLevel(coords.levelToProject([1, 2, 3], 2800), 2800)).toEqual([1, 2, 3]);
    expect(coords.toScene([1000, 2000, 3000])).toEqual([1, 3, 2]);
    expect(coords.fromScene(coords.toScene([1234, -50, 7]))).toEqual([1234, -50, 7]);
  });
  it('PL-2000: zones, central meridian, round trip < 1 mm', () => {
    expect(coords.pl2000Zone(19.1)).toBe(6); expect(coords.pl2000Zone(15.6)).toBe(5);
    expect(coords.EPSG[6]).toBe('EPSG:2177');
    const cm = coords.toPl2000(52, 18, 6);
    expect(cm.e).toBeCloseTo(6500000, 6);
    expect(cm.n).toBeGreaterThan(5.75e6); expect(cm.n).toBeLessThan(5.77e6);
    for (const [lat, lon] of [[50.81, 19.12], [54.17, 15.58], [49.3, 22.9], [53.0, 14.2]]) {
      const p = coords.toPl2000(lat, lon);
      const b = coords.fromPl2000(p.e, p.n);
      expect(Math.abs(b.lat - lat) * 111e3).toBeLessThan(0.001);
      expect(Math.abs(b.lon - lon) * 70e3).toBeLessThan(0.001);
    }
  });
  it('project ↔ geo with a rotated PCS', () => {
    const g = { crs: 'EPSG:2177', origin: { e: 6500000, n: 5600000, h: 254 }, rotationDeg: 90 };
    expect(coords.projectToGeo(g, [1000, 2000, 500])).toEqual({ e: 6500001, n: 5599998, h: 254.5 });
    const g2 = { ...g, rotationDeg: 37 };
    const p = coords.geoToProject(g2, coords.projectToGeo(g2, [1234, 5678, 90]));
    p.forEach((v, i) => expect(v).toBeCloseTo([1234, 5678, 90][i], 4));
  });
});

describe('bound claims (E04-F03-S02)', () => {
  it('parses references and resolves them against readings', () => {
    expect(parseBind('bind:spec-r07:measurements/s1_finished_mm')).toEqual({ component: 'spec-r07', port: 'measurements', key: 's1_finished_mm', raw: 'bind:spec-r07:measurements/s1_finished_mm' });
    expect(parseBind('bind:s1')).toEqual({ key: 's1', raw: 'bind:s1' });
    expect(parseBind('plan-a')).toBeNull();
    const readings = [{ component: 'spec-r07', key: 's1', value_mm: 2650, status: 'measured' as const }, { component: 'spec-b', key: 's1', value_mm: 2651, status: 'measured' as const }];
    expect(resolveBind(parseBind('bind:spec-r07:s1')!, readings)).toEqual({ ok: true, value: 2650, status: 'measured' });
    expect(resolveBind(parseBind('bind:s1')!, readings)).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(resolveBind(parseBind('bind:zz')!, readings)).toMatchObject({ ok: false, reason: 'missing' });
  });
});

describe('library and entry point', () => {
  it('Polish wall types, mirrored lookup', () => {
    expect(DEFAULT_WALL_TYPES.map(t => t.id)).toContain('DZ-12');
    const m = lookupType(new Map(DEFAULT_WALL_TYPES.map(t => [t.id, t])), 'ZW-SIL24-EPS15~')!;
    expect(m.layers[0].fn).toBe('finish'); expect(m.layers[1].fn).toBe('insulation');
  });
  it('kernel object exposes plan functions', () => {
    expect(kernel.parseLength('265cm')).toMatchObject({ ok: true, mm: 2650 });
    expect(kernel.solvePlan({} as never).problems).toEqual([]);
    expect(kernel.hitTest(twoRoomSolution(), [2000, 2000], 0)).toEqual({ kind: 'room', id: 'R01' });
  });
});
