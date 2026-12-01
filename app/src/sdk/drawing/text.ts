// Text placement shared by the SVG and PDF writers: anchor/baseline → baseline start point on paper (y down).
import { CAP, textWidth } from './metrics';
import type { TextPrim } from './types';

export function textOrigin(t: TextPrim): { x: number; y: number; w: number } {
  const r = (t.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dir = [c, -s], up = [-s, -c];
  const w = textWidth(t.str, t.size, t.bold);
  const ax = t.anchor === 'start' ? 0 : t.anchor === 'middle' ? -w / 2 : -w;
  const ay = t.baseline === 'bottom' ? 0 : t.baseline === 'middle' ? -(CAP * t.size) / 2 : -CAP * t.size;
  return { x: t.x + dir[0] * ax + up[0] * ay, y: t.y + dir[1] * ax + up[1] * ay, w };
}
