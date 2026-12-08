// The owner's house from a private link: encode/decode, taking it out of the address bar, importing each version once.
import { beforeEach, describe, expect, it } from 'vitest';
import { captureHouseLink, decodeHouse, encodeHouse, HOUSE_PREFIX, onHouseLink, openHouseLink, takeHouseLink } from './house';

const mem = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: k => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: k => void mem.delete(k),
  clear: () => mem.clear(), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
const BUNDLE = JSON.stringify({ format: 'myhouse.bundle/1', exportedAt: '2026-12-08T00:00:00Z', files: { 'workspaces/dom/workspace.yaml': 'id: dom\n' }, blobs: {} });
const rt = () => { const got: string[] = []; return { got, async importBundle(f: File) { got.push(await f.text()); return { workspaces: ['dom'] }; } }; };

describe('house link', () => {
  beforeEach(() => { mem.clear(); takeHouseLink(); });
  it('round-trips through a URL-safe payload', async () => {
    const p = await encodeHouse(BUNDLE);
    expect(p).toMatch(/^[A-Za-z0-9_-]+$/);
    const d = await decodeHouse(p);
    expect(d.text).toBe(BUNDLE);
    expect(d.rev).toMatch(/^[0-9a-f]{16}$/);
  });
  it('refuses a damaged, cut or non-project link with a readable message', async () => {
    const p = await encodeHouse(BUNDLE);
    await expect(decodeHouse(p.slice(0, p.length - 12))).rejects.toThrow(/damaged/);
    await expect(decodeHouse('abc$%')).rejects.toThrow(/damaged/);
    await expect(decodeHouse(await encodeHouse('{"format":"other"}'))).rejects.toThrow(/does not hold a project/);
  });
  it('takes the payload out of the address bar and leaves Home', () => {
    const calls: string[] = [];
    const hist = { replaceState: (_d: unknown, _t: string, url?: string | URL | null) => void calls.push(String(url)) };
    let told = 0; const off = onHouseLink(() => { told++; });
    expect(captureHouseLink({ hash: '#/w/dom', pathname: '/my-house/', search: '' }, hist)).toBe(false);
    expect(captureHouseLink({ hash: `${HOUSE_PREFIX}abc`, pathname: '/my-house/', search: '' }, hist)).toBe(true);
    off();
    expect(calls).toEqual(['/my-house/#/home']);
    expect(told).toBe(1);
    expect(takeHouseLink()).toBe('abc');
    expect(takeHouseLink()).toBeNull();
  });
  it('imports each version once and forgets the old passphrase key', async () => {
    mem.set('mh.ownerHouse.key', 'old');
    const r = rt(), p1 = await encodeHouse(BUNDLE);
    expect(await openHouseLink(r, p1)).toMatchObject({ kind: 'updated', workspaces: ['dom'] });
    expect(mem.has('mh.ownerHouse.key')).toBe(false);
    expect((await openHouseLink(r, p1)).kind).toBe('current');
    expect((await openHouseLink(r, await encodeHouse(`${BUNDLE} `))).kind).toBe('updated');
    expect(r.got).toHaveLength(2);
  });
  it('imports again when the house project was deleted in this browser', async () => {
    const r = rt(), p = await encodeHouse(BUNDLE);
    await openHouseLink(r, p);
    expect(await openHouseLink({ ...r, has: () => true }, p)).toMatchObject({ kind: 'current', workspaces: ['dom'] });
    expect((await openHouseLink({ ...r, has: () => false }, p)).kind).toBe('updated');
    expect(r.got).toHaveLength(2);
  });
  it('waits while a project has unsaved edits; import errors are their own state', async () => {
    const r = rt(), p = await encodeHouse(BUNDLE);
    const busy = { ...r, busy: () => true };
    expect(await openHouseLink(busy, p)).toEqual({ kind: 'waiting', payload: p });
    expect((await openHouseLink(busy, p, true)).kind).toBe('updated');
    const broken = { importBundle: async () => { throw new Error('quota'); } };
    expect(await openHouseLink(broken, await encodeHouse(`${BUNDLE}  `))).toEqual({ kind: 'failed', error: 'quota' });
    expect((await openHouseLink(r, 'abc$')).kind).toBe('failed');
  });
  it('one import at a time: two concurrent opens import once', async () => {
    const r = rt(), p = await encodeHouse(BUNDLE);
    const [a, b] = await Promise.all([openHouseLink(r, p), openHouseLink(r, p)]);
    expect([a.kind, b.kind].sort()).toEqual(['current', 'updated']);
    expect(r.got).toHaveLength(1);
  });
});
