// Plan symbol of a product from its footprint – the part of the geometry normalisation a command needs (boot chunk).
// The rest of geometry.ts (glTF normalisation, decimation) runs only in the library editor's GLB import, so it stays
// lazy (docs/dev/editor-contract.md "Boot budget").
import type { Geometry, SymbolDef } from './model';

export const r1 = (v: number) => { const x = Math.round(v * 10) / 10; return Object.is(x, -0) ? 0 : x; };

/** Douglas–Peucker-like reduction of a closed hull to at most `max` vertices (drops the vertex with the smallest
 *  triangle area first) – keeps plan symbols light. */
export function simplifyHull(h: [number, number][], max = 24): [number, number][] {
  const out = [...h];
  const area = (a: [number, number], b: [number, number], c: [number, number]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  while (out.length > Math.max(3, max)) {
    let k = 0, best = Infinity;
    for (let i = 0; i < out.length; i++) { const v = area(out[(i - 1 + out.length) % out.length], out[i], out[(i + 1) % out.length]); if (v < best) { best = v; k = i; } }
    out.splice(k, 1);
  }
  return out;
}

/** Plan symbol of a product from its geometry footprint (or the bounding box when no footprint). */
export function footprintSymbol(productId: string, name: string, g: Geometry): SymbolDef {
  const fp = g.footprint_mm ?? [[g.bbox_m.min[0] * 1000, -g.bbox_m.max[2] * 1000], [g.bbox_m.max[0] * 1000, -g.bbox_m.max[2] * 1000], [g.bbox_m.max[0] * 1000, -g.bbox_m.min[2] * 1000], [g.bbox_m.min[0] * 1000, -g.bbox_m.min[2] * 1000]] as [number, number][];
  return { id: `sym-${productId}`.slice(0, 64), name, footprint_mm: simplifyHull(fp.map(([x, y]) => [r1(x), r1(y)] as [number, number])), product: productId };
}

