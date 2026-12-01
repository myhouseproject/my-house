// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R4.
import { definePlannedPlugin, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'library',
  title: { pl: 'Biblioteka produktów', en: 'Product library' },
  description: { pl: "Produkty z wymiarami rzeczywistymi, opakowaniami i cenami; typy ścian i wzory układu płytek.", en: "Products with actual sizes, packs and prices; wall types and tile patterns." },
  category: 'library',
  icon: 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z',
  outputs: [
    output('products', 'ProductRef', { pl: 'Produkty', en: 'Products' }),
    output('types', 'TypeLibrary', { pl: 'Typy przegród', en: 'Wall types' }),
    output('patterns', 'PatternLibrary', { pl: 'Wzory układu', en: 'Patterns' }),
  ],
  capabilities: ['import'],
  coming: { pl: 'R4 – biblioteka', en: 'R4 – library' },
});
