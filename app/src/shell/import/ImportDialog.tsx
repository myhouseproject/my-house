// "Importuj plik…" (authoring mode "File"): pick an importer that reads the file (sdk/importers.ts), preview, apply as
// ONE changeset with mode 'file' + source = file name; the file is kept as evidence in a Documents component of the
// workspace (created when there is none) in the same changeset. Opened from every editor (ribbon, drop on the editor),
// from the connections canvas and Home (drop), and from "Nowy składnik → z pliku".
import { useEffect, useState } from 'react';
import type { ProjectRuntime } from '../../core/runtime';
import type { TypeRegistry } from '../../sdk/plugin';
import { importersFor, type ImportFile, type ImportResult, type Importer } from '../../sdk/importers';
import { Button, Dialog, Select } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { ext } from '../rt';

export interface ImportRequest { file: File; target?: { component: string } | { type: string } }

/** Commands that keep the file as evidence in Documents (staged blob → documents.addFiles). */
export async function evidenceCommands(runtime: ProjectRuntime, registry: TypeRegistry, file: File): Promise<{ type: string; target: string; payload: never }[]> {
  const st = runtime.getSnapshot().current;
  if (!st || !registry.get('myhouse.documents')) return [];
  await registry.get('myhouse.documents')?.loadCommands?.();   // lazy command bodies (boot budget)
  const existing = Object.values(st.components).find(c => c.component.type.id === 'myhouse.documents' && !c.component.lifecycle.deleted)?.component.id;
  const ws = st.workspace.id, cmds: { type: string; target: string; payload: never }[] = [];
  let docs = existing;
  if (!docs) { docs = 'dokumenty'; let i = 2; while (st.components[docs]) docs = `dokumenty-${i++}`; cmds.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: docs, type: 'myhouse.documents', name: 'Dokumenty' } as never }); }
  try {
    const staged = await runtime.stageFile(docs, file);
    cmds.push({ type: 'documents.addFiles', target: `${ws}/${docs}`, payload: { files: [{ path: staged.path, name: file.name, mime: file.type || 'application/octet-stream', size: staged.size, sha256: staged.sha256, note: 'import' }] } as never });
  } catch { return []; }
  return cmds;
}

export function ImportDialog({ req, onClose }: { req: ImportRequest; onClose(): void }) {
  const { runtime, registry, snap, locale, navigate } = useShell();
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const [file, setFile] = useState<ImportFile | null>(null);
  const [choices, setChoices] = useState<{ importer: Importer; score: number }[]>([]);
  const [pick, setPick] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [keep, setKeep] = useState(true);
  const typeId = req.target && 'type' in req.target ? req.target.type : req.target ? snap.current?.components[req.target.component]?.component.type.id : undefined;
  useEffect(() => {
    void req.file.arrayBuffer().then(b => {
      const f: ImportFile = { name: req.file.name, mime: req.file.type, bytes: new Uint8Array(b) };
      const c = importersFor(f, typeId, typeId ? registry.get(typeId) : undefined);
      setFile(f); setChoices(c); setPick(c[0]?.importer.id ?? '');
    });
  }, [req.file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setResult(null); setErr(null);
    const imp = choices.find(c => c.importer.id === pick)?.importer;
    if (!imp || !file) return;
    imp.parse(file, { state: runtime.getSnapshot().current, registry, target: req.target, locale }).then(setResult, e => setErr((e as Error).message));
  }, [pick, file]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async () => {
    if (!result) return;
    try {
      const ev = keep ? await evidenceCommands(runtime, registry, req.file) : [];
      const cmds = [...result.commands, ...ev];
      if (!cmds.length) { onClose(); return; }
      const rx = ext(runtime) as { transact?: (l: string, c: unknown[], m?: unknown) => string };
      const label = t(`Import: ${req.file.name}`, `Import: ${req.file.name}`);
      if (rx.transact) rx.transact(label, cmds, { mode: 'file', source: result.source });
      else runtime.transact(label, cmds as never);
      onClose();
      const ws = runtime.getSnapshot().current?.workspace.id;
      if (result.focus && ws) navigate(R.component(ws, result.focus));
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Dialog open onClose={onClose} width={720} title={t(`Importuj plik: ${req.file.name}`, `Import file: ${req.file.name}`)}
      footer={<><Button onClick={onClose}>{t('Anuluj', 'Cancel')}</Button><Button variant="primary" disabled={!result || (!result.commands.length && !keep)} onClick={() => void apply()}>{t('Zastosuj (jedna zmiana)', 'Apply (one change)')}</Button></>}>
      {!file ? <p className="ds-hint">…</p> : !choices.length ? <p className="sh-inline-err">{t('Żaden importer nie czyta tego pliku dla tego typu. Plik możesz dodać do Dokumentów.', 'No importer reads this file for this type. You can add it to Documents.')}</p> : <>
        <Select label={t('Importer', 'Importer')} value={pick} onChange={setPick} options={choices.map(c => ({ value: c.importer.id, label: `${c.importer.label[locale]} (${Math.round(c.score * 100)} %)` }))} />
        {err && <p className="sh-inline-err" role="alert">{err}</p>}
        {result && <div className="sh-import__preview">
          <p><strong>{result.preview.summary}</strong> · {t(`${result.commands.length} poleceń`, `${result.commands.length} commands`)}</p>
          {result.preview.warnings?.map(w => <p key={w} className="ds-hint">⚠ {w}</p>)}
          {result.preview.columns && <div className="ds-table-wrap"><table className="ds-table ds-table--dense"><thead><tr>{result.preview.columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{(result.preview.rows ?? []).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? '—'}</td>)}</tr>)}</tbody></table></div>}
        </div>}
      </>}
      <label className="sh-check"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> {t('Zachowaj plik jako dowód w Dokumentach', 'Keep the file as evidence in Documents')}</label>
    </Dialog>
  );
}
