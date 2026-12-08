// The owner's house: sealing, unlocking once per browser, importing each published version once.
import { beforeEach, describe, expect, it } from 'vitest';
import { isSealed, keepKeyOf, openSealed, seal, deriveKey } from './seal';
import { checkHouse, loadWaiting, unlockHouse } from './house';

const mem = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: k => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: k => void mem.delete(k),
  clear: () => mem.clear(), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
const BUNDLE = JSON.stringify({ format: 'myhouse.bundle/1', exportedAt: '2026-12-08T00:00:00Z', files: { 'workspaces/dom/workspace.yaml': 'id: dom\n' }, blobs: {} });
const PASS = 'correct-horse-battery-staple-2026';
const rt = () => { const got: string[] = []; return { got, async importBundle(f: File) { got.push(await f.text()); return { workspaces: ['dom'] }; } }; };
const next = async (prev: Awaited<ReturnType<typeof seal>>, text: string) => seal(text, PASS, await keepKeyOf(prev, PASS));   // as seal-house does

describe('sealed house', () => {
  beforeEach(() => mem.clear());
  it('round-trips and holds nothing readable', async () => {
    const s = await seal(BUNDLE, PASS);
    expect(isSealed(s)).toBe(true);
    expect(JSON.stringify(s)).not.toContain('workspace');
    expect(await openSealed(s, await deriveKey(PASS, s.kdf))).toBe(BUNDLE);
    await expect(openSealed(s, await deriveKey('wrong passphrase, long enough', s.kdf))).rejects.toThrow();
  });
  it('locked until unlocked; a wrong passphrase keeps nothing', async () => {
    const s = await seal(BUNDLE, PASS), r = rt();
    expect((await checkHouse(r, s)).kind).toBe('locked');
    expect(await unlockHouse(r, s, 'not it at all, but long')).toBe(false);
    expect(mem.size).toBe(0);
    expect(await unlockHouse(r, s, `  ${PASS} `)).toMatchObject({ kind: 'updated', workspaces: ['dom'] });
    expect(r.got).toEqual([BUNDLE]);
  });
  it('imports each version once; a newer one sealed with the same passphrase loads by itself', async () => {
    const s1 = await seal(BUNDLE, PASS), r = rt();
    await unlockHouse(r, s1, PASS);
    expect((await checkHouse(r, s1)).kind).toBe('current');
    const s2 = await next(s1, BUNDLE.replace('id: dom', 'id: dom # v2'));
    expect(s2.kdf.salt).toBe(s1.kdf.salt);
    expect(s2.iv).not.toBe(s1.iv);
    expect((await checkHouse(r, s2)).kind).toBe('updated');
    expect(r.got).toHaveLength(2);
  });
  it('a new passphrase (new salt) asks again; nothing published is none', async () => {
    const s1 = await seal(BUNDLE, PASS), r = rt();
    await unlockHouse(r, s1, PASS);
    const s2 = await seal(BUNDLE, 'another passphrase of good length', await keepKeyOf(s1, 'another passphrase of good length'));
    expect(s2.kdf.salt).not.toBe(s1.kdf.salt);
    expect((await checkHouse(r, s2)).kind).toBe('locked');
    expect((await checkHouse(r, null)).kind).toBe('none');
  });
  it('waits while a project has unsaved edits; an import error keeps the key and is its own state', async () => {
    const s1 = await seal(BUNDLE, PASS), r = rt();
    await unlockHouse(r, s1, PASS);
    const s2 = await next(s1, `${BUNDLE} `);
    const busy = { ...r, busy: () => true };
    expect((await checkHouse(busy, s2)).kind).toBe('waiting');
    expect((await loadWaiting(busy, s2)).kind).toBe('updated');
    const s3 = await next(s1, `${BUNDLE}  `);
    const broken = { importBundle: async () => { throw new Error('quota'); } };
    expect(await checkHouse(broken, s3)).toEqual({ kind: 'failed', error: 'quota' });
    expect((await checkHouse(r, s3)).kind).toBe('updated');            // the key was kept
  });
  it('one check at a time: two concurrent checks import once', async () => {
    const s1 = await seal(BUNDLE, PASS), r = rt();
    await unlockHouse(r, s1, PASS);
    const s2 = await next(s1, `${BUNDLE} `);
    const [a, b] = await Promise.all([checkHouse(r, s2), checkHouse(r, s2)]);
    expect([a.kind, b.kind].sort()).toEqual(['current', 'updated']);
    expect(r.got).toHaveLength(2);
  });
});
