import { describe, expect, it } from 'vitest';
import { CHANGELOG, contracts, PhotoSet, productsOf, R2B_STAGED, R2B_STAGED_CHANGELOG } from './index';
import { demoHouse, demoHouseLatest } from './fixtures/demo-house';

describe('R2 – B contract versions are additive', () => {
  it('every registered payload of the same id validates against the staged version', () => {
    for (const c of Object.values(R2B_STAGED)) {
      for (const payload of [demoHouse[c.id], demoHouseLatest[c.id]].filter(Boolean)) {
        const r = c.schema.safeParse(payload);
        expect(r.success, `${c.id}@${c.version}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
      }
      expect(R2B_STAGED_CHANGELOG[c.id].version).toBe(c.version);
      expect(c.collection && typeof c.key).toBeTruthy();
      // live since the R2 integration (B-01): latest registered version, older ones still resolvable
      // (R2 platform: PlacementSet/ServicePointSet/Scene3D gained a later additive classification version – contracts/r2c.ts)
      expect(contracts.resolve(`${c.id}@${c.version}`)).toBe(c);
      expect(contracts.resolve(`${c.id}@1.0.0`)?.version).toBe('1.0.0');
      expect(CHANGELOG[c.id].some(e => e.version === c.version)).toBe(true);
      expect(CHANGELOG[c.id].at(-1)!.version).toBe(contracts.get(c.id)!.version);
    }
  });
  it('the staged versions check what they add', () => {
    const p = { product: { urn: 'w/lib#a', name: 'A' }, products: [{ urn: 'w/lib#a', name: 'A', status: 'ordered' }, { urn: 'w/lib#b', name: 'B', status: 'assumed', category: 'tile' }] };
    expect(R2B_STAGED.ProductRefV1_1.schema.safeParse(p).success).toBe(true);
    expect(R2B_STAGED.ProductRefV1_1.statusOf!(R2B_STAGED.ProductRefV1_1.schema.parse(p) as never)).toBe('assumed');
    expect(R2B_STAGED.ProductRefV1_1.schema.safeParse({ ...p, products: [{ urn: 'x', name: 'X', category: 'spaceship' }] }).success).toBe(false);
    expect(R2B_STAGED.ProductRefV1_1.key!(p.products[1])).toBe('w/lib#b');
    expect(productsOf(p).map(x => x.urn)).toEqual(['w/lib#a', 'w/lib#b']);
    expect(productsOf({ product: { urn: 'one', name: '1' } } as never).map(x => x.urn)).toEqual(['one']);
    expect(R2B_STAGED.ScaledUnderlayV1_1.schema.safeParse({ ...(demoHouse.ScaledUnderlay as object), vectors: { segments: [0, 0, 1], count: 0, truncated: false } }).success).toBe(false);
    expect(R2B_STAGED.TableV1_2.schema.safeParse({ columns: [{ id: 'a', label: 'A', type: 'number' }], rows: [{ id: 'r', cells: { a: 1 }, group: 'L0', source: { component: 'plan', element: 'w/plan#R1' }, cellStatus: { a: 'assumed' } }], groups: [{ key: 'L0', label: 'L0', depth: 0, rows: ['r'], totals: { a: 1 } }] }).success).toBe(true);
  });
  it('PhotoSet@1 is registered (new id) with a changelog', () => {
    expect(contracts.get('PhotoSet')).toBe(PhotoSet);
    expect(CHANGELOG.PhotoSet.at(-1)!.version).toBe('1.0.0');
    expect(PhotoSet.statusOf!(demoHouse.PhotoSet as never)).toBe('measured');
  });
});
