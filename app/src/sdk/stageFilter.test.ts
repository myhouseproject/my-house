import { describe, expect, it } from 'vitest';
import { getStageFilter, setStageFilter, setStageScope } from './stageFilter';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };

describe('stage slicer store', () => {
  it('is kept per workspace', () => {
    setStageScope('ws-a'); setStageFilter({ stage: 'raw-closed', mode: 'upTo' });
    setStageScope('ws-b'); expect(getStageFilter()).toBeNull();
    setStageScope('ws-a'); expect(getStageFilter()).toEqual({ stage: 'raw-closed', mode: 'upTo' });
    setStageFilter(null); setStageScope('ws-b'); setStageScope('ws-a'); expect(getStageFilter()).toBeNull();
  });
});
