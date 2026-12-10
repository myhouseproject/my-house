// Catalog part chrome (ux-v2 S6e): within the contract limits, the same commands in every state, a reason for every
// disabled command; the text draft never re-sends a stale value.
import { describe, expect, it, vi } from 'vitest';
import { chromeCommandIds, chromeProblems } from '../../../sdk/chrome';
import { buildLibraryChrome, SECTIONS } from './chrome';
import { TextDraft } from './fields';
import { ProductSource } from '../model';
import { sourceOf } from '../labels';
import { starterLibrary } from '../starter';
import { productPayload } from '../compute';

const counts = Object.fromEntries(SECTIONS.map(s => [s, 0])) as Record<(typeof SECTIONS)[number], number>;
const acts = () => ({ addProduct: vi.fn(), addFrom: vi.fn(), importFile: vi.fn(), exportFile: vi.fn(), loadStarter: vi.fn(), loadSample: vi.fn(), clear: vi.fn(), setSection: vi.fn() });
const panes = { props: { render: () => null } };

describe('catalog part chrome', () => {
  it('passes the contract limits and keeps one command set', () => {
    const a = buildLibraryChrome({ section: 'products', readOnly: false, counts: { ...counts, products: 3 }, shown: 3 }, acts(), panes);
    const b = buildLibraryChrome({ section: 'assemblies', readOnly: true, counts, shown: 0 }, acts(), panes);
    expect(chromeProblems(a)).toEqual([]);
    expect(chromeProblems(b)).toEqual([]);
    expect(chromeCommandIds(a)).toEqual(chromeCommandIds(b));
    expect(a.canvasSummary).toMatch(/3 products/);
  });
  it('the wall types command toggles the section; the view bar switches sections', () => {
    const x = acts();
    const c = buildLibraryChrome({ section: 'products', readOnly: false, counts, shown: 0 }, x, panes);
    c.tabs[0].commands.find(k => k.id === 'library.assemblies')!.run!();
    expect(x.setSection).toHaveBeenCalledWith('assemblies');
    const v = c.viewBar!.items[0];
    if (v.type === 'select') v.onChange('materials');
    expect(x.setSection).toHaveBeenCalledWith('materials');
  });
  it('clearing an empty catalog is disabled with a reason', () => {
    const c = buildLibraryChrome({ section: 'products', readOnly: false, counts, shown: 0 }, acts(), panes);
    const clear = c.tabs[0].commands.at(-1)!.items!.find(k => k.id === 'library.clear')!;
    expect(clear.disabled).toEqual({ reason: 'The catalog is already empty.' });
  });
});

describe('TextDraft', () => {
  it('follows the stored value until the user types, commits only typed changes', () => {
    const d = new TextDraft('A');
    d.focus(); d.sync('B'); expect(d.value).toBe('B');             // undo while focused, nothing typed: follow
    expect(d.commit('B')).toBeNull();                              // blur without typing: no stale write
    d.focus(); d.change('C'); d.sync('D'); expect(d.value).toBe('C'); // typing wins over a change elsewhere
    expect(d.commit('D')).toBe('C');
    d.focus(); d.change('X'); d.revert('D'); expect(d.commit('D')).toBeNull();
    d.focus(); d.change(''); expect(d.commit('D')).toBe('');        // clearing an optional field
  });
});

describe('product source (S6e, prepared for E35 External sources)', () => {
  it('absent = local; the basic catalog marks its products; the payload carries the source; external needs a valid date', () => {
    expect(sourceOf({})).toEqual({ kind: 'local' });
    const p = starterLibrary().products[0];
    expect(p.source).toEqual({ kind: 'library', provider: 'Basic catalog' });
    expect(productPayload(p, 'w', 'lib')).toMatchObject({ source: { kind: 'library' } });
    expect(ProductSource.safeParse({ kind: 'external', provider: 'Tiles feed', fetchedAt: '2026-11-30T10:00:00Z' }).success).toBe(true);
    expect(ProductSource.safeParse({ kind: 'external', fetchedAt: 'yesterday' }).success).toBe(false);
  });
});
