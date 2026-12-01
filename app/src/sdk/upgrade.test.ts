import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { definePart, definePlugin } from './define';
import { upgradeParts } from './parts';
import type { LoadedComponent } from './types';

const plugin = definePlugin({
  manifest: { id: 'myhouse.upg', version: '2.0.0', name: { pl: 'U', en: 'U' }, description: { pl: 'x', en: 'x' }, category: 'library', icon: 'M4 4h16v16H4z', ports: { inputs: [], outputs: [] }, capabilities: [], maturity: 'basic' },
  definition: {
    parts: { 'a.yaml': definePart(z.object({ items: z.array(z.string()) }), 2, { 1: old => ({ items: (old as { list: string[] }).list }) }), 'b.yaml': definePart(z.object({ n: z.number() })) },
    create: () => ({ 'a.yaml': { items: [] }, 'b.yaml': { n: 7 } }),
  },
  outputs: {}, commands: [], ui: { editor: async () => ({ default: () => createElement('div') }) },
});
const lc = (parts: Record<string, unknown>, refs: { path: string; schema: string }[]): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id: 'c', workspace: 'w', type: { id: 'myhouse.upg', version: '1.0.0' }, name: 'C', parts: refs, settings: {}, connectors: [],
    lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } } }, parts: parts as never });

describe('part migrations on load (R1-A2)', () => {
  it('migrates v1 → v2, adds a missing part from create() and updates the PartRefs', () => {
    const r = upgradeParts(plugin, lc({ 'a.yaml': { list: ['x'] } }, [{ path: 'a.yaml', schema: 'a.yaml/1' }]));
    expect(r.migrated).toEqual(['a.yaml: 1 → 2', 'b.yaml: added']);
    expect(r.loaded.parts).toEqual({ 'a.yaml': { items: ['x'] }, 'b.yaml': { n: 7 } });
    expect(r.loaded.component.parts).toEqual([{ path: 'a.yaml', schema: 'a.yaml/2' }, { path: 'b.yaml', schema: 'b.yaml/1' }]);
  });
  it('is a no-op (same object) for current components', () => {
    const cur = lc({ 'a.yaml': { items: [] }, 'b.yaml': { n: 1 } }, [{ path: 'a.yaml', schema: 'a.yaml/2' }, { path: 'b.yaml', schema: 'b.yaml/1' }]);
    expect(upgradeParts(plugin, cur).loaded).toBe(cur);
  });
});
