// Field mapping editor (E04-F02-S07): source columns ↔ target fields with a 10-row preview. Used by the mapping slot
// whenever the connector's source contract differs from the input's contract (Table → Quantities …). Required
// fields are listed first and marked; unmapped required fields are named in an alert, exactly as the engine reports
// them when it blocks compute. Each target field is a <select> (keyboard and screen-reader friendly, no drag).
import { useEffect, useMemo, useState } from 'react';
import { contracts } from '../../contracts/index';
import { applyFieldMapping, sourceFields, targetFields, type FieldInfo } from '../../engine/fieldmap';
import { Button, Dialog } from '../../sdk/ui/kit';
import type { MappingDialogProps } from './mappingSlot';

const AUTO = '';
const CONST = '\u0000const';

export function FieldMappingDialog({ open, onClose, connector, targetPort, source, sourcePayload, locale, onSave }: MappingDialogProps) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const dst = contracts.resolve(targetPort.contract);
  const src = source ? contracts.resolve(source.port.contract) : undefined;
  const fields = useMemo<FieldInfo[]>(() => (dst ? targetFields(dst) : []), [dst]);
  const cols = useMemo(() => sourceFields(src, sourcePayload), [src, sourcePayload]);
  const [m, setM] = useState<Record<string, string>>(connector.mapping ?? {});
  useEffect(() => { if (open) setM(connector.mapping ?? {}); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useMemo(() => (dst ? applyFieldMapping(src, dst, sourcePayload, m, { limit: 10, sourceName: source?.name }) : undefined), [src, dst, sourcePayload, m, source?.name]);
  const recs = ((preview?.payload as Record<string, unknown> | undefined)?.[dst?.collection ?? ''] as Record<string, unknown>[] | undefined) ?? [];
  const shown = fields.filter(f => f.kind !== 'object' && f.kind !== 'other');

  const set = (name: string, v: string) => setM(prev => { const n = { ...prev }; if (v === AUTO) delete n[name]; else n[name] = v; return n; });
  const cell = (v: unknown) => (v === undefined ? '—' : Array.isArray(v) ? v.join('; ') : typeof v === 'number' ? v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB') : String(v));

  return (
    <Dialog open={open} onClose={onClose} width={960} title={t('Mapowanie pól', 'Match fields')}
      subtitle={`${source?.name ?? '?'} · ${source?.port.contract.split('@')[0] ?? '?'} → ${targetPort.contract.split('@')[0]}`}
      closeLabel={t('Anuluj', 'Cancel')}
      footer={<>
        <Button onClick={() => setM({})}>{t('Tylko automatyczne', 'Automatic only')}</Button>
        <span className="ds-grow" />
        <Button onClick={onClose}>{t('Anuluj', 'Cancel')}</Button>
        <Button variant="primary" onClick={() => { onSave(Object.keys(m).length ? m : null); onClose(); }}>{t('Zapisz mapowanie', 'Save mapping')}</Button>
      </>}>
      {!dst ? <p className="ds-hint">{t('Nieznany kontrakt wejścia.', 'Unknown input contract.')}</p> : <>
        <p className="ds-hint">{t('Dla każdego pola wejścia wybierz kolumnę źródła albo wpisz stałą. „Automatycznie” dopasowuje po nazwie (np. Ilość → qty).',
          'Pick a source column or a constant for each input field. “Automatic” matches by name (e.g. Ilość → qty).')}</p>
        <div className="sh-fmap">
          <table className="ds-table ds-table--dense" aria-label={t('Przypisanie pól', 'Field assignment')}>
            <thead><tr><th scope="col">{t('Pole wejścia', 'Input field')}</th><th scope="col">{t('Źródło', 'Source')}</th><th scope="col">{t('Wartość stała', 'Constant')}</th></tr></thead>
            <tbody>
              {shown.map(f => {
                const cur = m[f.name];
                const isConst = cur?.startsWith('=');
                const auto = preview?.effective[f.name];
                const missing = preview?.missing.includes(f.name);
                return (
                  <tr key={f.name} className={missing ? 'is-missing' : undefined}>
                    <th scope="row"><code>{f.name}</code>{f.required && <span aria-label={t('wymagane', 'required')} title={t('wymagane', 'required')}> *</span>}{f.options && <span className="ds-muted"> ({f.options.slice(0, 6).join(', ')}{f.options.length > 6 ? '…' : ''})</span>}</th>
                    <td>
                      <select aria-label={t(`Źródło pola ${f.name}`, `Source of ${f.name}`)} value={isConst ? CONST : cur ?? AUTO}
                        onChange={e => set(f.name, e.target.value === CONST ? '=' : e.target.value)}>
                        <option value={AUTO}>{t('Automatycznie', 'Automatic')}{!cur && auto ? ` → ${cols.find(c => c.id === auto)?.label ?? auto}` : ''}</option>
                        {cols.map(c => <option key={c.id} value={c.id}>{c.label}{c.label !== c.id ? ` (${c.id})` : ''}</option>)}
                        <option value={CONST}>{t('Wartość stała…', 'Constant…')}</option>
                      </select>
                    </td>
                    <td>{isConst && <input aria-label={t(`Stała dla ${f.name}`, `Constant for ${f.name}`)} value={cur!.slice(1)} onChange={e => set(f.name, '=' + e.target.value)} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {preview && preview.missing.length > 0 && <p className="sh-inline-err" role="alert">{t('Nieprzypisane wymagane pola blokują obliczenia: ', 'Unmapped required fields block compute: ')}{preview.missing.join(', ')}</p>}
          {preview && preview.errors.length > 0 && <ul className="sh-inline-err" role="alert">{preview.errors.map(e => <li key={e}>{e}</li>)}</ul>}
          <h3 className="sh-fmap__h">{t(`Podgląd (${Math.min(10, preview?.rows ?? 0)} z ${preview?.rows ?? 0} wierszy)`, `Preview (${Math.min(10, preview?.rows ?? 0)} of ${preview?.rows ?? 0} rows)`)}</h3>
          <div className="ds-table-wrap">
            <table className="ds-table ds-table--dense" aria-label={t('Podgląd 10 wierszy', 'Preview of 10 rows')}>
              <thead><tr>{shown.map(f => <th key={f.name} scope="col">{f.name}</th>)}</tr></thead>
              <tbody>{recs.slice(0, 10).map((r, i) => <tr key={i}>{shown.map(f => <td key={f.name}>{cell(r[f.name])}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      </>}
    </Dialog>
  );
}
