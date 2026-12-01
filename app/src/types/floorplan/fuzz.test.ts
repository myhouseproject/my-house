// 300-step command fuzz (local harness; the shared one comes from the platform agent): random valid commands
// with random claims, undo/redo; invariants: parts pass the schemas, the solver never throws or reports an
// internal error, apply is deterministic, JSON round trip is byte-stable, migrations stay idempotent.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent, type Parts } from './test-utils';
import floorplan from './index';
import { demoComponent } from './fixtures';
import { planParts, solveParts } from './plan-model';
import { stableStringify, validateParts } from '../../sdk';

function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

describe('command fuzz', () => {
  for (const seed of [11, 22]) it(`300 random steps (seed ${seed})`, () => {
    const r = rng(seed), pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
    const comp0 = demoComponent(floorplan);
    const comp = (parts: Parts): LoadedComponent => ({ ...comp0, parts });
    let parts = comp0.parts;
    const undo: Parts[] = [], redo: { parts: Parts; type: string; payload: unknown; claim: unknown }[] = [];
    let applied = 0;
    for (let step = 0; step < 300; step++) {
      const pp = planParts(parts);
      const ws = pp.walls.walls, os = pp.openings.openings, rs = pp.rooms.rooms;
      const w = ws.length ? pick(ws) : undefined, o = os.length ? pick(os) : undefined, rm = rs.length ? pick(rs) : undefined;
      const x = () => Math.round(r() * 9000), y = () => Math.round(r() * 6000);
      const face = () => (w ? { wall: w.id, side: pick([-1, 1] as const), face: pick(['core', 'finish', 'axis'] as const) } : undefined);
      const cands: [string, unknown][] = [
        ...(w ? [['floorplan.moveWall', { wall: w.id, delta: Math.round((r() - 0.5) * 400) }], ['floorplan.setThickness', { wall: w.id, value: 80 + Math.round(r() * 300) }],
          ['floorplan.setLayer', { wall: w.id, key: pick(['finish:-1', 'finish:1', 'insulation:1']), value: Math.round(r() * 30) }], ['floorplan.splitWall', { wall: w.id, at: 100 + Math.round(r() * 3000) }],
          ['floorplan.setWallType', { wall: w.id, type: pick(['DZ-12', 'WN-SIL18', 'ZW-SIL24-EPS15~']) }], ['floorplan.setWallHeights', { wall: w.id, top: 2500 + Math.round(r() * 400) }],
          ['floorplan.addOpening', { host: w.id, kind: pick(['window', 'door', 'niche'] as const), along: Math.round(r() * 4000), width: 600 + Math.round(r() * 900), sill: 0, head: 2000 }],
          ['floorplan.transform', { ids: [w.id], op: pick(['move', 'copy'] as const), dx: Math.round((r() - 0.5) * 500), dy: Math.round((r() - 0.5) * 500) }],
          ['floorplan.addDimension', { a: face(), b: face(), axis: pick(['x', 'y'] as const), target: Math.round(r() * 5000) }],
          ...(w.axis ? [['floorplan.setWallLine', { wall: w.id, value: w.axis === 'x' ? y() : x() }] as [string, unknown]] : [])] as [string, unknown][] : []),
        ...(o ? [['floorplan.moveOpening', { opening: o.id, delta: Math.round((r() - 0.5) * 300) }], ['floorplan.setOpeningParam', { opening: o.id, param: pick(['width', 'sill', 'head', 'along'] as const), value: Math.round(r() * 2000) }],
          ['floorplan.flipOpening', { opening: o.id }], ...(rm ? [['floorplan.setOpeningFromCorner', { opening: o.id, corner: `${rm.id}.N${1 + Math.floor(r() * 4)}`, offset: Math.round(r() * 1000) }] as [string, unknown]] : [])] as [string, unknown][] : []),
        ...(rm ? [['floorplan.setRoom', { room: rm.id, seed: [x(), y()] }], ['floorplan.setRoom', { room: rm.id, name: `R${step}`, clearHeight: 2400 + Math.round(r() * 300) }]] as [string, unknown][] : []),
        ['floorplan.addWall', { kind: pick(['partition', 'structural'] as const), type: pick(['DZ-12', 'DZ-10', 'WN-SIL18']), a: [x(), y()], b: r() < 0.7 ? [x(), y()] : [x(), y()] }],
        ['floorplan.addRoom', { number: 10 + step, name: 'X', seed: [x(), y()] }],
        ['floorplan.addSeparator', { a: [x(), y()], b: [x(), y()] }],
        ['floorplan.addAnnotation', { kind: 'text', at: [x(), y()], text: 't' }],
        ['floorplan.setLevel', { ceiling: 2400 + Math.round(r() * 400) }],
        ...(ws.length > 3 && r() < 0.3 ? [['floorplan.deleteElements', { ids: [pick(ws).id] }] as [string, unknown]] : []),
      ];
      if (r() < 0.12 && undo.length) { const prev = undo.pop()!; redo.push({ parts, type: '', payload: null, claim: null }); parts = prev; continue; }
      if (r() < 0.05 && redo.length) { const n = redo.pop()!; undo.push(parts); parts = n.parts; continue; }
      const [type, payload] = pick(cands);
      const claim = pick([undefined, { status: 'measured' as const }, { status: 'assumed' as const, intent: 'change' as const }, { status: 'project' as const }]);
      let next: Parts;
      try { next = applyCommand(floorplan, comp(parts), type, payload as never, claim ? { claim } : {}); }
      catch (e) { if ((e as Error).name === 'ZodError') throw e; continue; }    // domain rejection (unknown id, zero length…)
      const again = applyCommand(floorplan, comp(parts), type, payload as never, claim ? { claim } : {});
      expect(stableStringify(again), `${type} deterministic`).toBe(stableStringify(next));
      expect(validateParts(floorplan, next), `${type} ${JSON.stringify(payload)}`).toEqual([]);
      expect(stableStringify(JSON.parse(JSON.stringify(next)))).toBe(stableStringify(next));
      for (const [path, decl] of Object.entries(floorplan.definition.parts)) if (decl.migrate?.[1]) expect(stableStringify(decl.migrate[1](next[path]))).toBe(stableStringify(next[path]));
      const s = solveParts(next, comp0.component.settings).solution;
      expect(s.problems.filter(p => p.code === 'internal'), type).toEqual([]);
      undo.push(parts); redo.length = 0; parts = next; applied++;
    }
    expect(applied).toBeGreaterThan(150);
  }, 60_000);
});
