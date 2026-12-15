// #895: "Use in a new item: Schedule" from a floor plan creates the schedule it then opens (real create path).
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { MemoryDraftStore } from '../commands/drafts';
import { createBuiltinRegistry } from '../sdk/catalog';
import { MemoryBlobStore } from '../store/browser';
import { MemoryStore } from '../store/versioned';
import { createRuntime } from './runtime';
import { consumerCandidates, planCreateConsumer } from '../flows/assign';

describe('Use in a new item (#895)', () => {
  it('creates every offered consumer of a floor plan under the id it opens', async () => {
    const registry = createBuiltinRegistry();
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore() });
    await rt.ready;
    await rt.createWorkspace({ name: 'Synthetic house' });
    const plan = rt.createComponent({ type: 'myhouse.floorplan', name: 'Ground floor plan' });
    const offered = consumerCandidates(registry, 'myhouse.floorplan');
    expect(offered.length).toBeGreaterThan(0);
    for (const type of offered) {
      const st = rt.getSnapshot().current!;
      const p = planCreateConsumer(st, registry, { source: plan, type: type.type, locale: 'en' });
      rt.transact(p.label, p.commands as never);
      expect(rt.getSnapshot().current!.components[p.id], `${type.type} → ${p.id}`).toBeDefined();
    }
  });
});
