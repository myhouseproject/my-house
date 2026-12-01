// Hatch library (paper space): parallel line families clipped to a polygon with holes (even-odd scanline).
// Patterns follow Polish drawing customs: mur (masonry) 45° lines, żelbet (reinforced concrete) 45° + 135° cross,
// beton (concrete) dots, izolacja (insulation) zig-zag across the thickness, ścianka działowa (partition) sparse 45°.
import type { HatchId, P, PathPrim, PenStyle, Seg } from './types';

export interface HatchDef { families: { angle: number; spacing: number; offset?: number; dash?: number[] }[]; dots?: number; fill?: string; width?: number; color?: string; label: { pl: string; en: string } }

export const HATCHES: Record<HatchId, HatchDef> = {
  masonry: { families: [{ angle: 45, spacing: 1.4 }], label: { pl: 'mur', en: 'masonry' } },
  rc: { families: [{ angle: 45, spacing: 1.4 }, { angle: 135, spacing: 1.4 }], label: { pl: 'żelbet', en: 'reinforced concrete' } },
  concrete: { families: [], dots: 1.2, label: { pl: 'beton', en: 'concrete' } },
  insulation: { families: [{ angle: 60, spacing: 2.2 }, { angle: 120, spacing: 2.2 }], width: 0.1, label: { pl: 'izolacja', en: 'insulation' } },
  partition: { families: [{ angle: 45, spacing: 2.5 }], label: { pl: 'ścianka działowa', en: 'partition' } },
  aac: { families: [{ angle: 45, spacing: 2.8 }], dots: 1.4, label: { pl: 'beton komórkowy', en: 'aerated concrete' } },
  drywall: { families: [{ angle: 45, spacing: 3, dash: [1.5, 1] }, { angle: 135, spacing: 3, dash: [1.5, 1] }], width: 0.1, label: { pl: 'płyta g-k na stelażu', en: 'drywall on studs' } },
  solid: { families: [], fill: '#000', label: { pl: 'wypełnienie', en: 'solid' } },
  wood: { families: [{ angle: 0, spacing: 1.2, dash: [3, 1] }], label: { pl: 'drewno', en: 'wood' } },
  ground: { families: [{ angle: 45, spacing: 3, dash: [1, 1] }], label: { pl: 'grunt', en: 'ground' } },
  cutpiece: { families: [{ angle: 45, spacing: 2.2 }], width: 0.08, color: '#9a6a2a', fill: '#FBEBD3', label: { pl: 'docinka', en: 'cut piece' } },
  small: { families: [{ angle: 45, spacing: 1.1 }, { angle: 135, spacing: 1.1 }], width: 0.1, color: '#C0392B', fill: '#F9D6D2', label: { pl: 'docinka poniżej minimum', en: 'cut below minimum' } },
  none: { families: [], label: { pl: 'brak', en: 'none' } },
  'f-tiles': { families: [{ angle: 0, spacing: 3 }, { angle: 90, spacing: 3 }], width: 0.08, color: '#5B7A8C', fill: '#EEF3F6', label: { pl: 'płytki', en: 'tiles' } },
  'f-paint': { families: [], fill: '#FAF7EE', label: { pl: 'malowanie', en: 'paint' } },
  'f-plaster': { families: [], dots: 0.9, fill: '#F4EFE6', label: { pl: 'tynk dekoracyjny', en: 'decorative plaster' } },
  'f-wallpaper': { families: [{ angle: 60, spacing: 1.6, dash: [0.8, 0.8] }], width: 0.07, color: '#8A6FA8', fill: '#F6F1FA', label: { pl: 'tapeta', en: 'wallpaper' } },
  'f-panel': { families: [{ angle: 90, spacing: 4 }], width: 0.1, color: '#7A6040', fill: '#F3ECE2', label: { pl: 'panele ścienne', en: 'wall panels' } },
  'f-slats': { families: [{ angle: 90, spacing: 1.2 }], width: 0.12, color: '#6B4F2E', fill: '#EFE4D4', label: { pl: 'lamele', en: 'slats' } },
  'f-boards': { families: [{ angle: 0, spacing: 1.8 }], width: 0.08, color: '#8C6A3F', fill: '#F5EBDD', label: { pl: 'deski / panele podłogowe', en: 'boards / laminate' } },
  'f-boards-v': { families: [{ angle: 90, spacing: 1.8 }], width: 0.08, color: '#8C6A3F', fill: '#F5EBDD', label: { pl: 'deski / panele podłogowe', en: 'boards / laminate' } },
  'f-carpet': { families: [], dots: 0.6, fill: '#EDEFF3', label: { pl: 'wykładzina', en: 'carpet' } },
  'f-stone': { families: [{ angle: 30, spacing: 3.5 }, { angle: 110, spacing: 5 }], width: 0.08, color: '#6E6E6E', fill: '#F0EFEC', label: { pl: 'kamień', en: 'stone' } },
  'f-ceiling': { families: [{ angle: 0, spacing: 6 }, { angle: 90, spacing: 6 }], width: 0.09, color: '#6A7C86', fill: '#F7F9FA', label: { pl: 'sufit podwieszany / system', en: 'suspended ceiling' } },
  'f-cove': { families: [{ angle: 45, spacing: 1 }], width: 0.08, color: '#9C7C2E', fill: '#FBF3DD', label: { pl: 'gzyms / listwa / fasada LED', en: 'cove / cornice' } },
  'f-other': { families: [{ angle: 135, spacing: 2.5 }], width: 0.08, color: '#777', fill: '#F6F6F6', label: { pl: 'inne wykończenie', en: 'other finish' } },
};

/** Segments of horizontal line y inside the polygon set (even-odd). */
function scan(rings: P[][], y: number): number[] {
  const xs: number[] = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
  }
  return xs.sort((p, q) => p - q);
}

/** Parallel lines at `angle` (deg) with `spacing` clipped to rings; returns segments [x0,y0,x1,y1]. */
export function hatchSegments(rings: P[][], angle: number, spacing: number, offset = 0): [number, number, number, number][] {
  const t = (-angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const rot = rings.map(r => r.map(([x, y]) => [x * c - y * s, x * s + y * c] as P));
  let y0 = Infinity, y1 = -Infinity;
  for (const r of rot) for (const p of r) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  if (!(y1 > y0) || spacing <= 0) return [];
  const out: [number, number, number, number][] = [];
  const ic = Math.cos(-t), is = Math.sin(-t);
  const back = (x: number, y: number): P => [x * ic - y * is, x * is + y * ic];
  const start = Math.ceil((y0 - offset) / spacing) * spacing + offset;
  for (let y = start; y < y1; y += spacing) {
    const xs = scan(rot, y);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] < 1e-6) continue;
      const a = back(xs[i], y), b = back(xs[i + 1], y);
      out.push([a[0], a[1], b[0], b[1]]);
    }
  }
  return out;
}

/** Dot grid inside rings (concrete). */
function dots(rings: P[][], step: number): P[] {
  const out: P[] = [];
  let y0 = Infinity, y1 = -Infinity;
  for (const r of rings) for (const p of r) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  let row = 0;
  for (let y = Math.ceil(y0 / step) * step; y < y1; y += step, row++) {
    const xs = scan(rings, y);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i] / step) * step + (row % 2 ? step / 2 : 0); x < xs[i + 1]; x += step) out.push([x, y]);
  }
  return out;
}

/** Paper-space hatch primitives for rings (outer + holes) – rings already in paper mm. */
export function hatchPrims(rings: P[][], id: HatchId, pick?: string): PathPrim[] {
  const def = HATCHES[id];
  if (!def || id === 'none') return [];
  const out: PathPrim[] = [];
  const ringPath = (): Seg[] => rings.flatMap(r => [['M', r[0][0], r[0][1]] as Seg, ...r.slice(1).map(p => ['L', p[0], p[1]] as Seg), ['Z'] as Seg]);
  if (def.fill) out.push({ t: 'path', d: ringPath(), fill: def.fill, evenOdd: true, ...(pick ? { pick } : {}) });
  const pen: PenStyle = { width: def.width ?? 0.09, color: def.color ?? '#000' };
  for (const f of def.families) {
    const segs = hatchSegments(rings, f.angle, f.spacing, f.offset);
    if (!segs.length) continue;
    out.push({ t: 'path', d: segs.flatMap(([a, b, c, d]) => [['M', a, b], ['L', c, d]] as Seg[]), stroke: f.dash ? { ...pen, dash: f.dash } : pen });
  }
  if (def.dots) {
    const ds = dots(rings, def.dots), r = 0.12;
    if (ds.length) out.push({ t: 'path', d: ds.flatMap(([x, y]) => [['M', x - r, y], ['L', x + r, y]] as Seg[]), stroke: { width: 0.25, color: '#000' } });
  }
  return out;
}
