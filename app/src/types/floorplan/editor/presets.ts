// Default wall types and door/window presets for the authoring tools (until the TypeLibrary / product library
// is connected – E31). Generic construction values, not data of any real house.
import type { OpeningPreset, WallTypePreset } from './tools/context';

export const WALL_TYPES: WallTypePreset[] = [
  { id: 'ext-44', name: { pl: 'Ściana zewnętrzna 44 cm (ocieplona)', en: 'Exterior wall 44 cm (insulated)' }, kind: 'exterior', thickness: 440, priority: 30,
    layers: [{ name: 'tynk wewn.', material: 'tynk gipsowy', thickness: 15, fn: 'finish' }, { name: 'mur', material: 'pustak ceramiczny', thickness: 250, fn: 'core' }, { name: 'ocieplenie', material: 'EPS', thickness: 160, fn: 'insulation' }, { name: 'tynk zewn.', material: 'tynk cienkowarstwowy', thickness: 15, fn: 'finish' }] },
  { id: 'str-24', name: { pl: 'Ściana nośna 24 cm', en: 'Load-bearing wall 24 cm' }, kind: 'structural', thickness: 270, priority: 20,
    layers: [{ name: 'tynk', material: 'tynk gipsowy', thickness: 15, fn: 'finish' }, { name: 'mur', material: 'silikat', thickness: 240, fn: 'core' }, { name: 'tynk', material: 'tynk gipsowy', thickness: 15, fn: 'finish' }] },
  { id: 'part-12', name: { pl: 'Ścianka działowa 12 cm', en: 'Partition 12 cm' }, kind: 'partition', thickness: 150, priority: 10,
    layers: [{ name: 'tynk', material: 'tynk gipsowy', thickness: 15, fn: 'finish' }, { name: 'mur', material: 'silikat', thickness: 120, fn: 'core' }, { name: 'tynk', material: 'tynk gipsowy', thickness: 15, fn: 'finish' }] },
  { id: 'part-gk-10', name: { pl: 'Ścianka GK 10 cm', en: 'Drywall partition 10 cm' }, kind: 'partition', thickness: 100, priority: 10,
    layers: [{ name: 'płyta GK', material: 'płyta g-k', thickness: 12.5, fn: 'finish' }, { name: 'stelaż + wełna', material: 'CW 75 + wełna', thickness: 75, fn: 'core' }, { name: 'płyta GK', material: 'płyta g-k', thickness: 12.5, fn: 'finish' }] },
];

export const OPENING_PRESETS: OpeningPreset[] = [
  { id: 'door-80', name: { pl: 'Drzwi 80 × 205', en: 'Door 80 × 205' }, kind: 'door', width: 900, sill: 0, head: 2080, swing: 'L' },
  { id: 'door-90', name: { pl: 'Drzwi 90 × 205', en: 'Door 90 × 205' }, kind: 'door', width: 1000, sill: 0, head: 2080, swing: 'L' },
  { id: 'door-ext-100', name: { pl: 'Drzwi wejściowe 100 × 210', en: 'Entrance door 100 × 210' }, kind: 'door', width: 1100, sill: 0, head: 2150, swing: 'R' },
  { id: 'win-120', name: { pl: 'Okno 120 × 150', en: 'Window 120 × 150' }, kind: 'window', width: 1200, sill: 850, head: 2350 },
  { id: 'win-90', name: { pl: 'Okno 90 × 120', en: 'Window 90 × 120' }, kind: 'window', width: 900, sill: 900, head: 2100 },
  { id: 'win-balcony', name: { pl: 'Okno balkonowe 90 × 220', en: 'Balcony door 90 × 220' }, kind: 'window', width: 900, sill: 0, head: 2200 },
  { id: 'passage-90', name: { pl: 'Przejście 90 cm', en: 'Passage 90 cm' }, kind: 'passage', width: 900, sill: 0, head: 2100 },
  { id: 'niche-60', name: { pl: 'Wnęka 60 cm', en: 'Niche 60 cm' }, kind: 'niche', width: 600, sill: 900, head: 2000 },
];
