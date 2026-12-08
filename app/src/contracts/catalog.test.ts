// ProductRef@1.2.0 (S6e, prepared for E35): additive product source; 1.1 stays registered and every 1.1 payload is valid.
import { describe, expect, it } from 'vitest';
import { CHANGELOG, contracts } from './index';
import { ProductRefV1_2, TypeLibraryV1_2 } from './catalog';

const p11 = { product: { urn: 'w/lib#a', name: 'A', prices: [], assets: [], tags: [] }, products: [{ urn: 'w/lib#a', name: 'A', prices: [], assets: [], tags: [] }] };

describe('ProductRef 1.2.0 – product source', () => {
  it('is the latest version; 1.1.0 stays registered; the changelog says what changed', () => {
    expect(contracts.get('ProductRef')?.version).toBe('1.2.0');
    expect(contracts.get('ProductRef', '1.1.0')).toBeTruthy();
    expect(CHANGELOG.ProductRef.map(e => e.version)).toEqual(expect.arrayContaining(['1.0.0', '1.1.0', '1.2.0']));
  });
  it('accepts 1.1 payloads and a valid source; rejects an unknown kind or a bad fetch date', () => {
    expect(ProductRefV1_2.schema.safeParse(p11).success).toBe(true);
    const withSrc = (source: unknown) => ({ ...p11, products: [{ ...p11.products[0], source }] });
    expect(ProductRefV1_2.schema.safeParse(withSrc({ kind: 'external', provider: 'Tiles feed', ref: 'T-1', fetchedAt: '2026-12-01' })).success).toBe(true);
    expect(ProductRefV1_2.schema.safeParse(withSrc({ kind: 'shop' })).success).toBe(false);
    expect(ProductRefV1_2.schema.safeParse(withSrc({ kind: 'external', fetchedAt: 'yesterday' })).success).toBe(false);
    // a 1.2 payload with a source is still a valid 1.1 payload (the field is unknown there)
    expect(contracts.get('ProductRef', '1.1.0')!.schema.safeParse(withSrc({ kind: 'library' })).success).toBe(true);
  });
});

describe('TypeLibrary 1.2.0 – wall type use (H1-M8)', () => {
  const t11 = { wallTypes: [{ id: 'w', name: 'W', layers: [{ material: 'm', thickness_mm: 240, function: 'structure' as const }] }], slabTypes: [], openingTypes: [] };
  it('is the latest version; 1.1.0 stays registered; 1.1 payloads are valid; use is checked', () => {
    expect(contracts.get('TypeLibrary')?.version).toBe('1.2.0');
    expect(contracts.get('TypeLibrary', '1.1.0')).toBeTruthy();
    expect(TypeLibraryV1_2.schema.safeParse(t11).success).toBe(true);
    expect(TypeLibraryV1_2.schema.safeParse({ ...t11, wallTypes: [{ ...t11.wallTypes[0], use: 'exterior' }] }).success).toBe(true);
    expect(TypeLibraryV1_2.schema.safeParse({ ...t11, wallTypes: [{ ...t11.wallTypes[0], use: 'garden' }] }).success).toBe(false);
  });
});
