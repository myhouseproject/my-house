// Local 300-step command fuzz harness (R1-PLAN rule 3) until the shared one lands in sdk/ (agent F):
// random valid commands + undo/redo; after every step the parts pass their schemas, survive a JSON round trip
// byte-stable, every output computes, is plain JSON and validates against its contract; undoing everything
// returns to the initial parts. Test-only helper (imported by *.test.ts).
import { contracts } from '../../contracts';
import type { ComponentTypePlugin, Json, LoadedComponent, Parts, ResolvedInputs } from '../../sdk';
import { applyCommand, computeAll, examplesOf, stableStringify, validateParts } from '../../sdk';

export type Rand = () => number;
export const rng = (seed: number): Rand => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
export const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

export interface FuzzReport { steps: number; applied: number; rejected: number; undos: number; redos: number; failures: string[] }

export function fuzzCommands(plugin: ComponentTypePlugin, start: LoadedComponent, inputs: ResolvedInputs, opts: {
  steps?: number; seed?: number;
  /** Extra random payloads per command type (examples are always used too). */
  generate?: (type: string, parts: Readonly<Parts>, r: Rand) => Json[];
}): FuzzReport {
  const r = rng(opts.seed ?? 1), steps = opts.steps ?? 300;
  const history: Parts[] = [start.parts];
  let at = 0;
  const rep: FuzzReport = { steps, applied: 0, rejected: 0, undos: 0, redos: 0, failures: [] };
  const check = (parts: Parts, step: number, what: string) => {
    const errs = validateParts(plugin, parts);
    if (errs.length) rep.failures.push(`#${step} ${what}: parts invalid: ${errs.join('; ')}`);
    const text = stableStringify(parts);
    if (stableStringify(JSON.parse(JSON.stringify(parts))) !== text) rep.failures.push(`#${step} ${what}: parts not byte-stable through JSON`);
    for (const [path, decl] of Object.entries(plugin.definition.parts)) {
      const p = decl.schema.safeParse(parts[path]);
      if (p.success && stableStringify(p.data) !== stableStringify(parts[path])) rep.failures.push(`#${step} ${what}: ${path} changes when re-parsed`);
    }
    try {
      const out = computeAll(plugin, { ...start, parts }, inputs);
      for (const o of plugin.manifest.ports.outputs) {
        const schema = contracts.resolve(o.contract)?.schema, v = out[o.name];
        if (stableStringify(JSON.parse(JSON.stringify(v ?? null))) !== stableStringify(v ?? null)) rep.failures.push(`#${step} ${what}: ${o.name} is not plain JSON`);
        const res = schema?.safeParse(v);
        if (res && !res.success) rep.failures.push(`#${step} ${what}: ${o.name} fails ${o.contract}: ${res.error.issues.slice(0, 2).map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      }
    } catch (e) { rep.failures.push(`#${step} ${what}: compute threw ${(e as Error).message}`); }
  };
  for (let step = 0; step < steps && rep.failures.length < 5; step++) {
    const roll = r();
    if (roll < 0.15 && at > 0) { at--; rep.undos++; check(history[at], step, 'undo'); continue; }
    if (roll < 0.3 && at < history.length - 1) { at++; rep.redos++; check(history[at], step, 'redo'); continue; }
    const cmd = pick(r, plugin.commands), parts = history[at];
    const candidates = [...(examplesOf(cmd)?.(parts) ?? []), ...(opts.generate?.(cmd.type, parts, r) ?? [])] as Json[];
    if (!candidates.length) { rep.rejected++; continue; }
    const payload = pick(r, candidates);
    if (!cmd.schema.safeParse(payload).success) { rep.rejected++; continue; }
    let next: Parts;
    try { next = applyCommand(plugin, { ...start, parts }, cmd.type, payload); }
    catch { rep.rejected++; continue; }                          // domain rejection (e.g. unknown id) – the bus would refuse it
    history.length = at + 1; history.push(next); at++; rep.applied++;
    check(next, step, `${cmd.type} ${stableStringify(payload).slice(0, 80)}`);
  }
  if (stableStringify(history[0]) !== stableStringify(start.parts)) rep.failures.push('history[0] was mutated');
  return rep;
}
