// Fake type registry for the shell demo and tests. Manifests mirror the catalogue in system-design.md §1.4
// (ports + contracts), with stub definitions. The real registry and plugins come from the plugins agent.
import { z } from 'zod';
import type {
  Category, ComponentTypeManifest, ComponentTypePlugin, InputPortDecl, Localized, Maturity, OutputPortDecl, TypeRegistry,
} from '../../sdk/plugin';

const L = (pl: string, en: string): Localized => ({ pl, en });
const inp = (name: string, contract: string, label: Localized, o: Partial<InputPortDecl> = {}): InputPortDecl =>
  ({ name, contract, label, cardinality: '0..1', defaultPolicy: 'live', required: false, ...o });
const out = (name: string, contract: string, label: Localized, cost: OutputPortDecl['cost'] = 'cheap'): OutputPortDecl => ({ name, contract, label, cost });

const ICONS = {
  documents: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  survey: 'M4 17 17 4l3 3L7 20H4zM13 8l3 3M8 13l2 2',
  underlay: 'M4 4h16v16H4zM4 9h16M9 4v16',
  floorplan: 'M3 3h18v18H3zM3 12h8V3M11 12v9M15 12h6',
  model: 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  room: 'M4 4h16v16H4zM8 8h8v8H8z',
  cladding: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  lighting: 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4',
  site: 'M3 20 9 4l6 10 3-4 3 10z',
  schedule: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16',
  costs: 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  sheet: 'M5 3h14v18H5zM5 17h14M9 7h6',
  decision: 'M5 4h6v6H5zM13 4h6v6h-6zM5 14h14v6H5z',
  library: 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z',
};

function m(id: keyof typeof ICONS, category: Category, maturity: Maturity, name: Localized, description: Localized,
  inputs: InputPortDecl[], outputs: OutputPortDecl[], extra: Partial<ComponentTypeManifest> = {}): ComponentTypeManifest {
  return { id: `myhouse.${id}`, version: '1.0.0', name, description, category, icon: ICONS[id], ports: { inputs, outputs }, capabilities: [], maturity, ...extra };
}

export const DEMO_MANIFESTS: ComponentTypeManifest[] = [
  m('documents', 'sources', 'ready', L('Dokumentacja', 'Documents'), L('Pliki: rzuty, PDF-y, zdjęcia, oferty.', 'Files: plans, PDFs, photos, quotes.'), [],
    [out('files', 'FileSet@1.0.0', L('Pliki', 'Files')), out('pages', 'PdfPageSet@1.0.0', L('Strony PDF', 'PDF pages'))]),
  m('survey', 'sources', 'ready', L('Inwentaryzacja', 'Survey'), L('Pomiary z budowy z dowodami i statusem.', 'Site measurements with evidence and status.'),
    [inp('evidence', 'FileSet@^1', L('Dowody', 'Evidence'), { cardinality: '0..n' })],
    [out('measurements', 'Measurements@1.0.0', L('Pomiary', 'Measurements'))], { suggestedSources: [{ port: 'evidence', fromType: 'myhouse.documents', fromPort: 'files' }] }),
  m('underlay', 'sources', 'planned', L('Podkład w skali', 'Scaled underlay'), L('Strona PDF skalibrowana do milimetrów.', 'A PDF page calibrated to millimetres.'),
    [inp('source', 'PdfPageSet@^1', L('Strona PDF', 'PDF page'), { required: true, cardinality: '1' })],
    [out('underlay', 'ScaledUnderlay@1.0.0', L('Podkład', 'Underlay'))]),
  m('floorplan', 'building', 'basic', L('Rzut kondygnacji', 'Floor plan'), L('Ściany, otwory i pomieszczenia jednej kondygnacji.', 'Walls, openings and rooms of one level.'),
    [inp('measurements', 'Measurements@^1', L('Pomiary', 'Measurements'), { cardinality: '0..n', defaultPolicy: 'review' }),
      inp('underlay', 'ScaledUnderlay@^1', L('Podkład', 'Underlay')),
      inp('levelDefs', 'LevelDefs@^1', L('Kondygnacje', 'Level definitions'))],
    [out('level', 'Geometry.Level@1.0.0', L('Kondygnacja', 'Level'))], { capabilities: ['editor2d', 'compute'] }),
  m('model', 'building', 'basic', L('Model budynku', 'Building model'), L('Składa rzuty w bryłę 3D; wylicza pomieszczenia i powierzchnie.', 'Composes floor plans into 3D; derives rooms and surfaces.'),
    [inp('levels', 'Geometry.Level@^1', L('Kondygnacje', 'Levels'), { required: true, cardinality: '1..n' })],
    [out('rooms', 'RoomSet@1.0.0', L('Pomieszczenia', 'Rooms')), out('surfaces', 'SurfaceSet@1.0.0', L('Powierzchnie', 'Surfaces')),
      out('levelDefs', 'LevelDefs@1.0.0', L('Kondygnacje', 'Level definitions')), out('scene', 'Scene3D@1.0.0', L('Scena 3D', '3D scene'), 'heavy')],
    { capabilities: ['editor3d', 'compute'] }),
  m('room', 'interiors', 'basic', L('Karta pomieszczenia', 'Room sheet'), L('Jedno pomieszczenie z rozwinięciem ścian.', 'One room with wall unfoldings.'),
    [inp('rooms', 'RoomSet@^1', L('Pomieszczenie', 'Room'), { required: true, cardinality: '1', filter: 'elements' }),
      inp('measurements', 'Measurements@^1', L('Pomiary', 'Measurements'), { cardinality: '0..n' })],
    [out('room', 'RoomSheet@1.0.0', L('Karta', 'Room sheet')), out('view', 'Drawing2D@1.0.0', L('Rysunek', 'Drawing'))],
    { suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }] }),
  m('cladding', 'interiors', 'preview', L('Okładziny', 'Finishes & cladding'), L('Układ płytek na ścianach i podłodze, ilości i cięcia.', 'Tile layout on walls and floor, quantities and cuts.'),
    [inp('surfaces', 'SurfaceSet@^1', L('Powierzchnie', 'Surfaces'), { required: true, cardinality: '1', filter: 'elements' }),
      inp('products', 'ProductRef@^1', L('Produkty', 'Products'), { required: true, cardinality: '1..n' })],
    [out('quantities', 'Quantities@1.0.0', L('Ilości', 'Quantities')), out('view', 'Drawing2D@1.0.0', L('Rysunek', 'Drawing'))]),
  m('lighting', 'services', 'planned', L('Światło i elektryka', 'Lighting & electrical'), L('Punkty świetlne, gniazda, obwody.', 'Light points, sockets, circuits.'),
    [inp('rooms', 'RoomSet@^1', L('Pomieszczenia', 'Rooms'), { required: true, cardinality: '1' })],
    [out('quantities', 'Quantities@1.0.0', L('Ilości', 'Quantities'))]),
  m('site', 'site', 'planned', L('Działka', 'Site'), L('Granice, teren i położenie budynku.', 'Boundary, terrain and building placement.'),
    [inp('files', 'FileSet@^1', L('Mapy', 'Maps'), { cardinality: '0..n' })], [out('site', 'SitePlacement@1.0.0', L('Teren', 'Site'))]),
  m('schedule', 'money', 'ready', L('Zestawienie powierzchni', 'Schedule'), L('Tabela powierzchni i ilości do eksportu.', 'Table of areas and quantities for export.'),
    [inp('rooms', 'RoomSet@^1', L('Pomieszczenia', 'Rooms')), inp('quantities', 'Quantities@^1', L('Ilości', 'Quantities'), { cardinality: '0..n' })],
    [out('table', 'Table@1.0.0', L('Tabela', 'Table'))]),
  m('costs', 'money', 'planned', L('Przedmiar i koszty', 'Costs'), L('Ceny, budżet i porównanie ofert.', 'Prices, budget and quote comparison.'),
    [inp('quantities', 'Quantities@^1', L('Ilości', 'Quantities'), { required: true, cardinality: '1..n' }), inp('products', 'ProductRef@^1', L('Produkty', 'Products'), { cardinality: '0..n' })],
    [out('budget', 'Budget@1.0.0', L('Budżet', 'Budget'))]),
  m('sheet', 'deliverables', 'planned', L('Arkusze rysunkowe', 'Drawing sheets'), L('Arkusze PDF dla wykonawcy z przypiętymi widokami.', 'Contractor PDF sheets with pinned views.'),
    [inp('view', 'Drawing2D@^1', L('Widoki', 'Views'), { cardinality: '0..n', defaultPolicy: 'pinned' }), inp('table', 'Table@^1', L('Tabele', 'Tables'), { cardinality: '0..n', defaultPolicy: 'pinned' })],
    [out('pdf', 'PdfDocument@1.0.0', L('PDF', 'PDF'), 'job')]),
  m('decision', 'deliverables', 'planned', L('Plansza decyzji', 'Decision board'), L('Opcje, wybór i akceptacja.', 'Options, choice and approval.'),
    [inp('budget', 'Budget@^1', L('Budżet', 'Budget'))], [out('decision', 'Decision@1.0.0', L('Wybór', 'Selection'))]),
  m('library', 'library', 'basic', L('Biblioteka produktów', 'Product library'), L('Płytki, armatura i typy ścian wielokrotnego użytku.', 'Reusable tiles, fixtures and wall types.'), [],
    [out('products', 'ProductRef@1.0.0', L('Produkty', 'Products'))]),
];

function plugin(manifest: ComponentTypeManifest): ComponentTypePlugin {
  return {
    manifest,
    definition: { parts: { 'notes.yaml': { schema: z.any(), version: 1 } }, create: () => ({ 'notes.yaml': { notes: [] } }) },
    outputs: {},
    commands: [],
    ui: { editor: () => import('./DemoEditor') },
  };
}

export function createFakeRegistry(manifests: ComponentTypeManifest[] = DEMO_MANIFESTS): TypeRegistry {
  const map = new Map<string, ComponentTypePlugin>();
  const reg: TypeRegistry = {
    register: p => { map.set(p.manifest.id, p); },
    get: id => map.get(id),
    list: () => [...map.values()],
  };
  manifests.forEach(mm => reg.register(plugin(mm)));
  return reg;
}
