// Wall and slab build-ups ("Typy przegród"): layer functions in construction language, typical Polish materials with
// design thermal conductivities, total thickness and an indicative U-value (PN-EN ISO 6946 surface resistances).
// Pure – used by the editor and tested. The published TypeLibrary carries only material/thickness/function.
import type { Assembly, Material } from './model';
import { assemblyUse, assemblyUseOf } from './use';
export { assemblyUse, assemblyUseOf };

export type LayerFn = 'structure' | 'insulation' | 'finish' | 'membrane' | 'other';
/** UI order and Polish labels; 'other' is an air layer / cavity ("pustka"), read by the floor plan as 'air'. */
export const LAYER_FN: { id: LayerFn; pl: string; en: string }[] = [
  { id: 'structure', pl: 'konstrukcja', en: 'structure' }, { id: 'insulation', pl: 'izolacja', en: 'insulation' },
  { id: 'finish', pl: 'wykończenie', en: 'finish' }, { id: 'membrane', pl: 'membrana / folia', en: 'membrane' }, { id: 'other', pl: 'pustka (powietrze)', en: 'cavity (air)' },
];

/** Typical materials (design λ in W/(m·K), indicative values from manufacturers' declarations / PN-EN ISO 10456).
 *  Offered next to the library's own materials; choosing one adds it to the library. */
export const COMMON_MATERIALS: Material[] = [
  { id: 'silikat', name: 'Bloczek wapienno-piaskowy (silikat)', kind: 'masonry', lambda: 0.56, density: 1800 },
  { id: 'beton-komorkowy', name: 'Beton komórkowy 600', kind: 'masonry', lambda: 0.16, density: 600 },
  { id: 'ceramika-poryzowana', name: 'Pustak ceramiczny poryzowany', kind: 'masonry', lambda: 0.3, density: 800 },
  { id: 'cegla-pelna', name: 'Cegła pełna', kind: 'masonry', lambda: 0.77, density: 1800 },
  { id: 'zelbet', name: 'Żelbet', kind: 'concrete', lambda: 2.5, density: 2500 },
  { id: 'beton', name: 'Beton (wylewka)', kind: 'concrete', lambda: 1.7, density: 2200 },
  { id: 'eps', name: 'Styropian EPS 040', kind: 'insulation', lambda: 0.04, density: 15 },
  { id: 'eps-grafit', name: 'Styropian grafitowy EPS 031', kind: 'insulation', lambda: 0.031, density: 15 },
  { id: 'xps', name: 'Polistyren ekstrudowany XPS', kind: 'insulation', lambda: 0.034, density: 30 },
  { id: 'welna-mineralna', name: 'Wełna mineralna', kind: 'insulation', lambda: 0.035, density: 30 },
  { id: 'tynk-cw', name: 'Tynk cementowo-wapienny', kind: 'finish', lambda: 0.82, density: 1850 },
  { id: 'tynk-gipsowy', name: 'Tynk gipsowy', kind: 'finish', lambda: 0.4, density: 1000 },
  { id: 'tynk-cienkowarstwowy', name: 'Tynk cienkowarstwowy (elewacja)', kind: 'finish', lambda: 0.7, density: 1700 },
  { id: 'plyta-gk', name: 'Płyta gipsowo-kartonowa', kind: 'board', lambda: 0.25, density: 750 },
  { id: 'drewno', name: 'Drewno iglaste', kind: 'timber', lambda: 0.13, density: 500 },
  { id: 'folia-pe', name: 'Folia PE', kind: 'membrane', lambda: 0.33, density: 920 },
  { id: 'pustka-powietrzna', name: 'Pustka powietrzna (niewentylowana)', kind: 'other' },
];

/** Surface resistances Rsi/Rse [m²K/W]: walls horizontal heat flow, slabs upward (PN-EN ISO 6946 tab. 7). */
const RS = { wall: [0.13, 0.04], slab: [0.1, 0.04] } as const;
/** Unventilated air layer ≥ 25 mm, horizontal flow (ISO 6946 tab. 8, simplified). */
const R_AIR = 0.18;

export interface LayerCalc { material: string; name: string; thickness_mm: number; fn?: LayerFn; lambda?: number; r?: number }
export interface AssemblyCalc { thickness_mm: number; layers: LayerCalc[]; r?: number; u?: number; missing: string[] }

export function materialOf(id: string, lib: Material[]): Material | undefined {
  return lib.find(m => m.id === id) ?? COMMON_MATERIALS.find(m => m.id === id) ?? lib.find(m => m.name === id);
}

/** Total thickness and – when every solid layer has a known λ – thermal resistance and U [W/(m²K)]. */
export function assemblyCalc(a: Pick<Assembly, 'kind' | 'layers'> & Partial<Pick<Assembly, 'use' | 'id' | 'name'>>, materials: Material[]): AssemblyCalc {
  const missing: string[] = [];
  const layers = a.layers.map(l => {
    const m = materialOf(l.material, materials);
    const lambda = m?.lambda;
    const fn = l.function as LayerFn | undefined;
    const r = lambda ? l.thickness_mm / 1000 / lambda : fn === 'other' ? (l.thickness_mm >= 25 ? R_AIR : (l.thickness_mm / 25) * R_AIR) : undefined;
    if (r === undefined && fn !== 'membrane') missing.push(m?.name ?? l.material);
    return { material: l.material, name: m?.name ?? l.material, thickness_mm: l.thickness_mm, ...(fn ? { fn } : {}), ...(lambda ? { lambda } : {}), ...(r !== undefined ? { r } : {}) };
  });
  const thickness_mm = Math.round(a.layers.reduce((s, l) => s + l.thickness_mm, 0) * 10) / 10;
  if (missing.length || !layers.length) return { thickness_mm, layers, missing };
  // a wall the owner marked interior or partition has room air on both sides: Rsi on both faces (ISO 6946); a guessed
  // use keeps the exterior surface resistances (the conservative reading for the U ≤ 0.20 check)
  const [rsi, rse] = a.kind === 'wall' && (a.use === 'interior' || a.use === 'partition') ? [RS.wall[0], RS.wall[0]] : RS[a.kind];
  const r = rsi + rse + layers.reduce((s, l) => s + (l.r ?? 0), 0);
  return { thickness_mm, layers, r: Math.round(r * 1000) / 1000, u: Math.round((1 / r) * 1000) / 1000, missing };
}

/** A name for a build-up from its layers: '24 silikat + 20 EPS + 1,5 tynk' (cm). */
export function autoName(a: Pick<Assembly, 'kind' | 'layers'>, materials: Material[]): string {
  const cm = (mm: number) => String(Math.round(mm / 10 * 10) / 10).replace('.', ',');
  const short = (id: string) => (materialOf(id, materials)?.name ?? id).split(/[ (]/)[0];
  return `${a.kind === 'wall' ? 'Ściana' : 'Strop'} ${a.layers.filter(l => l.function !== 'membrane').map(l => `${cm(l.thickness_mm)} ${short(l.material)}`).join(' + ')}`;
}

/** The name follows the layers until the owner renames it (B3): `named: true` = renamed by hand, `named: false` = auto
 *  (new types, "Name from layers"); a part from before the flag (undefined) is auto when its name is the current auto-name. */
export const isAutoName = (a: Pick<Assembly, 'kind' | 'layers' | 'name' | 'named'>, materials: Material[]): boolean => (a.named === undefined ? a.name === autoName(a, materials) : !a.named);
export function followName(prev: Assembly, next: Assembly, materials: Material[]): Assembly {
  return isAutoName(prev, materials) ? { ...next, name: autoName(next, materials), named: false } : next;
}

