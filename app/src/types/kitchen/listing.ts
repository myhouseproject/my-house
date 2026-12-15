// #859: the Runs list (List pane) says where each run starts, like the "Run C1 starts from corner N1 (mm)" field.
// Editor-only.
import type { Analysis, LRun } from './compute';

const mm = (v: number) => String(Math.round(v));

/** "Run C1 · wall S1 · starts 1394 mm from N1" (+ " · wall units" for the upper row). */
export function runGroup(lr: LRun, upper: boolean): string {
  const from = lr.wall?.corners[0];
  return `Run ${lr.run.id} · wall ${lr.run.wall} · starts ${mm(lr.run.start)} mm from ${from ?? 'the corner'}${upper ? ' · wall units' : ''}`;
}

/** #844: worktop pieces per run, in run order ("Run C1 · piece 1"), with their lengths in mm. */
export function worktopPieces(a: Analysis): { key: string; label: string; length: number }[] {
  return a.runs.filter(r => r.placed).flatMap(r => r.worktops.map((w, i) => ({
    key: `${r.run.id}.${i}`, label: `Run ${r.run.id}${r.worktops.length > 1 ? ` · piece ${i + 1}` : ''}`, length: Math.round(w.u1 - w.u0),
  })));
}

/** The status-bar line the Worktop command reports. */
export function worktopSummary(a: Analysis): string {
  const p = worktopPieces(a), total = p.reduce((s, x) => s + x.length, 0);
  return p.length ? `Worktop ${a.s.worktop} mm thick, ${p.length} ${p.length === 1 ? 'piece' : 'pieces'}, ${mm(total)} mm in all – change it in Properties › Worktop.`
    : `Worktop ${a.s.worktop} mm thick – no worktop yet: it is laid over the base units of a run.`;
}
