// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R3.
import { definePlannedPlugin } from '../../sdk';

export default definePlannedPlugin({
  name: 'assistant',
  title: { pl: 'Asystent AI', en: 'AI assistant' },
  description: { pl: "Rozmowa o projekcie: pytania o dane i propozycje zmian jako szkice do akceptacji.", en: "Talk about the project: questions about the data and change proposals as drafts to accept." },
  category: 'assistant',
  icon: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z',
  capabilities: ['ai'],
  coming: { pl: 'R3 – asystent', en: 'R3 – assistant' },
});
