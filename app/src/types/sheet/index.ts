// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R3.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'sheet',
  title: { pl: 'Arkusz rysunkowy', en: 'Drawing sheet' },
  description: { pl: "Rysunek z wymiarami i opisami w ramce, eksport PDF dla wykonawcy, rewizje.", en: "A drawing with dimensions and notes in a title block, PDF export for contractors, revisions." },
  category: 'deliverables',
  icon: 'M5 3h14v18H5zM5 17h14M9 7h6',
  inputs: [
    input('view', 'Drawing2D', '0..n', { pl: 'Rysunki', en: 'Drawings' }, { policy: 'pinned' }),
    input('table', 'Table', '0..n', { pl: 'Tabele', en: 'Tables' }, { policy: 'pinned' }),
    input('image', 'Image', '0..n', { pl: 'Obrazy', en: 'Images' }, { policy: 'pinned' }),
  ],
  outputs: [
    output('pdf', 'PdfDocument', { pl: 'PDF', en: 'PDF' }, 'job'),
  ],
  capabilities: ['editor2d', 'export'],
  coming: { pl: 'R3 – arkusze', en: 'R3 – sheets' },
});
