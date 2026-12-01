// Survey editor: table-first (the list is the truth), sketch second (ux.md §4.12).
//  · Readings: value, expression, status, datum, method, who/when, room, mapping status (E13-F01-S02/S03),
//    filters by room and "unmapped", approve needs a method.
//  · Evidence photo with pins (R0 behaviour preserved).
//  · Sketch (E13-F01-S05): measurement lines over the plan that consumes this survey (when the shell exposes its
//    geometry, see INTERFACE_REQUESTS "R1 – D" `outputOf`), else a free sketch drawn by two taps or by numbers.
//  · Footer: consistency checks (E13-F01-S04) incl. the passing ones.
import { useMemo, useState } from 'react';
import type { EditorProps, ReadingStatus } from '../../sdk';
import { STATUS_COLOR, STATUS_LABEL, elementOf, fmtMm, fmtNum, inputPayloads, parseLength, readPart, urnOf } from '../../sdk';
import { Icon, ICONS, L, StatusPill } from '../../sdk/ui';
import { checkOptions, roomOf, surveyFindings, type Finding } from './checks';
import { DATUM_LABEL, METHOD_LABEL, QUANTITY_LABEL, READINGS, type FileSet, type Method, type Reading, type ReadingsPart } from './model';
import { isPlanLevel, roomsOf, type PlanLevelLike, type RoomGeom } from './plan';
import './survey.css';

const isImg = (p: string) => /\.(jpe?g|png|webp|gif|heic)$/i.test(p);
type Extras = { outputOf?(component: string, port: string): unknown };
type Tab = 'values' | 'sketch' | 'yaml';

/** Keys of readings mapped on any consumer connector (Survey → Floor plan mapping, stored by the mapping dialog). */
function mappedKeys(props: EditorProps): { keys: Map<string, string>; plans: { id: string; name: string }[] } {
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

export default function SurveyEditor(props: EditorProps) {
  const { component, locale, dispatch, inputs, blobUrl, selection, select } = props;
  const t = L(locale);
  const spec = readPart<ReadingsPart>(component.parts, READINGS);
  const { workspace, id } = component.component;
  const [tab, setTab] = useState<Tab>('values');
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null);
  const [adding, setAdding] = useState<{ label: string; text: string; method: Method | ''; room: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [approveFor, setApproveFor] = useState<string | null>(null);
  const [roomFilter, setRoomFilter] = useState('');
  const [unmappedOnly, setUnmappedOnly] = useState(false);
  const [err, setErr] = useState('');
  const selected = new Set(selection.map(elementOf));

  const images = useMemo(() => inputPayloads<FileSet>(inputs, 'evidence').flatMap(fs => fs.files.filter(f => f.mime.startsWith('image/') || isImg(f.blob)).map(f => ({ blob: f.blob, name: f.name }))), [inputs]);
  const yamlText = useMemo(() => spec.readings.map(m => [`- key: ${m.key}`, `  label: ${m.label}`, `  value_mm: ${m.value_mm}`, `  status: ${m.status}`,
    ...(m.datum ? [`  datum: ${m.datum}`] : []), ...(m.expression ? [`  expression: ${JSON.stringify(m.expression)}`] : []), ...(m.method ? [`  method: ${m.method}`] : []),
    ...(m.by ? [`  by: ${m.by}`] : []), ...(m.at ? [`  at: ${JSON.stringify(m.at)}`] : []), ...(m.room ? [`  room: ${m.room}`] : []),
    ...(m.target ? [`  target: { element: ${m.target.element}, quantity: ${m.target.quantity}${m.target.from ? `, from: ${m.target.from}` : ''}${m.target.to ? `, to: ${m.target.to}` : ''} }`] : []),
    ...(m.pin ? [`  pin: [${m.pin.join(', ')}]`] : [])].join('\n')).join('\n'), [spec]);
  const findings = useMemo(() => surveyFindings(spec.readings, checkOptions(component.component.settings)), [spec, component.component.settings]);
  const { keys: mapped, plans } = useMemo(() => mappedKeys(props), [props.project, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const level = useMemo(() => {
    const out = (props as EditorProps & Extras).outputOf;
    for (const p of plans) { const v = out?.(p.id, 'level'); if (isPlanLevel(v)) return v; }
    return undefined;
  }, [plans, props]);
  const rooms = useMemo(() => [...new Set(spec.readings.map(roomOf).filter((r): r is string => !!r))].sort(), [spec]);
  const shown = spec.readings.filter(r => (!roomFilter || roomOf(r) === roomFilter) && (!unmappedOnly || (!mapped.has(r.key) && r.target?.quantity !== 'diagonal')));
  const unmappedCount = spec.readings.filter(r => !mapped.has(r.key) && r.target?.quantity !== 'diagonal').length;

  const onPhoto = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinFor) return;
    const r = e.currentTarget.getBoundingClientRect();
    dispatch('survey.setPin', { key: pinFor, pin: [Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10] });
    setPinFor(null);
  };
  const addRow = () => {
    if (!adding) return;
    const p = parseLength(adding.text);
    if (!adding.label.trim() || !p || p.relative) { setErr(t('Podaj nazwę odczytu i wartość, np. 265 cm albo 75+100+90cm', 'Enter a label and a value, e.g. 265 cm or 75+100+90cm')); return; }
    setErr('');
    dispatch('survey.addReading', { label: adding.label.trim(), value_mm: p.value, ...(p.expression !== String(p.value) ? { expression: p.expression } : {}),
      ...(adding.method ? { method: adding.method } : {}), ...(adding.room.trim() ? { room: adding.room.trim().toUpperCase() } : {}) });
    setAdding(null);
  };
  const statusText = (s: ReadingStatus) => STATUS_LABEL[s][locale];
  const meta = (m: Reading) => [m.method ? METHOD_LABEL[m.method][locale] : null, m.by, m.at ? m.at.slice(0, 10) : null, m.device].filter(Boolean).join(' · ');
  const approve = (m: Reading, method?: Method) => {
    if (!m.method && !method) { setApproveFor(m.key); return; }
    dispatch('survey.approve', { key: m.key, ...(method ? { method } : {}) });
    setApproveFor(null);
  };

  return (
    <div className="page survey-page"><div className="spec-grid">
      <section className="card evidence">
        <div className="row-head"><h2 className="grow">{t('Dowód', 'Evidence')}</h2>
          {images.length > 0 && <select aria-label={t('Zdjęcie dowodu', 'Evidence photo')} value={spec.evidence ?? ''} onChange={e => dispatch('survey.setEvidence', { blob: e.target.value || null })}>
            <option value="">{t('(bez zdjęcia)', '(no photo)')}</option>{images.map(p => <option key={p.blob} value={p.blob}>{p.name}</option>)}</select>}</div>
        <div className="meta">{images.length ? t('Wybierz zdjęcie z dokumentacji podłączonej do tej inwentaryzacji.', 'Choose a photo from the connected documents.') : t('Podłącz element Dokumentacja ze zdjęciem szkicu (wejście „Dowody”).', 'Connect a Documents component with a sketch photo (input “Evidence”).')}</div>
        {spec.evidence && (
          <div className={'photo' + (pinFor ? ' picking' : '')} onClick={onPhoto} role={pinFor ? 'button' : undefined} aria-label={pinFor ? t('Kliknij miejsce na zdjęciu', 'Click the spot on the photo') : undefined}>
            <img src={blobUrl(spec.evidence)} alt={t('Zdjęcie dowodu', 'Evidence photo')} />
            {spec.readings.map((m, k) => m.pin && <span key={m.key} className={'pin ' + (m.status === 'to_verify' ? 'v' : 'ok') + (selected.has(m.key) ? ' sel' : '')} style={{ left: m.pin[0] + '%', top: m.pin[1] + '%' }}>{k + 1}</span>)}
          </div>)}
        {pinFor && <p className="hint">{t('Kliknij na zdjęciu miejsce odczytu nr', 'Click the photo where reading no.')} {spec.readings.findIndex(m => m.key === pinFor) + 1}. <button className="link" onClick={() => setPinFor(null)}>{t('Anuluj', 'Cancel')}</button></p>}
        {spec.note && <p className="note">{spec.note}</p>}
      </section>
      <section className="card values">
        <div className="row-head"><h2 className="grow">{t('Odczyty', 'Readings')} ({spec.readings.length})</h2>
          <button className="btn sm" onClick={() => setAdding({ label: '', text: '', method: '', room: roomFilter })}><Icon d={ICONS.create} size={16} />{t('Dodaj odczyt', 'Add reading')}</button>
          <div className="seg2" role="tablist">
            {(['values', 'sketch', 'yaml'] as Tab[]).map(k => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{{ values: t('Wartości', 'Values'), sketch: t('Szkic', 'Sketch'), yaml: 'YAML' }[k]}</button>)}
          </div></div>
        <div className="sv-filters">
          <label>{t('Pomieszczenie', 'Room')} <select value={roomFilter} onChange={e => setRoomFilter(e.target.value)} aria-label={t('Filtr pomieszczenia', 'Room filter')}>
            <option value="">{t('wszystkie', 'all')}</option>{rooms.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
          <button className={'sv-chip' + (unmappedOnly ? ' on' : '')} aria-pressed={unmappedOnly} onClick={() => setUnmappedOnly(!unmappedOnly)}>{t('Niezmapowane', 'Unmapped')} ● {unmappedCount}</button>
          {plans.length === 0 && <span className="meta">{t('Inwentaryzacja nie jest podłączona do rzutu.', 'The survey is not connected to a plan.')}</span>}
        </div>
        {adding && (
          <form className="add-row" onSubmit={e => { e.preventDefault(); addRow(); }}>
            <input autoFocus placeholder={t('Co zmierzono, np. Ściana S3 na gotowo', 'What was measured, e.g. Wall S3 finished')} value={adding.label} onChange={e => setAdding({ ...adding, label: e.target.value })} aria-label={t('Nazwa odczytu', 'Reading label')} />
            <input placeholder={t('Wartość, np. 265 cm', 'Value, e.g. 265 cm')} value={adding.text} onChange={e => setAdding({ ...adding, text: e.target.value })} aria-label={t('Wartość', 'Value')} />
            <select value={adding.method} onChange={e => setAdding({ ...adding, method: e.target.value as Method | '' })} aria-label={t('Metoda', 'Method')}>
              <option value="">{t('metoda…', 'method…')}</option>{(Object.keys(METHOD_LABEL) as Method[]).map(m => <option key={m} value={m}>{METHOD_LABEL[m][locale]}</option>)}</select>
            <input className="sv-room" placeholder={t('Pom., np. R01', 'Room, e.g. R01')} value={adding.room} onChange={e => setAdding({ ...adding, room: e.target.value })} aria-label={t('Pomieszczenie', 'Room')} />
            <button className="btn sm primary">{t('Dodaj', 'Add')}</button><button type="button" className="btn sm" onClick={() => setAdding(null)}>{t('Anuluj', 'Cancel')}</button>
          </form>)}
        {err && <div className="err">{err}</div>}
        {confirm && (
          <div className="decision" role="alertdialog" aria-label={t('Usunąć odczyt?', 'Remove reading?')}>
            <span>{t('Usunąć odczyt', 'Remove reading')} {confirm}?</span>
            <button onClick={() => { dispatch('survey.removeReading', { key: confirm }); setConfirm(null); }}>{t('Usuń', 'Remove')}</button>
            <button className="ghost" onClick={() => setConfirm(null)}>{t('Anuluj', 'Cancel')}</button>
          </div>)}
        {approveFor && (
          <div className="decision" role="alertdialog" aria-label={t('Jak zmierzono?', 'How was it measured?')}>
            <span>{t('Zatwierdzony pomiar wymaga metody. Jak zmierzono', 'An approved measurement needs a method. How was')} {approveFor}{t('?', ' measured?')}</span>
            {(Object.keys(METHOD_LABEL) as Method[]).map(m => <button key={m} onClick={() => approve(spec.readings.find(r => r.key === approveFor)!, m)}>{METHOD_LABEL[m][locale]}</button>)}
            <button className="ghost" onClick={() => setApproveFor(null)}>{t('Anuluj', 'Cancel')}</button>
          </div>)}
        {tab === 'values' && (
          <div className="table-wrap"><table className="mtable">
            <thead><tr><th>#</th><th>{t('Odczyt', 'Reading')}</th><th className="r">{t('Wartość', 'Value')}</th><th>{t('Status', 'Status')}</th><th>{t('Mapowanie', 'Mapping')}</th><th /></tr></thead>
            <tbody>{shown.map(m => {
              const k = spec.readings.indexOf(m);
              return (
                <tr key={m.key} className={selected.has(m.key) ? 'on' : ''} onClick={() => select([urnOf(workspace, id, m.key)])}>
                  <td className="meta">{k + 1}</td>
                  <td>{m.label}<div className="meta">{m.expression ? `„${m.expression}”` : m.key}{m.datum ? ` · ${DATUM_LABEL[m.datum]?.[locale] ?? m.datum}` : ''}{m.room ? ` · ${m.room}` : ''}{m.note ? ` · ${m.note}` : ''}</div></td>
                  <td className="r num">{edit?.key === m.key ? (
                    <form onSubmit={e => { e.preventDefault(); const p = parseLength(edit.text); if (p && !p.relative) { dispatch('survey.updateReading', { key: m.key, value_mm: p.value, expression: p.expression, status: 'to_verify' }); setEdit(null); } }}>
                      <input autoFocus className="cell-input" value={edit.text} onChange={e => setEdit({ key: m.key, text: e.target.value })} onBlur={() => setEdit(null)} aria-label={t('Nowa wartość', 'New value')} />
                    </form>) : <button className="link num" onClick={() => setEdit({ key: m.key, text: String(m.value_mm) })} title={t('Popraw odczyt', 'Correct reading')}>{fmtMm(m.value_mm, locale)}</button>}
                    {meta(m) && <div className="meta sv-meta">{meta(m)}</div>}</td>
                  <td><StatusPill status={m.status} locale={locale} /></td>
                  <td className="meta">{m.target?.quantity === 'diagonal' ? t('kontrola', 'check') : mapped.get(m.key) ?? <span className="sv-unmapped">○ {t('niezmapowany', 'unmapped')}</span>}</td>
                  <td className="acts">
                    {m.status === 'to_verify' ? <button className="btn sm primary" onClick={e => { e.stopPropagation(); approve(m); }}>{t('Zatwierdź', 'Approve')}</button>
                      : <button className="btn sm" onClick={e => { e.stopPropagation(); dispatch('survey.updateReading', { key: m.key, status: 'to_verify' }); }}>{statusText('to_verify')}</button>}
                    {spec.evidence && <button className="btn sm" onClick={() => setPinFor(m.key)} aria-label={`${t('Wskaż odczyt', 'Pin reading')} ${k + 1}`} title={t('Wskaż na zdjęciu', 'Pin on photo')}><Icon d={ICONS.pin} size={16} /></button>}
                    <button className="icon-btn sm" aria-label={`${t('Usuń odczyt', 'Remove reading')} ${k + 1}`} onClick={() => setConfirm(m.key)}><Icon d={ICONS.trash} size={16} /></button>
                  </td>
                </tr>);
            })}</tbody>
          </table></div>)}
        {tab === 'sketch' && <Sketch readings={shown} level={level} locale={locale} selected={selected} onSelect={k => select([urnOf(workspace, id, k)])} onSketch={(key, line) => dispatch('survey.setSketch', { key, line })} />}
        {tab === 'yaml' && <pre className="code">{yamlText}</pre>}
        {!spec.readings.length && !adding && <p className="muted">{t('Brak odczytów. Dodaj pierwszy – wpisz wartość tak, jak zapisał ją wykonawca (np. „75+100+90cm”) – albo mierz telefonem: Pomiar ⊕.', 'No readings yet. Add the first – type the value as the contractor wrote it (e.g. “75+100+90cm”) – or measure with the phone: Capture ⊕.')}</p>}
        <p className="hint">{t('Nowy lub poprawiony odczyt ma status „do weryfikacji”; zatwierdzenie wymaga metody pomiaru. Zatwierdzona zmiana oznacza elementy, które się na nim opierają, jako „Wymaga aktualizacji”.', 'A new or corrected reading is “to verify”; approving needs a method. An approved change marks the components that depend on it as “Needs update”.')}</p>
      </section>
    </div>
    <Checks findings={findings} locale={locale} onSelect={k => select([urnOf(workspace, id, k)])} />
    </div>);
}

function Checks({ findings, locale, onSelect }: { findings: Finding[]; locale: 'pl' | 'en'; onSelect(key: string): void }) {
  const t = L(locale);
  if (!findings.length) return null;
  const warn = findings.filter(f => f.level === 'warning' || f.level === 'error').length;
  return (
    <section className="card sv-checks" aria-label={t('Kontrole pomiarów', 'Survey checks')}>
      <h3>{t('Kontrole', 'Checks')}: {warn ? t(`${warn} do sprawdzenia`, `${warn} to check`) : t('wszystko w porządku', 'all fine')}</h3>
      <ul>{findings.map(f => <li key={f.id} className={'sv-f ' + f.level}><button className="link" onClick={() => onSelect(f.keys[0])}>{f.level === 'ok' ? '✓' : f.level === 'info' ? 'ℹ' : '⚠'} {f.message[locale]}</button></li>)}</ul>
    </section>);
}

// ───────── sketch view ─────────
type Line = { key: string; a: [number, number]; b: [number, number]; label: string; status: ReadingStatus; anchor?: [number, number] };

/** Where a reading's measurement line lies in plan coordinates (plan mode). */
export function planLines(readings: Reading[], level: PlanLevelLike, rooms: RoomGeom[] = roomsOf(level)): Line[] {
  const out: Line[] = [];
  for (const r of readings) {
    const t = r.target; if (!t) continue;
    const label = `${fmtNum(r.value_mm, 'pl')}`;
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
function Sketch({ readings, level, locale, selected, onSelect, onSketch }: { readings: Reading[]; level?: PlanLevelLike; locale: 'pl' | 'en'; selected: Set<string>; onSelect(key: string): void; onSketch(key: string, line: [[number, number], [number, number]] | null): void }) {
  const t = L(locale);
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
    if (!free || !sel) return;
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
      <p className="hint">{level ? t('Linie pomiarów na rzucie, który korzysta z tej inwentaryzacji. Kolor = status; wybierz wiersz, aby podświetlić linię.', 'Measurement lines over the plan that uses this survey. Colour = status; select a row to highlight its line.')
        : sel ? t(`Szkic swobodny: stuknij początek i kierunek linii odczytu „${sel.label}” (długość = wartość) albo wstaw ją liczbowo.`, `Free sketch: tap the start and the direction of “${sel.label}” (length = value) or place it numerically.`)
          : t('Szkic swobodny (brak podłączonego rzutu): wybierz odczyt w tabeli, potem narysuj jego linię.', 'Free sketch (no plan connected): select a reading in the table, then draw its line.')}</p>
      {free && sel && <div className="sv-sketch-acts">
        <button className="btn sm" onClick={() => place('h')}>{t('Wstaw poziomo', 'Place horizontally')}</button>
        <button className="btn sm" onClick={() => place('v')}>{t('Wstaw pionowo', 'Place vertically')}</button>
        {sel.sketch && <button className="btn sm" onClick={() => onSketch(sel.key, null)}>{t('Usuń linię', 'Remove line')}</button>}
        {first && <button className="link" onClick={() => setFirst(null)}>{t('Anuluj', 'Cancel')}</button>}
      </div>}
      <svg className={'sv-svg' + (free && sel ? ' drawing' : '')} viewBox={vb.join(' ')} onClick={onClick} role="img" aria-label={t('Szkic pomiarów', 'Measurement sketch')}>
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
        <li className="meta">{QUANTITY_LABEL.diagonal[locale]}, {QUANTITY_LABEL.length[locale]}, {QUANTITY_LABEL.offset[locale]}</li></ul>
    </div>);
}
