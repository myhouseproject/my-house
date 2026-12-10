// Interior styles (room planner feature 3, "pick a style first"): one shared, data-only list read by Furniture
// (3D colours, built-in materials, price level), Kitchen (price level) and the room start's Style step. A style is a
// palette plus a word for each material, never a product range (shop ranges come with external feeds, E35).
// Synthetic, rounded values; kept small because Furniture's scene output (boot chunk) reads the colours.

export type StyleId = 'scandinavian' | 'modern' | 'japandi' | 'industrial' | 'classic' | 'boho';
export interface InteriorStyle {
  id: StyleId;
  name: { pl: string; en: string };
  lead: { pl: string; en: string };
  /** Colours for the 3D view: floor, walls, fronts (doors of built-ins, kitchen), carcass/wood, upholstery, metal, accent. */
  palette: { floor: string; walls: string; fronts: string; wood: string; fabric: string; metal: string; accent: string };
  /** Words written to built-ins and finishes (fronts, carcass/shelves, worktop, floor, walls). */
  materials: { fronts: string; carcass: string; worktop: string; floor: string; walls: string };
  /** Multiplier for generic prices: 0.8 budget, 1 mid-range, 1.4 premium. */
  priceFactor: number;
}

export const STYLES: InteriorStyle[] = [
  { id: 'scandinavian', name: { pl: 'Skandynawski', en: 'Scandinavian' }, lead: { pl: 'Jasne drewno, biel, len', en: 'Light wood, white, linen' },
    palette: { floor: '#D8C3A0', walls: '#F5F3EE', fronts: '#FAFAF7', wood: '#D2B48C', fabric: '#C9C3B6', metal: '#2F2F2F', accent: '#7A9E9F' },
    materials: { fronts: 'White matt', carcass: 'Light oak', worktop: 'Oak', floor: 'Light oak boards', walls: 'Warm white paint' }, priceFactor: 1 },
  { id: 'modern', name: { pl: 'Nowoczesny', en: 'Modern' }, lead: { pl: 'Gładkie fronty, grafit, beton', en: 'Flat fronts, graphite, concrete' },
    palette: { floor: '#A9A49B', walls: '#ECECEA', fronts: '#3A3B3D', wood: '#8C6E54', fabric: '#6B6E73', metal: '#1C1C1C', accent: '#C27C3E' },
    materials: { fronts: 'Graphite matt', carcass: 'Walnut', worktop: 'Concrete-look quartz', floor: 'Large grey tiles', walls: 'Light grey paint' }, priceFactor: 1.15 },
  { id: 'japandi', name: { pl: 'Japandi', en: 'Japandi' }, lead: { pl: 'Spokój, naturalne drewno, beż', en: 'Calm, natural wood, beige' },
    palette: { floor: '#C8AD8A', walls: '#EDE6DA', fronts: '#D9CBB5', wood: '#9C7A55', fabric: '#BFB3A1', metal: '#3B3A36', accent: '#5E6B4F' },
    materials: { fronts: 'Beige matt', carcass: 'Natural oak', worktop: 'Light stone', floor: 'Oak boards', walls: 'Beige lime paint' }, priceFactor: 1.2 },
  { id: 'industrial', name: { pl: 'Industrialny', en: 'Industrial' }, lead: { pl: 'Cegła, czarna stal, stare drewno', en: 'Brick, black steel, old wood' },
    palette: { floor: '#6F6A64', walls: '#B5A89A', fronts: '#2B2B2B', wood: '#7A5634', fabric: '#5A4636', metal: '#151515', accent: '#A0522D' },
    materials: { fronts: 'Black steel-look', carcass: 'Reclaimed wood', worktop: 'Dark wood', floor: 'Polished concrete', walls: 'Brick and grey paint' }, priceFactor: 1 },
  { id: 'classic', name: { pl: 'Klasyczny', en: 'Classic' }, lead: { pl: 'Frezowane fronty, ciepła biel, mosiądz', en: 'Panelled fronts, warm white, brass' },
    palette: { floor: '#9B7653', walls: '#F1EBE0', fronts: '#EFE8DA', wood: '#7B5236', fabric: '#8C7B6B', metal: '#B08D57', accent: '#4A5D7A' },
    materials: { fronts: 'Cream panelled', carcass: 'Cherry', worktop: 'White marble', floor: 'Herringbone oak', walls: 'Cream paint' }, priceFactor: 1.4 },
  { id: 'boho', name: { pl: 'Boho', en: 'Boho' }, lead: { pl: 'Rattan, terakota, rośliny', en: 'Rattan, terracotta, plants' },
    palette: { floor: '#B98E64', walls: '#F2E6D6', fronts: '#E8D8C0', wood: '#B07D4F', fabric: '#C9865E', metal: '#8A6A3B', accent: '#6E8B4E' },
    materials: { fronts: 'Rattan and sand', carcass: 'Teak', worktop: 'Terracotta tiles', floor: 'Warm oak boards', walls: 'Sand paint' }, priceFactor: 0.85 },
];

export const styleById = (id: string | undefined): InteriorStyle | undefined => (id ? STYLES.find(s => s.id === id) : undefined);

/** 3D colour of a furniture material id (fronts, carcass, or a category) in a style; undefined = the type's default. */
export function styleColour(s: InteriorStyle | undefined, material: string): string | undefined {
  if (!s) return undefined;
  const p = s.palette;
  switch (material) {
    case 'fronts': return p.fronts;
    case 'carcass': case 'storage': case 'table': case 'kitchen': return p.wood;
    case 'bed': case 'seating': return p.fabric;
    case 'decor': return p.accent;
    default: return undefined;
  }
}
