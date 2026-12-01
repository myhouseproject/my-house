// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R5.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'bathroom',
  title: { pl: 'Łazienka', en: 'Bathroom' },
  description: { pl: "Armatura, stelaże, odpływy i punkty wody w jednym pomieszczeniu – razem z okładzinami.", en: "Fittings, frames, drains and water points in one room \u2013 together with cladding." },
  category: 'interiors',
  icon: 'M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5a2 2 0 0 1 4 0',
  inputs: [
    input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenie', en: 'Room' }, { filter: 'elements' }),
    input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }, { filter: 'elements' }),
    input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('placements', 'PlacementSet', { pl: 'Ustawienie', en: 'Placements' }),
    output('points', 'ServicePointSet', { pl: 'Punkty instalacji', en: 'Service points' }),
    output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
    output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
  ],
  suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }],
  capabilities: ['editor2d', 'editor3d'],
  coming: { pl: 'R5 – łazienka', en: 'R5 – bathroom' },
});
