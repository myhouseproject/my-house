// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R6.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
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
