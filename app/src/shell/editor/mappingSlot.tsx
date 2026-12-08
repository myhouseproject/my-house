// Mount point for agent D's MappingDialog (shell/mapping/, E05-F04-S02). D's folder is not in this clone; the tech
// lead registers it at integration:   import { MappingDialog } from '../mapping/MappingDialog'; registerMappingDialog(MappingDialog);
// Until then a minimal built-in editor (one "target field = source field" per line) keeps "Edit mapping" usable.
// Props are requested for freezing in INTERFACE_REQUESTS.md (R1 – F platform, IR-F-03).
import { Suspense, lazy, useEffect, useState, type ComponentType } from 'react';
import type { ComponentId, Connector, WorkspaceId } from '../../core/model';
import type { InputPortDecl, OutputPortDecl } from '../../sdk/plugin';
import { Button, Dialog } from '../../sdk/ui/kit';
const FieldMappingDialog = lazy(() => import('./FieldMappingDialog').then(m => ({ default: m.FieldMappingDialog })));

export interface MappingDialogProps {
  open: boolean;
  onClose(): void;
  workspace: WorkspaceId;
  /** Consumer component and the connector being mapped. */
  target: ComponentId;
  connector: Connector;
  targetPort: InputPortDecl;
  /** Source component + its output port declaration (undefined when the source is missing/external). */
  source?: { component: ComponentId; name: string; port: OutputPortDecl };
  /** Current source payload (after filter) – for field pickers and previews. */
  sourcePayload: unknown;
  locale: 'pl' | 'en';
  /** Persist the mapping (null clears it). The host turns it into runtime.updateConnector(target, id, { mapping }). */
  onSave(mapping: Record<string, string> | null): void;
}

let impl: ComponentType<MappingDialogProps> | null = null;
const subs = new Set<() => void>();
/** Called once at app start by the integration (D's MappingDialog). */
export function registerMappingDialog(c: ComponentType<MappingDialogProps>) { impl = c; subs.forEach(f => f()); }

export function MappingDialogSlot(props: MappingDialogProps) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  // E04-F02-S07: different contracts (Table → Quantities …) use the field mapping editor; same contract → D's dialog
  const differs = !!props.source && props.source.port.contract.split('@')[0] !== props.targetPort.contract.split('@')[0];
  const Impl = differs ? FieldMappingDialog : impl ?? FallbackMappingDialog;
  return <Suspense fallback={null}><Impl {...props} /></Suspense>;
}

const T = {
  title: ['Mapowanie pól', 'Field mapping'],
  hint: ['Jedno przypisanie w wierszu: pole wejścia = pole źródła. Pusta lista usuwa mapowanie.', 'One assignment per line: input field = source field. An empty list removes the mapping.'],
  save: ['Zapisz mapowanie', 'Save mapping'],
  cancel: ['Anuluj', 'Cancel'],
  bad: ['Wiersz {n}: brak znaku „=”. Popraw go albo usuń – poprzednie mapowanie zostaje bez zmian.', 'Line {n}: missing "=". Fix or remove it – the previous mapping stays unchanged.'],
} as const;

function FallbackMappingDialog({ open, onClose, connector, locale, onSave }: MappingDialogProps) {
  const i = locale === 'pl' ? 0 : 1;
  const initial = Object.entries(connector.mapping ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n');
  const [text, setText] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setText(initial); setErr(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    const out: Record<string, string> = {};
    const lines = text.split('\n').map(l => l.trim());
    for (let n = 0; n < lines.length; n++) {
      if (!lines[n]) continue;
      const eq = lines[n].indexOf('=');
      if (eq < 1) { setErr(T.bad[i].replace('{n}', String(n + 1))); return; }
      out[lines[n].slice(0, eq).trim()] = lines[n].slice(eq + 1).trim();
    }
    onSave(Object.keys(out).length ? out : null);
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title={T.title[i]} closeLabel={T.cancel[i]}
      footer={<><Button onClick={onClose}>{T.cancel[i]}</Button><Button variant="primary" onClick={save}>{T.save[i]}</Button></>}>
      <p className="ds-hint">{T.hint[i]}</p>
      <textarea className="sh-textarea" aria-label={T.title[i]} rows={6} value={text} onChange={e => setText(e.target.value)} aria-invalid={!!err} aria-describedby={err ? 'sh-map-err' : undefined} />
      {err && <p id="sh-map-err" className="sh-inline-err" role="alert">{err}</p>}
    </Dialog>
  );
}
