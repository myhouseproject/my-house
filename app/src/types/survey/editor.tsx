// Survey editor (ported from ui/editors.tsx SurveyEditor): evidence photo with pins, readings table with
// expressions like 75+100+90cm, approve / back to verification, YAML view.
import { useMemo, useState } from 'react';
import type { EditorProps, ReadingStatus } from '../../sdk';
import { STATUS_LABEL, elementOf, fmtMm, inputPayloads, parseLength, readPart, urnOf } from '../../sdk';
import { Icon, ICONS, L, StatusPill } from '../../sdk/ui';
import { READINGS, type FileSet, type ReadingsPart } from './model';

const isImg = (p: string) => /\.(jpe?g|png|webp|gif|heic)$/i.test(p);

export default function SurveyEditor({ component, locale, dispatch, inputs, blobUrl, selection, select }: EditorProps) {
  const t = L(locale);
  const spec = readPart<ReadingsPart>(component.parts, READINGS);
  const { workspace, id } = component.component;
  const [tab, setTab] = useState<'values' | 'yaml'>('values');
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null);
  const [adding, setAdding] = useState<{ label: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const selected = new Set(selection.map(elementOf));

  const images = useMemo(() => inputPayloads<FileSet>(inputs, 'evidence').flatMap(fs => fs.files.filter(f => f.mime.startsWith('image/') || isImg(f.blob)).map(f => ({ blob: f.blob, name: f.name }))), [inputs]);
  const yamlText = useMemo(() => spec.readings.map(m => `- key: ${m.key}\n  label: ${m.label}\n  value_mm: ${m.value_mm}\n  status: ${m.status}${m.datum ? `\n  datum: ${m.datum}` : ''}${m.expression ? `\n  expression: ${JSON.stringify(m.expression)}` : ''}${m.pin ? `\n  pin: [${m.pin.join(', ')}]` : ''}`).join('\n'), [spec]);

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
    dispatch('survey.addReading', { label: adding.label.trim(), value_mm: p.value, ...(p.expression !== String(p.value) ? { expression: p.expression } : {}) });
    setAdding(null);
  };
  const statusText = (s: ReadingStatus) => STATUS_LABEL[s][locale];

  return (
    <div className="page"><div className="spec-grid">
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
          <button className="btn sm" onClick={() => setAdding({ label: '', text: '' })}><Icon d={ICONS.create} size={16} />{t('Dodaj odczyt', 'Add reading')}</button>
          <div className="seg2" role="tablist">
            <button role="tab" aria-selected={tab === 'values'} className={tab === 'values' ? 'on' : ''} onClick={() => setTab('values')}>{t('Wartości', 'Values')}</button>
            <button role="tab" aria-selected={tab === 'yaml'} className={tab === 'yaml' ? 'on' : ''} onClick={() => setTab('yaml')}>YAML</button></div></div>
        {adding && (
          <form className="add-row" onSubmit={e => { e.preventDefault(); addRow(); }}>
            <input autoFocus placeholder={t('Co zmierzono, np. Ściana S3 na gotowo', 'What was measured, e.g. Wall S3 finished')} value={adding.label} onChange={e => setAdding({ ...adding, label: e.target.value })} aria-label={t('Nazwa odczytu', 'Reading label')} />
            <input placeholder={t('Wartość, np. 265 cm', 'Value, e.g. 265 cm')} value={adding.text} onChange={e => setAdding({ ...adding, text: e.target.value })} aria-label={t('Wartość', 'Value')} />
            <button className="btn sm primary">{t('Dodaj', 'Add')}</button><button type="button" className="btn sm" onClick={() => setAdding(null)}>{t('Anuluj', 'Cancel')}</button>
          </form>)}
        {err && <div className="err">{err}</div>}
        {confirm && (
          <div className="decision" role="alertdialog" aria-label={t('Usunąć odczyt?', 'Remove reading?')}>
            <span>{t('Usunąć odczyt', 'Remove reading')} {confirm}?</span>
            <button onClick={() => { dispatch('survey.removeReading', { key: confirm }); setConfirm(null); }}>{t('Usuń', 'Remove')}</button>
            <button className="ghost" onClick={() => setConfirm(null)}>{t('Anuluj', 'Cancel')}</button>
          </div>)}
        {tab === 'values' ? (
          <div className="table-wrap"><table className="mtable">
            <thead><tr><th>#</th><th>{t('Odczyt', 'Reading')}</th><th className="r">{t('Wartość', 'Value')}</th><th>{t('Status', 'Status')}</th><th /></tr></thead>
            <tbody>{spec.readings.map((m, k) => (
              <tr key={m.key} className={selected.has(m.key) ? 'on' : ''} onClick={() => select([urnOf(workspace, id, m.key)])}>
                <td className="meta">{k + 1}</td>
                <td>{m.label}<div className="meta">{m.expression ? `„${m.expression}”` : m.key}{m.note ? ` · ${m.note}` : ''}</div></td>
                <td className="r num">{edit?.key === m.key ? (
                  <form onSubmit={e => { e.preventDefault(); const p = parseLength(edit.text); if (p && !p.relative) { dispatch('survey.updateReading', { key: m.key, value_mm: p.value, expression: p.expression, status: 'to_verify' }); setEdit(null); } }}>
                    <input autoFocus className="cell-input" value={edit.text} onChange={e => setEdit({ key: m.key, text: e.target.value })} onBlur={() => setEdit(null)} aria-label={t('Nowa wartość', 'New value')} />
                  </form>) : <button className="link num" onClick={() => setEdit({ key: m.key, text: String(m.value_mm) })} title={t('Popraw odczyt', 'Correct reading')}>{fmtMm(m.value_mm, locale)}</button>}</td>
                <td><StatusPill status={m.status} locale={locale} /></td>
                <td className="acts">
                  {m.status === 'to_verify' ? <button className="btn sm primary" onClick={() => dispatch('survey.approve', { key: m.key })}>{t('Zatwierdź', 'Approve')}</button>
                    : <button className="btn sm" onClick={() => dispatch('survey.updateReading', { key: m.key, status: 'to_verify' })}>{statusText('to_verify')}</button>}
                  {spec.evidence && <button className="btn sm" onClick={() => setPinFor(m.key)} aria-label={`${t('Wskaż odczyt', 'Pin reading')} ${k + 1}`} title={t('Wskaż na zdjęciu', 'Pin on photo')}><Icon d={ICONS.pin} size={16} /></button>}
                  <button className="icon-btn sm" aria-label={`${t('Usuń odczyt', 'Remove reading')} ${k + 1}`} onClick={() => setConfirm(m.key)}><Icon d={ICONS.trash} size={16} /></button>
                </td>
              </tr>))}</tbody>
          </table></div>) : <pre className="code">{yamlText}</pre>}
        {!spec.readings.length && !adding && <p className="muted">{t('Brak odczytów. Dodaj pierwszy – wpisz wartość tak, jak zapisał ją wykonawca (np. „75+100+90cm”).', 'No readings yet. Add the first – type the value as the contractor wrote it (e.g. “75+100+90cm”).')}</p>}
        <p className="hint">{t('Nowy lub poprawiony odczyt ma status „do weryfikacji”. Zatwierdzona zmiana oznacza elementy, które się na nim opierają, jako „Wymaga aktualizacji”.', 'A new or corrected reading is “to verify”. An approved change marks the components that depend on it as “Needs update”.')}</p>
      </section>
    </div></div>);
}
