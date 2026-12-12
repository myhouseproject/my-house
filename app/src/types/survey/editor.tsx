// Survey (E13-F01) desktop editor on the v2 editor contract (ux-v2 S6c). The table is the truth; the sketch and the
// evidence photo are other views of the same readings. The phone Measure screen lives in ./capture (S6p).
//   Measure   Select V · Add reading N │ Approve · Mark to verify · Pin on photo │ More tools (Remove reading)
//   Check     Check measurements · Unmapped only
//   View bar  Show: Table | Sketch | Photo · Room ▾ · zoom (sketch / photo)
//   Panes     Properties (reading: label, value, method, room, status, face; note, who / when / device, site photo
//             under More settings; key, expression and mapping in Technical data – nothing selected: the survey's
//             evidence photo and note), List (readings grouped by room – the keyboard path)
// On-object toolbar of the selected row: Approve · Edit value · Pin on photo · More (Mark to verify, Remove).
// Keyboard: the table is one tab stop; arrows move the selection, Enter edits the value in Properties.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json, ReadingStatus, Urn } from '../../sdk';
import { STATUS_COLOR, STATUS_LABEL, elementOf, fmtMm, fmtNum, frameOf, inputPayloads, parseLength, readPart, urnOf, useEditorChrome } from '../../sdk';
import type { ChromeCommand } from '../../sdk/chrome';
import { StatusPill } from '../../sdk/ui';
import { Button, FieldList, Input, ListRows, NumberField, PropsSection, Select, StateView, TextArea, detailsText } from '../../sdk/ui/kit';
import { checkOptions, roomOf, surveyFindings } from './checks';
import { READINGS, type FileSet, type Method, type Reading, type ReadingsPart } from './model';
import { DATUM_LABEL, METHOD_LABEL } from './labels';
import { isPlanLevel, roomsOf, type PlanLevelLike, type RoomGeom } from './plan';
import './survey.css';
import './commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

const isImg = (p: string) => /\.(jpe?g|png|webp|gif|heic)$/i.test(p);
type Extras = { outputOf?(component: string, port: string): unknown };
type Show = 'table' | 'sketch' | 'photo';
type Err = { text: string; details?: unknown } | null;
export const FOCUS_ATTR = 'data-sv-focus';
const READ_ONLY = 'This is a past version or a view-only screen – it cannot be changed.';
const ICON = {
  select: 'M5 3l12 9-6 1-3 6z', add: 'M12 5v14M5 12h14', approve: 'M5 12l5 5 9-10', verify: 'M12 8v5M12 16h.01M4 20h16L12 4z',
  pin: 'M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  check: 'M5 12l5 5 9-10', filter: 'M4 5h16l-6 8v6l-4-2v-4z', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', more: 'M5 12h.01M12 12h.01M19 12h.01',
};
const STATUS_EN = (s: ReadingStatus) => STATUS_LABEL[s].en;

function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

/** Keys of readings mapped on any consumer connector (Survey → Floor plan mapping, stored by the mapping dialog). */
export function mappedKeys(props: Pick<EditorProps, 'component' | 'project'>): { keys: Map<string, string>; plans: { id: string; name: string }[] } {
  const { id } = props.component.component, keys = new Map<string, string>(), plans: { id: string; name: string }[] = [];
  for (const c of Object.values(props.project.components)) {
    for (const k of c.component.connectors) {
      const src = k.source.component.slice(k.source.component.indexOf('/') + 1);
      if (src !== id) continue;
      plans.push({ id: c.component.id, name: c.component.name });
      for (const [key, spec] of Object.entries(k.mapping ?? {})) if (spec && spec !== '-') keys.set(key, `${c.component.name}: ${spec.replace(/^\w+:/, '')}`);
    }
  }
  return { keys, plans };
}
/** Keyboard crosshair on the evidence photo (% of width / height): arrows move 1 % (big: 10 %), clamped to the photo. */
export function moveCross(from: [number, number], key: string, big = false): [number, number] | null {
  const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (!d[key]) return null;
  const k = big ? 10 : 1, c = (v: number) => Math.min(100, Math.max(0, Math.round(v * 10) / 10));
  return [c(from[0] + d[key][0] * k), c(from[1] + d[key][1] * k)];
}
const meta = (m: Reading) => [m.method ? METHOD_LABEL[m.method].en : null, m.by, m.at ? m.at.slice(0, 10) : null, m.device].filter(Boolean).join(' · ');

export default function SurveyEditor(props: EditorProps) {
  const { component, dispatch, inputs, blobUrl, selection, select } = props;
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const spec = readPart<ReadingsPart>(component.parts, READINGS);
  const { workspace, id } = component.component;
  const [show, setShow] = useState<Show>('table');
  const [pinning, setPinning] = useState(false);
  const [cross, setCross] = useState<[number, number] | null>(null);   // keyboard crosshair on the evidence photo (% of w / h)
  useEffect(() => { setCross(null); if (pinning) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-testid="sv-photo"]')?.focus()); }, [pinning]);
  const [adding, setAdding] = useState(false);
  const [roomFilter, setRoomFilter] = useState('');
  const [unmappedOnly, setUnmappedOnly] = useState(false);
  const [err, setErr] = useState<Err>(null);
  const [zoom, setZoom] = useState(100);
  const root = useRef<HTMLDivElement>(null);
  const selKey = selection.map(elementOf).find(k => spec.readings.some(r => r.key === k));
  const cur = spec.readings.find(r => r.key === selKey);
  const selected = useMemo(() => new Set(selKey ? [selKey] : []), [selKey]);
  const images = useMemo(() => inputPayloads<FileSet>(inputs, 'evidence').flatMap(fs => fs.files.filter(f => f.mime.startsWith('image/') || isImg(f.blob)).map(f => ({ blob: f.blob, name: f.name }))), [inputs]);
  const findings = useMemo(() => surveyFindings(spec.readings, checkOptions(component.component.settings)), [spec, component.component.settings]);
  const { keys: mapped, plans } = useMemo(() => mappedKeys(props), [props.project, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const level = useMemo(() => {
    const out = (props as EditorProps & Extras).outputOf;
    for (const p of plans) { const v = out?.(p.id, 'level'); if (isPlanLevel(v)) return v; }
    return undefined;
  }, [plans, props]);
  const rooms = useMemo(() => [...new Set(spec.readings.map(roomOf).filter((r): r is string => !!r))].sort(), [spec]);
  const isUnmapped = (r: Reading) => !mapped.has(r.key) && r.target?.quantity !== 'diagonal';
  const shown = spec.readings.filter(r => (!roomFilter || roomOf(r) === roomFilter) && (!unmappedOnly || isUnmapped(r)));
  const unmappedCount = spec.readings.filter(isUnmapped).length;
  const report = (t: string) => frame?.report?.(t, { undo: true });
  const run = (type: string, payload: unknown, done?: string): boolean => {
    if (ro) return false;
    try { dispatch(type, payload as Json); if (done) report(done); setErr(null); return true; }
    catch (e) { setErr({ text: /requires a method/i.test(String(e)) ? 'An approved measurement needs a method. Choose how it was measured in Properties.' : 'This change could not be made. Your project is safe.', details: e }); return false; }
  };
  const choose = useStableFn((key: string | null) => select(key ? [urnOf(workspace, id, key) as Urn] : []));
  const focusField = useStableFn((f: string) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLInputElement>(`[${FOCUS_ATTR}="${f}"]`);
      if (el) { el.focus(); el.select?.(); return; }
      if (++tries < 12) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  const approve = (m: Reading) => {
    if (!m.method) { setErr({ text: `“${m.label}”: choose how it was measured (Method) before approving.` }); focusField('method'); return; }
    run('survey.approve', { key: m.key }, `“${m.label}” approved as measured.`);
  };
  useEffect(() => frame?.onReveal?.(urns => { const k = urns.map(elementOf).find(x => spec.readings.some(r => r.key === x)); if (k) { setShow('table'); choose(k); } }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const row = cur && show === 'table' ? root.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(cur.key)}"]`) : null;
    const base = root.current?.getBoundingClientRect();
    if (!row || !base) { frame.setObjectAnchor(null); return; }
    const r = row.getBoundingClientRect();
    frame.setObjectAnchor({ x: r.left - base.left, y: r.top - base.top, width: Math.min(r.width, 480), height: r.height });
  });

  // ───────── chrome ─────────
  const dis = (reason?: string): Pick<ChromeCommand, 'disabled'> => (reason ? { disabled: { reason } } : {});
  const selWhy = ro ? READ_ONLY : !cur ? 'Select a reading first (List pane or the table).' : undefined;
  const approveCmd: ChromeCommand = { id: 'survey.approve', label: 'Approve', icon: ICON.approve, run: () => cur && approve(cur), ...dis(selWhy ?? (cur?.status === 'measured' ? 'This reading is already approved.' : undefined)) };
  const verifyCmd: ChromeCommand = { id: 'survey.toVerify', label: 'Mark to verify', icon: ICON.verify, run: () => cur && run('survey.updateReading', { key: cur.key, status: 'to_verify' }, `“${cur.label}” marked to verify.`), ...dis(selWhy ?? (cur?.status === 'to_verify' ? 'This reading already waits for verification.' : undefined)) };
  const pinCmd: ChromeCommand = { id: 'survey.pin', label: 'Pin on photo', icon: ICON.pin, kind: 'tool', active: pinning, run: () => { setPinning(p => !p); setShow('photo'); }, ...dis(selWhy ?? (!spec.evidence ? 'Choose an evidence photo first (Properties, with nothing selected).' : undefined)) };
  const removeCmd: ChromeCommand = { id: 'survey.remove', label: 'Remove reading', icon: ICON.trash, run: () => { if (cur && run('survey.removeReading', { key: cur.key }, `Reading “${cur.label}” removed.`)) choose(null); }, ...dis(selWhy) };
  const addWhy = ro ? READ_ONLY : undefined;
  const startAdd = () => { setShow('table'); setAdding(true); setErr(null); };
  const summary = `Survey: ${spec.readings.length} readings, ${spec.readings.filter(r => r.status === 'to_verify').length} to verify, ${unmappedCount} not used by a plan.${cur ? ` Selected: ${cur.label}, ${fmtMm(cur.value_mm, 'en')}, ${STATUS_EN(cur.status)}.` : ''} Showing: ${show}.`;
  const hint = pinning ? `Click the spot on the photo where “${cur?.label}” was measured, or move the crosshair with the arrow keys and press Enter.${cross ? ` Crosshair at ${cross[0]} %, ${cross[1]} %.` : ''} Esc cancels.`
    : adding ? 'Type what was measured and the value as written (e.g. 265 cm or 75+100+90cm), then Add.'
      : cur ? `${cur.label}: ${fmtMm(cur.value_mm, 'en')} (${STATUS_EN(cur.status)}). Enter edits the value; arrows move to the next reading.`
        : spec.readings.length ? 'Select a reading: arrow keys in the table, or the List pane.' : 'No readings yet. Add one (N), or measure with the phone (Measure).';
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'measure', label: 'Measure', commands: [
        { id: 'survey.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: !pinning && !adding, run: () => { setPinning(false); setAdding(false); } },
        { id: 'survey.add', label: 'Add reading', icon: ICON.add, shortcut: 'N', run: startAdd, ...dis(addWhy) },
        { ...approveCmd, groupStart: true }, verifyCmd, pinCmd,
        { id: 'survey.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', items: [removeCmd] },
      ] },
      { id: 'check', label: 'Check', commands: [
        { id: 'survey.check', label: 'Check measurements', icon: ICON.check, keywords: ['diagonals', 'remarks'], run: () => frame?.openPane?.('check') },
        { id: 'survey.unmapped', label: `Unmapped only (${unmappedCount})`, icon: ICON.filter, kind: 'tool', active: unmappedOnly, run: () => setUnmappedOnly(u => !u) },
      ] },
    ],
    objectToolbar: cur && show === 'table' && !pinning && !adding ? {
      label: `Actions for: ${cur.label}`,
      actions: [approveCmd, { id: 'survey.editValue', label: 'Edit value', icon: ICON.edit, run: () => focusField('value'), ...dis(ro ? READ_ONLY : undefined) }, pinCmd],
      more: [verifyCmd, removeCmd],
    } : null,
    viewBar: {
      items: [
        { type: 'segmented' as const, id: 'show', label: 'Show', value: show, options: [{ value: 'table', label: 'Table' }, { value: 'sketch', label: 'Sketch' }, ...(spec.evidence ? [{ value: 'photo', label: 'Photo' }] : [])], onChange: (v: string) => { setShow(v as Show); setPinning(false); } },
        ...(rooms.length ? [{ type: 'select' as const, id: 'room', label: 'Room', value: roomFilter, options: [{ value: '', label: 'All rooms' }, ...rooms.map(r => ({ value: r, label: r }))], onChange: (v: string) => setRoomFilter(v) }] : []),
      ],
      ...(show === 'photo' ? { zoom: { percent: zoom, zoomIn: () => setZoom(z => Math.min(400, Math.round(z * 1.25))), zoomOut: () => setZoom(z => Math.max(25, Math.round(z * 0.8))), fit: () => setZoom(100) } } : {}),
    },
    panes: {
      props: { subtitle: cur ? `Reading “${cur.label}”` : 'The survey', render: c => cur
        ? <ReadingProps key={cur.key} r={cur} readOnly={ro || c.readOnly} mode={c.mode} run={run} approve={approve} err={err} mapping={mapped.get(cur.key)} blobUrl={blobUrl} />
        : <SurveyProps spec={spec} images={images} readOnly={ro || c.readOnly} run={run} findings={findings} err={err} plans={plans} /> },
      list: { subtitle: `${spec.readings.length} readings`, render: () => <ListRows label="Readings" selected={cur?.key ?? null} onSelect={k => { setShow('table'); choose(k); }}
        empty={<StateView kind="empty" compact text="No readings yet." primary={!ro ? { label: 'Add reading', onClick: startAdd } : undefined} />}
        groups={[...rooms.map(r => ({ id: r, label: `Room ${r}`, rows: spec.readings.filter(x => roomOf(x) === r) })), { id: '-', label: 'Without a room', rows: spec.readings.filter(x => !roomOf(x)) }]
          .map(g => ({ id: g.id, label: g.label, rows: g.rows.map(x => ({ id: x.key, label: x.label, value: `${fmtNum(x.value_mm, 'en', 0)} · ${STATUS_EN(x.status)}`, testId: `sv-row-${x.key}` })) }))} /> },
    },
    status: { hint, tone: err ? 'danger' : undefined, facts: [{ id: 'n', text: `${spec.readings.length} readings` }, { id: 'tol', text: `Tolerance ${checkOptions(component.component.settings).tolerance_mm} mm`, pro: true }, ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])] },
    canvasSummary: summary,
    elementLabel: urn => spec.readings.find(r => r.key === elementOf(urn))?.label,
  }));

  // ───────── canvas ─────────
  const pinAt = (pin: [number, number]) => {
    if (!cur) return;
    run('survey.setPin', { key: cur.key, pin }, `“${cur.label}” pinned on the photo.`);
    setPinning(false);
  };
  const onPhoto = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinning || !cur) return;
    const r = e.currentTarget.getBoundingClientRect();
    pinAt([Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10]);
  };
  /** Pin on photo by keyboard: arrows move a crosshair (1 %, Shift 10 %), Enter places the pin, Esc cancels. */
  const onPhotoKey = (e: React.KeyboardEvent) => {
    if (!pinning || e.ctrlKey || e.metaKey) return;
    const next = moveCross(cross ?? cur?.pin ?? [50, 50], e.key, e.shiftKey);
    if (next) { e.preventDefault(); setCross(next); return; }
    if (e.key === 'Enter') { e.preventDefault(); pinAt(cross ?? cur?.pin ?? [50, 50]); return; }
    if (e.key === 'Escape') { e.preventDefault(); setPinning(false); }
  };
  const onTableKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return;
    const i = shown.findIndex(r => r.key === cur?.key);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = shown[Math.max(0, Math.min(shown.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) choose(n.key); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const n = e.key === 'Home' ? shown[0] : shown.at(-1); if (n) choose(n.key); return; }
    if (e.key === 'Enter' && cur) { e.preventDefault(); focusField('value'); return; }
    if (e.key === 'Escape') { if (pinning || adding) { e.preventDefault(); setPinning(false); setAdding(false); } else if (cur) { e.preventDefault(); choose(null); } }
  };
  return (
    <div className="sv" ref={root}>
      {err && <div className="sv-err"><StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} primary={{ label: 'Dismiss', onClick: () => setErr(null) }} /></div>}
      {adding && <AddRow room={roomFilter} onCancel={() => setAdding(false)} onAdd={(p, label) => { if (run('survey.addReading', p, `Reading “${label}” added – it waits for verification.`)) setAdding(false); }} />}
      {show === 'table' && (
        <div className="sv-table" data-canvas-focus="" tabIndex={0} role="grid" aria-label={summary} aria-rowcount={shown.length + 1} onKeyDown={onTableKey}
          aria-activedescendant={cur ? `sv-r-${cur.key}` : undefined} data-testid="sv-table">
          {spec.readings.length === 0 ? <StateView kind="empty" title="No readings yet" text="Type the first value as the contractor wrote it (e.g. “75+100+90cm”), or measure a room with the phone (Measure)."
            primary={!ro ? { label: 'Add reading', onClick: startAdd, testId: 'sv-add-first' } : undefined} />
            : <table className="sv-grid">
              <thead><tr role="row"><th scope="col">#</th><th scope="col">Reading</th><th scope="col" className="r">Value</th><th scope="col">Status</th><th scope="col">Used by</th></tr></thead>
              <tbody>{shown.map(m => (
                <tr key={m.key} id={`sv-r-${m.key}`} role="row" aria-selected={selected.has(m.key)} data-key={m.key} className={selected.has(m.key) ? 'is-selected' : ''} onClick={() => choose(m.key)}>
                  <td className="ds-hint">{spec.readings.indexOf(m) + 1}</td>
                  <td>{m.label}<div className="ds-hint">{m.expression ? `“${m.expression}”` : m.key}{m.datum ? ` · ${DATUM_LABEL[m.datum]?.en ?? m.datum}` : ''}{m.room ? ` · ${m.room}` : ''}{m.photo ? ' · photo' : ''}</div></td>
                  <td className="r num">{fmtMm(m.value_mm, 'en')}{meta(m) && <div className="ds-hint">{meta(m)}</div>}</td>
                  <td><StatusPill status={m.status} locale="en" /></td>
                  <td className="ds-hint">{m.target?.quantity === 'diagonal' ? 'check only' : mapped.get(m.key) ?? <span className="sv-unmapped">not used yet</span>}</td>
                </tr>))}</tbody>
            </table>}
          {spec.readings.length > 0 && !shown.length && <StateView kind="empty" compact text="No reading matches the filter." primary={{ label: 'Show all', onClick: () => { setRoomFilter(''); setUnmappedOnly(false); } }} />}
        </div>)}
      {show === 'sketch' && <div className="sv-pad" data-canvas-focus="" tabIndex={-1}><Sketch readings={shown} level={level} selected={selected} readOnly={ro} label={summary} onSelect={k => choose(k)} onSketch={(key, line) => run('survey.setSketch', { key, line }, line ? 'Sketch line placed.' : 'Sketch line removed.')} /></div>}
      {show === 'photo' && spec.evidence && (
        <div className="sv-pad" data-canvas-focus="" tabIndex={0} role={pinning ? 'application' : 'region'} data-testid="sv-photo" onKeyDown={onPhotoKey}
          aria-label={pinning ? `Pin “${cur?.label}” on the photo: click the spot, or move the crosshair with the arrow keys and press Enter. Esc cancels.${cross ? ` Crosshair at ${cross[0]} %, ${cross[1]} %.` : ''}` : `Evidence photo with ${spec.readings.filter(r => r.pin).length} pinned readings`}>
          <div className={'sv-photo' + (pinning ? ' picking' : '')} style={{ width: `${zoom}%` }} onClick={onPhoto}>
            <img src={blobUrl(spec.evidence)} alt="Evidence photo" />
            {pinning && cross && <span className="sv-cross" style={{ left: cross[0] + '%', top: cross[1] + '%' }} aria-hidden="true" />}
            {spec.readings.map((m, k) => m.pin && <span key={m.key} className={'sv-pin ' + (m.status === 'to_verify' ? 'v' : 'ok') + (selected.has(m.key) ? ' sel' : '')} style={{ left: m.pin[0] + '%', top: m.pin[1] + '%' }} title={m.label}>{k + 1}</span>)}
          </div>
        </div>)}
    </div>);
}

function AddRow({ room, onAdd, onCancel }: { room: string; onAdd(p: Record<string, unknown>, label: string): void; onCancel(): void }) {
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [method, setMethod] = useState<Method | ''>('');
  const [rm, setRm] = useState(room);
  const [bad, setBad] = useState<{ label?: string; value?: string }>({});
  const submit = () => {
    const p = parseLength(text);
    const b = { ...(!label.trim() ? { label: 'Say what was measured, e.g. Wall S3 finished.' } : {}), ...(!p || p.relative ? { value: 'Type a length such as 265 cm, 2.65 m or 75+100+90cm.' } : {}) };
    setBad(b);
    if (b.label || b.value || !p) return;
    onAdd({ label: label.trim(), value_mm: p.value, ...(p.expression !== String(p.value) ? { expression: p.expression } : {}), ...(method ? { method } : {}), ...(rm.trim() ? { room: rm.trim().toUpperCase() } : {}) }, label.trim());
  };
  return <form className="sv-add" aria-label="New reading" onSubmit={e => { e.preventDefault(); submit(); }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <Input autoFocus label="What was measured" value={label} error={bad.label} placeholder="e.g. Wall S3 finished" onChange={e => setLabel(e.target.value)} data-testid="sv-add-label" />
    <Input label="Value" value={text} error={bad.value} placeholder="e.g. 265 cm" onChange={e => setText(e.target.value)} data-testid="sv-add-value" />
    <Select label="Method" value={method} placeholder="Not known yet" onChange={v => setMethod(v as Method | '')} options={(Object.keys(METHOD_LABEL) as Method[]).map(m => ({ value: m, label: METHOD_LABEL[m].en }))} />
    <Input label="Room" value={rm} placeholder="e.g. R01" onChange={e => setRm(e.target.value)} />
    <div className="sv-add__acts"><Button type="submit" variant="primary" size="sm" data-testid="sv-add-save">Add</Button><Button type="button" size="sm" onClick={onCancel}>Cancel</Button></div>
  </form>;
}

function DraftText({ label, stored, onSave, disabled, multiline, attr }: { label: string; stored: string; onSave(v: string): void; disabled: boolean; multiline?: boolean; attr?: string }) {
  const [t, setT] = useState(stored);
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setT(stored); }, [stored]);
  const commit = () => { const was = typed.current; typed.current = false; if (was && t.trim() !== stored) onSave(t.trim()); };
  const common = { label, value: t, disabled, onBlur: commit, ...(attr ? { [FOCUS_ATTR]: attr } : {}) };
  return multiline ? <TextArea {...common} rows={3} onChange={e => { typed.current = true; setT(e.target.value); }} />
    : <Input {...common} onChange={e => { typed.current = true; setT(e.target.value); }} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}

function ReadingProps({ r, readOnly, mode, run, approve, err, mapping, blobUrl }: {
  r: Reading; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, done?: string): boolean; approve(r: Reading): void; err: Err; mapping?: string; blobUrl(p: string): string;
}) {
  const upd = (patch: Record<string, unknown>, done: string) => run('survey.updateReading', { key: r.key, ...patch }, done);
  return <div className="sv-props">
    {err && <StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} />}
    <PropsSection tier="main">
      <DraftText label="What was measured" stored={r.label} disabled={readOnly} onSave={v => v && upd({ label: v }, 'Label saved.')} />
      <NumberField label="Value" value={r.value_mm} unit="mm" locale="en" min={0} readOnly={readOnly} {...{ [FOCUS_ATTR]: 'value', 'data-testid': 'sv-value' }}
        hint={r.expression ? `As written: “${r.expression}”` : undefined}
        onCommit={(mm, info) => upd({ value_mm: mm, expression: info.expression, status: 'to_verify' }, `“${r.label}” corrected to ${fmtMm(mm, 'en')} – it waits for verification.`)} />
      <Select label="Method" value={r.method ?? ''} disabled={readOnly} placeholder="Not known yet" options={(Object.keys(METHOD_LABEL) as Method[]).map(m => ({ value: m, label: METHOD_LABEL[m].en }))}
        onChange={v => v ? upd({ method: v }, `Method: ${METHOD_LABEL[v as Method].en}.`) : run('survey.clearMeta', { key: r.key, fields: ['method'] }, 'Method cleared.')} {...{ [FOCUS_ATTR]: 'method' }} />
      <DraftText label="Room" stored={r.room ?? ''} disabled={readOnly} onSave={v => upd({ room: v.toUpperCase() }, `Room: ${v.toUpperCase()}.`)} />
      <Select label="Face" value={r.datum ?? 'finished'} disabled={readOnly} options={Object.entries(DATUM_LABEL).map(([k, v]) => ({ value: k, label: v.en }))} onChange={v => upd({ datum: v }, `Face: ${DATUM_LABEL[v]?.en ?? v}.`)} />
    </PropsSection>
    <div className="sv-status"><StatusPill status={r.status} locale="en" />
      {!readOnly && (r.status === 'measured' ? <Button size="sm" onClick={() => upd({ status: 'to_verify' }, `“${r.label}” marked to verify.`)}>Mark to verify</Button>
        : <Button size="sm" variant="primary" onClick={() => approve(r)} data-testid="sv-approve">Approve</Button>)}</div>
    <PropsSection tier="more" kind="reading" marked={!!(r.note || r.by || r.device || r.photo)}>
      <DraftText multiline label="Note" stored={r.note ?? ''} disabled={readOnly} onSave={v => upd({ note: v }, 'Note saved.')} />
      <DraftText label="Measured by" stored={r.by ?? ''} disabled={readOnly} onSave={v => upd({ by: v }, 'Saved.')} />
      <DraftText label="Device" stored={r.device ?? ''} disabled={readOnly} onSave={v => upd({ device: v }, 'Saved.')} />
      {r.photo ? <figure className="sv-fig"><img src={blobUrl(r.photo)} alt={`Site photo of ${r.label}`} /><figcaption className="ds-hint">Site photo (location removed). <a href={blobUrl(r.photo)} target="_blank" rel="noreferrer">Open</a></figcaption></figure>
        : <p className="ds-hint">No site photo. Photos are added on the phone (Measure › Add photo).</p>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[['Key', r.key], ['Value', `${r.value_mm} mm`], ['Expression', r.expression ?? '–'], ['Measured at', r.at ?? '–'], ['Element', r.target ? `${r.target.element} · ${r.target.quantity}` : '–'], ['Used by', mapping ?? 'not used yet'], ...(r.segmentOf ? [['Segment of', r.segmentOf] as [string, string]] : [])]} />
    </PropsSection>
  </div>;
}

function SurveyProps({ spec, images, readOnly, run, findings, err, plans }: {
  spec: ReadingsPart; images: { blob: string; name: string }[]; readOnly: boolean; run(type: string, p: unknown, done?: string): boolean;
  findings: ReturnType<typeof surveyFindings>; err: Err; plans: { id: string; name: string }[];
}) {
  const ok = findings.filter(f => f.level === 'ok');
  return <div className="sv-props">
    <StateView kind="nothing-selected" compact text="Nothing selected. Pick a reading in the table or the List." />
    {err && <StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} />}
    <PropsSection tier="main">
      <Select label="Evidence photo" value={spec.evidence ?? ''} disabled={readOnly || !images.length} placeholder={images.length ? 'No photo' : 'Connect Documents with a photo first'}
        options={images.map(p => ({ value: p.blob, label: p.name }))} onChange={v => run('survey.setEvidence', { blob: v || null }, v ? 'Evidence photo chosen.' : 'Evidence photo removed.')} />
      <DraftText multiline label="Survey note" stored={spec.note ?? ''} disabled={readOnly} onSave={v => run('survey.setNote', { note: v }, 'Note saved.')} />
    </PropsSection>
    <FieldList className="ds-flist" rows={[['Readings', String(spec.readings.length)], ['To verify', String(spec.readings.filter(r => r.status === 'to_verify').length)], ['Used by', plans.map(p => p.name).join(', ') || 'no plan yet']]} />
    {ok.length > 0 && <div className="sv-ok"><span className="ds-label">Checks that pass</span><ul>{ok.map(f => <li key={f.id}>{f.message.en}</li>)}</ul></div>}
  </div>;
}

// ───────── sketch view ─────────
type Line = { key: string; a: [number, number]; b: [number, number]; label: string; status: ReadingStatus; anchor?: [number, number] };

/** Where a reading's measurement line lies in plan coordinates (plan mode). */
export function planLines(readings: Reading[], level: PlanLevelLike, rooms: RoomGeom[] = roomsOf(level)): Line[] {
  const out: Line[] = [];
  for (const r of readings) {
    const t = r.target; if (!t) continue;
    const label = `${fmtNum(r.value_mm, 'en')}`;
    if (t.quantity === 'thickness') {
      const w = level.walls.find(x => x.id === t.element || x.group === t.element); const q = w?.rect; if (!q) continue;
      const m: [number, number] = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
      out.push({ key: r.key, a: q[2] - q[0] < q[3] - q[1] ? [q[0], m[1]] : [m[0], q[1]], b: q[2] - q[0] < q[3] - q[1] ? [q[2], m[1]] : [m[0], q[3]], label, status: r.status });
      continue;
    }
    const room = rooms.find(x => t.element === x.id || t.element.startsWith(x.id + '.') || (t.from ?? '').startsWith(x.id + '.'));
    if (!room) continue;
    const cx = room.polygon.reduce((s, p) => s + p[0], 0) / room.polygon.length, cy = room.polygon.reduce((s, p) => s + p[1], 0) / room.polygon.length;
    const inset = (p: [number, number], d: number): [number, number] => { const dx = cx - p[0], dy = cy - p[1], l = Math.hypot(dx, dy) || 1; return [p[0] + (dx / l) * d, p[1] + (dy / l) * d]; };
    if (t.quantity === 'length') {
      const s = room.sides.find(x => x.element === t.element); if (!s) continue;
      const n = s.axis === 'x' ? [0, Math.sign(cy - s.a[1]) * 250] : [Math.sign(cx - s.a[0]) * 250, 0];
      out.push({ key: r.key, a: [s.a[0] + n[0], s.a[1] + n[1]], b: [s.b[0] + n[0], s.b[1] + n[1]], label, status: r.status });
    } else if (t.quantity === 'diagonal' && t.from && t.to) {
      const a = room.corners.find(c => c.element === t.from)?.at, b = room.corners.find(c => c.element === t.to)?.at;
      if (a && b) out.push({ key: r.key, a: inset(a, 150), b: inset(b, 150), label, status: r.status });
    } else if (t.quantity === 'height') {
      out.push({ key: r.key, a: [cx, cy], b: [cx, cy], label: `h ${label}`, status: r.status, anchor: [cx, cy] });
    } else if (t.quantity === 'offset' && t.from) {
      const ci = room.corners.findIndex(c => c.element === t.from); if (ci < 0) continue;
      for (const s of [room.sides[ci], room.sides[(ci - 1 + room.sides.length) % room.sides.length]]) {
        const o = s.openings.find(x => x.id === t.element); if (!o) continue;
        const fromStart = s === room.sides[ci], L = s.length || 1, f = fromStart ? o.from / L : o.to / L;
        const corner = room.corners[ci].at, end: [number, number] = [s.a[0] + (s.b[0] - s.a[0]) * f, s.a[1] + (s.b[1] - s.a[1]) * f];
        out.push({ key: r.key, a: inset(corner, 120), b: inset(end, 120), label, status: r.status }); break;
      }
    } else if (t.quantity === 'width') {
      for (const s of room.sides) { const o = s.openings.find(x => x.id === t.element); if (!o) continue;
        const L = s.length || 1, p = (f: number): [number, number] => [s.a[0] + (s.b[0] - s.a[0]) * f, s.a[1] + (s.b[1] - s.a[1]) * f];
        out.push({ key: r.key, a: inset(p(o.from / L), 120), b: inset(p(o.to / L), 120), label, status: r.status }); break; }
    }
  }
  return out;
}

const SNAP = 50;   // free sketch grid (mm)
export function Sketch({ readings, level, selected, onSelect, onSketch, readOnly, label: aria }: { readings: Reading[]; level?: PlanLevelLike; selected: Set<string>; onSelect(key: string): void; onSketch(key: string, line: [[number, number], [number, number]] | null): void; readOnly: boolean; label: string }) {
  const locale = 'en' as const;
  const rooms = useMemo(() => (level ? roomsOf(level) : []), [level]);
  const lines: Line[] = useMemo(() => (level ? planLines(readings, level, rooms)
    : readings.flatMap(r => (r.sketch ? [{ key: r.key, a: r.sketch[0] as [number, number], b: r.sketch[1] as [number, number], label: fmtNum(r.value_mm, locale), status: r.status }] : []))), [readings, level, rooms, locale]);
  const [first, setFirst] = useState<[number, number] | null>(null);
  const sel = readings.find(r => selected.has(r.key));
  const pts = [...lines.flatMap(l => [l.a, l.b]), ...(level ? [...level.walls.flatMap(w => (w.rect ? [[w.rect[0], w.rect[1]], [w.rect[2], w.rect[3]]] : [])), ...level.rooms.flatMap(r => r.polygon)] : [])] as [number, number][];
  const free = !level;
  if (free && !pts.length) pts.push([0, 0], [5000, 4000]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minx = Math.min(...xs), miny = Math.min(...ys), w = Math.max(...xs) - minx || 1000, h = Math.max(...ys) - miny || 1000, pad = Math.max(w, h) * 0.08;
  const vb = [minx - pad, miny - pad, w + 2 * pad, h + 2 * pad], fs = Math.max(w, h) / 40;
  const toMm = (e: React.MouseEvent<SVGSVGElement>): [number, number] => {
    const svg = e.currentTarget, r = svg.getBoundingClientRect(), s = Math.max(vb[2] / r.width, vb[3] / r.height);
    const ox = vb[0] + (vb[2] - r.width * s) / 2, oy = vb[1] + (vb[3] - r.height * s) / 2;
    return [Math.round((ox + (e.clientX - r.left) * s) / SNAP) * SNAP, Math.round((oy + (e.clientY - r.top) * s) / SNAP) * SNAP];
  };
  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!free || !sel || readOnly) return;
    const p = toMm(e);
    if (!first) { setFirst(p); return; }
    // the second tap gives the direction; the length is the reading's value (the sketch is a picture, the value is the truth)
    const d = Math.hypot(p[0] - first[0], p[1] - first[1]) || 1;
    onSketch(sel.key, [first, [Math.round(first[0] + ((p[0] - first[0]) / d) * sel.value_mm), Math.round(first[1] + ((p[1] - first[1]) / d) * sel.value_mm)]]);
    setFirst(null);
  };
  const place = (dir: 'h' | 'v') => {
    if (!sel) return;
    const y = Math.max(0, ...readings.filter(r => r.sketch && r.key !== sel.key).map(r => Math.max(r.sketch![0][1], r.sketch![1][1]))) + 400;
    onSketch(sel.key, dir === 'h' ? [[0, y], [sel.value_mm, y]] : [[y, 0], [y, sel.value_mm]]);
  };
  return (
    <div className="sv-sketch">
      <p className="ds-hint">{level ? 'Measurement lines over the plan that uses this survey. Colour and the status word show the status; select a reading to highlight its line.'
        : sel ? `Free sketch: click the start and the direction of “${sel.label}” (its length is the value), or place it horizontally or vertically.`
          : 'Free sketch (no plan connected): select a reading in the List or the table, then draw its line.'}</p>
      {free && sel && !readOnly && <div className="sv-sketch-acts">
        <Button size="sm" onClick={() => place('h')}>Place horizontally</Button>
        <Button size="sm" onClick={() => place('v')}>Place vertically</Button>
        {sel.sketch && <Button size="sm" onClick={() => onSketch(sel.key, null)}>Remove line</Button>}
        {first && <Button size="sm" variant="ghost" onClick={() => setFirst(null)}>Cancel</Button>}
      </div>}
      <svg className={'sv-svg' + (free && sel ? ' drawing' : '')} viewBox={vb.join(' ')} onClick={onClick} role="group" aria-label={aria}>
        {level?.rooms.map(r => <polygon key={r.urn} points={r.polygon.map(p => p.join(',')).join(' ')} className="sv-room" />)}
        {level?.walls.map(wl => wl.rect && <rect key={wl.urn} x={wl.rect[0]} y={wl.rect[1]} width={wl.rect[2] - wl.rect[0]} height={wl.rect[3] - wl.rect[1]} className="sv-wall" />)}
        {rooms.map(r => r.sides.map(s => <text key={s.element} x={(s.a[0] + s.b[0]) / 2} y={(s.a[1] + s.b[1]) / 2} className="sv-side" style={{ fontSize: fs * 0.8 }}>{s.name}</text>))}
        {lines.map(l => {
          const on = selected.has(l.key), mx = (l.a[0] + l.b[0]) / 2, my = (l.a[1] + l.b[1]) / 2;
          return (
            <g key={l.key} className={'sv-line' + (on ? ' on' : '')} onClick={e => { e.stopPropagation(); onSelect(l.key); }} role="button" tabIndex={0} aria-label={`${l.key}: ${l.label} mm`}
              onKeyDown={e => { if (e.key === 'Enter') onSelect(l.key); }}>
              {l.anchor ? <circle cx={l.a[0]} cy={l.a[1]} r={fs * 0.4} fill={STATUS_COLOR[l.status]} />
                : <line x1={l.a[0]} y1={l.a[1]} x2={l.b[0]} y2={l.b[1]} stroke={STATUS_COLOR[l.status]} />}
              <text x={mx} y={my - fs * 0.4} style={{ fontSize: fs }} fill={STATUS_COLOR[l.status]}>{l.label}</text>
            </g>);
        })}
        {first && <circle cx={first[0]} cy={first[1]} r={fs * 0.3} className="sv-first" />}
      </svg>
      <ul className="sv-legend">{(['measured', 'to_verify', 'assumed'] as ReadingStatus[]).map(s => <li key={s}><span style={{ background: STATUS_COLOR[s] }} />{STATUS_LABEL[s][locale]}</li>)}
</ul>
    </div>);
}
