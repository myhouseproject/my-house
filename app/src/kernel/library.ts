// Default type library (E31-F01-S03, E11-F02-S01): Polish wall assemblies, slab types and door/window types
// with nominal (leaf/frame) and structural opening sizes. Layers run from side −1 to side +1; exterior types
// have the room on side −1 – the mirrored variant of any type is addressed as '<id>~'.
import type { Layer, LayerFunction, WallType } from './api';

const L = (name: string, material: string, t: number, fn: LayerFunction): Layer => ({ name, material, thickness: { value: t, status: 'project' }, fn });
const plaster = (t = 15) => L('tynk wewnętrzny', 'tynk gipsowy', t, 'finish');
const render = (t = 5) => L('tynk zewnętrzny', 'tynk cienkowarstwowy', t, 'finish');

export const DEFAULT_WALL_TYPES: WallType[] = [
  // default exterior type (architect review B4): 24 cm masonry + 20 cm insulation (current thermal requirements)
  { id: 'ZW-SIL24-EPS20', name: 'Ściana zewnętrzna 24 + 20 cm EPS (silikat/ceramika 24 + EPS/wełna 20 + tynk)', priority: 30, layers: [plaster(), L('mur', 'silikat', 240, 'core'), L('ocieplenie', 'styropian EPS / wełna mineralna', 200, 'insulation'), render()] },
  { id: 'ZW-SIL24-EPS15', name: 'Ściana zewnętrzna: silikat 24 cm + styropian 15 cm', priority: 30, layers: [plaster(), L('mur', 'silikat', 240, 'core'), L('ocieplenie', 'styropian EPS', 150, 'insulation'), render()] },
  { id: 'ZW-CER25-EPS15', name: 'Ściana zewnętrzna: ceramika 25 cm + styropian 15 cm', priority: 30, layers: [plaster(), L('mur', 'pustak ceramiczny', 250, 'core'), L('ocieplenie', 'styropian EPS', 150, 'insulation'), render()] },
  { id: 'ZW-GAZ24-EPS12', name: 'Ściana zewnętrzna: gazobeton 24 cm + styropian 12 cm', priority: 30, layers: [plaster(), L('mur', 'beton komórkowy', 240, 'core'), L('ocieplenie', 'styropian EPS', 120, 'insulation'), render()] },
  { id: 'ZW-CER25-MW15', name: 'Ściana zewnętrzna: ceramika 25 cm + wełna 15 cm', priority: 30, layers: [plaster(), L('mur', 'pustak ceramiczny', 250, 'core'), L('ocieplenie', 'wełna mineralna', 150, 'insulation'), render()] },
  { id: 'ZW-CER44', name: 'Ściana zewnętrzna jednowarstwowa: ceramika 44 cm', priority: 30, layers: [plaster(), L('mur', 'pustak ceramiczny szlifowany', 440, 'core'), render(15)] },
  { id: 'WN-SIL18', name: 'Ściana wewnętrzna nośna: silikat 18 cm', priority: 20, layers: [plaster(), L('mur', 'silikat', 180, 'core'), plaster()] },
  { id: 'WN-CER25', name: 'Ściana wewnętrzna nośna: ceramika 25 cm', priority: 20, layers: [plaster(), L('mur', 'pustak ceramiczny', 250, 'core'), plaster()] },
  { id: 'WN-GAZ24', name: 'Ściana wewnętrzna nośna: gazobeton 24 cm', priority: 20, layers: [plaster(), L('mur', 'beton komórkowy', 240, 'core'), plaster()] },
  { id: 'DZ-12', name: 'Ściana działowa 12 cm (cegła/silikat)', priority: 10, layers: [plaster(), L('mur', 'silikat', 120, 'core'), plaster()] },
  { id: 'DZ-10', name: 'Ściana działowa 10 cm (gazobeton)', priority: 10, layers: [plaster(), L('mur', 'beton komórkowy', 100, 'core'), plaster()] },
  { id: 'DZ-GK100', name: 'Ściana działowa g-k 100 mm (CW75 + wełna)', priority: 10, layers: [L('płyta g-k', 'płyta gipsowo-kartonowa', 12.5, 'finish'), L('stelaż', 'profil CW75 + wełna mineralna', 75, 'core'), L('płyta g-k', 'płyta gipsowo-kartonowa', 12.5, 'finish')] },
];

export interface SlabTypeDef { id: string; name: string; layers: { material: string; thickness_mm: number; fn: LayerFunction }[] }
export const DEFAULT_SLAB_TYPES: SlabTypeDef[] = [
  { id: 'STROP-ZB20', name: 'Strop żelbetowy 20 cm', layers: [{ material: 'tynk', thickness_mm: 10, fn: 'finish' }, { material: 'żelbet C25/30', thickness_mm: 200, fn: 'core' }, { material: 'styropian akustyczny', thickness_mm: 30, fn: 'insulation' }, { material: 'wylewka', thickness_mm: 50, fn: 'finish' }] },
  { id: 'STROP-TERIVA24', name: 'Strop gęstożebrowy Teriva 24 cm', layers: [{ material: 'tynk', thickness_mm: 10, fn: 'finish' }, { material: 'Teriva', thickness_mm: 240, fn: 'core' }, { material: 'wylewka', thickness_mm: 50, fn: 'finish' }] },
  { id: 'POSADZKA-GRUNT', name: 'Podłoga na gruncie', layers: [{ material: 'chudy beton', thickness_mm: 100, fn: 'core' }, { material: 'styropian EPS 100', thickness_mm: 150, fn: 'insulation' }, { material: 'wylewka', thickness_mm: 60, fn: 'finish' }] },
];

/** Door/window types: nominal = leaf or frame size, structural = opening in the wall (otwór w murze). */
export interface OpeningTypeDef {
  id: string; kind: 'door' | 'window'; name: string; nominal: { width_mm: number; height_mm: number }; structural: { width_mm: number; height_mm: number }; product?: string; ordered?: boolean;
  /** door leaf: 'none' = no swing (garage / overhead / sliding door); default: a hinged leaf. */
  swing?: 'L' | 'R' | 'none';
}
export const DEFAULT_OPENING_TYPES: OpeningTypeDef[] = [
  { id: 'DRZWI-70', kind: 'door', name: 'Drzwi wewnętrzne 70', nominal: { width_mm: 700, height_mm: 2000 }, structural: { width_mm: 800, height_mm: 2070 } },
  { id: 'DRZWI-80', kind: 'door', name: 'Drzwi wewnętrzne 80', nominal: { width_mm: 800, height_mm: 2000 }, structural: { width_mm: 900, height_mm: 2070 } },
  { id: 'DRZWI-90', kind: 'door', name: 'Drzwi wewnętrzne 90', nominal: { width_mm: 900, height_mm: 2000 }, structural: { width_mm: 1000, height_mm: 2070 } },
  { id: 'DRZWI-ZEWN-100', kind: 'door', name: 'Drzwi zewnętrzne 100', nominal: { width_mm: 1000, height_mm: 2100 }, structural: { width_mm: 1100, height_mm: 2150 } },
  { id: 'DRZWI-WEJ-110', kind: 'door', name: 'Drzwi wejściowe 110', nominal: { width_mm: 1100, height_mm: 2100 }, structural: { width_mm: 1200, height_mm: 2150 } },
  // garage doors: WT 2026 §100 pkt 2 asks for ≥ 2,60 × 2,00 m in the clear – the smallest preset meets it (the opening
  // as drawn is the clear width of a sectional/up-and-over door)
  { id: 'BRAMA-2600x2120', kind: 'door', name: 'Brama garażowa 260 × 212', nominal: { width_mm: 2600, height_mm: 2120 }, structural: { width_mm: 2600, height_mm: 2120 }, swing: 'none' },
  { id: 'BRAMA-3000x2120', kind: 'door', name: 'Brama garażowa 300 × 212', nominal: { width_mm: 3000, height_mm: 2120 }, structural: { width_mm: 3000, height_mm: 2120 }, swing: 'none' },
  { id: 'OKNO-900x1500', kind: 'window', name: 'Okno 90 × 150', nominal: { width_mm: 865, height_mm: 1465 }, structural: { width_mm: 900, height_mm: 1500 } },
  { id: 'OKNO-1200x1500', kind: 'window', name: 'Okno 120 × 150', nominal: { width_mm: 1165, height_mm: 1465 }, structural: { width_mm: 1200, height_mm: 1500 } },
  { id: 'OKNO-1500x1500', kind: 'window', name: 'Okno 150 × 150', nominal: { width_mm: 1465, height_mm: 1465 }, structural: { width_mm: 1500, height_mm: 1500 } },
  { id: 'OKNO-TARAS-2400x2200', kind: 'window', name: 'Drzwi tarasowe 240 × 220', nominal: { width_mm: 2365, height_mm: 2165 }, structural: { width_mm: 2400, height_mm: 2200 } },
];

/** A single-core type for a migrated thickness (document/2 walls carry only a core thickness). */
export function coreType(kind: string, thickness: number): WallType {
  const t = Math.round(thickness * 10) / 10;
  const priority = kind === 'partition' ? 10 : 20;
  return { id: `RDZEN-${kind === 'partition' ? 'DZ' : 'MUR'}-${String(t).replace('.', ',')}`, name: `Rdzeń ${String(t).replace('.', ',')} mm (z migracji)`, priority, layers: [{ name: 'rdzeń', material: 'mur', thickness: { value: t, status: 'project' }, fn: 'core' }] };
}

/** '<id>~' = the type mirrored (layers reversed). */
export function lookupType(types: Map<string, WallType>, id: string): WallType | undefined {
  const t = types.get(id);
  if (t || !id.endsWith('~')) return t;
  const base = types.get(id.slice(0, -1));
  return base ? { ...base, id, name: `${base.name} (odwrócona)`, layers: [...base.layers].reverse() } : undefined;
}

/** English name for a default-library name that older projects stored in Polish – EXACT default names only (a user's
 *  own label such as "Drzwi do łazienki" is never touched). For display and print; outputs keep the stored text so
 *  pinned consumers see no change (acceptance-5 review). "<default name> (odwrócona)" → "<English> (mirrored)". */
const PL_DEFAULT_NAMES: Record<string, string> = {
  'Ściana zewnętrzna 24 + 20 cm EPS (silikat/ceramika 24 + EPS/wełna 20 + tynk)': 'Exterior wall 24 + 20 cm EPS (sand-lime/clay 24 + EPS/wool 20 + render)',
  'Ściana zewnętrzna: silikat 24 cm + styropian 15 cm': 'Exterior wall: sand-lime 24 cm + EPS 15 cm',
  'Ściana zewnętrzna: ceramika 25 cm + styropian 15 cm': 'Exterior wall: clay block 25 cm + EPS 15 cm',
  'Ściana zewnętrzna: gazobeton 24 cm + styropian 12 cm': 'Exterior wall: aerated concrete 24 cm + EPS 12 cm',
  'Ściana zewnętrzna: ceramika 25 cm + wełna 15 cm': 'Exterior wall: clay block 25 cm + mineral wool 15 cm',
  'Ściana zewnętrzna jednowarstwowa: ceramika 44 cm': 'Exterior wall, single layer: clay block 44 cm',
  'Ściana wewnętrzna nośna: silikat 18 cm': 'Load-bearing interior wall: sand-lime 18 cm',
  'Ściana wewnętrzna nośna: ceramika 25 cm': 'Load-bearing interior wall: clay block 25 cm',
  'Ściana wewnętrzna nośna: gazobeton 24 cm': 'Load-bearing interior wall: aerated concrete 24 cm',
  'Ściana działowa 12 cm (cegła/silikat)': 'Partition 12 cm (brick/sand-lime)',
  'Ściana działowa 10 cm (gazobeton)': 'Partition 10 cm (aerated concrete)',
  'Ściana działowa g-k 100 mm (CW75 + wełna)': 'Plasterboard partition 100 mm (CW75 + wool)',
  'Drzwi wewnętrzne 70': 'Interior door 70', 'Drzwi wewnętrzne 80': 'Interior door 80', 'Drzwi wewnętrzne 90': 'Interior door 90',
  'Drzwi zewnętrzne 100': 'Exterior door 100', 'Drzwi wejściowe 110': 'Entrance door 110',
  'Brama garażowa 260 × 212': 'Garage door 260 × 212', 'Brama garażowa 300 × 212': 'Garage door 300 × 212',
  'Okno 90 × 150': 'Window 90 × 150', 'Okno 120 × 150': 'Window 120 × 150', 'Okno 150 × 150': 'Window 150 × 150',
  'Drzwi tarasowe 240 × 220': 'Terrace door 240 × 220',
};
export function englishLibraryName(name: string): string {
  if (PL_DEFAULT_NAMES[name]) return PL_DEFAULT_NAMES[name];
  const m = name.match(/^(.*) \(odwrócona\)$/);
  if (m && (PL_DEFAULT_NAMES[m[1]] || DEFAULT_WALL_TYPES.some(t => t.name === m[1]))) return `${PL_DEFAULT_NAMES[m[1]] ?? m[1]} (mirrored)`;
  const core = name.match(/^Rdzeń (.*) mm \(z migracji\)$/);
  return core ? `Core ${core[1]} mm (migrated)` : name;
}

/** Whether a name is EXACTLY a default-library name, Polish or English (acceptance-5 review: only these – and a bare
 *  size form – are renamed from the current size; any other text is the user's own name). */
export function isDefaultLibraryName(name: string): boolean {
  return name in PL_DEFAULT_NAMES || Object.values(PL_DEFAULT_NAMES).includes(name);
}
