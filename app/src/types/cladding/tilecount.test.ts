// #868: one surface has one tile count – the drawing caption / header (surfaceTilesText), Properties (the surface's
// quantity: full + cut) and the status bar (tilesText over the variant) agree; tiles to buy are said apart.
import { describe, expect, it } from 'vitest';
import { computeAll } from '../../sdk';
import type { FinishLayout } from '../../contracts/r2';
import cladding from './index';
import { bathroomCase } from './fixtures';
import { layoutAll, optionsViewOf } from './engine';
import { CLADDING, CladdingPart } from './model';
import { surfaceTilesText, tilesText } from './editor/tileText';

const first = (s: string) => Number(s.match(/^(\d+) tiles/)![1]);

describe('#868 one tile count per surface', () => {
  const c = bathroomCase(cladding);
  const { layouts } = layoutAll(CladdingPart.parse(c.component.parts[CLADDING]), optionsViewOf(c.component.parts, c.component.component.settings), c.inputs);
  const l = layouts[0];
  const tiled = l.surfaces.filter(s => s.layout && s.layout.bands.some(b => b.pieces.length));
  it('each surface: the drawing text counts what its quantity (Properties) counts', () => {
    expect(tiled.length).toBeGreaterThan(0);
    const f = (computeAll(cladding, c.component, c.inputs).layout as FinishLayout).finishes.filter(x => x.option === l.option.id);
    for (const s of tiled) {
      const q = f.find(x => x.surface === s.rec.urn)!.quantities;
      const own = q.reduce((a, x) => a + x.fullPieces + x.cutPieces, 0);
      expect(first(surfaceTilesText(s.layout!.bands.flatMap(b => b.pieces))), s.rec.name).toBe(own);
    }
  });
  it('the variant: the status bar leads with the tiles laid, the same sum as the surfaces; to-buy is named apart', () => {
    const sum = tiled.reduce((a, s) => a + first(surfaceTilesText(s.layout!.bands.flatMap(b => b.pieces))), 0);
    expect(first(tilesText(l.totals))).toBe(sum);
    const t = { ...l.totals, laid: 25, reused: 2, pieces: 23, cuts: 9 };
    expect(tilesText(t)).toBe('25 tiles · 9 cut · 2 from offcuts, 23 to buy');
    expect(surfaceTilesText([])).toBe('0 tiles (0 full + 0 cut)');
  });
});
