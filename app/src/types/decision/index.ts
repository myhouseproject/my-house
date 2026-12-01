// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R6.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'decision',
  title: { pl: 'Plansza decyzji', en: 'Decision board' },
  description: { pl: "Warianty obok siebie z kosztami i zdjęciami; wybór i akceptacja na telefonie.", en: "Options side by side with costs and pictures; choose and approve on the phone." },
  category: 'deliverables',
  icon: 'M5 4h6v6H5zM13 4h6v6h-6zM5 14h14v6H5z',
  inputs: [
    input('variants', 'VariantSet', '1..n', { pl: 'Warianty', en: 'Options' }),
    input('budget', 'Budget', '0..1', { pl: 'Budżet', en: 'Budget' }),
  ],
  outputs: [
    output('decision', 'Decision', { pl: 'Decyzja', en: 'Decision' }),
  ],
  capabilities: [],
  coming: { pl: 'R6 – warianty i decyzje', en: 'R6 – options and decisions' },
});
