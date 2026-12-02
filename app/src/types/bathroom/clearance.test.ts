// ux-v2 S6a: bathroom clearances and fixtures reaching into a wall are Check-pane remarks (English text, basis,
// "Move inside" fix routed to the furniture part).
import { describe, expect, it } from 'vitest';
import plugin from './index';
import { bathroomFindings, view } from './compute';
import { bathroomInputs, scopedPart } from './fixtures';
import { computeAll } from '../../sdk';

const comp = { component: { id: 'bathroom', workspace: 'demo', settings: {} } as never, parts: { 'bathroom.yaml': scopedPart() } as never };
describe('bathroom checks', () => {
  it('every remark is English "To consider" (good practice) with a title line and an explanation', () => {
    const outs = computeAll(plugin, comp, bathroomInputs()) as Record<string, unknown>;
    const probs = plugin.checks![0].run({ workspace: 'demo', componentId: 'bathroom' } as never, comp.parts, outs as never);
    for (const p of probs) {
      expect(p.basis?.kind).toBe('practice');
      expect(typeof p.text === 'object' && p.text.en.includes('\n')).toBe(true);
      expect(p.text && typeof p.text === 'object' ? p.text.en : '').not.toMatch(/[ąęłśżźćń]/i);
    }
  });
  it('a fixture turned to face the wall: its free space is cut by the wall', () => {
    const inputs = bathroomInputs() as Record<string, { payload: { placements?: Record<string, unknown>[] } }[]>;
    const pl = inputs.placements[0].payload.placements!;
    const wc = pl.find(p => /WC/i.test(String(p.label ?? p.product)))!;
    const before = bathroomFindings(view(scopedPart(), inputs as never)).filter(f => f.urn === wc.urn && f.code === 'clearance-wall').length;
    const t = wc.transform as { rotDeg: number };
    wc.transform = { ...t, rotDeg: (t.rotDeg + 180) % 360 };
    (wc as { clearance_mm?: number }).clearance_mm = (wc as { clearance_mm?: number }).clearance_mm ?? 600;
    (wc as { size_mm?: unknown }).size_mm = (wc as { size_mm?: unknown }).size_mm ?? { w: 360, d: 540, h: 400 };
    const after = bathroomFindings(view(scopedPart(), inputs as never)).filter(f => f.urn === wc.urn && f.code === 'clearance-wall');
    expect(after.length).toBeGreaterThan(before);
    expect(after[0].title).toMatch(/^Free space in front of .* is cut by a wall$/);
  });
});
