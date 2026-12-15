import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { builderFor, markStartedBlank, startedBlank } from './firstOpen';

describe('first open of a dependent item (#751)', () => {
  const registry = createBuiltinRegistry();
  const inp = (type: string, port: string) => registry.get(type)!.manifest.ports.inputs.find(p => p.name === port)!.contract;
  it('"Build new" offers the item that provides the missing input', () => {
    expect(builderFor(registry, inp('myhouse.furnishing', 'rooms'))).toEqual({ type: 'myhouse.floorplan', port: 'rooms' });
    expect(builderFor(registry, inp('myhouse.cladding', 'surfaces'))?.type).toBe('myhouse.model');
    expect(builderFor(registry, 'NoSuchContract@1.0.0')).toBeUndefined();
  });
  it('"Start blank" is remembered per item', () => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(startedBlank('w', 'tiles')).toBe(false);
    markStartedBlank('w', 'tiles');
    expect(startedBlank('w', 'tiles')).toBe(true);
    expect(startedBlank('w', 'other')).toBe(false);
  });
});
