// Compare two versions or options of one component (E08-F02-S03) – pure helpers for CompareView.
//   sides: 'opt:<id>' (an option of this component, computed now from its parts), 'v:<version>' (a saved version,
//   evaluated by runtime.loadAt) or 'draft' (the current state). Diff = record-by-record per output port
//   (engine/diff.ts), measure deltas from the type's MeasureDefs, and per-element marks for the drawings.
import type { LoadedComponent, PortName } from '../../core/model';
import type { ComponentTypePlugin, ResolvedInputs } from '../../sdk/plugin';
import type { ContractRegistry } from '../../contracts/index';
import { diffPayload, type PayloadDiff } from '../../engine/diff';
import { OPTION_SETTING, optionViews } from '../../sdk/options';

export type Side = string;   // 'draft' | 'opt:A' | 'v:<version>'
export const parseCompare = (param: string | undefined): [Side, Side] | null => {
  if (!param) return null;
  if (param.includes('|')) { const [a, b] = param.split('|'); return [a.includes(':') || a === 'draft' ? a : `opt:${a}`, b.includes(':') || b === 'draft' ? b : `opt:${b}`]; }
  if (param.startsWith('v:')) return [param, 'draft'];
  return null;
};
export const formatCompare = (a: Side, b: Side): string => `${a}|${b}`;

/** Outputs of a component computed with the parts of one option (sync, pure plugin computes). */
export function optionOutputs(plugin: ComponentTypePlugin, lc: LoadedComponent, inputs: ResolvedInputs, optionId: string): Record<PortName, unknown> {
  const v = optionViews(lc.parts, lc.component.settings).find(x => x.id === optionId);
  if (!v) return {};
  const out: Record<PortName, unknown> = {};
  for (const [port, def] of Object.entries(plugin.outputs)) {
    if (port === 'variants') continue;
    try {
      out[port] = def.compute({ typeVersion: plugin.manifest.version, componentId: lc.component.id, workspace: lc.component.workspace,
        settings: { ...lc.component.settings, [OPTION_SETTING]: optionId }, log: () => {} }, v.parts, inputs);
    } catch { /* port fails for this option: shown as missing */ }
  }
  return out;
}

export interface MeasureDelta { id: string; label: { en: string; pl?: string }; unit: string; a?: number; b?: number; delta?: number }
export interface CompareResult {
  ports: { port: PortName; diff: PayloadDiff }[];
  measures: MeasureDelta[];
  /** Element marks by short key (fragment after '#'): drawn green / red / amber. */
  marks: { added: Set<string>; removed: Set<string>; changed: Set<string> };
  total: number;
}

const frag = (k: string) => (k.includes('#') ? k.slice(k.lastIndexOf('#') + 1) : k);

export function compareOutputs(plugin: ComponentTypePlugin, contracts: ContractRegistry, a: Record<PortName, unknown>, b: Record<PortName, unknown>): CompareResult {
  const ports: CompareResult['ports'] = [];
  const marks = { added: new Set<string>(), removed: new Set<string>(), changed: new Set<string>() };
  for (const decl of plugin.manifest.ports.outputs) {
    if (decl.name === 'variants') continue;
    const c = contracts.resolve(decl.contract);
    const d = diffPayload(c, a[decl.name], b[decl.name]);
    if (d.total === 0 && !d.added.length && !d.removed.length && !d.changed.length && d.summary === 'no change') continue;
    ports.push({ port: decl.name, diff: d });
    // drawings' item ids are display ids; their pick URNs are matched by the view – keep semantic records only
    if (c?.id === 'Drawing2D') continue;
    d.added.forEach(k => marks.added.add(frag(k))); d.removed.forEach(k => marks.removed.add(frag(k))); d.changed.forEach(k => marks.changed.add(frag(k)));
  }
  const measures: MeasureDelta[] = (plugin.measures ?? []).map(m => {
    const ev = (o: Record<PortName, unknown>) => { try { const n = o[m.port] === undefined ? undefined : m.evaluate(o[m.port]); return Number.isFinite(n) ? n : undefined; } catch { return undefined; } };
    const va = ev(a), vb = ev(b);
    return { id: m.id, label: m.label, unit: m.unit, ...(va !== undefined ? { a: va } : {}), ...(vb !== undefined ? { b: vb } : {}), ...(va !== undefined && vb !== undefined ? { delta: vb - va } : {}) };
  });
  return { ports, measures, marks, total: ports.reduce((s, p) => s + (p.diff.added.length + p.diff.removed.length + p.diff.changed.length), 0) };
}

/** Mark of a drawing item on side 'a' (before) or 'b' (after), by its pick URN or id. */
export function markOf(marks: CompareResult['marks'], item: { id: string; pick?: string }, side: 'a' | 'b'): 'added' | 'removed' | 'changed' | undefined {
  const keys = [item.pick ? frag(item.pick) : undefined, item.id].filter((x): x is string => !!x);
  const hit = (s: Set<string>) => keys.some(k => s.has(k) || [...s].some(x => k.startsWith(x + '.')));
  if (hit(marks.changed)) return 'changed';
  if (side === 'b' && hit(marks.added)) return 'added';
  if (side === 'a' && hit(marks.removed)) return 'removed';
  return undefined;
}
