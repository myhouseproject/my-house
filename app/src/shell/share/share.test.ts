// Share a copy by link (feature 9): one workspace, text only, marked as shared; the link round-trips; view-only
// copies become editable with "Make it my own"; the link leaves the address bar before the router sees it.
import { describe, expect, it } from 'vitest';
import type { ProjectBundle } from '../../store/types';
import { parseYaml } from '../../store/yaml';
import { OPEN_PREFIX, readShared, readSharedBundle, shareBundle, shareLink, sharedOf } from './share';
import { ownCopyCommand } from './mark';
import { captureShareLink, takeShareLink } from './link';

const all: ProjectBundle = { format: 'myhouse.bundle/1', exportedAt: '2026-12-10T00:00:00Z', files: {
  'workspaces/a/workspace.yaml': 'id: a\nname: Flat\nsettings:\n  startingPoint: room\n',
  'workspaces/a/components/k/component.yaml': 'id: k\n',
  'workspaces/b/workspace.yaml': 'id: b\nname: Other\n',
  'blobs/manifest.yaml': 'blobs: []\n',
}, blobs: { 'blobs/abc': { base64: 'AAAA' } } };

describe('share by link', () => {
  it('keeps only the shared workspace, no binaries, and marks it', () => {
    const { bundle, dropped } = shareBundle(all, 'a', { from: 'Radek', at: '2026-12-10T10:00:00Z', readOnly: true });
    expect(Object.keys(bundle.files).sort()).toEqual(['workspaces/a/components/k/component.yaml', 'workspaces/a/workspace.yaml']);
    expect(bundle.blobs).toEqual({});
    expect(dropped).toBe(1);
    const ws = parseYaml(bundle.files['workspaces/a/workspace.yaml']) as { settings: Record<string, unknown> };
    expect(ws.settings.startingPoint).toBe('room');
    expect(sharedOf(ws.settings)).toEqual({ from: 'Radek', at: '2026-12-10T10:00:00Z', readOnly: true });
    expect(() => shareBundle(all, 'zzz', { at: 'x' })).toThrow();
  });
  it('the link carries the bundle in the fragment and decodes back', async () => {
    const { bundle } = shareBundle(all, 'a', { at: '2026-12-10T10:00:00Z' });
    const link = await shareLink('https://example.test/app/#/ws/a', bundle);
    expect(link.startsWith(`https://example.test/app/${OPEN_PREFIX}`)).toBe(true);
    const back = await readShared(link.slice(link.indexOf(OPEN_PREFIX) + OPEN_PREFIX.length));
    expect(JSON.parse(back.text)).toEqual(bundle);
  });
  it('"Make it my own" drops view-only and keeps who shared it', () => {
    const cmd = ownCopyCommand({ id: 'a', settings: { startingPoint: 'room', shared: { from: 'R', at: 't', readOnly: true } } });
    expect(cmd.payload).toEqual({ patch: { settings: { startingPoint: 'room', shared: { from: 'R', at: 't' } } } });
  });
  it('the link is taken out of the address bar', () => {
    let replaced = '';
    expect(captureShareLink({ hash: '#/open/abc_-', pathname: '/app/', search: '' }, { replaceState: (_a: unknown, _b: string, url?: string | URL | null) => { replaced = String(url); } })).toBe(true);
    expect(replaced).toBe('/app/#/home');
    expect(takeShareLink()).toBe('abc_-');
    expect(takeShareLink()).toBeNull();
    expect(captureShareLink({ hash: '#/ws/a', pathname: '/', search: '' })).toBe(false);
  });
  it('a link must hold one workspace, only its files, no binaries', async () => {
    const pay = async (b: ProjectBundle) => (await shareLink('https://x.test/', b)).split(OPEN_PREFIX)[1];
    const { bundle } = shareBundle(all, 'a', { at: 't' });
    await expect(readSharedBundle(await pay(bundle))).resolves.toMatchObject({ ws: 'a' });
    await expect(readSharedBundle(await pay({ ...bundle, files: { ...bundle.files, 'workspaces/b/workspace.yaml': 'id: b\n' } }))).rejects.toThrow(/one shared workspace/);
    await expect(readSharedBundle(await pay({ ...bundle, files: { ...bundle.files, 'tenant.yaml': 'x: 1\n' } }))).rejects.toThrow(/one shared workspace/);
    await expect(readSharedBundle(await pay(all))).rejects.toThrow();
  });
  it('a link that expands past the cap is refused', async () => {
    const huge: ProjectBundle = { ...all, files: { 'workspaces/a/workspace.yaml': 'id: a\n', 'workspaces/a/x.yaml': 'a'.repeat(21 * 1024 * 1024) }, blobs: {} };
    await expect(readSharedBundle(await (await shareLink('https://x.test/', huge)).split(OPEN_PREFIX)[1])).rejects.toThrow(/too large/);
  });
});
