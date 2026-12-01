// EditorProps.transact (R2: D-R2-05/12, R2-C3, B-03): editor command lists → ONE runtime changeset.
// Targets: missing → the editor's own component; 'comp' → 'ws/comp'; 'ws/' (workspace commands) and 'ws/comp' as given.
import type { CommandEnvelope, ComponentId, Json, WorkspaceId } from '../../core/model';

export type EditorCommand = { type: string; target?: string; payload: Json; label?: string };

export function normalizeEditorCommands(ws: WorkspaceId, self: ComponentId, cmds: EditorCommand[]): Omit<CommandEnvelope, 'id' | 'at' | 'author'>[] {
  return cmds.map(c => {
    const t = c.target ?? `${ws}/${self}`;
    const target = (t.includes('/') ? t : `${ws}/${t}`) as CommandEnvelope['target'];
    return { type: c.type, target, payload: c.payload, ...(c.label ? { label: c.label } : {}) };
  });
}

/** The connector's source output before its element filter (snapshot outputs are unfiltered per source port). */
export function unfilteredSource(connectors: { id: string; source: { component: string; port: string } }[], outputs: Record<string, Record<string, unknown>>, connectorId: string): unknown {
  const k = connectors.find(x => x.id === connectorId);
  if (!k) return undefined;
  return outputs[String(k.source.component).split('/').pop()!]?.[k.source.port];
}
