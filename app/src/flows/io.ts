// Import / export of workflows as YAML or JSON (like Fabric's task-flow .json: name, description, tasks, arrows;
// NOT the component assignments, which belong to one workspace). Starters are kept so a saved flow can recreate its
// components elsewhere.
import yaml from 'js-yaml';
import { parseWorkflow, type WorkflowDefinition } from './model';

export type FlowFormat = 'yaml' | 'json';

export function exportWorkflow(def: WorkflowDefinition, format: FlowFormat = 'yaml'): string {
  const doc = { schema: 'myhouse.workflow/1', ...JSON.parse(JSON.stringify(def)) as WorkflowDefinition };
  return format === 'json' ? JSON.stringify(doc, null, 2) + '\n' : yaml.dump(doc, { lineWidth: 120, noRefs: true, sortKeys: false });
}

/** Parse a YAML or JSON workflow file (JSON is YAML); throws a readable Error when invalid. */
export function importWorkflow(text: string): WorkflowDefinition {
  if (text.length > 512 * 1024) throw new Error('Plik jest za duży (maks. 512 kB)');
  let raw: unknown;
  try { raw = yaml.load(text, { schema: yaml.JSON_SCHEMA }); }
  catch (e) { throw new Error(`To nie jest poprawny plik YAML/JSON: ${(e as Error).message.split('\n')[0]}`); }
  if (!raw || typeof raw !== 'object') throw new Error('Plik nie zawiera przepływu pracy');
  const schema = (raw as { schema?: unknown }).schema;
  if (schema !== undefined && schema !== 'myhouse.workflow/1') throw new Error(`Nieobsługiwana wersja: ${String(schema)}`);
  return parseWorkflow(raw);
}

export const fileNameFor = (def: WorkflowDefinition, format: FlowFormat) => `${def.id}.workflow.${format === 'json' ? 'json' : 'yaml'}`;
