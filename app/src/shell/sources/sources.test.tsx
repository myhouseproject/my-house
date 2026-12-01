// "Źródła danych" page renders (server-side, node) with the seeded sources; the service is installed into the port.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { externalSources } from '../../contracts/external';
import { SourcesPage, SourcePicker, sourceManager, sourceBindings } from './index';

describe('Źródła danych (shell/sources)', () => {
  it('installs the service, renders the page and a picker', () => {
    expect(externalSources()).toBe(sourceManager());
    const html = renderToString(createElement(SourcesPage));
    expect(html).toContain('Źródła danych');
    expect(html).toContain('Geoportal.gov.pl (GUGiK)');
    expect(html).toContain('OpenStreetMap');
    const picker = renderToString(createElement(SourcePicker, { capability: 'parcels', value: '', onChange: () => undefined }));
    expect(picker).toContain('ULDK');
  });
  it('exposes site bindings for "Nowy składnik → ze źródła"', () => {
    const b = sourceBindings('myhouse.site');
    expect(b.map(x => `${x.capability}/${x.policy}`)).toEqual(expect.arrayContaining(['raster/live', 'parcels/import', 'elevation/import', 'features/import', 'tiles3d/live', 'files/import']));
  });
});
