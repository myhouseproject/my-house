import { describe, expect, it } from 'vitest';
import { bundleFileName } from './overlays';

describe('export file name (rebuild bug 16)', () => {
  const d = new Date('2026-12-08T20:00:00Z');
  it('uses the project name and the date', () => {
    expect(bundleFileName('Dom – Przykładowa 1', d)).toBe('Dom – Przykładowa 1 2026-12-08.myhouse.json');
    expect(bundleFileName('a/b: c?', d)).toBe('a-b- c 2026-12-08.myhouse.json');
  });
  it('falls back to "projekt" without a usable name', () => {
    expect(bundleFileName(undefined, d)).toBe('projekt 2026-12-08.myhouse.json');
    expect(bundleFileName(' ... ', d)).toBe('projekt 2026-12-08.myhouse.json');
  });
});
