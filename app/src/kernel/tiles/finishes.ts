// Quantities of non-tile finishes (E19-F02-S07, owner priority "all interior finishes"): wallpaper drops and rolls,
// slats / lamele with battens, carpet strips, resin floors (epoxy / microcement), ceiling systems (plasterboard,
// suspended, stretch), floor build-up layers, and trims (skirting, cornice, corner beads, transitions, edge profiles).
// Pure functions; every result carries a derivation in construction language (Polish) for the order list.
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const up = (x: number) => Math.ceil(x - 1e-9);

export interface QtyLine { item: string; unit: 'pcs' | 'm2' | 'm' | 'm3' | 'kg' | 'pack' | 'l'; qty: number; derivation: string; role?: string }

/** Wallpaper: drops per wall run (width / roll width), drop length = height + trim allowance rounded up to the pattern
 *  repeat (offset match: + half a repeat), drops per roll = ⌊roll length / drop length⌋, rolls = ⌈drops / per roll⌉. */
export function wallpaperQuantity(runs_mm: readonly number[], height_mm: number, roll: { width_mm: number; length_mm: number }, repeat_mm = 0, match: 'straight' | 'offset' | 'random' = 'straight', trim_mm = 100): QtyLine[] {
  const drops = runs_mm.reduce((a, w) => a + up(w / roll.width_mm), 0);
  let drop = height_mm + trim_mm;
  if (repeat_mm > 0 && match !== 'random') drop = up(drop / repeat_mm) * repeat_mm + (match === 'offset' ? repeat_mm / 2 : 0);
  const perRoll = Math.max(1, Math.floor(roll.length_mm / drop));
  const rolls = up(drops / perRoll);
  return [
    { item: 'brytów', unit: 'pcs', qty: drops, role: 'drops', derivation: `Σ ⌈szerokość ściany / ${roll.width_mm} mm⌉ = ${drops} brytów po ${r1(drop)} mm (wys. ${r1(height_mm)} + ${trim_mm}${repeat_mm ? `, raport ${repeat_mm} mm ${match === 'offset' ? 'z przesunięciem' : 'prosty'}` : ''})` },
    { item: 'rolek', unit: 'pcs', qty: rolls, role: 'rolls', derivation: `⌈${drops} / ⌊${roll.length_mm} / ${r1(drop)}⌋ = ${perRoll} brytów z rolki⌉ = ${rolls} rolek` },
  ];
}

/** Slats / lamele on battens: count per run = ⌈run / (width + gap)⌉ × ⌈height / slat length⌉; battens every 600 mm. */
export function slatQuantity(runs_mm: readonly number[], height_mm: number, mod: { width_mm: number; gap_mm?: number; length_mm?: number }, orientation: 'vertical' | 'horizontal' = 'vertical', batten_mm = 600, wastePct = 5): QtyLine[] {
  const pitch = mod.width_mm + (mod.gap_mm ?? 0), L = mod.length_mm ?? 2700;
  const across = orientation === 'vertical' ? runs_mm.map(w => [w, height_mm]) : runs_mm.map(w => [height_mm, w]);
  let slats = 0, battens = 0;
  for (const [span, len] of across) { slats += up(span / pitch) * up(len / L); battens += (up(len / batten_mm) + 1) * span / 1000; }
  const pcs = up(slats * (1 + wastePct / 100));
  return [
    { item: 'lameli', unit: 'pcs', qty: pcs, role: 'slats', derivation: `Σ ⌈rozpiętość / (${mod.width_mm} + ${mod.gap_mm ?? 0}) mm⌉ × ⌈długość / ${L} mm⌉ = ${slats} × ${(1 + wastePct / 100).toFixed(2)} = ${pcs} szt.` },
    { item: 'łaty montażowe', unit: 'm', qty: r1(battens), role: 'battens', derivation: `łaty co ${batten_mm} mm (+1 rząd) × rozpiętość = ${r1(battens)} m` },
  ];
}

/** Carpet from a roll: strips across the room = ⌈width / roll width⌉ × length (+ 100 mm per strip). */
export function carpetQuantity(width_mm: number, length_mm: number, roll_width_mm = 4000): QtyLine[] {
  const strips = up(Math.min(width_mm, length_mm) / roll_width_mm), run = Math.max(width_mm, length_mm) + 100;
  const m2 = r2(strips * run * roll_width_mm / 1e6);
  return [{ item: 'wykładziny z rolki', unit: 'm2', qty: m2, role: 'roll', derivation: `${strips} pas(y) × ${r1(run / 1000)} m × ${roll_width_mm / 1000} m (rolka) = ${m2} m²` }];
}

/** Resin / microcement: kg = area × consumption per layer × layers (+ waste). */
export function resinQuantity(area_mm2: number, rate_kg_m2 = 1.5, layers = 2, wastePct = 10): QtyLine[] {
  const a = area_mm2 / 1e6, kg = r1(a * rate_kg_m2 * layers * (1 + wastePct / 100));
  return [{ item: 'masy', unit: 'kg', qty: kg, role: 'resin', derivation: `${r2(a)} m² × ${rate_kg_m2} kg/m² × ${layers} warstwy × ${(1 + wastePct / 100).toFixed(2)} = ${kg} kg` }];
}

/** Primer: litres = area / coverage (one coat). */
export function primerQuantity(area_mm2: number, coverage_m2_l = 12): QtyLine {
  const a = area_mm2 / 1e6, l = Math.ceil(a / coverage_m2_l * 10) / 10;
  return { item: 'grunt', unit: 'l', qty: l, role: 'primer', derivation: `${r2(a)} m² / ${coverage_m2_l} m²/l = ${l} l (1 warstwa)` };
}

export type CeilingSystem = 'plasterboard' | 'suspended' | 'stretch' | 'slats' | 'acoustic';
/** Ceiling systems: plasterboard on CD/UD profiles (CD every 400 mm, hangers every 900 mm, boards 1200 × 2600),
 *  suspended grid (600 × 600 tiles, main runners every 1200 mm), stretch membrane with perimeter profile. Levels and
 *  drops add a vertical band of board along the perimeter; a cove adds an LED channel; hatches are counted. */
export function ceilingQuantity(system: CeilingSystem, area_mm2: number, perimeter_mm: number, o: { drop_mm?: number; levels?: number; cove?: { width_mm: number; led: boolean }; hatches?: number; board_mm?: [number, number] } = {}): QtyLine[] {
  const a = area_mm2 / 1e6, P = perimeter_mm / 1000, out: QtyLine[] = [];
  const dropArea = (o.drop_mm ?? 0) > 0 ? P * (o.drop_mm! / 1000) * Math.max(1, (o.levels ?? 1) - 0) : 0;
  if (system === 'plasterboard') {
    const [bw, bl] = o.board_mm ?? [1200, 2600], bm2 = bw * bl / 1e6;
    const boards = up((a + dropArea) * 1.1 / bm2);
    out.push({ item: `płyt g-k ${bw}×${bl}`, unit: 'pcs', qty: boards, role: 'boards', derivation: `(${r2(a)} m²${dropArea ? ` + ${r2(dropArea)} m² obniżeń` : ''}) × 1,10 / ${r2(bm2)} m² = ${boards} płyt` });
    const cd = r1(a / 0.4), hangers = up(cd / 0.9);
    out.push({ item: 'profili CD 60', unit: 'm', qty: cd, role: 'cd', derivation: `${r2(a)} m² / 0,4 m rozstawu = ${cd} m` });
    out.push({ item: 'profili UD 27', unit: 'm', qty: r1(P * (1 + (o.levels ?? 1) - 1)), role: 'ud', derivation: `obwód ${r2(P)} m${(o.levels ?? 1) > 1 ? ` × ${o.levels} poziomy` : ''}` });
    out.push({ item: 'wieszaków', unit: 'pcs', qty: hangers, role: 'hangers', derivation: `${cd} m CD / 0,9 m = ${hangers} szt.` });
  } else if (system === 'suspended') {
    const [tw, tl] = o.board_mm ?? [600, 600], tm2 = tw * tl / 1e6;
    const tiles = up(a * 1.05 / tm2);
    out.push({ item: `płyt sufitowych ${tw}×${tl}`, unit: 'pcs', qty: tiles, role: 'tiles', derivation: `${r2(a)} m² × 1,05 / ${r2(tm2)} m² = ${tiles} szt.` });
    out.push({ item: 'profili nośnych', unit: 'm', qty: r1(a / 1.2), role: 'main', derivation: `${r2(a)} m² / 1,2 m = ${r1(a / 1.2)} m` });
    out.push({ item: 'profili poprzecznych', unit: 'm', qty: r1(a / 0.6), role: 'cross', derivation: `${r2(a)} m² / 0,6 m = ${r1(a / 0.6)} m` });
    out.push({ item: 'kątownika przyściennego', unit: 'm', qty: r1(P), role: 'angle', derivation: `obwód ${r2(P)} m` });
  } else if (system === 'stretch') {
    out.push({ item: 'membrany napinanej', unit: 'm2', qty: r2(a * 1.05), role: 'membrane', derivation: `${r2(a)} m² × 1,05` });
    out.push({ item: 'profilu obwodowego', unit: 'm', qty: r1(P), role: 'profile', derivation: `obwód ${r2(P)} m` });
  } else {
    out.push({ item: system === 'slats' ? 'sufitu lamelowego' : 'paneli akustycznych', unit: 'm2', qty: r2(a * 1.08), role: 'area', derivation: `${r2(a)} m² × 1,08` });
  }
  if (o.cove) out.push({ item: o.cove.led ? 'kanału LED (fasety)' : 'fasety', unit: 'm', qty: r1(P), role: 'cove', derivation: `obwód ${r2(P)} m, faseta ${o.cove.width_mm} mm${o.cove.led ? ' z taśmą LED' : ''}` });
  if (o.hatches) out.push({ item: 'klap rewizyjnych', unit: 'pcs', qty: o.hatches, role: 'hatches', derivation: `${o.hatches} szt.` });
  return out;
}

export interface Layer { material: string; thickness_mm: number; product?: string }
/** Floor build-up: per layer m² / m³ / kg; finished floor level = Σ thickness. */
export function layerQuantities(area_mm2: number, layers: readonly Layer[]): { lines: QtyLine[]; finishedLevel_mm: number } {
  const a = area_mm2 / 1e6, lines: QtyLine[] = [];
  for (const l of layers) {
    const m = l.material.toLowerCase();
    if (/wylewk|jastrych|screed|anhydryt|beton/.test(m)) lines.push({ item: `${l.material} ${l.thickness_mm} mm`, unit: 'm3', qty: r2(a * l.thickness_mm / 1000 * 1.05), role: 'layer', derivation: `${r2(a)} m² × ${l.thickness_mm / 1000} m × 1,05` });
    else if (/klej|adhesive/.test(m)) lines.push({ item: l.material, unit: 'kg', qty: r1(a * 5), role: 'layer', derivation: `${r2(a)} m² × 5 kg/m²` });
    else if (/foli|membran|hydroizol|paroizol/.test(m)) lines.push({ item: l.material, unit: 'm2', qty: r2(a * 1.15), role: 'layer', derivation: `${r2(a)} m² × 1,15 (zakłady)` });
    else lines.push({ item: `${l.material}${l.thickness_mm ? ` ${l.thickness_mm} mm` : ''}`, unit: 'm2', qty: r2(a * 1.05), role: 'layer', derivation: `${r2(a)} m² × 1,05` });
  }
  return { lines, finishedLevel_mm: r1(layers.reduce((s, l) => s + l.thickness_mm, 0)) };
}

/** Skirting with corners: length = perimeter − door widths; corners = outline vertices; ends = 2 per door. */
export function skirtingWithCorners(perimeter_mm: number, doorWidths_mm: readonly number[], vertices: number, piece_mm = 2500, wastePct = 10): QtyLine[] {
  const L = Math.max(0, perimeter_mm - doorWidths_mm.reduce((a, b) => a + b, 0)) / 1000;
  const pcs = up(L * 1000 * (1 + wastePct / 100) / piece_mm);
  return [
    { item: 'listwy przypodłogowej', unit: 'm', qty: r2(L), role: 'length', derivation: `obwód ${r2(perimeter_mm / 1000)} m − drzwi ${r2(doorWidths_mm.reduce((a, b) => a + b, 0) / 1000)} m = ${r2(L)} m` },
    { item: 'listew (odcinki)', unit: 'pcs', qty: pcs, role: 'pieces', derivation: `⌈${r2(L)} m × ${(1 + wastePct / 100).toFixed(2)} / ${piece_mm / 1000} m⌉ = ${pcs} szt.` },
    { item: 'narożników i zakończeń', unit: 'pcs', qty: vertices + 2 * doorWidths_mm.length, role: 'corners', derivation: `${vertices} narożników + ${2 * doorWidths_mm.length} zakończeń przy drzwiach` },
  ];
}
