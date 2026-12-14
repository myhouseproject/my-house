// Text metrics of the embedded drawing font (pure; no font parsing). Widths in paper mm for a text height `size`.
import { METRICS_BOLD, METRICS_REGULAR, type FontMetrics } from './fonts/metrics-data';

interface Table { adv: Map<number, number>; gid: Map<number, number>; m: FontMetrics }
const build = (m: FontMetrics): Table => {
  const adv = new Map<number, number>(), gid = new Map<number, number>();
  const gids: number[] = [];
  for (let r = 0; r < m.gidRuns.length; r += 2) for (let k = 0; k < m.gidRuns[r + 1]; k++) gids.push(m.gidRuns[r] + k);
  let i = 0;
  for (const ch of m.cps) { const cp = ch.codePointAt(0)!; adv.set(cp, parseInt(m.adv.slice(3 * i, 3 * i + 3), 36)); gid.set(cp, gids[i]); i++; }
  return { adv, gid, m };
};
let tables: { regular: Table; bold: Table } | undefined;
export const fontTable = (bold = false): Table => { tables ??= { regular: build(METRICS_REGULAR), bold: build(METRICS_BOLD) }; return bold ? tables.bold : tables.regular; };

/** Replacement for characters the subset lacks (keeps PDF and layout consistent). */
export function normalizeText(s: string): string {
  const t = fontTable();
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (t.adv.has(cp)) out += ch;
    else if (ch === '\t' || ch === '\n') out += ' ';
    else if (ch === ' ' || ch === ' ') out += ' ';
    else out += '?';
  }
  return out;
}

/** Cap height ratio of the font (text `size` = cap height × 1/ratio… we use size as the em height × 0.729 cap). */
export const CAP = METRICS_REGULAR.capHeight / 1000;

/** Width of `s` in the same unit as `size` (size = font em size). */
export function textWidth(s: string, size: number, bold = false): number {
  const t = fontTable(bold);
  let w = 0;
  for (const ch of s) w += t.adv.get(ch.codePointAt(0)!) ?? 600;
  return (w / 1000) * size;
}

/** Break text into lines no wider than `max`. */
export function wrapText(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, bold) > max) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** Shorten with an ellipsis to fit `max`. */
export function fitText(s: string, size: number, max: number, bold = false): string {
  if (textWidth(s, size, bold) <= max) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}…`, size, bold) > max) t = t.slice(0, -1);
  return `${t}…`;
}
