// Electrical plan symbols in the style of PN-EN 60617 (part 11, architectural installation plans) as used on
// Polish installation drawings: ⊗ light point, wall light with a stem, socket outlet = semicircle on a stem
// (extra bar = protective contact, n stems = multiple socket), switch = small circle with a slanted line and a
// flag per gang, telecom/TV outlets as a box with a code, a hollow "?" for an unresolved request.
// Shapes are in symbol-local mm (+y = into the room, origin = the point on the wall face / plan position) and are
// rendered both in the editor (SVG) and into Drawing2D for sheets, with a generated legend.
import type { Pt } from './kit';
import { add, rot } from './kit';
import type { PointKind } from './model';

export type Shape =
  | { k: 'circle'; c: Pt; r: number; fill?: boolean }
  | { k: 'line'; a: Pt; b: Pt }
  | { k: 'arc'; c: Pt; r: number; a0: number; a1: number }      // degrees, counter-clockwise in local coords
  | { k: 'text'; at: Pt; t: string; size: number };

export const SYMBOL_SIZE = 1;   // scale factor (1 = symbols ~ 200 mm, i.e. 4 mm on a 1:50 sheet)

export function symbolShapes(kind: PointKind | 'request', opts: { count?: number; letter?: string; ip?: string } = {}): Shape[] {
  const n = Math.max(1, opts.count ?? 1);
  switch (kind) {
    case 'light': return [{ k: 'circle', c: [0, 0], r: 110 }, { k: 'line', a: [-78, -78], b: [78, 78] }, { k: 'line', a: [-78, 78], b: [78, -78] }];
    case 'wall_light': return [{ k: 'line', a: [0, 0], b: [0, 60] }, { k: 'circle', c: [0, 150], r: 90 }, { k: 'line', a: [-64, 86], b: [64, 214] }, { k: 'line', a: [-64, 214], b: [64, 86] }];
    case 'socket': {
      const out: Shape[] = [];
      const xs = n === 1 ? [0] : Array.from({ length: n }, (_, i) => -40 * (n - 1) + 80 * i);
      for (const x of xs) out.push({ k: 'line', a: [x, 0], b: [x, 60] });
      out.push({ k: 'line', a: [-95, 60], b: [95, 60] }, { k: 'arc', c: [0, 60], r: 95, a0: 0, a1: 180 }, { k: 'line', a: [0, 155], b: [0, 195] });
      if (opts.ip) out.push({ k: 'text', at: [130, 120], t: opts.ip, size: 70 });
      return out;
    }
    case 'switch': {
      const out: Shape[] = [{ k: 'line', a: [0, 0], b: [0, 40] }, { k: 'circle', c: [0, 80], r: 40, fill: true }, { k: 'line', a: [28, 108], b: [110, 230] }];
      for (let i = 0; i < Math.min(n, 3); i++) { const t = 0.55 + i * 0.2, p: Pt = [28 + (110 - 28) * t, 108 + (230 - 108) * t]; out.push({ k: 'line', a: p, b: [p[0] + 50, p[1] - 34] }); }
      if (opts.letter) out.push({ k: 'text', at: [-90, 120], t: opts.letter, size: 90 });
      return out;
    }
    case 'data': return [{ k: 'line', a: [0, 0], b: [0, 40] }, ...box(40, 'TP')];
    case 'tv': return [{ k: 'line', a: [0, 0], b: [0, 40] }, ...box(40, 'TV')];
    case 'request': return [{ k: 'circle', c: [0, 120], r: 110 }, { k: 'text', at: [0, 150], t: '?', size: 130 }];
  }
}
const box = (y: number, t: string): Shape[] => [
  { k: 'line', a: [-90, y], b: [90, y] }, { k: 'line', a: [90, y], b: [90, y + 140] }, { k: 'line', a: [90, y + 140], b: [-90, y + 140] }, { k: 'line', a: [-90, y + 140], b: [-90, y] },
  { k: 'text', at: [0, y + 95], t, size: 80 },
];

/** Shapes placed in plan: origin and rotation (deg) mapping local +y onto the room-side normal. */
export function placeShapes(shapes: Shape[], origin: Pt, rotDeg: number): Shape[] {
  const tr = (p: Pt) => add(origin, rot(p, rotDeg));
  return shapes.map(s => (s.k === 'circle' ? { ...s, c: tr(s.c) } : s.k === 'line' ? { ...s, a: tr(s.a), b: tr(s.b) } : s.k === 'arc' ? { ...s, c: tr(s.c), a0: s.a0 + rotDeg, a1: s.a1 + rotDeg } : { ...s, at: tr(s.at) }));
}

/** SVG path for an arc shape. */
export function arcPath(s: Extract<Shape, { k: 'arc' }>): string {
  const p = (deg: number): Pt => [s.c[0] + s.r * Math.cos((deg * Math.PI) / 180), s.c[1] + s.r * Math.sin((deg * Math.PI) / 180)];
  const a = p(s.a0), b = p(s.a1), large = Math.abs(s.a1 - s.a0) > 180 ? 1 : 0;
  return `M${a[0]},${a[1]} A${s.r},${s.r} 0 ${large} 1 ${b[0]},${b[1]}`;
}

export const LEGEND: Record<PointKind | 'request', { pl: string; en: string }> = {
  light: { pl: 'Wypust oświetleniowy sufitowy', en: 'Ceiling light outlet' },
  wall_light: { pl: 'Wypust oświetleniowy ścienny (kinkiet)', en: 'Wall light outlet' },
  socket: { pl: 'Gniazdo wtyczkowe ze stykiem ochronnym (n kresek = n-krotne)', en: 'Socket outlet with protective contact (n stems = n-gang)' },
  switch: { pl: 'Łącznik (chorągiewki = liczba klawiszy), litera = grupa łączeniowa', en: 'Switch (flags = gangs), letter = switching group' },
  data: { pl: 'Gniazdo teleinformatyczne (TP)', en: 'Telecom/data outlet (TP)' },
  tv: { pl: 'Gniazdo antenowe RTV', en: 'TV aerial outlet' },
  request: { pl: 'Zapotrzebowanie z wyposażenia – nierozwiązane', en: 'Request from furnishing – unresolved' },
};
