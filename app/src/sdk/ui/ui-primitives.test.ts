import { describe, expect, it } from 'vitest';
import { parseLength, parseNumber } from './length';
import { SnapEngine } from './snaps';
import { boxModeOf, boxSelect, clickSelect, escapeStep, PickCycler } from './selection';
import { SpatialIndex } from './spatial';
import type { DisplayList } from './display';
import { renderCanvas, type Ctx2D } from './canvas';
import { renderSvg } from './svg';
import { ACTIONS, KeyMatcher, keyConflicts, keyOf, SCHEMES } from './keyboard';
import { fit, toScreen, toWorld, zoomAt } from './view';
import type { Pt } from './geom2d';

const ok = (s: string) => { const r = parseLength(s); if (!r.ok) throw new Error(s + ': ' + r.error.en); return r; };

describe('parseLength (Kernel.parseLength grammar)', () => {
  it('reads plain mm, units and Polish decimal comma', () => {
    expect(ok('2650')).toMatchObject({ mm: 2650, relative: false });
    expect(ok('2,65 m').mm).toBe(2650);
    expect(ok('2.65m').mm).toBe(2650);
    expect(ok('265cm').mm).toBe(2650);
    expect(ok('2 650').mm).toBe(2650);
  });
  it('trailing unit applies to all unitless terms', () => {
    expect(ok('75+100+90cm').mm).toBe(2650);
    expect(ok('2m+15cm').mm).toBe(2150);
    expect(ok('2680-12').mm).toBe(2668);
  });
  it('signed entry is relative', () => {
    expect(ok('+52,6')).toMatchObject({ mm: 52.6, relative: true, expression: '+52,6' });
    expect(ok('-10')).toMatchObject({ mm: -10, relative: true });
    expect(ok('-5cm')).toMatchObject({ mm: -50, relative: true });
  });
  it('arithmetic with products and parentheses', () => {
    expect(ok('3*900').mm).toBe(2700);
    expect(ok('(2650-120)/2').mm).toBe(1265);
    expect(ok('2x60cm').mm).toBe(1200);
  });
  it('rounds to 0.1 mm and reports errors in pl/en', () => {
    expect(ok('1/3').mm).toBe(0.3);
    const r = parseLength('12ft');
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error.pl).toBeTruthy(); expect(r.error.en).toBeTruthy(); }
    expect(parseLength('').ok).toBe(false);
    expect(parseLength('1++2').ok).toBe(false);
    expect(parseLength('2/0').ok).toBe(false);
  });
  it('parseNumber for angles', () => {
    expect(parseNumber('90')).toBe(90);
    expect(parseNumber('-45,5°')).toBe(-45.5);
    expect(parseNumber('abc')).toBeNull();
  });
});

describe('inference snaps', () => {
  // two walls forming an L: (0,0)-(4000,0) and (4000,0)-(4000,3000)
  const eng = new SnapEngine({
    points: [{ p: [0, 0], kind: 'endpoint' }, { p: [4000, 0], kind: 'endpoint' }, { p: [4000, 3000], kind: 'endpoint' }, { p: [2000, 0], kind: 'midpoint' }, { p: [4000, 1500], kind: 'midpoint' }],
    segments: [{ a: [0, 0], b: [4000, 0], kind: 'face', ref: 'A' }, { a: [4000, 0], b: [4000, 3000], kind: 'face', ref: 'B' }, { a: [0, 1000], b: [6000, 1000], kind: 'edge', ref: 'C' }],
  });
  const tol = 50;
  it('endpoint beats everything near it', () => expect(eng.infer([4010, 20], { tol })).toMatchObject({ kind: 'endpoint', pt: [4000, 0] }));
  it('midpoint', () => expect(eng.infer([2020, 10], { tol })).toMatchObject({ kind: 'midpoint', pt: [2000, 0] }));
  it('intersection of two segments', () => expect(eng.infer([4020, 1010], { tol })).toMatchObject({ kind: 'intersection', pt: [4000, 1000] }));
  it('on face projects onto the face', () => { const s = eng.infer([1200, 30], { tol })!; expect(s.kind).toBe('onFace'); expect(s.pt).toEqual([1200, 0]); expect(s.ref).toBe('A'); });
  it('perpendicular from the previous point', () => { const s = eng.infer([3980, 2400], { tol, from: [2500, 2410] })!; expect(s.kind).toBe('perpendicular'); expect(s.pt[0]).toBeCloseTo(4000); expect(s.pt[1]).toBeCloseTo(2410); });
  it('axis alignment with the previous point shows a guide', () => {
    const s = eng.infer([2520, 2500], { tol, from: [2500, 3500] })!;
    expect(s.kind).toBe('axis'); expect(s.pt).toEqual([2500, 2500]); expect(s.guides.length).toBe(1);
  });
  it('extension of a segment beyond its end', () => { const s = eng.infer([4010, 3600], { tol, enabled: { axis: false } })!; expect(['extension']).toContain(s.kind); expect(s.pt[0]).toBeCloseTo(4000); });
  it('shift = ortho lock, grid along the locked line', () => {
    const s = eng.infer([2490, 2230], { tol, from: [1000, 2000], ortho: true, grid: 10 })!;
    expect(s.pt[1]).toBe(2000); expect(s.pt[0]).toBe(2490);
  });
  it('alt suppresses snaps', () => expect(eng.infer([4010, 20], { tol, suppress: true })).toBeNull());
  it('grid fallback', () => expect(eng.infer([7333, 5551], { tol, grid: 100 })).toMatchObject({ kind: 'grid', pt: [7300, 5600] }));
  it('parallel to an oblique segment', () => {
    const e2 = new SnapEngine({ points: [], segments: [{ a: [0, 0], b: [3000, 3000], kind: 'face' }] });
    const s = e2.infer([5000 + 1000, 1000 + 1001], { tol: 20, from: [5000, 1000] })!;
    expect(s.kind).toBe('parallel'); expect(s.pt[0] - 5000).toBeCloseTo(s.pt[1] - 1000, 3);
  });
});

describe('selection model', () => {
  it('click, shift toggles, ctrl toggles, empty click clears', () => {
    expect(clickSelect(['a'], 'b')).toEqual(['b']);
    expect(clickSelect(['a'], 'b', { shift: true })).toEqual(['a', 'b']);
    expect(clickSelect(['a', 'b'], 'a', { ctrl: true })).toEqual(['b']);
    expect(clickSelect(['a'], null)).toEqual([]);
    expect(clickSelect(['a'], null, { shift: true })).toEqual(['a']);
  });
  it('window vs crossing by drag direction', () => {
    expect(boxModeOf([0, 0], [10, 10])).toBe('window');
    expect(boxModeOf([10, 0], [0, 10])).toBe('crossing');
    expect(boxSelect(['a'], ['b', 'c'], { shift: true })).toEqual(['a', 'b', 'c']);
    expect(boxSelect(['a', 'b'], ['b', 'c'], { ctrl: true })).toEqual(['a', 'c']);
  });
  it('Tab cycles candidates at the same point', () => {
    const c = new PickCycler();
    expect(c.update([0, 0], ['w1', 'r1'], 5)).toBe('w1');
    expect(c.next()).toBe('r1');
    expect(c.update([1, 1], ['w1', 'r1'], 5)).toBe('r1');
    expect(c.next()).toBe('w1');
    expect(c.update([100, 0], ['x'], 5)).toBe('x');
  });
  it('Esc: gesture, then tool, then selection', () => {
    expect(escapeStep({ gesture: true, tool: 'wall', selection: ['a'] })).toBe('gesture');
    expect(escapeStep({ gesture: false, tool: 'wall', selection: ['a'] })).toBe('tool');
    expect(escapeStep({ gesture: false, tool: 'select', selection: ['a'] })).toBe('selection');
  });
});

const sample: DisplayList = { layers: [
  { id: 'rooms', items: [{ k: 'path', id: 'R1', pts: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], closed: true, style: { fill: '#eee' } }] },
  { id: 'walls', items: [
    { k: 'path', id: 'W1', pts: [[0, -100], [4000, -100], [4000, 100], [0, 100]], closed: true, style: { fill: '#333', hatch: { kind: 'diagonal', color: '#000' } } },
    { k: 'path', id: 'W2', pts: [[3900, 0], [4100, 0], [4100, 3000], [3900, 3000]], closed: true, style: { fill: '#333', stroke: '#000' } },
  ] },
  { id: 'ann', items: [{ k: 'dim', id: 'dim1', a: [0, 3000], b: [4000, 3000], offset: -400, text: '4 000' }, { k: 'text', at: [2000, 1500], text: 'Pokój', size: 12, sizeMm: 200 }, { k: 'glyph', at: [0, 0], shape: 'square', size: 5, color: '#0a0', label: 'punkt' }] },
] };

describe('spatial index', () => {
  const ix = SpatialIndex.of(sample, 10, 1000);
  it('picks the top layer first, then rooms underneath (Tab order)', () => {
    expect(ix.pick([2000, 0], 20).map(h => h.id)).toEqual(['W1', 'R1']);
    expect(ix.pick([4000, 50], 20).map(h => h.id).slice(0, 2).sort()).toEqual(['W1', 'W2']);
    expect(ix.pick([2000, 1500], 20).map(h => h.id)).toEqual(['R1']);
  });
  it('window selects only fully inside, crossing selects touching', () => {
    expect(ix.inBox([-200, -200, 4200, 600], 'window')).toEqual(['W1']);
    expect(ix.inBox([3800, 2000, 4200, 2500], 'crossing')).toEqual(['R1', 'W2']);
  });
});

describe('renderers', () => {
  it('Canvas2D renders every visible item (headless recording context)', () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, p: string) => (p in t ? t[p] : p === 'measureText' ? () => ({ width: 10 }) : (...a: unknown[]) => { calls.push(p + ':' + a.length); }),
      set: (t, p: string, v) => { t[p] = v; return true; },
    }) as unknown as Ctx2D;
    const drawn = renderCanvas(ctx, sample, fit([0, 0, 4000, 3000], 800, 600), { width: 800, height: 600, dpr: 2 });
    expect(drawn).toBe(6);
    expect(calls.filter(c => c.startsWith('fillText')).length).toBeGreaterThanOrEqual(3);
    expect(calls.some(c => c.startsWith('clip'))).toBe(true);   // hatch
  });
  it('culls items outside the view', () => {
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, p: string) => (p in t ? t[p] : () => ({ width: 1 })), set: (t, p: string, v) => { t[p] = v; return true; } }) as unknown as Ctx2D;
    expect(renderCanvas(ctx, sample, { x: 100000, y: 100000, k: 1 }, { width: 800, height: 600 })).toBe(0);
  });
  it('SVG backend is deterministic and carries pick ids', () => {
    const a = renderSvg(sample), b = renderSvg(JSON.parse(JSON.stringify(sample)));
    expect(a).toBe(b);
    expect(a).toContain('data-id="W1"');
    expect(a).toContain('data-hatch="diagonal"');
    expect(a).toMatchSnapshot();
  });
});

describe('view math', () => {
  it('round trips and zooms about a point', () => {
    const v = fit([0, 0, 10000, 8000], 1000, 800);
    const p: Pt = [1234, 5678];
    const s = toScreen(v, p);
    expect(toWorld(v, s)[0]).toBeCloseTo(1234); expect(toWorld(v, s)[1]).toBeCloseTo(5678);
    const z = zoomAt(v, s, 2);
    expect(toScreen(z, p)[0]).toBeCloseTo(s[0]); expect(z.k).toBeCloseTo(v.k * 2);
  });
});

describe('keyboard schemes', () => {
  it('no conflicts in any scheme (one registry)', () => { for (const s of SCHEMES) expect(keyConflicts(s.id)).toEqual([]); });
  it('every action has a binding in every scheme', () => { for (const a of ACTIONS) for (const s of SCHEMES) expect(a.keys[s.id].length).toBeGreaterThan(0); });
  it('normalises events', () => {
    expect(keyOf({ key: 'w' })).toBe('W');
    expect(keyOf({ key: 'z', ctrlKey: true })).toBe('Ctrl+Z');
    expect(keyOf({ key: 'ArrowLeft', shiftKey: true })).toBe('Shift+Arrow');
    expect(keyOf({ key: '?', shiftKey: true })).toBe('?');
  });
  it('matches sequences (R then O = rotate; R alone after timeout = room)', () => {
    const m = new KeyMatcher('default', 900);
    expect(m.feed('W', 0)).toBe('tool.wall');
    expect(m.feed('R', 10)).toBe('pending');
    expect(m.feed('O', 20)).toBe('tool.rotate');
    expect(m.feed('R', 2000)).toBe('pending');
    expect(m.flush()).toBe('tool.room');
    const su = new KeyMatcher('sketchup');
    expect(su.feed('L', 0)).toBe('tool.wall');
  });
});

import { boxInPolygon, LabelSet, poleOfInaccessibility } from './labels';
describe('label placement', () => {
  it('pole of inaccessibility stays inside an L-shaped room (centroid would not)', () => {
    const L: Pt[] = [[0, 0], [4000, 0], [4000, 1000], [1000, 1000], [1000, 4000], [0, 4000]];
    const { pt, dist } = poleOfInaccessibility(L);
    expect(dist).toBeGreaterThan(450);
    expect(boxInPolygon([pt[0] - 100, pt[1] - 100, pt[0] + 100, pt[1] + 100], L)).toBe(true);
  });
  it('box fit and collisions', () => {
    const sq: Pt[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    expect(boxInPolygon([10, 10, 90, 90], sq)).toBe(true);
    expect(boxInPolygon([10, 10, 110, 90], sq)).toBe(false);
    const s = new LabelSet();
    expect(s.tryAdd([0, 0, 10, 10])).toBe(true);
    expect(s.tryAdd([5, 5, 15, 15])).toBe(false);
  });
});
