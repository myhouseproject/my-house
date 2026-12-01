// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R4.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'cladding',
  title: { pl: 'Okładziny', en: 'Cladding' },
  description: { pl: "Płytki, panele, tynki dekoracyjne: format, fuga, układ, docinki, ilości z zapasem.", en: "Tiles, panels, decorative plaster: format, joint, pattern, cuts, quantities with waste." },
  category: 'interiors',
  icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  inputs: [
    input('surfaces', 'SurfaceSet', '1', { pl: 'Powierzchnie', en: 'Surfaces' }, { policy: 'review', filter: 'elements' }),
    input('products', 'ProductRef', '1..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
    input('patterns', 'PatternLibrary', '0..1', { pl: 'Wzory układu', en: 'Patterns' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('layout', 'FinishLayout', { pl: 'Układ', en: 'Layout' }, 'heavy'),
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
    output('view', 'Drawing2D', { pl: 'Rysunek', en: 'Drawing' }),
  ],
  suggestedSources: [{ port: 'surfaces', fromType: 'myhouse.model', fromPort: 'surfaces' }, { port: 'products', fromType: 'myhouse.library', fromPort: 'products' }],
  capabilities: ['editor2d', 'editor3d', 'compute', 'export'],
  coming: { pl: 'R4 – wykończenia', en: 'R4 – finishes' },
});
