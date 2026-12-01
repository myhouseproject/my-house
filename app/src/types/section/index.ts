// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R3.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'section',
  title: { pl: 'Przekrój / elewacja', en: 'Section / elevation' },
  description: { pl: "Linia przekroju na rzucie i widok z wymiarami wysokości.", en: "A section line on the plan and a view with height dimensions." },
  category: 'building',
  icon: 'M3 20h18M5 20V9l7-5 7 5v11M3 12h18',
  inputs: [
    input('building', 'Geometry.Building', '1', { pl: 'Budynek', en: 'Building' }),
  ],
  outputs: [
    output('view', 'Drawing2D', { pl: 'Rysunek', en: 'Drawing' }),
  ],
  capabilities: ['editor2d'],
  coming: { pl: 'R3 – widoki z modelu', en: 'R3 – views from the model' },
});
