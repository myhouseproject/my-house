// Render type entry. The real R2 plugin lives in ./plugin.ts. Until the tech lead moves 'render' from PLANNED to
// READY in sdk/catalog.test.ts (INTERFACE_REQUESTS R2 – E-R1), the catalogue registers the planned placeholder
// unless this browser opts in (localStorage 'myhouse.dev.render' = '1'); flip `REAL` to true at integration.
import { definePlannedPlugin, input, output } from '../../sdk';
import real from './plugin';

const REAL = false;
const optIn = (() => { try { return globalThis.localStorage?.getItem('myhouse.dev.render') === '1'; } catch { return false; } })();

const planned = definePlannedPlugin({
  name: 'render',
  title: { pl: 'Wizualizacja', en: 'Render' },
  description: { pl: "Zdjęciowe ujęcia sceny 3D z wybranych punktów kamery.", en: "Photo-like stills of the 3D scene from chosen camera points." },
  category: 'deliverables',
  icon: 'M3 7h4l2-3h6l2 3h4v12H3zM12 10l1.5 3 3 .5-2.2 2 .6 3-2.9-1.5-2.9 1.5.6-3-2.2-2 3-.5z',
  inputs: [
    input('scene', 'Scene3D', '1..n', { pl: 'Sceny 3D', en: '3D scenes' }),
  ],
  outputs: [
    output('image', 'Image', { pl: 'Obraz', en: 'Image' }, 'job'),
  ],
  suggestedSources: [{ port: 'scene', fromType: 'myhouse.model', fromPort: 'scene' }],
  capabilities: ['editor3d'],
  coming: { pl: 'R6 – wizualizacje', en: 'R6 – renders' },
});

export default REAL || optIn ? real : planned;
export { real as renderPlugin };
