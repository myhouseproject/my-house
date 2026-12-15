// #868: one tile count everywhere – the drawing caption, the header, Properties and the status bar count tiles per
// lattice cell (a tile cut into parts is one tile), as the quantities do; the tiles to buy (offcuts taken off) are
// said apart, never shown as the tile count. Editor-only.
import { layoutCounts } from '../../../kernel/tiles/quantities';
import type { OptionLayout } from '../engine';

type Pieces = Parameters<typeof layoutCounts>[0];
const reusedText = (reused: number, buy: number) => (reused ? `, ${reused} cut from offcuts, so ${buy} to buy` : '');

/** "25 tiles (16 full + 9 cut, 2 cut from offcuts, so 23 to buy)" for one surface's pieces. */
export function surfaceTilesText(pieces: Pieces): string {
  const c = layoutCounts(pieces), laid = c.full + c.cut;
  return `${laid} tiles (${c.full} full + ${c.cut} cut${reusedText(c.reused, laid - c.reused)})`;
}

/** The whole variant: "25 tiles · 9 cut" (+ " · 2 from offcuts, 23 to buy"). */
export function tilesText(t: OptionLayout['totals']): string {
  const laid = t.laid ?? t.pieces, reused = t.reused ?? 0;
  return `${laid} tiles · ${t.cuts} cut${reused ? ` · ${reused} from offcuts, ${t.pieces} to buy` : ''}`;
}
