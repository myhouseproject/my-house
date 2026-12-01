// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R5.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'lighting',
  title: { pl: 'Światło i elektryka', en: 'Lighting & electrics' },
  description: { pl: "Punkty świetlne, łączniki, gniazda na ścianach z wysokościami; obwody.", en: "Light points, switches, sockets on walls with heights; circuits." },
  category: 'services',
  icon: 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4',
  inputs: [
    input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }),
    input('placements', 'PlacementSet', '0..1', { pl: 'Ustawienie', en: 'Placements' }),
    input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('points', 'ServicePointSet', { pl: 'Punkty', en: 'Points' }),
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }],
  capabilities: ['editor2d'],
  coming: { pl: 'R5 – instalacje', en: 'R5 – services' },
});
