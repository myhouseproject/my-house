// Field list of the schedule editor's column picker (editor only – kept out of compute.ts, which the boot chunk imports).
import { SEMANTIC_SCHEMA } from '../../kernel/measure/measure';
import type { TemplateDef } from './compute';

/** Columns a field list offers for a template: the base table's columns (semantic schema or virtual row keys). */
export function availableFields(tpl: TemplateDef): { id: string; type: 'string' | 'number' | 'list' }[] {
  if (tpl.source === 'finishes' || tpl.source === 'tiles' || tpl.source === 'joinery' || tpl.source === 'shopping') return tpl.columns.map(c => ({ id: c.expr!, type: c.type }));
  const cols = SEMANTIC_SCHEMA.tables[tpl.table]?.columns ?? {};
  return Object.entries(cols).filter(([, t]) => t !== 'status').map(([id, t]) => ({ id, type: t === 'list' ? 'list' : t === 'number' ? 'number' : 'string' }));
}
