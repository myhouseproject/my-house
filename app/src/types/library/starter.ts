// "Katalog podstawowy" – the built-in starter catalogue a new Biblioteka produktów is created with (UX batch 3):
// generic interior finishes (paints, tiles, boards, panels, wallpaper, floors, ceilings, skirting) with typical sizes,
// packs and coverage, plus basic materials, wall/slab types, opening types and laying patterns. Synthetic and
// generic: no manufacturers, suppliers or house data. Prices are ORIENTATIVE examples (source says so), meant to be
// replaced by the user's own offers. "Wyczyść / zacznij od pustej" (library.clear) empties it in one undoable step.
import { DEFAULT_PATTERNS, type LibraryPart } from './model';

const SRC = 'Cena orientacyjna (przykład) – zastąp własną ofertą';
const DATE = '2026-01-01';
const price = (amount: number, unit: 'pcs' | 'm2') => [{ amount, currency: 'PLN' as const, unit, date: DATE, source: SRC }];

export const STARTER_NAME = { pl: 'Katalog podstawowy', en: 'Basic catalogue' };

/** Products of the basic catalog carry their source (ux-v2 S6e): kind 'library', provider "Basic catalog". */
const fromBasic = <T extends object>(p: T) => ({ ...p, source: { kind: 'library' as const, provider: STARTER_NAME.en.replace('catalogue', 'catalog') } });

export const starterLibrary = (): LibraryPart => ({
  revision: 1,
  products: ([
    { id: 'plytka-60x120-jasna', name: 'Płytka gres 60×120 jasna, mat', category: 'tile', finish: 'mat', colour: 'jasny beż', color: '#E6E1D6', nominal: '60×120', actual_mm: { w: 1198, h: 598 }, thickness_mm: 9, pack: { pcs: 2, m2: 1.43 },
      prices: price(119, 'm2'), assets: [], tags: ['łazienka', 'ściana', 'podłoga'], status: 'assumed' },
    { id: 'plytka-60x60-szara', name: 'Płytka gres 60×60 szara', category: 'tile', finish: 'mat', colour: 'szary', color: '#A8A6A0', nominal: '60×60', actual_mm: { w: 598, h: 598 }, thickness_mm: 9, pack: { pcs: 4, m2: 1.44 },
      prices: price(89, 'm2'), assets: [], tags: ['podłoga', 'kuchnia'], status: 'assumed' },
    { id: 'plytka-30x60-biala', name: 'Płytka ścienna 30×60 biała, połysk', category: 'tile', finish: 'połysk', colour: 'biały', color: '#F5F4F0', nominal: '30×60', actual_mm: { w: 598, h: 298 }, thickness_mm: 8, pack: { pcs: 8, m2: 1.43 },
      prices: price(69, 'm2'), assets: [], tags: ['łazienka', 'ściana'], status: 'assumed' },
    { id: 'farba-biala', name: 'Farba lateksowa, złamana biel', category: 'paint', colour: 'złamana biel', color: '#EEEAE0',
      paint: { system: 'NCS', code: 'S 0502-Y', sheen: 'deep-matt', coverage_m2_per_l: 12, coats: 2, cans_l: [10, 5, 2.5, 1], hex: '#EEEAE0' },
      prices: price(329, 'pcs'), assets: [], tags: ['ściany', 'sufit'], status: 'assumed' },
    { id: 'farba-lazienkowa', name: 'Farba łazienkowa, szarobeżowa', category: 'paint', color: '#B7B3A8',
      paint: { system: 'RAL', code: 'RAL 7044', sheen: 'satin', coverage_m2_per_l: 10, coats: 2, cans_l: [2.5, 0.9] },
      prices: price(89, 'pcs'), assets: [], tags: ['łazienka'], status: 'assumed' },
    { id: 'mikrocement-szary', name: 'Mikrocement, szary', category: 'plaster', color: '#A9A59C',
      plaster: { consumption_kg_m2: 2.2, bag_kg: 20, layers: 3, thickness_mm: 3, sealer_m2_per_l: 8 },
      prices: price(260, 'pcs'), assets: [], tags: ['łazienka', 'ściana'], status: 'assumed' },
    { id: 'tapeta-flizelinowa', name: 'Tapeta flizelinowa, wzór', category: 'wallpaper', color: '#D8D2C2',
      wallpaper: { roll_width_mm: 530, roll_length_m: 10.05, repeat_mm: 640, match: 'offset' },
      prices: price(249, 'pcs'), assets: [], tags: ['sypialnia'], status: 'assumed' },
    { id: 'lamele-dab', name: 'Lamele ścienne, dąb', category: 'panel', color: '#B08A5E',
      panel: { module_width_mm: 300, length_mm: 2700, gap_mm: 0, depth_mm: 21, orientation: 'vertical' }, pack: { pcs: 4 },
      prices: price(189, 'pcs'), assets: [], tags: ['salon'], status: 'assumed' },
    { id: 'deska-warstwowa-dab', name: 'Deska warstwowa, dąb', category: 'board', color: '#C49A6C', thickness_mm: 14,
      board: { length_mm: 2200, width_mm: 190, layouts: ['straight', 'brick'], click: true }, pack: { pcs: 6, m2: 2.508 },
      prices: price(239, 'm2'), assets: [], tags: ['podłoga'], status: 'assumed' },
    { id: 'panele-winylowe-jodelka', name: 'Panele winylowe LVT, jodełka', category: 'board', color: '#B9946A', thickness_mm: 5,
      board: { length_mm: 630, width_mm: 126, layouts: ['herringbone'], click: true, wear_class: '33' }, pack: { pcs: 24, m2: 1.905 },
      prices: price(159, 'm2'), assets: [], tags: ['podłoga', 'kuchnia'], status: 'assumed' },
    { id: 'wykladzina-bezowa', name: 'Wykładzina dywanowa, beżowa', category: 'carpet', color: '#CBBFA8', carpet: { roll_width_mm: 4000, pile: 'pętelka' },
      prices: price(79, 'm2'), assets: [], tags: ['sypialnia'], status: 'assumed' },
    { id: 'sufit-gk-h2', name: 'Sufit podwieszany, płyta g-k H2', category: 'ceiling', color: '#F4F2EE',
      ceiling: { board_mm: [1200, 2600], profile_system: 'CD60/UD27', grid_mm: [400, 1000], profile_m_per_m2: 3.2 },
      prices: price(34, 'pcs'), assets: [], tags: ['łazienka', 'sufit'], status: 'assumed' },
    { id: 'listwa-mdf-10', name: 'Listwa przypodłogowa MDF 10 cm, biała', category: 'trim', color: '#FFFFFF',
      trim: { profile: 'prosta, biała, MDF', piece_length_mm: 2400, height_mm: 100 },
      prices: price(39, 'pcs'), assets: [], tags: ['podłoga'], status: 'assumed' },
  ] as LibraryPart["products"]).map(fromBasic),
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
  symbols: [],
  templates: [{ id: 'sypialnia-podstawowa', name: 'Sypialnia – wykończenia podstawowe', kind: 'finish', description: 'Tapeta, farba, wykładzina, listwy', products: ['tapeta-flizelinowa', 'farba-biala', 'wykladzina-bezowa', 'listwa-mdf-10'] }],
  patterns: DEFAULT_PATTERNS.map(p => ({ ...p })),
});
