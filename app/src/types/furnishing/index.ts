// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R4.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'furnishing',
  title: { pl: 'Umeblowanie i armatura', en: 'Furnishing' },
  description: { pl: "Meble, zabudowy, AGD i armatura z biblioteki; odległości i kolizje.", en: "Furniture, built-ins, appliances and fittings from the library; clearances and clashes." },
  category: 'interiors',
  icon: 'M4 14h16v4H4zM6 14V9h12v5M6 18v2M18 18v2',
  inputs: [
    input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }, { filter: 'elements' }),
    input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('placements', 'PlacementSet', { pl: 'Ustawienie', en: 'Placements' }),
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }],
  capabilities: ['editor2d', 'editor3d'],
  coming: { pl: 'R4 – wyposażenie', en: 'R4 – furnishing' },
});
