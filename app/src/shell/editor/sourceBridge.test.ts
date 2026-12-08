// G-01/G-07 mount: G's bindings reach F's slot, the Live payload matches site.addLayer, the array form of
// `manifest.authoring` is normalised, and #/sources routes.
import { describe, expect, it } from 'vitest';
import { sourceBindings } from '../../external/bindings';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { authoringDecl, authoringOf } from '../../sdk/authoring';
import { formatRoute, parseRoute } from '../router';
import { livePayload, registerExternalBindings } from './sourceBridge';
import { sourceBindingsFor } from './sourceSlot';

describe('source bindings mounted in the shell', () => {
  it('"Nowy składnik → ze źródła" lists the Site bindings through the slot', () => {
    registerExternalBindings();
    const slot = sourceBindingsFor('myhouse.site');
    expect(slot.map(b => b.id)).toContain('external:myhouse.site');
    expect(slot.find(b => b.id === 'external:myhouse.site')!.policies!.sort()).toEqual(['import', 'live']);
    expect(sourceBindingsFor('myhouse.floorplan').some(b => b.id.startsWith('external:'))).toBe(false);
  });
  it('a Live binding dispatches a payload the site.addLayer schema accepts', () => {
    const b = sourceBindings('myhouse.site', 'raster').find(x => x.policy === 'live')!;
    const site = createBuiltinRegistry().get('myhouse.site')!;
    const cmd = site.commands.find(c => c.type === b.command)!;
    const p = livePayload(b, { id: 'osm-tiles-1', name: 'OpenStreetMap', connector: 'osm.tiles', attribution: '© OpenStreetMap contributors' }, 2);
    expect(p).toMatchObject({ id: 'raster-2', kind: 'raster', sourceId: 'osm-tiles-1', policy: 'live' });
    expect(() => cmd.schema.parse(p)).not.toThrow();
  });
  it('manifest.authoring: the array form (G-07) and the "drawing" alias are normalised', () => {
    expect(authoringDecl({ authoring: ['file', 'yaml', 'drawing', 'form', 'external'] })).toEqual({ modes: ['file', 'yaml', 'draw', 'form', 'external'] });
    expect(authoringDecl({ authoring: { modes: ['form'], tableCommand: 'x.setTable' } })).toEqual({ modes: ['form'], tableCommand: 'x.setTable' });
    const site = createBuiltinRegistry().get('myhouse.site')!;
    expect(authoringOf({ ...site, manifest: { ...site.manifest, authoring: ['file', 'drawing', 'external'] } })).toEqual(['file', 'yaml', 'draw', 'external']);
  });
  it('data sources have a route (ux-v2 S1b: under Settings; the old #/sources redirects)', () => {
    expect(parseRoute('#/settings/sources').route).toEqual({ page: 'settings', section: 'sources' });
    expect(parseRoute(formatRoute({ page: 'settings', section: 'sources' })).redirect).toBeUndefined();
    expect(parseRoute('#/sources').redirect).toBe('#/settings/sources');
  });
});
