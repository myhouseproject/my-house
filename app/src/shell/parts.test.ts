import { describe, expect, it } from 'vitest';
import type { Freshness } from '../core/model';
import { isSourcePart, partGroup, partState, railLabel } from './parts';

describe('part states (E04-F02-S01: v1 freshness → plain v2 states)', () => {
  const st = (freshness: Freshness) => ({ freshness });
  const none: { component: string; severity: 'error' | 'warning' | 'info' }[] = [];
  it('maps every v1 freshness value', () => {
    const table: [Freshness, string][] = [
      ['fresh', 'up-to-date'], ['stale', 'refreshing'], ['computing', 'refreshing'], ['to_verify', 'to-review'], ['pinned-behind', 'to-review'],
      ['error', 'to-fix'], ['blocked', 'to-fix'], ['planned', 'not-started'], ['incomplete', 'not-started'],
    ];
    for (const [f, s] of table) expect(partState(st(f), none, 'p').state, f).toBe(s);
    expect(partState(undefined, none, 'p').state).toBe('up-to-date');
  });
  it('counts regulation remarks of this part only; "To consider" (info) never counts', () => {
    const problems = [{ component: 'p', severity: 'error' as const }, { component: 'p', severity: 'warning' as const }, { component: 'p', severity: 'info' as const }, { component: 'q', severity: 'error' as const }];
    expect(partState(st('fresh'), problems, 'p')).toEqual({ state: 'to-fix', n: 2 });
    expect(partState(st('fresh'), [{ component: 'p', severity: 'info' }], 'p')).toEqual({ state: 'up-to-date', n: 0 });
    expect(partState(st('error'), none, 'p')).toEqual({ state: 'to-fix', n: 1 });
  });
  it('groups parts as on the project page and has a short rail label for each grouped type', () => {
    expect(partGroup('myhouse.floorplan')).toBe('building');
    expect(partGroup('myhouse.site')).toBe('surroundings');
    expect(partGroup('myhouse.sheet')).toBe('documents');
    expect(partGroup('x.unknown')).toBe('documents');
  });
  it('m-o: one display name per type (manifest name); the rail label is always a word taken from it', async () => {
    const { BUILTIN_TYPES } = await import('../sdk/catalog');
    for (const p of BUILTIN_TYPES) {
      const name = p.manifest.name.en;
      const short = railLabel(p.manifest.id, name);
      expect(short.length, `${p.manifest.id}: ${short}`).toBeLessThanOrEqual(12);   // 12: "Surroundings" (Land split)
      expect(name.toLowerCase().includes(short.toLowerCase()), `${p.manifest.id}: "${short}" from "${name}"`).toBe(true);
    }
    expect(railLabel('myhouse.site', 'Site context')).toBe('Site');
    expect(railLabel('myhouse.model', 'Building model')).toBe('Model');
    expect(railLabel('myhouse.cladding', 'Finishes')).toBe('Finishes');
    expect(railLabel('myhouse.section', 'Section / elevation')).toBe('Section');
    expect(railLabel('myhouse.sheet', 'Sheets for print')).toBe('Sheets');   // S4c
  });
  it('S5 options: an empty part is "Not started", an up-to-date source is "Loaded"; remarks and review win', () => {
    expect(partState(st('fresh'), none, 'p', { empty: true })).toEqual({ state: 'not-started', n: 0 });
    expect(partState(st('fresh'), none, 'p', { source: true })).toEqual({ state: 'up-to-date', n: 0, loaded: true });
    expect(partState(st('stale'), none, 'p', { empty: true }).state).toBe('refreshing');
    expect(partState(st('fresh'), [{ component: 'p', severity: 'warning' }], 'p', { empty: true }).state).toBe('to-fix');
    expect(isSourcePart('myhouse.survey')).toBe(true);
    expect(isSourcePart('myhouse.floorplan')).toBe(false);
  });
});
