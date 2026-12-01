// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R5.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'costs',
  title: { pl: 'Przedmiar i koszty', en: 'Quantities & costs' },
  description: { pl: "Ilości materiałów, lista zakupów, ceny, budżet i harmonogram prac.", en: "Material quantities, shopping list, prices, budget and schedule of works." },
  category: 'money',
  icon: 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  inputs: [
    input('quantities', 'Quantities', '0..n', { pl: 'Ilości', en: 'Quantities' }),
    input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('budget', 'Budget', { pl: 'Budżet', en: 'Budget' }),
    output('table', 'Table', { pl: 'Tabela', en: 'Table' }),
  ],
  capabilities: ['compute', 'export'],
  coming: { pl: 'R5 – zestawienia i koszty', en: 'R5 – quantities and costs' },
});
