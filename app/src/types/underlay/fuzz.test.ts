// 300-step command fuzz (R1 rule 3) for the underlay: random commands with undo/redo; invariants hold, output valid.
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, stableStringify, validateParts, type Json, type LoadedComponent, type Parts } from '../../sdk';
import { ScaledUnderlaySchema } from '../../contracts';
import underlay from './index';
import type { UnderlayPart } from './model';

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

describe('underlay fuzz', () => {
  it('300 random commands with undo/redo keep the part valid and the output on contract', async () => {
    const r = rng(7), pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    const base = (await underlay.fixtures!()).cases[0].component;
    let c: LoadedComponent = { ...base, parts: JSON.parse(JSON.stringify(base.parts)) };
    const undo: Parts[] = [];
    const pt = (): [number, number] => [Math.round(r() * 1190), Math.round(r() * 840)];
    let applied = 0;
    for (let step = 0; step < 300; step++) {
      const pages = (c.parts['underlay.yaml'] as UnderlayPart).pages, page = pages.length ? pick(pages).id : 'p1';
      if (r() < 0.1 && undo.length) { c = { ...c, parts: undo.pop()! }; continue; }
      const cmd = pick<[string, Json]>([
        ['underlay.addPage', { name: `S${step}`, source: { kind: r() < 0.7 ? 'pdf' : 'image', blob: 'blobs/demo/x', page: 1 + Math.floor(r() * 9), size: [1190.6, 841.9] } }],
        ['underlay.calibrate', { page, calibration: { mode: 'two-point', pair: { a: pt(), b: pt(), distance_mm: 1000 + Math.round(r() * 9000) }, ...(r() < 0.5 ? { check: { a: pt(), b: pt(), distance_mm: 5000 } } : {}) } }],
        ['underlay.calibrate', { page, calibration: { mode: 'declared', scale: pick([50, 100, 200]) } }],
        ['underlay.setLocked', { page, locked: r() < 0.5 }],
        ['underlay.setOpacity', { page, opacity: Math.round(r() * 100) / 100 }],
        ['underlay.setRotation', r() < 0.5 ? { page, deg: Math.round(r() * 3600) / 10 - 180 } : { page, align: { a: pt(), b: pt() } }],
        ['underlay.setCrop', { page, crop: r() < 0.3 ? null : [10, 10, 100 + Math.round(r() * 900), 100 + Math.round(r() * 600)] }],
        ['underlay.setDeclaredScale', { page, scale: r() < 0.2 ? null : pick([50, 100]) }],
        ['underlay.setAnchor', { page, px: pt(), mm: [Math.round(r() * 1e4), Math.round(r() * 1e4)] }],
        ['underlay.removePage', { page }],
      ]);
      let next: Parts;
      try { next = applyCommand(underlay, c, cmd[0], cmd[1]); } catch { continue; }
      expect(validateParts(underlay, next)).toEqual([]);
      undo.push(c.parts); c = { ...c, parts: next }; applied++;
      if ((next['underlay.yaml'] as UnderlayPart).pages.length) {
        const out = computeOutput(underlay, c, 'underlay') as { transform: number[] };
        expect(ScaledUnderlaySchema.safeParse(out).success).toBe(true);
        expect(out.transform.every(Number.isFinite)).toBe(true);
      }
    }
    expect(applied).toBeGreaterThan(120);
    while (undo.length) c = { ...c, parts: undo.pop()! };
    expect(stableStringify(c.parts)).toBe(stableStringify(base.parts));
  });
});
