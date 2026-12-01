// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R5.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'kitchen',
  title: { pl: 'Kuchnia', en: 'Kitchen' },
  description: { pl: "Ciągi szafek, blaty, AGD i przyłącza w jednym pomieszczeniu; zestawienie frontów i blatów.", en: "Cabinet runs, worktops, appliances and connections in one room; fronts and worktop list." },
  category: 'interiors',
  icon: 'M4 10h16v10H4zM4 14h16M8 4v3M12 4v3M16 4v3',
  inputs: [
    input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenie', en: 'Room' }, { filter: 'elements' }),
    input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }, { filter: 'elements' }),
    input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('placements', 'PlacementSet', { pl: 'Ustawienie', en: 'Placements' }),
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }],
  capabilities: ['editor2d', 'editor3d'],
  coming: { pl: 'R5 – kuchnia', en: 'R5 – kitchen' },
});
