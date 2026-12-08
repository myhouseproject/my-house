// Indicative U-value of a wall build-up (PN-EN ISO 6946: Rsi 0.13, Rse 0.04 m²K/W, horizontal heat flow), from
// design thermal conductivities λ looked up by material name. Names are free text (Polish default library, Catalog
// material ids, English), so the lookup goes by keywords; the first match wins and the most specific come first.
// Unknown materials are reported, never guessed: the U-value is then left out.
import type { LayerFunction } from './api';

/** U_max of an exterior wall of a heated room (t_i ≥ 16 °C), WT annex 2 since 2021 [W/(m²K)]. */
export const U_MAX_EXTERIOR_WALL = 0.2;
const RSI = 0.13, RSE = 0.04, R_AIR = 0.18;

const LAMBDA: [RegExp, number][] = [
  [/grafit|graphite|\b031\b/, 0.031],
  [/\bpir\b|\bpur\b|poliuretan/, 0.023],
  [/\bxps\b|ekstrudowan/, 0.034],
  [/\beps\b|styropian|polystyrene/, 0.04],        // 'EPS / wełna mineralna' → the worse of the two (EPS 040)
  [/welna|\bwool\b/, 0.035],
  [/beton komorkowy|gazobeton|aerated|\bbk\b/, 0.16],
  [/silikat|wapienno|sand.lime/, 0.56],
  [/szlifowany|termo|thermal block/, NaN],       // high-performance blocks: λ is product-specific, enter the product
  [/pustak ceramiczny|ceramik|porotherm|clay block/, 0.3],
  [/cegla|brick/, 0.77],
  [/zelbet|reinforced/, 2.5],
  [/beton|concrete|wylewka|screed/, 1.7],
  [/tynk gipsowy|gypsum plaster/, 0.4],
  [/cienkowarstwow|elewac|render|tynk zewn/, 0.7],
  [/tynk|plaster/, 0.82],
  [/plyta g|\bgk\b|plasterboard|drywall/, 0.25],
  [/drewn|timber|wood/, 0.13],
];

const AIR = /pustk|powietrz|szczelin|\bair\b|cavity/;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase().replace(/[-_]+/g, ' ');

/** Design λ [W/(mK)] for a material name, or undefined when it is not known. */
export function lambdaOf(material: string): number | undefined {
  const m = fold(material);
  for (const [re, v] of LAMBDA) if (re.test(m)) return Number.isNaN(v) ? undefined : v;
  return undefined;
}

export interface ThermalLayer { material: string; fn: LayerFunction; thickness_mm: number }
export interface WallU { u?: number; r?: number; missing: string[] }

/** U-value of a build-up; `missing` lists materials without a known λ (then `u` is undefined). */
export function wallU(layers: readonly ThermalLayer[]): WallU {
  const missing: string[] = [];
  let r = RSI + RSE;
  for (const l of layers) {
    if (!(l.thickness_mm > 0) || l.fn === 'membrane') continue;
    const lambda = lambdaOf(l.material);
    // an air gap is an air gap only by its material: Catalog layers without a function arrive as 'air' too
    if (l.fn === 'air' && (lambda === undefined || AIR.test(fold(l.material)))) { r += l.thickness_mm >= 25 ? R_AIR : (l.thickness_mm / 25) * R_AIR; continue; }
    if (lambda === undefined) { if (!missing.includes(l.material)) missing.push(l.material); continue; }
    r += l.thickness_mm / 1000 / lambda;
  }
  return missing.length ? { missing } : { u: Math.round((1 / r) * 1000) / 1000, r: Math.round(r * 1000) / 1000, missing };
}
