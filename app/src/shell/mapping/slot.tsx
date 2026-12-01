// Adapter for F's mapping slot (shell/editor/mappingSlot.tsx, IR-F-03): Measurements connectors open D's
// MappingDialog (auto-match, Δ, bound claims; Apply = one changeset incl. the plan commands, so `onSave` is not used);
// every other contract keeps a plain "input field = source field" editor.
import { useEffect, useState } from 'react';
import type { MappingDialogProps as SlotProps } from '../editor/mappingSlot';
import { useShell } from '../context';
import { MappingDialog } from './MappingDialog';

export function SlotMappingDialog(p: SlotProps) {
  const { runtime, registry } = useShell();
  if (!p.open) return null;
  if (p.targetPort.contract.startsWith('Measurements@')) return <MappingDialog runtime={runtime} registry={registry} locale={p.locale} target={p.target} connectorId={p.connector.id} onClose={p.onClose} />;
  return <FieldMapping {...p} />;
}

function FieldMapping({ onClose, connector, locale, onSave }: SlotProps) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const initial = Object.entries(connector.mapping ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n');
  const [text, setText] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setText(initial), [initial]);
  const save = () => {
    const out: Record<string, string> = {};
    for (const [n, line] of text.split('\n').map(l => l.trim()).entries()) {
      if (!line) continue;
      const eq = line.indexOf('=');
      if (eq < 1) { setErr(t(`Wiersz ${n + 1}: brak „=”.`, `Line ${n + 1}: missing "=".`)); return; }
      out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
    onSave(Object.keys(out).length ? out : null); onClose();
  };
  return (
    <div className="map-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="map-sheet" role="dialog" aria-modal="true" aria-labelledby="fm-title">
        <header className="map-head"><h2 id="fm-title">{t('Mapowanie pól', 'Field mapping')}</h2><button className="map-x" onClick={onClose} aria-label={t('Zamknij', 'Close')}>✕</button></header>
        <div className="map-body">
          <p className="map-summary">{t('Jedno przypisanie w wierszu: pole wejścia = pole źródła.', 'One assignment per line: input field = source field.')}</p>
          <textarea rows={8} value={text} onChange={e => setText(e.target.value)} aria-label={t('Mapowanie', 'Mapping')} aria-invalid={!!err} />
          {err && <p className="map-error" role="alert">{err}</p>}
          <footer className="map-foot"><button className="map-btn" onClick={onClose}>{t('Anuluj', 'Cancel')}</button><button className="map-btn primary" onClick={save}>{t('Zapisz mapowanie', 'Save mapping')}</button></footer>
        </div>
      </section>
    </div>);
}
