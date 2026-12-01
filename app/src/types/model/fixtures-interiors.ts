// Synthetic interiors for the model (R2): a small bathroom (room R02 of the synthetic storey, renamed) tiled in two
// options – A: 60×120 grid to 1.2 m + paint above, 60×60 floor; B: 30×60 brick ½ full height, 60×60 floor – with
// products (sizes, colours, texture paths), a WC and a basin. Pieces are clipped by a tiny local generator (rect
// tiles against the rectangular band minus rectangular openings) – only to exercise the 3D; the real layouts come
// from the cladding plugin. Anonymised, no real data.
import type { FinishLayout } from '../../contracts/r2';
import type { P2, Surface } from './model';

type Rect = [number, number, number, number];
const minus = (a: Rect, h: Rect): Rect[] => {
  const [x0, y0, x1, y1] = a, [hx0, hy0, hx1, hy1] = h;
  if (hx1 <= x0 || hx0 >= x1 || hy1 <= y0 || hy0 >= y1) return [a];
  const out: Rect[] = [];
  if (hy0 > y0) out.push([x0, y0, x1, hy0]);
  if (hy1 < y1) out.push([x0, hy1, x1, y1]);
  const my0 = Math.max(y0, hy0), my1 = Math.min(y1, hy1);
  if (hx0 > x0) out.push([x0, my0, hx0, my1]);
  if (hx1 < x1) out.push([hx1, my0, x1, my1]);
  return out.filter(r => r[2] - r[0] > 0.5 && r[3] - r[1] > 0.5);
};
const rectOf = (p: P2[]): Rect => { const xs = p.map(q => q[0]), ys = p.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const loop = (r: Rect): P2[] => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];

/** Tile pieces of a rectangular band (surface frame mm). */
export function synthPieces(outline: P2[], holes: P2[][], band: [number, number] | null, tile: { w: number; h: number }, joint: number, product: string, brick = 0, seed0 = 0) {
  const [ox0, oy0, ox1, oy1] = rectOf(outline);
  const y0 = band ? Math.max(oy0, band[0]) : oy0, y1 = band ? Math.min(oy1, band[1]) : oy1;
  const pieces: FinishLayout['finishes'][number]['pieces'] = [];
  const hs = holes.map(rectOf);
  let row = 0;
  for (let y = y0; y < y1 - 0.5; y += tile.h + joint, row++) {
    const shift = brick ? ((row % Math.round(1 / brick)) * brick * (tile.w + joint)) % (tile.w + joint) : 0;
    let col = 0;
    for (let x = ox0 - shift; x < ox1 - 0.5; x += tile.w + joint, col++) {
      const full: Rect = [x, y, x + tile.w, y + tile.h];
      const cl: Rect = [Math.max(full[0], ox0), Math.max(full[1], y0), Math.min(full[2], ox1), Math.min(full[3], y1)];
      if (cl[2] - cl[0] < 0.5 || cl[3] - cl[1] < 0.5) continue;
      let parts: Rect[] = [cl];
      for (const h of hs) parts = parts.flatMap(p => minus(p, h));
      parts.forEach((p, k) => {
        const uncut = parts.length === 1 && p.every((v, i) => Math.abs(v - full[i]) < 0.01);
        const minDim = Math.min(p[2] - p[0], p[3] - p[1]);
        pieces.push({ id: `r${row}c${col}${parts.length > 1 ? `p${k}` : ''}`, outline: loop(p), full: uncut, product, rotationDeg: 0, seed: seed0 + row * 131 + col * 17 + k,
          ...(uncut ? {} : { cut: { minDim_mm: Math.round(minDim * 10) / 10, small: minDim < tile.w / 3, kind: parts.length > 1 ? 'notch' as const : 'straight' as const } }) });
      });
    }
  }
  return pieces;
}

export const BATH_PRODUCTS = [
  { product: { urn: 'library/demo-tiles#T60120', sku: 'DEMO-60120', name: 'Gres demo 60×120 jasny', nominal: '60×120', actual_mm: { w: 598, h: 1198 }, thickness_mm: 9, prices: [], assets: [{ kind: 'texture', blob: 'blobs/demo/tex-stone-light.png' }], color: '#e6e1d8', finish: 'satin' } },
  { product: { urn: 'library/demo-tiles#T3060', sku: 'DEMO-3060', name: 'Płytka demo 30×60 zielona', nominal: '30×60', actual_mm: { w: 598, h: 298 }, thickness_mm: 8, prices: [], assets: [{ kind: 'texture', blob: 'blobs/demo/tex-glaze-green.png' }], color: '#7f9c8f', finish: 'gloss' } },
  { product: { urn: 'library/demo-tiles#T6060', sku: 'DEMO-6060', name: 'Gres demo 60×60 grafit', nominal: '60×60', actual_mm: { w: 598, h: 598 }, thickness_mm: 9, prices: [], assets: [{ kind: 'texture', blob: 'blobs/demo/tex-stone-dark.png' }], color: '#5e5f60', finish: 'matt' } },
  { product: { urn: 'library/demo-paint#P01', name: 'Farba demo ciepła biel', prices: [], assets: [], color: '#f2efe8' } },
  { product: { urn: 'library/demo-fixtures#WC1', name: 'Miska WC demo', prices: [], assets: [], color: '#fbfbfa', finish: 'gloss', size_mm: { w: 360, d: 540, h: 400 } } },
  { product: { urn: 'library/demo-fixtures#B60', name: 'Umywalka demo 60 z szafką', prices: [], assets: [], color: '#f4f1ec', finish: 'satin', size_mm: { w: 600, d: 460, h: 850 } } },
];

/** Two-option layout for the room `room` of a SurfaceSet (walls + floor). */
export function bathLayout(surfaces: Surface[], room: string): FinishLayout {
  const own = surfaces.filter(s => s.room === room && (s.kind === 'wall' || s.kind === 'floor'));
  const finishes: FinishLayout['finishes'] = [];
  const T = (urn: string) => { const p = BATH_PRODUCTS.find(x => x.product.urn === urn)!.product; return { urn: p.urn, actual_mm: p.actual_mm ?? { w: 300, h: 300 } }; };
  for (const option of ['A', 'B']) for (const s of own) {
    const H = rectOf(s.polygon2d)[3];
    if (s.kind === 'floor') {
      const t = T('library/demo-tiles#T6060');
      finishes.push({ surface: s.urn, room, option, outline: s.polygon2d, holes: s.holes, status: 'project', quantities: [],
        bands: [{ id: 'B1', kind: 'tiles', product: t.urn, from_mm: 0, to_mm: 0, pattern: 'grid', origin: [0, 0], rotationDeg: 0, joint: { width_mm: 3, color: '#4a4a4a' } }],
        pieces: synthPieces(s.polygon2d, s.holes, null, t.actual_mm, 3, t.urn, 0, 500) });
      continue;
    }
    if (option === 'A') {
      const t = T('library/demo-tiles#T60120');
      finishes.push({ surface: s.urn, room, option, outline: s.polygon2d, holes: s.holes, status: 'project', quantities: [],
        bands: [
          { id: 'B1', kind: 'tiles', product: t.urn, from_mm: 0, to_mm: 1200, pattern: 'grid', origin: [0, 0], rotationDeg: 0, joint: { width_mm: 2, color: '#d6d2ca' } },
          { id: 'B2', kind: 'paint', product: 'library/demo-paint#P01', from_mm: 1200, to_mm: H, rotationDeg: 0 },
        ],
        pieces: synthPieces(s.polygon2d, s.holes, [0, 1200], t.actual_mm, 2, t.urn, 0, 0) });
    } else {
      const t = T('library/demo-tiles#T3060');
      finishes.push({ surface: s.urn, room, option, outline: s.polygon2d, holes: s.holes, status: 'project', quantities: [],
        bands: [{ id: 'B1', kind: 'tiles', product: t.urn, from_mm: 0, to_mm: H, pattern: 'brick-1/2', origin: [0, 0], rotationDeg: 0, joint: { width_mm: 2, color: '#f0eee9' } }],
        pieces: synthPieces(s.polygon2d, s.holes, [0, H], t.actual_mm, 2, t.urn, 0.5, 1000) });
    }
  }
  return { options: [{ id: 'A', name: 'A · 60×120 + farba', active: true }, { id: 'B', name: 'B · 30×60 cegiełka', active: false }], finishes, status: 'project' };
}

/** WC and basin placed against the walls of the synthetic room (plan mm). */
export const bathPlacements = (room: string) => ({
  placements: [
    { urn: 'demo/furnishing#WC', product: 'library/demo-fixtures#WC1', room, transform: { x_mm: 8550, y_mm: 1000, z_mm: 0, rotDeg: 90 }, status: 'project' as const },
    { urn: 'demo/furnishing#BASIN', product: 'library/demo-fixtures#B60', room, transform: { x_mm: 6400, y_mm: 410, z_mm: 0, rotDeg: 180 }, status: 'assumed' as const },
  ],
  status: 'project' as const,
});

/** Every finish kind, room R01 (living room), options A/B – FinishLayout 1.1 proposal fields (E-R11):
 *  A: oak boards (generated), NCS paint with skirting + cornice, linen wallpaper, oak slats on felt, microcement,
 *     dropped ceiling with an LED cove; B: carpet, RAL paint, stone wall. */
export function livingLayout(surfaces: Surface[], room: string): FinishLayout {
  const own = surfaces.filter(s => s.room === room);
  const by = (suffix: string) => own.find(s => s.urn.endsWith(suffix))!;
  const H = (s: Surface) => rectOf(s.polygon2d)[3];
  const F = (s: Surface, option: string, bands: unknown[], extra: object = {}) => ({ surface: s.urn, room, option, outline: s.polygon2d, holes: s.holes, status: 'project' as const, quantities: [], pieces: [], bands, ...extra }) as unknown as FinishLayout['finishes'][number];
  const trims = [{ kind: 'skirting', height_mm: 80, depth_mm: 16, profile: 'ogee', color: 'RAL 9016' }, { kind: 'cornice', height_mm: 90, depth_mm: 90, color: '#f4f3ef' }];
  const S1 = by('.S1'), S2 = by('.S2'), S3 = by('.S3'), S4 = by('.S4'), Fl = by('.F'), C = by('.C');
  const finishes = [
    F(Fl, 'A', [{ id: 'B1', kind: 'boards', product: 'library/demo-floor#OAK', from_mm: 0, to_mm: 0, direction: 'u', rotationDeg: 0, joint: { width_mm: 0.6 }, board: { length_mm: 1800, width_mm: 190, stagger: 'random' } }]),
    F(S1, 'A', [{ id: 'B1', kind: 'paint', color: 'NCS S 2010-Y30R', sheen: 'mat', from_mm: 0, to_mm: H(S1), rotationDeg: 0 }], { trims }),
    F(S2, 'A', [{ id: 'B1', kind: 'wallpaper', material: 'wallpaper', color: '#c9d3c8', from_mm: 0, to_mm: H(S2), rotationDeg: 0 }], { trims }),
    F(S3, 'A', [{ id: 'B1', kind: 'panel', material: 'slats', product: 'library/demo-floor#OAK', from_mm: 0, to_mm: H(S3), direction: 'v', rotationDeg: 0, slat: { width_mm: 30, gap_mm: 15, depth_mm: 20, backing: '#2b2a28' } }]),
    F(S4, 'A', [{ id: 'B1', kind: 'plaster', material: 'microcement', color: '#b9b4ac', from_mm: 0, to_mm: H(S4), rotationDeg: 0 }], { trims }),
    F(C, 'A', [{ id: 'B1', kind: 'paint', material: 'ceiling', color: 'RAL 9010', from_mm: 0, to_mm: 0, rotationDeg: 0, ceiling: { drop_mm: 80, inset_mm: 450, led: { color: '#ffd9a8', intensity: 0.9 } } }]),
    F(Fl, 'B', [{ id: 'B1', kind: 'carpet', material: 'carpet', color: '#7d8a92', from_mm: 0, to_mm: 0, rotationDeg: 0 }]),
    F(S1, 'B', [{ id: 'B1', kind: 'paint', color: 'RAL 7044', sheen: 'satin', from_mm: 0, to_mm: H(S1), rotationDeg: 0 }], { trims: [trims[0]] }),
    F(S4, 'B', [{ id: 'B1', kind: 'stone', material: 'stone', color: '#e3ddd2', sheen: 'poler', from_mm: 0, to_mm: H(S4), rotationDeg: 0 }]),
  ];
  return { options: [{ id: 'A', name: 'A · dąb, lamele, mikrocement', active: true }, { id: 'B', name: 'B · wykładzina, kamień', active: false }], finishes, status: 'project' };
}
export const LIVING_PRODUCTS = [
  { product: { urn: 'library/demo-floor#OAK', id: 'OAK', name: 'Deska dębowa demo 1800×190 olej', category: 'board', actual_mm: { w: 1800, h: 190 }, prices: [], assets: [], colour: 'dąb naturalny', finish: 'olej' } },
];
