import { describe, expect, it } from 'vitest';
import { adapt, bridge, createAdapterRegistry } from './adapters';

describe('contract adapters (E04-F01-S03)', () => {
  const reg = createAdapterRegistry([
    { contract: 'Probe', from: '1.0', to: '1.1', adapt: p => ({ ...(p as object), unit: 'mm' }) },
    { contract: 'Probe', from: '1.1', to: '1.2', adapt: p => ({ ...(p as object), tags: [] }) },
  ]);
  it('newer minor satisfies a caret range without adapters', () => {
    expect(bridge('SurfaceSet@1.4.0', 'SurfaceSet@^1')).toEqual({ ok: true, adapters: [] });
  });
  it('older minor is chained up minor by minor', () => {
    const b = bridge('Probe@1.0.0', 'Probe@^1.2', reg);
    expect(b.ok).toBe(true);
    if (b.ok) expect(adapt({ v: 1 }, b.adapters)).toEqual({ v: 1, unit: 'mm', tags: [] });
  });
  it('missing adapter is reported', () => {
    const b = bridge('Probe@1.0.0', 'Probe@^1.5', reg);
    expect(b).toMatchObject({ ok: false, kind: 'no-adapter' });
  });
  it('major mismatch is a hard error naming the versions', () => {
    const b = bridge('SurfaceSet@2.0.0', 'SurfaceSet@^1');
    expect(b).toMatchObject({ ok: false, kind: 'major' });
    if (!b.ok) expect(b.reason).toMatch(/2\.0\.0.*\^1/);
  });
  it('adapters bridge minors only', () => {
    expect(() => createAdapterRegistry([{ contract: 'X', from: '1.0', to: '2.0', adapt: p => p }])).toThrow(/minors only/);
  });
});
