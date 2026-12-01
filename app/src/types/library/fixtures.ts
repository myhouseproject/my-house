// Synthetic demo library (no real products, prices or suppliers – owner decision: no house data in the repo).
// The real shortlist is imported from outside the repo with scripts/import-legacy-library.ts.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import { DEFAULT_PATTERNS, type LibraryPart } from './model';

export const DEMO_LIBRARY: LibraryPart = {
  revision: 3,
  products: [
    { id: 'demo-marmur-120x60', name: 'Demo Marmur Biały 120×60 mat', category: 'tile', manufacturer: 'Ceramika Demo', collection: 'Marmur Demo', supplier: 'Hurtownia Przykład',
      finish: 'mat', colour: 'biały z szarym użyleniem', nominal: '120×60', actual_mm: { w: 1198, h: 598 }, thickness_mm: 8, pack: { pcs: 2, m2: 1.43 },
      prices: [{ amount: 119, currency: 'PLN', unit: 'm2', date: '2026-01-10', source: 'Cennik demo 01/2026', supplier: 'Hurtownia Przykład', vat: true },
        { amount: 109, currency: 'PLN', unit: 'm2', date: '2026-02-20', source: 'Oferta demo nr 7', supplier: 'Hurtownia Przykład', vat: true }],
      assets: [], tags: ['łazienka', 'ściana', 'podłoga'], status: 'project' },
    { id: 'demo-marmur-120x120', name: 'Demo Marmur Biały 120×120 poler', category: 'tile', manufacturer: 'Ceramika Demo', collection: 'Marmur Demo', supplier: 'Hurtownia Przykład',
      finish: 'poler', nominal: '120×120', actual_mm: { w: 1198, h: 1198 }, thickness_mm: 6, pack: { pcs: 1, m2: 1.44 },
      prices: [{ amount: 189, currency: 'PLN', unit: 'm2', date: '2026-02-20', source: 'Oferta demo nr 7', vat: true }], assets: [], tags: ['łazienka', 'podłoga'], status: 'project' },
    { id: 'demo-slab-120x280', name: 'Demo Spiek 120×280', category: 'tile', manufacturer: 'Spieki Demo', nominal: '120×280', actual_mm: { w: 1198, h: 2798 }, thickness_mm: 6, pack: { pcs: 1, m2: 3.35 },
      prices: [{ amount: 1450, currency: 'PLN', unit: 'pcs', date: '2026-02-01', source: 'Zapytanie demo', vat: true }], assets: [], tags: ['wielki format'], status: 'assumed' },
    { id: 'demo-bateria-umyw', name: 'Bateria umywalkowa demo, mosiądz', category: 'fixture', manufacturer: 'Armatura Demo', sku: 'AD-100-BR', finish: 'PVD', colour: 'mosiądz szczotkowany',
      size_mm: { w: 50, d: 170, h: 305 }, prices: [{ amount: 899, currency: 'PLN', unit: 'pcs', date: '2026-01-20', source: 'Potwierdzenie zamówienia demo', status: 'ordered' }],
      assets: [], tags: ['łazienka'], status: 'ordered' },
    { id: 'demo-wanna-180', name: 'Wanna wolnostojąca demo 180×80', category: 'fixture', manufacturer: 'Sanitariaty Demo', sku: 'SD-180', size_mm: { w: 1800, d: 800, h: 640 },
      prices: [{ amount: 3200, currency: 'PLN', unit: 'pcs', date: '2026-01-20', source: 'Potwierdzenie zamówienia demo', status: 'ordered' }], assets: [{ kind: 'model', blob: 'blobs/demo/wanna.glb' }, { kind: 'datasheet', blob: 'blobs/demo/wanna-karta.pdf', name: 'karta techniczna.pdf' }], tags: ['łazienka'], status: 'ordered',
      geometry: { blob: 'blobs/demo/wanna.glb', format: 'glb', bbox_m: { min: [-0.9, 0, -0.4], max: [0.9, 0.64, 0.4] }, footprint_mm: [[-900, -300], [-600, -400], [600, -400], [900, -300], [900, 300], [600, 400], [-600, 400], [-900, 300]], triangles: 4800 } },
    { id: 'demo-szafka-80', name: 'Szafka podumywalkowa demo 80', category: 'furniture', size_mm: { w: 800, d: 460, h: 500 }, prices: [], assets: [], tags: ['łazienka'], status: 'assumed' },
    // one synthetic sample per interior finish kind (owner priority: every finish, not only tiles)
    { id: 'demo-farba-biala', name: 'Farba lateksowa demo, złamana biel', category: 'paint', manufacturer: 'Farby Demo', colour: 'złamana biel', color: '#EEEAE0',
      paint: { system: 'NCS', code: 'S 0502-Y', sheen: 'deep-matt', coverage_m2_per_l: 12, coats: 2, cans_l: [10, 5, 2.5, 1], hex: '#EEEAE0' },
      prices: [{ amount: 329, currency: 'PLN', unit: 'pcs', date: '2026-02-10', source: 'Cennik demo – puszka 10 l' }], assets: [], tags: ['ściany', 'sufit'], status: 'project' },
    { id: 'demo-farba-lazienka', name: 'Farba łazienkowa demo RAL 7044', category: 'paint', manufacturer: 'Farby Demo', color: '#B7B3A8',
      paint: { system: 'RAL', code: 'RAL 7044', sheen: 'satin', coverage_m2_per_l: 10, coats: 2, cans_l: [2.5, 0.9] },
      prices: [{ amount: 89, currency: 'PLN', unit: 'pcs', date: '2026-02-10', source: 'Cennik demo – puszka 2,5 l' }], assets: [], tags: ['łazienka'], status: 'assumed' },
    { id: 'demo-mikrocement', name: 'Mikrocement demo, szary', category: 'plaster', manufacturer: 'Posadzki Demo', color: '#A9A59C',
      plaster: { consumption_kg_m2: 2.2, bag_kg: 20, layers: 3, thickness_mm: 3, sealer_m2_per_l: 8 },
      prices: [{ amount: 260, currency: 'PLN', unit: 'pcs', date: '2026-02-12', source: 'Oferta demo – worek 20 kg' }], assets: [], tags: ['łazienka', 'ściana'], status: 'project' },
    { id: 'demo-tapeta-zurawie', name: 'Tapeta demo „żurawie”', category: 'wallpaper', manufacturer: 'Tapety Demo', color: '#D8D2C2',
      wallpaper: { roll_width_mm: 530, roll_length_m: 10.05, repeat_mm: 640, match: 'offset' },
      prices: [{ amount: 249, currency: 'PLN', unit: 'pcs', date: '2026-02-01', source: 'Sklep demo – rolka' }], assets: [], tags: ['sypialnia'], status: 'project' },
    { id: 'demo-lamele-dab', name: 'Lamele ścienne demo, dąb', category: 'panel', manufacturer: 'Lamele Demo', color: '#B08A5E',
      panel: { module_width_mm: 300, length_mm: 2700, gap_mm: 0, depth_mm: 21, orientation: 'vertical' }, pack: { pcs: 4 },
      prices: [{ amount: 189, currency: 'PLN', unit: 'pcs', date: '2026-02-05', source: 'Sklep demo – sztuka' }], assets: [], tags: ['salon'], status: 'project' },
    { id: 'demo-deska-dab', name: 'Deska warstwowa demo, dąb', category: 'board', manufacturer: 'Podłogi Demo', color: '#C49A6C', thickness_mm: 14,
      board: { length_mm: 2200, width_mm: 190, layouts: ['straight', 'brick'], click: true }, pack: { pcs: 6, m2: 2.508 },
      prices: [{ amount: 239, currency: 'PLN', unit: 'm2', date: '2026-02-05', source: 'Cennik demo' }], assets: [], tags: ['podłoga'], status: 'project' },
    { id: 'demo-lvt-jodelka', name: 'Panele winylowe LVT demo, jodełka', category: 'board', manufacturer: 'Podłogi Demo', color: '#B9946A', thickness_mm: 5,
      board: { length_mm: 630, width_mm: 126, layouts: ['herringbone'], click: true, wear_class: '33' }, pack: { pcs: 24, m2: 1.905 },
      prices: [{ amount: 159, currency: 'PLN', unit: 'm2', date: '2026-02-05', source: 'Cennik demo' }], assets: [], tags: ['podłoga', 'kuchnia'], status: 'assumed' },
    { id: 'demo-wykladzina', name: 'Wykładzina demo, beżowa', category: 'carpet', manufacturer: 'Wykładziny Demo', color: '#CBBFA8', carpet: { roll_width_mm: 4000, pile: 'pętelka' },
      prices: [{ amount: 79, currency: 'PLN', unit: 'm2', date: '2026-02-05', source: 'Sklep demo' }], assets: [], tags: ['sypialnia'], status: 'assumed' },
    { id: 'demo-marmur-plyty', name: 'Marmur naturalny demo, płyty 60×30', category: 'stone', manufacturer: 'Kamieniarz Demo', color: '#E9E6E0', actual_mm: { w: 600, h: 300 }, thickness_mm: 10,
      stone: { type: 'marble', sealing: true }, pack: { pcs: 10, m2: 1.8 },
      prices: [{ amount: 420, currency: 'PLN', unit: 'm2', date: '2026-02-05', source: 'Oferta demo' }], assets: [], tags: ['łazienka'], status: 'assumed' },
    { id: 'demo-sufit-gk', name: 'Sufit podwieszany demo, płyta g-k H2', category: 'ceiling', manufacturer: 'Sufity Demo', color: '#F4F2EE',
      ceiling: { board_mm: [1200, 2600], profile_system: 'CD60/UD27', grid_mm: [400, 1000], profile_m_per_m2: 3.2 },
      prices: [{ amount: 34, currency: 'PLN', unit: 'pcs', date: '2026-02-05', source: 'Skład demo – płyta' }], assets: [], tags: ['łazienka', 'sufit'], status: 'project' },
    { id: 'demo-listwa-mdf', name: 'Listwa przypodłogowa demo MDF 10 cm', category: 'trim', manufacturer: 'Listwy Demo', color: '#FFFFFF',
      trim: { profile: 'prosta, biała, MDF', piece_length_mm: 2400, height_mm: 100 },
      prices: [{ amount: 39, currency: 'PLN', unit: 'pcs', date: '2026-02-05', source: 'Sklep demo – sztuka 2,4 m' }], assets: [], tags: ['podłoga'], status: 'project' },
  ],
  materials: [
    { id: 'beton-komorkowy', name: 'Beton komórkowy 600', kind: 'masonry', lambda: 0.16, density: 600 },
    { id: 'welna-mineralna', name: 'Wełna mineralna', kind: 'insulation', lambda: 0.035, density: 30 },
    { id: 'plyta-gk-h2', name: 'Płyta g-k impregnowana', kind: 'board', density: 750 },
  ],
  assemblies: [
    { id: 'sciana-24', kind: 'wall', name: 'Ściana nośna 24 cm', layers: [{ material: 'tynk', thickness_mm: 15, function: 'finish' }, { material: 'beton-komorkowy', thickness_mm: 240, function: 'structure' }, { material: 'tynk', thickness_mm: 15, function: 'finish' }] },
    { id: 'scianka-gk-10', kind: 'wall', name: 'Ścianka g-k 10 cm', layers: [{ material: 'plyta-gk-h2', thickness_mm: 12.5, function: 'finish' }, { material: 'welna-mineralna', thickness_mm: 75, function: 'insulation' }, { material: 'plyta-gk-h2', thickness_mm: 12.5, function: 'finish' }] },
    { id: 'strop-20', kind: 'slab', name: 'Strop żelbetowy 20 cm', layers: [{ material: 'zelbet', thickness_mm: 200, function: 'structure' }] },
  ],
  openingTypes: [
    { id: 'drzwi-80', kind: 'door', name: 'Drzwi wewnętrzne 80', nominal: { width_mm: 800, height_mm: 2000 }, structural: { width_mm: 900, height_mm: 2060 } },
    { id: 'okno-120x150', kind: 'window', name: 'Okno 120×150', nominal: { width_mm: 1200, height_mm: 1500 } },
  ],
  symbols: [{ id: 'sym-demo-wanna-180', name: 'Wanna wolnostojąca demo 180×80', footprint_mm: [[-900, -300], [-600, -400], [600, -400], [900, -300], [900, 300], [600, 400], [-600, 400], [-900, 300]], product: 'demo-wanna-180' }],
  templates: [{ id: 'sypialnia-demo', name: 'Sypialnia – wykończenia demo', kind: 'finish', description: 'Tapeta, farba, wykładzina, listwy', products: ['demo-tapeta-zurawie', 'demo-farba-biala', 'demo-wykladzina', 'demo-listwa-mdf'] }, { id: 'lazienka-marmur', name: 'Łazienka – marmur demo', kind: 'finish', description: 'Ściany 120×60, podłoga 120×120, armatura mosiężna', products: ['demo-marmur-120x60', 'demo-marmur-120x120', 'demo-bateria-umyw', 'demo-wanna-180'] }],
  patterns: DEFAULT_PATTERNS.map(p => ({ ...p })),
};

export function libraryComponent(plugin: ComponentTypePlugin, id: string, lib: LibraryPart): LoadedComponent {
  return {
    component: {
      schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Biblioteka',
      parts: partRefs(plugin), settings: {}, connectors: [],
      lifecycle: { created: { at: '2026-01-10T10:00:00Z', by: 'owner' }, modified: { at: '2026-01-10T10:00:00Z', by: 'owner' } },
    },
    parts: { 'library.yaml': lib as unknown as Json },
  };
}

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'demo library', component: libraryComponent(plugin, 'lib', DEMO_LIBRARY), inputs: {} },
    { name: 'empty library', component: libraryComponent(plugin, 'lib-empty', { revision: 0, products: [], materials: [], assemblies: [], openingTypes: [], symbols: [], templates: [], patterns: [] }), inputs: {},
      expected: { types: { wallTypes: [], slabTypes: [], openingTypes: [] }, patterns: { patterns: [] } } },
  ],
});
