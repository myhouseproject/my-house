// Demo editor used by every fake type: shows how a plugin editor renders its own Ribbon (from ds/) inside the
// shell's editor template, writes only through props.dispatch and syncs selection through props.select.
import { useState } from 'react';
import type { EditorProps } from '../../sdk/plugin';
import { Button, EmptyState, I, Pill, Ribbon } from '../../ds';

export default function DemoEditor(props: EditorProps) {
  const { component, locale, dispatch, selection, select, inputs, outputs } = props;
  const [tab, setTab] = useState('home');
  const pl = locale === 'pl';
  const notes = ((component.parts['notes.yaml'] as { notes?: { type: string; at: string }[] } | undefined)?.notes ?? []);
  const short = component.component.type.id.split('.').pop();
  const elements = Object.values(outputs).flatMap(o => {
    const p = o as { rooms?: { number: string }[]; readings?: { key: string }[] } | undefined;
    return [...(p?.rooms?.map(r => r.number) ?? []), ...(p?.readings?.map(r => r.key) ?? [])];
  }).slice(0, 24);
  const urn = (e: string) => `${component.component.workspace}/${component.component.id}#${e}`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Ribbon
        tabs={[{ id: 'home', label: pl ? 'Narzędzia główne' : 'Home' }, { id: 'insert', label: pl ? 'Wstaw' : 'Insert' }, { id: 'view', label: pl ? 'Widok' : 'View' }]}
        activeTab={tab} onTab={setTab}
        groups={[
          { id: 'edit', label: pl ? 'Edycja' : 'Edit', commands: [
            { id: 'add', label: pl ? 'Dodaj wpis' : 'Add entry', icon: I.create, onClick: () => dispatch(`${short}.addNote`, { text: 'demo' }, { label: pl ? 'Dodano wpis' : 'Added entry' }) },
            { id: 'sel', label: pl ? 'Wyczyść zaznaczenie' : 'Clear selection', icon: I.close, size: 'small', onClick: () => select([]), disabled: !selection.length },
          ] },
          { id: 'view', label: pl ? 'Widok' : 'View', commands: [
            { id: '2d', label: '2D', icon: I.layout, active: true }, { id: '3d', label: '3D', icon: I.workspaces, size: 'small' },
          ] },
        ]}
      />
      <div style={{ flex: 1, overflow: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: 'var(--canvas)' }}>
        <div className="ds-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 className="ds-h3">{pl ? 'Płótno edytora (demo)' : 'Editor canvas (demo)'}</h3>
          <p className="ds-hint" style={{ margin: 0 }}>{pl ? 'Prawdziwe edytory dostarczają wtyczki typów. Zaznaczenie jest w adresie (&sel=).' : 'Real editors come from type plugins. Selection lives in the URL (&sel=).'}</p>
          {elements.length ? (
            <div className="ds-row">{elements.map(e => (
              <button key={e} type="button" className="ds-btn ds-btn--sm" aria-pressed={selection.includes(urn(e))}
                style={selection.includes(urn(e)) ? { borderColor: 'var(--accent)', background: 'var(--accent-tint)', color: 'var(--accent-strong)' } : undefined}
                onClick={() => select([urn(e)])}>{e}</button>
            ))}</div>
          ) : <EmptyState compact text={pl ? 'Ten składnik nie ma jeszcze elementów.' : 'This component has no elements yet.'} />}
          <div className="ds-row"><span className="ds-label">{pl ? 'Wejścia z danymi:' : 'Inputs with data:'}</span>{Object.entries(inputs).map(([p, v]) => <Pill key={p} tone="accent">{p} · {v.length}</Pill>)}{!Object.keys(inputs).length && <span className="ds-muted">—</span>}</div>
        </div>
        <div className="ds-card">
          <h3 className="ds-h3" style={{ marginBottom: 8 }}>{pl ? 'Wpisy' : 'Entries'} ({notes.length})</h3>
          {notes.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{notes.map((n, i) => <li key={i}>{n.type} · {new Date(n.at).toLocaleString(locale)}</li>)}</ul>
            : <EmptyState compact text={pl ? 'Brak wpisów. Dodaj pierwszy – możesz go cofnąć.' : 'No entries. Add the first one – you can undo it.'}
              primary={<Button variant="primary" icon={I.create} onClick={() => dispatch(`${short}.addNote`, { text: 'demo' }, { label: 'Dodano wpis' })}>{pl ? 'Dodaj wpis' : 'Add entry'}</Button>} />}
        </div>
      </div>
    </div>
  );
}
