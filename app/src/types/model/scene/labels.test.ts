import { describe, expect, it } from 'vitest';
import { declutterLabels, labelWidth, type LabelCandidate } from './labels';

const c = (key: string, x: number, y: number, room: number, pinned = false): LabelCandidate => ({ key, x, y, w: labelWidth('2600'), h: 18, roomPx: [room, room], pinned });

describe('height label declutter', () => {
  it('drops overlapping labels, keeping the larger room', () => {
    const shown = declutterLabels([c('small', 100, 100, 60), c('big', 110, 104, 200), c('far', 400, 100, 80)]);
    expect([...shown].sort()).toEqual(['big', 'far']);
  });
  it('hides labels of rooms smaller on screen than the label', () => {
    expect(declutterLabels([c('tiny', 100, 100, 20)]).size).toBe(0);
  });
  it('pinned (selected / hovered) labels always show and win collisions', () => {
    const shown = declutterLabels([c('big', 100, 100, 300), c('sel', 105, 100, 10, true)]);
    expect([...shown]).toEqual(['sel']);
  });
  it('15 rooms piled up in a small view → only non-overlapping labels survive', () => {
    const cands = Array.from({ length: 15 }, (_, i) => c(`R${i}`, 200 + (i % 5) * 12, 200 + Math.floor(i / 5) * 8, 60 + i));
    const shown = declutterLabels(cands);
    expect(shown.size).toBeGreaterThan(0);
    expect(shown.size).toBeLessThan(5);
    expect(shown.has('R14')).toBe(true);   // the largest room
    const kept = cands.filter(x => shown.has(x.key));
    for (const a of kept) for (const b of kept) if (a !== b) expect(Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h).toBe(true);
  });
  it('labels outside the view are dropped', () => {
    expect(declutterLabels([c('out', 900, 100, 200)], { w: 500, h: 400 }).size).toBe(0);
  });
});
