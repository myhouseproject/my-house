// Demo editor used by every fake type – the REFERENCE IMPLEMENTATION of the v2 editor contract (ux-v2 plan S2,
// docs/dev/editor-contract.md). It renders only its canvas and declares everything else with useEditorChrome:
// ribbon tabs (a tool with a letter, actions, a disabled command with its reason), the on-object toolbar for the
// selection, a view bar, Properties (three tiers) and List panes, the status hint and the canvas summary.
// It writes only through props.dispatch and keeps the selection in props.select (URL &sel=).
import { useLayoutEffect, useRef, useState } from 'react';
import type { EditorProps } from '../../sdk/plugin';
import { frameOf, useEditorChrome } from '../../sdk/frame';
import { msg } from '../../sdk/i18n';
import { Button, FieldList, I, Input, ListRows, PropsSection, StateView } from '../../sdk/ui/kit';

const ICON = { select: 'M5 3l12 9-6 1-3 6z', add: I.create, clear: I.close, check: I.check };

export default function DemoEditor(props: EditorProps) {
  const { component, locale, dispatch, selection, select, outputs } = props;
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [zoom, setZoom] = useState(100);
  const rootRef = useRef<HTMLDivElement>(null);
  const notes = ((component.parts['notes.yaml'] as { notes?: { type: string; at: string }[] } | undefined)?.notes ?? []);
  const short = component.component.type.id.split('.').pop();
  const elements = Object.values(outputs).flatMap(o => {
    const p = o as { rooms?: { number: string }[]; readings?: { key: string }[] } | undefined;
    return [...(p?.rooms?.map(r => r.number) ?? []), ...(p?.readings?.map(r => r.key) ?? [])];
  }).slice(0, 24);
  const urn = (e: string) => `${component.component.workspace}/${component.component.id}#${e}`;
  const selected = elements.find(e => selection.includes(urn(e)));
  const addEntry = () => dispatch(`${short}.addNote`, { text: 'demo' }, { label: 'Added entry' });

  const frame = frameOf(props);
  // on-object toolbar position: its own channel (no re-publish of the declaration on scroll / layout changes)
  useLayoutEffect(() => {
    const root = rootRef.current;
    const el = selected ? root?.querySelector<HTMLElement>(`[data-el="${CSS.escape(selected)}"]`) : null;
    const box = root?.closest('.ev2-canvas') ?? root;
    if (!el || !box) { frame?.setObjectAnchor?.(null); return; }
    const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    frame?.setObjectAnchor?.({ x: a.left - b.left, y: a.top - b.top + (box as HTMLElement).scrollTop, width: a.width, height: a.height });
  });

  // the declaration is rebuilt every render; handlers always see the latest state (no dependency list)
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'edit', label: 'Edit', commands: [
        { id: 'demo.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: true, run: () => undefined },
        { id: 'demo.add', label: 'Add entry', icon: ICON.add, groupStart: true, run: addEntry },
        { id: 'demo.clear', label: 'Clear selection', icon: ICON.clear, run: () => select([]), disabled: selection.length ? false : { reason: 'Nothing is selected.' } },
      ] },
      { id: 'check', label: 'Check', commands: [
        { id: 'demo.remarks', label: 'Show remarks', icon: ICON.check, run: () => frame?.openPane?.('check') },
      ] },
    ],
    objectToolbar: selected ? {
      label: `Actions for: ${selected}`,
      actions: [
        { id: 'demo.obj.add', label: 'Add entry', icon: ICON.add, run: addEntry },
        { id: 'demo.obj.clear', label: 'Deselect', icon: ICON.clear, run: () => select([]) },
      ],
      more: [{ id: 'demo.obj.remarks', label: 'Show remarks', icon: ICON.check, run: () => frame?.openPane?.('check') }],
    } : null,
    viewBar: {
      items: [{ type: 'segmented', id: 'mode', label: 'View', value: view, options: [{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }], onChange: v => setView(v as '2d' | '3d') }],
      zoom: { percent: zoom, zoomIn: () => setZoom(z => Math.min(400, z + 25)), zoomOut: () => setZoom(z => Math.max(25, z - 25)), fit: () => setZoom(100) },
    },
    panes: {
      props: {
        subtitle: selected ? 'Element selected on the drawing' : undefined,
        render: ctx => selected ? <>
          <PropsSection tier="main">
            <Input label="Name" value={selected} readOnly />
            <FieldList className="ds-flist" rows={[['Kind', 'Demo element'], ['Entries', String(notes.length)]]} />
          </PropsSection>
          <PropsSection tier="more" kind="demo-element"><FieldList className="ds-flist" rows={[['View', view.toUpperCase()]]} /></PropsSection>
          <PropsSection tier="technical" mode={ctx.mode}><FieldList className="ds-flist" rows={[['Address', urn(selected)]]} /></PropsSection>
        </> : <>
          <StateView kind="nothing-selected" compact />
          <PropsSection tier="main"><FieldList className="ds-flist" rows={[['Part', component.component.name], ['Entries', String(notes.length)]]} /></PropsSection>
          <PropsSection tier="technical" mode={ctx.mode}><FieldList className="ds-flist" rows={[['Type', component.component.type.id]]} /></PropsSection>
        </>,
      },
      list: {
        render: () => <ListRows label="Elements" groups={[{ id: 'el', label: 'Elements', rows: elements.map(e => ({ id: e, label: e, testId: `demo-row-${e}` })) }]}
          selected={selected ?? null} onSelect={e => select([urn(e)])} empty={<StateView kind="empty" compact text="Nothing drawn yet." />} />,
      },
    },
    status: {
      hint: selected ? `Selected: ${selected}. Click another element to select it.` : 'Click an element to select it.',
      facts: [{ id: 'view', text: `View: ${view.toUpperCase()}`, pro: true }],
    },
    canvasSummary: `Demo drawing with ${elements.length} elements and ${notes.length} entries.`,
    elementLabel: u => elements.find(e => urn(e) === u),
  }));

  return (
    <div ref={rootRef} className="demo-canvas" data-canvas-focus="" tabIndex={0} role="group" aria-label="Demo drawing" style={{ flex: 1, overflow: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: 'var(--canvas)', minHeight: '100%', boxSizing: 'border-box' }}>
      <div className="ds-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
        <h3 className="ds-h3">{msg(locale, 'Editor canvas (demo)')}</h3>
        <p className="ds-hint" style={{ margin: 0 }}>Real editors come from type plugins. Selection lives in the address (&amp;sel=).</p>
        {elements.length ? (
          <div className="ds-row" style={{ paddingTop: 48 }}>{elements.map(e => (
            <button key={e} type="button" data-el={e} className="ds-btn ds-btn--sm" aria-pressed={selection.includes(urn(e))}
              style={selection.includes(urn(e)) ? { borderColor: 'var(--accent)', background: 'var(--accent-tint)', color: 'var(--accent-strong)' } : undefined}
              onClick={() => select([urn(e)])}>{e}</button>
          ))}</div>
        ) : <StateView kind="empty" compact text="This part has no elements yet." />}
      </div>
      <div className="ds-card" style={{ maxWidth: 720 }}>
        <h3 className="ds-h3" style={{ marginBottom: 8 }}>Entries ({notes.length})</h3>
        {notes.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{notes.map((n, i) => <li key={i}>{n.type} · {new Date(n.at).toLocaleString(locale)}</li>)}</ul>
          : <StateView kind="empty" compact text="No entries. Add the first one – you can undo it." primary={{ label: 'Add entry', icon: I.create, onClick: addEntry }} />}
        {!frame && <Button size="sm" onClick={addEntry}>Add entry</Button>}
      </div>
    </div>
  );
}
