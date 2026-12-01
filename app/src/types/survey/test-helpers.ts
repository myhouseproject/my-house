// Test helpers for the survey plugin (not part of the bundle; imported by *.test.ts only).
import { applyCommand, computeAll, computeContext, computeOutput, type ComponentTypePlugin, type LoadedComponent, type Problem } from '../../sdk';

export { applyCommand, computeOutput, type LoadedComponent };

export function runChecks(plugin: ComponentTypePlugin, c: LoadedComponent): Problem[] {
  const outputs = computeAll(plugin, c);
  return (plugin.checks ?? []).flatMap(chk => chk.run(computeContext(plugin, c), c.parts, outputs));
}
