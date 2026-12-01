// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R7.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'garden',
  title: { pl: 'Ogród', en: 'Garden' },
  description: { pl: "Strefy, nasadzenia, ścieżki, mała architektura.", en: "Zones, planting, paths, small structures." },
  category: 'site',
  icon: 'M12 21v-8M12 13c-4 0-6-3-6-7 4 0 6 3 6 7zM12 13c4 0 6-3 6-7-4 0-6 3-6 7z',
  inputs: [
    input('site', 'SitePlacement', '1', { pl: 'Działka', en: 'Site' }),
    input('building', 'Geometry.Building', '0..1', { pl: 'Budynek', en: 'Building' }),
  ],
  outputs: [
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'site', fromType: 'myhouse.site', fromPort: 'site' }],
  capabilities: ['editor2d', 'editor3d'],
  coming: { pl: 'R7 – działka i ogród', en: 'R7 – site and garden' },
});
