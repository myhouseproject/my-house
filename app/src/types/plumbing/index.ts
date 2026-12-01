// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R5.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'plumbing',
  title: { pl: 'Instalacje wod-kan', en: 'Plumbing' },
  description: { pl: "Wyjścia wody i kanalizacji na ścianach, piony, spadki.", en: "Water and waste outlets on walls, risers, falls." },
  category: 'services',
  icon: 'M5 4v6a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v2M3 4h4M17 20h4',
  inputs: [
    input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }),
    input('placements', 'PlacementSet', '0..1', { pl: 'Ustawienie', en: 'Placements' }),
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
