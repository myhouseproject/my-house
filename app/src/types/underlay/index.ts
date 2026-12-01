// Placeholder ('planned') – manifest, ports and a friendly planned editor; the real editor comes in R2.
import { definePlannedPlugin, input, output } from '../../sdk';

export default definePlannedPlugin({
  name: 'underlay',
  title: { pl: 'Podkład w skali', en: 'Scaled underlay' },
  description: { pl: "Rzut z PDF lub zdjęcia przeskalowany dwoma punktami – podkład do rysowania ścian.", en: "A PDF page or photo scaled with two points \u2013 the underlay for drawing walls." },
  category: 'sources',
  icon: 'M4 4h16v16H4zM4 9h16M9 4v16',
  inputs: [
    input('source', 'PdfPageSet', '1', { pl: 'Strona PDF', en: 'PDF page' }),
  ],
  outputs: [
    output('underlay', 'ScaledUnderlay', { pl: 'Podkład', en: 'Underlay' }),
  ],
  suggestedSources: [{ port: 'source', fromType: 'myhouse.documents', fromPort: 'pages' }],
  capabilities: ['editor2d'],
  coming: { pl: 'R2 – rysowanie na podkładzie', en: 'R2 – drawing on the underlay' },
});
