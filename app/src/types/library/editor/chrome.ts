// The catalog part's chrome declaration (ux-v2 spec §9: "Catalog: Add product, Import, Assemblies · panes P L").
// Pure: the editor passes its state and handlers, this builds the EditorChrome that useEditorChrome publishes.
//   Catalog   Add from… (six sources) · Add product · Import · Export │ Wall and slab types · More tools ▾ (Load the basic catalog, Load sample
//             products, Clear the catalog)
//   View bar  Show ▾ (Products, Wall and slab types, Opening types, Materials, Symbols, Templates, Laying patterns)
import type { ChromePanes, EditorChrome } from '../../../sdk/chrome';
import type { Collection } from '../model';

export const ICON = {
  add: 'M12 5v14M5 12h14',
  import: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  export: 'M12 15V4M7 9l5-5 5 5M5 20h14',
  wall: 'M3 7h18v4H3zM3 13h18v4H3z',
  more: 'M4.5 11.5h1v1h-1zM11.5 11.5h1v1h-1zM18.5 11.5h1v1h-1z',
  starter: 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z',
  sample: 'M4 5h16v14H4zM4 10h16M10 10v9',
  clear: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  source: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
} as const;

export const SECTION_LABEL: Record<Collection, string> = {
  products: 'Products', assemblies: 'Wall and slab types', openingTypes: 'Opening types', materials: 'Materials',
  symbols: 'Plan symbols', templates: 'Templates', patterns: 'Laying patterns',
};
export const SECTIONS: Collection[] = ['products', 'assemblies', 'openingTypes', 'materials', 'symbols', 'templates', 'patterns'];

export interface LibChromeState {
  section: Collection;
  readOnly: boolean;
  counts: Record<Collection, number>;
  shown: number;
  selectedName?: string;
}
export interface LibChromeActions {
  addProduct(): void; addFrom(): void; importFile(): void; exportFile(): void;
  loadStarter(): void; loadSample(): void; clear(): void;
  setSection(s: Collection): void;
}

const RO = { reason: 'This catalog is view only here.' };

export function buildLibraryChrome(s: LibChromeState, a: LibChromeActions, panes: ChromePanes): EditorChrome {
  const ro = s.readOnly ? RO : false;
  const products = s.counts.products;
  return {
    tabs: [{
      id: 'catalog', label: 'Catalog', commands: [
        { id: 'library.addFrom', label: 'Add from…', icon: ICON.source, run: a.addFrom, disabled: ro, keywords: ['generic', 'shape', 'link', 'shop', 'cc0', 'texture', 'painting', 'bim', 'upload', 'pdf', 'ifc', 'obj', 'draw', 'source'] },
        { id: 'library.add', label: 'Add product', icon: ICON.add, run: a.addProduct, disabled: ro, keywords: ['new', 'product', 'local'] },
        { id: 'library.import', label: 'Import', icon: ICON.import, run: a.importFile, disabled: ro, keywords: ['file', 'json', 'yaml'] },
        { id: 'library.export', label: 'Export', icon: ICON.export, run: a.exportFile, keywords: ['file', 'download'] },
        { id: 'library.assemblies', label: 'Wall and slab types', icon: ICON.wall, kind: 'tool', groupStart: true, active: s.section === 'assemblies',
          run: () => a.setSection(s.section === 'assemblies' ? 'products' : 'assemblies'), keywords: ['assemblies', 'layers', 'wall types'] },
        { id: 'library.more', label: 'More tools', icon: ICON.more, kind: 'menu', items: [
          { id: 'library.starter', label: 'Load the basic catalog', icon: ICON.starter, run: a.loadStarter, disabled: ro },
          { id: 'library.sample', label: 'Load sample products', icon: ICON.sample, run: a.loadSample, disabled: ro },
          { id: 'library.clear', label: 'Clear the catalog', icon: ICON.clear, run: a.clear,
            disabled: ro || (products === 0 ? { reason: 'The catalog is already empty.' } : false) },
        ] },
      ],
    }],
    viewBar: {
      items: [{ type: 'select', id: 'section', label: 'Show', value: s.section,
        options: SECTIONS.map(x => ({ value: x, label: `${SECTION_LABEL[x]} (${s.counts[x]})` })), onChange: v => a.setSection(v as Collection) }],
    },
    panes,
    status: {
      hint: s.section === 'products'
        ? (products ? (s.selectedName ? `${s.selectedName}: properties, prices and where it is used are in Properties.` : 'Click a product to see its properties, prices and where it is used.') : 'The catalog is empty. Add a product or load the basic catalog.')
        : `${SECTION_LABEL[s.section]}: add or remove entries below.`,
      facts: [{ id: 'count', text: s.section === 'products' && s.shown !== products ? `${s.shown} of ${products} products` : `${products} products` }],
    },
    canvasSummary: `Catalog: ${products} products, ${s.counts.assemblies} wall and slab types, ${s.counts.openingTypes} opening types, ${s.counts.materials} materials.`,
  };
}
