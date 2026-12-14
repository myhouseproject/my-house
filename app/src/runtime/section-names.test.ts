// OUT-SECT-006 (usability round 8b): a second section item in a workspace is born B-B, not A-A again – through the
// real create path (core.createComponent hands the type its siblings).
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { MemoryDraftStore } from '../commands/drafts';
import { createBuiltinRegistry } from '../sdk/catalog';
import { MemoryBlobStore } from '../store/browser';
import { MemoryStore } from '../store/versioned';
import { createRuntime } from './runtime';
import { SECTION } from '../types/section/model';

describe('section names (OUT-SECT-006)', () => {
  it('two section items in one workspace have different names', async () => {
    let t = 0;
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: createBuiltinRegistry(), engine: createEngine(), drafts: new MemoryDraftStore(),
      clock: () => new Date(Date.UTC(2026, 1, 1, 10, 0, t++)).toISOString() });
    await rt.ready;
    await rt.createWorkspace({ name: 'Test house' });
    const name = (id: string) => (rt.getSnapshot().current!.components[id].parts[SECTION] as { name: string }).name;
    const a = rt.createComponent({ type: 'myhouse.section', name: 'Section / elevation' });
    const b = rt.createComponent({ type: 'myhouse.section', name: 'Section / elevation 2' });
    expect(name(a)).toBe('A-A');
    expect(name(b)).toBe('B-B');
    // a name the caller chose is kept
    const c = rt.createComponent({ type: 'myhouse.section', name: 'Stairs', settings: { name: 'S-S' } });
    expect(name(c)).toBe('S-S');
    expect(name(rt.createComponent({ type: 'myhouse.section', name: 'Section 4' }))).toBe('C-C');
  });
});
