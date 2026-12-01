import { describe, expect, it } from 'vitest';
import { createFakeRegistry } from './fakeRegistry';
import { createFakeRuntime } from './fakeRuntime';

async function open() {
  const registry = createFakeRegistry();
  const rt = createFakeRuntime(registry, { latencyMs: 0 });
  await rt.openWorkspace('dom-demo');
  return rt;
}

describe('fake runtime (demo stand-in for runtime/)', () => {
  it('refuses a connection that would close a loop and names the path', async () => {
    const rt = await open();
    const chk = rt.canConnect({ target: { component: 'rzut-parter', port: 'levelDefs' }, source: { component: 'model', port: 'levelDefs' } });
    expect(chk.ok).toBe(false);
    expect(chk.cyclePath).toEqual(['model', 'rzut-parter', 'model']);
  });
  it('refuses incompatible contracts and occupied single inputs', async () => {
    const rt = await open();
    expect(rt.canConnect({ target: { component: 'model', port: 'levels' }, source: { component: 'pomiary-parter', port: 'measurements' } }).ok).toBe(false);
    expect(rt.canConnect({ target: { component: 'karta-p07', port: 'rooms' }, source: { component: 'model', port: 'rooms' } }).ok).toBe(false);
  });
  it('connects, undoes and redoes as one step each', async () => {
    const rt = await open();
    const req = { target: { component: 'rzut-pietro', port: 'underlay' }, source: { component: 'podklad-parter', port: 'underlay' } };
    expect(rt.canConnect(req).ok).toBe(true);
    rt.connect(req);
    const has = () => rt.component('rzut-pietro')!.component.connectors.some(k => k.target.port === 'underlay');
    expect(has()).toBe(true); expect(rt.getSnapshot().dirty).toBe(true);
    rt.undo(); expect(has()).toBe(false);
    rt.redo(); expect(has()).toBe(true);
  });
  it('soft delete blocks dependents; restore brings the wiring back', async () => {
    const rt = await open();
    rt.deleteComponent('model');
    expect(rt.getSnapshot().statuses['zestawienie'].freshness).toBe('blocked');
    rt.restoreComponent('model');
    expect(rt.getSnapshot().statuses['zestawienie'].freshness).not.toBe('blocked');
  });
  it('previews the impact of a disconnect without changing state', async () => {
    const rt = await open();
    const before = JSON.stringify(rt.getSnapshot().current);
    const r = await rt.impact([{ type: 'core.disconnect', target: 'dom-demo/model', payload: { connectorId: 'c-parter' } }]);
    expect(r.items.map(i => i.component)).toEqual(expect.arrayContaining(['model', 'karta-p07']));
    expect(JSON.stringify(rt.getSnapshot().current)).toBe(before);
  });
  it('finds components and elements by id', async () => {
    const rt = await open();
    expect(rt.find('P07').some(f => f.kind === 'element' && f.urn === 'dom-demo/model#P07')).toBe(true);
    expect(rt.find('rzut').filter(f => f.kind === 'component').map(f => f.id)).toEqual(expect.arrayContaining(['rzut-parter', 'rzut-pietro']));
  });
});
