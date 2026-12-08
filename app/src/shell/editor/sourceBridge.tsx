// G-01 / G-07: agent G's source bindings (external/bindings.ts – data only, tiny) behind F's slot (sourceSlot.ts).
// "Nowy składnik → ze źródła" and the editor's empty-state mode strip call `start()`; the dialog picks the binding and
// a configured source (G's <SourcePicker>, lazy with the external sources service) and then
//   Live:   dispatches the binding's command with { id, title, kind, sourceId, connector, policy: 'live', attribution }
//   Import: opens the component's editor, which runs the request (it needs user input such as a parcel id).
import { Suspense, lazy, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, useToast } from '../../sdk/ui/kit';
import { sourceBindings, type SourceBinding as ExternalBinding } from '../../external/bindings';
import { externalSources } from '../../contracts/external';
import { useShell } from '../context';
import { registerSourceBinding, type SourceBindingContext } from './sourceSlot';

const SourcePicker = lazy(() => import('../sources/SourcesPage').then(m => ({ default: m.SourcePicker })));

let current: SourceBindingContext | null = null;
const subs = new Set<() => void>();
const store = {
  get: () => current,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  open: (c: SourceBindingContext | null) => { current = c; subs.forEach(f => f()); },
};

/** Register one slot entry per type that has external bindings (idempotent; called at shell boot). */
export function registerExternalBindings(): void {
  const types = [...new Set(sourceBindings().map(b => b.typeId))];
  for (const type of types) {
    const pol = [...new Set(sourceBindings(type).map(b => b.policy))].filter((p): p is 'import' | 'live' => p === 'import' || p === 'live');
    registerSourceBinding({ id: `external:${type}`, label: { pl: 'Ze źródła danych…', en: 'From a data source…' }, types: [type], policies: pol, start: ctx => store.open(ctx) });
  }
}

/** The payload of a Live binding command (exported for tests). */
export function livePayload(b: ExternalBinding, src: { id: string; name: string; connector: string; attribution?: string }, n = 1) {
  return { id: `${b.capability}-${n}`, title: src.name, kind: b.capability, sourceId: src.id, connector: src.connector, policy: 'live' as const, visible: true, opacity: 1, ...(src.attribution ? { attribution: src.attribution } : {}) };
}

export function SourceBindingHost() {
  const ctx = useSyncExternalStore(store.subscribe, store.get);
  if (!ctx) return null;
  return <BindingDialog key={`${ctx.type}/${ctx.component ?? ''}`} ctx={ctx} onClose={() => store.open(null)} />;
}

function BindingDialog({ ctx, onClose }: { ctx: SourceBindingContext; onClose(): void }) {
  const { runtime, navigate, snap } = useShell();
  const toast = useToast();
  const pl = ctx.locale === 'pl';
  const list = sourceBindings(ctx.type);
  const [i, setI] = useState(0);
  const [sourceId, setSourceId] = useState('');
  const b = list[i];
  const apply = () => {
    if (!b) return;
    if (!ctx.component) { toast({ text: pl ? 'Najpierw utwórz składnik.' : 'Create the part first.', tone: 'danger' }); return; }
    if (b.policy === 'live') {
      const info = externalSources()?.list().find(s => s.id === sourceId);
      if (!info) { toast({ text: pl ? 'Wybierz skonfigurowane źródło.' : 'Pick a configured source.', tone: 'danger' }); return; }
      const lc = snap.current?.components[ctx.component];
      const n = 1 + (((lc?.parts['site.yaml'] as { layers?: unknown[] } | undefined)?.layers?.length) ?? 0);
      try {
        runtime.dispatch({ type: b.command, target: `${ctx.ws}/${ctx.component}`, payload: livePayload(b, { id: info.id, name: info.name, connector: info.connector, attribution: info.attribution }, n) } as never);
        toast({ text: pl ? `Dodano: ${b.label}` : `Added: ${b.label}` });
      } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); return; }
    } else {
      navigate({ page: 'component', ws: ctx.ws, id: ctx.component, params: {} });
      toast({ text: pl ? `${b.label}: dokończ w edytorze składnika (np. numer działki).` : `${b.label}: finish in the component editor.` });
    }
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={pl ? 'Nowy składnik ze źródła danych' : 'New part from a data source'} closeLabel={pl ? 'Zamknij' : 'Close'}
      footer={<><Button onClick={() => { navigate({ page: 'settings', section: 'sources' }); onClose(); }}>{pl ? 'Źródła danych…' : 'Data sources…'}</Button><Button variant="primary" onClick={apply} disabled={!b || (b.policy === 'live' && !sourceId)}>{b?.policy === 'live' ? (pl ? 'Dodaj' : 'Add') : (pl ? 'Dalej' : 'Next')}</Button></>}>
      {!list.length ? <p>{pl ? 'Ten typ nie ma powiązań ze źródłami.' : 'This type has no source bindings.'}</p> : <>
        <fieldset className="sh-fieldset"><legend>{pl ? 'Co pobrać' : 'What to fetch'}</legend>
          {list.map((x, k) => (
            <label key={`${x.capability}/${x.policy}`} className="sh-radio"><input type="radio" name="srcbinding" checked={k === i} onChange={() => { setI(k); setSourceId(''); }} /> {x.label}{x.help ? <span className="ds-hint"> – {x.help}</span> : null}</label>))}
        </fieldset>
        {b && <Suspense fallback={<p className="ds-hint">…</p>}><SourcePicker capability={b.capability} value={sourceId} onChange={setSourceId} readyOnly={b.policy === 'live'} label={pl ? 'Źródło danych' : 'Data source'} /></Suspense>}
      </>}
    </Dialog>);
}
