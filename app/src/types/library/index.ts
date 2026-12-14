// Library (Biblioteka produktów) – E31-F01-S01/S05/S06: products with nominal and actual size, thickness, pack,
// dated prices with source, supplier, finish, colour, images/textures, datasheets, 3D geometry; materials,
// assemblies, opening types, symbols, templates and tile patterns. Publishes ProductRef (whole catalogue, 1.1
// superset), TypeLibrary and PatternLibrary.
import { definePart, definePlugin, input, output, readPart } from '../../sdk';
import { commands, bodies } from './commands';
import { checks, outputs } from './compute';
import { ICON, LIBRARY, LibraryPart } from './model';
import { starterLibrary } from './starter';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.library', version: '1.0.0',
    name: { pl: 'Katalog', en: 'Catalog' },
    description: { pl: 'Produkty z wymiarami rzeczywistymi, opakowaniami i cenami (z datą i źródłem), tekstury, karty techniczne i modele 3D; materiały, typy przegród, typy otworów, symbole, szablony i wzory układu płytek.', en: 'Products with actual sizes, packs and dated prices with source, textures, datasheets and 3D models; materials, assemblies, opening types, symbols, templates and tile patterns.' },
    category: 'library', icon: ICON,
    ports: {
      inputs: [input('pricelists', 'FileSet', '0..n', { pl: 'Cenniki i oferty (pliki)', en: 'Price lists and quotes (files)' })],
      outputs: [
        output('products', 'ProductRef', { pl: 'Produkty', en: 'Products' }),
        output('types', 'TypeLibrary', { pl: 'Typy przegród i otworów', en: 'Wall and opening types' }),
        output('patterns', 'PatternLibrary', { pl: 'Wzory układu', en: 'Patterns' }),
      ],
    },
    suggestedSources: [{ port: 'pricelists', fromType: 'myhouse.documents', fromPort: 'files' }],
    capabilities: ['import', 'export'], maturity: 'basic',
  },
  definition: {
    parts: { [LIBRARY]: definePart(LibraryPart) },
    // a new library starts with the built-in starter catalogue ("Katalog podstawowy"); library.clear empties it
    create: () => ({ [LIBRARY]: starterLibrary() as never }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  // a new catalog starts with the basic catalogue, so "empty" means: nothing in it (ux-v2 S6e – the authoring strip
  // must not cover a full catalog)
  isEmpty: parts => {
    const l = readPart<Record<string, unknown[] | undefined>>(parts, LIBRARY);
    return !(['products', 'assemblies', 'materials', 'openingTypes', 'templates', 'symbols'] as const).some(k => l?.[k]?.length);
  },
  checks,
  // a full workspace export leaves the project like a catalog file does: files whose licence forbids sharing stay
  // behind (LIB-SRC-007); lazy, so the licence rules stay out of the boot chunk
  forExport: async parts => {
    const { shareable } = await import('./sources/licence');
    const lib = readPart<LibraryPart>(parts, LIBRARY);
    if (!lib?.products) return null;
    let withheld = 0;
    const products = lib.products.map(p => { const r = shareable(p); withheld += r.withheld; return r.product; });
    return withheld ? { parts: { ...parts, [LIBRARY]: { ...lib, products } as never }, withheld } : null;
  },
  ui: { editor: () => import('./editor/Editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
