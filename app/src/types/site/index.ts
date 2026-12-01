// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R7.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'site',
  title: { pl: 'Działka', en: 'Site' },
  description: { pl: "Granice, rzędne terenu, budynek na działce, dojazdy.", en: "Boundaries, terrain levels, building on the plot, access." },
  category: 'site',
  icon: 'M3 20 9 4l6 10 3-4 3 10z',
  inputs: [
    input('files', 'FileSet', '0..n', { pl: 'Pliki (mapy)', en: 'Files (maps)' }),
  ],
  outputs: [
    output('site', 'SitePlacement', { pl: 'Położenie', en: 'Placement' }),
    output('terrain', 'Terrain', { pl: 'Teren', en: 'Terrain' }, 'heavy'),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'files', fromType: 'myhouse.documents', fromPort: 'files' }],
  capabilities: ['editor2d', 'editor3d', 'import'],
  coming: { pl: 'R7 – działka i ogród', en: 'R7 – site and garden' },
});
