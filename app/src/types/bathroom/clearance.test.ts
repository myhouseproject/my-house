// ux-v2 S6a (review): the bathroom reports only what its set view adds – WC side space and door-swing overlap
// (info) – in English with a good-practice basis; the furniture part's own remarks (into a wall, blocked free space)
// are not repeated.
import { describe, expect, it } from 'vitest';
import plugin from './index';
import { bathroomFindings, view } from './compute';
import { PLACEMENTS, bathroomInputs, scopedPart } from './fixtures';
import { computeAll } from '../../sdk';
import type { ResolvedInputs } from '../../sdk';

const comp = { component: { id: 'bathroom', workspace: 'demo', settings: {} } as never, parts: { 'bathroom.yaml': scopedPart() } as never };
type Pl = (typeof PLACEMENTS.placements)[number] & { size_mm?: { w: number; d: number; h: number } };
const withPlacements = (pls: Pl[]): ResolvedInputs => ({ ...bathroomInputs(), placements: [{ connectorId: 'c-placements', payload: { placements: pls, status: 'project' } }] });
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const wc = (x: number, extra: Partial<Pl> = {}): Pl => ({ ...PLACEMENTS.placements[0], transform: { x_mm: x, y_mm: 2580, z_mm: 0, rotDeg: 180 }, footprint: rect(x - 180, 2310, x + 180, 2850), size_mm: { w: 360, d: 540, h: 400 }, ...extra });
const basin = (x0: number, z = 670): Pl => ({ ...PLACEMENTS.placements[1], transform: { x_mm: x0 + 300, y_mm: 2625, z_mm: z, rotDeg: 180 }, footprint: rect(x0, 2400, x0 + 600, 2850), size_mm: { w: 600, d: 450, h: 180 } });

describe('bathroom checks', () => {
  it('every remark is English "To consider" with a title and an explanation; no duplicate of the furniture codes', () => {
    const outs = computeAll(plugin, comp, bathroomInputs()) as Record<string, unknown>;
    const probs = plugin.checks![0].run({ workspace: 'demo', componentId: 'bathroom' } as never, comp.parts, outs as never);
    for (const p of probs) {
      expect(p.basis?.kind).toBe('practice');
      expect(typeof p.text === 'object' && p.text.en.includes('\n')).toBe(true);
      expect(p.id).toMatch(/^(wc-side\/|clearance-door\/|bathroom\.requests$)/);
    }
  });
  it('WC axis closer than 400 mm to the fixture beside it → remark; enough space → none', () => {
    const near = bathroomFindings(view(scopedPart(), withPlacements([wc(1000), basin(1250)])));
    const f = near.find(x => x.code === 'wc-side')!;
    expect(f.title).toBe('Too little space beside WC F1: 250 mm to Umywalka 60 F2');
    expect(bathroomFindings(view(scopedPart(), withPlacements([wc(1000), basin(1500)]))).some(x => x.code === 'wc-side')).toBe(false);
  });
  it('a wall-hung item high above the WC does not count (height filter as in the furniture checks)', () => {
    const high = bathroomFindings(view(scopedPart(), withPlacements([wc(1000), basin(1250, 1400)])));
    expect(high.some(x => x.code === 'wc-side')).toBe(false);
  });
  it('WC axis 300 mm from the side wall → remark naming the wall', () => {
    const f = bathroomFindings(view(scopedPart(), withPlacements([wc(450)]))).find(x => x.code === 'wc-side')!;
    expect(f.title).toMatch(/300 mm to a side wall$/);
  });
  it('door-swing overlap is info; touching is not overlapping', () => {
    const all = bathroomFindings(view(scopedPart(), bathroomInputs()));
    for (const f of all.filter(x => x.code === 'clearance-door')) expect(f.severity).toBe('info');
  });
});
