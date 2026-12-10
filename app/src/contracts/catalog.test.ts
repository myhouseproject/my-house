// ProductRef@1.2.0 (S6e, prepared for E35): additive product source; 1.1 stays registered and every 1.1 payload is valid.
import { describe, expect, it } from 'vitest';
import { CHANGELOG, contracts } from './index';
import { ProductRefV1_2, ProductRefV1_3 } from './catalog';

const p11 = { product: { urn: 'w/lib#a', name: 'A', prices: [], assets: [], tags: [] }, products: [{ urn: 'w/lib#a', name: 'A', prices: [], assets: [], tags: [] }] };

describe('ProductRef 1.2.0 – product source', () => {
  it('is the latest version; 1.1.0 stays registered; the changelog says what changed', () => {
    expect(contracts.get('ProductRef', '1.2.0')).toBeTruthy();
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

describe('ProductRef 1.3.0 – catalogue sources: channel, licence, shape', () => {
  const withP = (extra: Record<string, unknown>) => ({ ...p11, products: [{ ...p11.products[0], ...extra }] });
  it('is the latest version and lists 1.3.0 in the changelog after 1.2.0', () => {
    expect(contracts.get('ProductRef')?.version).toBe('1.3.0');
    const v = CHANGELOG.ProductRef.map(e => e.version);
    expect(v.indexOf('1.3.0')).toBeGreaterThan(v.indexOf('1.2.0'));
  });
  it('accepts every 1.2 payload, a channel + licence + shape; rejects unknown channels, shape kinds and option ranges', () => {
    expect(ProductRefV1_3.schema.safeParse(p11).success).toBe(true);
    const src = { kind: 'external', provider: 'Poly Haven', channel: 'open', licence: { id: 'CC0-1.0', store: true, share: true, attribution: 'X (CC0)' }, image: 'https://example.org/a.jpg' };
    expect(ProductRefV1_3.schema.safeParse(withP({ source: src, shape: { kind: 'cabinet', options: { doors: 2 } } })).success).toBe(true);
    expect(ProductRefV1_3.schema.safeParse(withP({ source: { ...src, channel: 'scraped' } })).success).toBe(false);
    expect(ProductRefV1_3.schema.safeParse(withP({ source: { ...src, licence: { id: 'x' } } })).success).toBe(false);
    expect(ProductRefV1_3.schema.safeParse(withP({ shape: { kind: 'spaceship' } })).success).toBe(false);
    expect(ProductRefV1_3.schema.safeParse(withP({ shape: { kind: 'sofa', options: { seats: 0 } } })).success).toBe(false);
    // 1.3 payloads stay valid 1.2 payloads (the new fields are unknown there)
    expect(ProductRefV1_2.schema.safeParse(withP({ source: src, shape: { kind: 'bed' } })).success).toBe(true);
  });
});
