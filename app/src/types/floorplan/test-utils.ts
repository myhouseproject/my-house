// Test helpers (re-exports + conformance without the editor render, which is owned by the plan-editor agent).
import { formatReport, runConformance } from '../../sdk/conformance';
import type { ComponentTypePlugin } from '../../sdk';
export { applyCommand, computeOutput, loadParts, type LoadedComponent, type Parts } from '../../sdk';
export async function runConformanceLite(p: ComponentTypePlugin) { const r = await runConformance(p, { skipEditor: true }); return { ok: r.ok, text: formatReport(r) }; }
