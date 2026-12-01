// Documents editor (ported from ui/editors.tsx DocumentsEditor): upload, preview, remove.
import { useRef, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { hostExtras, readPart } from '../../sdk';
import { Icon, ICONS, L } from '../../sdk/ui';
import { FILES, ICON, type FileEntry, type FilesPart } from './model';
import { isImage, isPdf } from './compute';
import { pdfPages } from './pdf';

const size = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB');

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function DocumentsEditor(props: EditorProps) {
  const { component, locale, dispatch, blobUrl } = props;
  const t = L(locale);
  const host = hostExtras(props);
  const part = readPart<FilesPart>(component.parts, FILES);
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<FileEntry | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (list: File[]) => {
    if (!list.length || !host.stageFile) return;
    setBusy(true);
    try {
      const files: FileEntry[] = [];
      for (const file of list) {
        const staged = await host.stageFile(file);
        const bytes = await file.arrayBuffer();
        const pages = isPdf({ mime: file.type, name: file.name }) ? pdfPages(new Uint8Array(bytes)) : [];
        files.push({ path: staged.path, name: file.name, mime: file.type || 'application/octet-stream', size: staged.size,
          sha256: staged.sha256.replace(/^sha256:/, '') || await sha256Hex(bytes), ...(pages.length ? { pages } : {}) });
      }
      dispatch('documents.addFiles', { files } as never);
    } catch (e) { host.notify?.((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <div className={'dropzone' + (drag ? ' on' : '')} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]); }}>
        <Icon d={ICONS.upload} size={22} />
        <div className="grow"><b>{t('Prześlij pliki', 'Upload files')}</b>
          <div className="meta">{host.stageFile
            ? t('PDF, zdjęcia, skany – przeciągnij tutaj albo wybierz. Pliki zostają w tej przeglądarce i trafiają do wersji projektu przy zapisie.', 'PDF, photos, scans – drop here or choose. Files stay in this browser and go into the project version on save.')
            : t('Przesyłanie niedostępne w tym widoku.', 'Upload is not available in this view.')}</div></div>
        <button className="btn primary" disabled={!host.stageFile || busy} onClick={() => input.current?.click()}>{busy ? t('Przesyłanie…', 'Uploading…') : t('Wybierz pliki', 'Choose files')}</button>
        <input ref={input} type="file" multiple hidden onChange={e => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </div>
      {part.files.length ? <div className="src-grid">{part.files.map(f => {
        const url = blobUrl(f.path);
        return (
          <section key={f.path} className="card src">
            {isImage(f) ? <button className="thumb" onClick={() => setPreview(url)} aria-label={t('Podgląd', 'Preview') + ' ' + f.name}><img src={url} alt={f.name} loading="lazy" /></button>
              : <div className="thumb doc-thumb"><Icon d={ICON} size={36} /><span>{isPdf(f) ? 'PDF' : f.name.split('.').pop()?.toUpperCase()}</span></div>}
            <div className="src-body">
              <div className="row-head"><b className="grow">{f.name}</b>
                <button className="icon-btn sm" aria-label={t('Usuń plik', 'Remove file') + ' ' + f.name} title={t('Usuń plik', 'Remove file')} onClick={() => setConfirm(f)}><Icon d={ICONS.trash} size={16} /></button></div>
              <div className="meta">{size(f.size)}{f.pages ? ` · ${f.pages.length} ${t('str.', 'pp.')}` : ''}{f.added ? ` · ${t('przesłano', 'added')} ${f.added}` : ''}</div>
              {f.note && <p className="note">{f.note}</p>}
              <a href={url} target="_blank" rel="noreferrer">{t('Otwórz', 'Open')} {isPdf(f) ? 'PDF' : t('plik', 'file')}</a>
            </div>
          </section>);
      })}</div> : <div className="card empty"><p>{t('Brak plików. Prześlij pierwszy plik.', 'No files yet. Upload the first one.')}</p></div>}
      {confirm && (
        <div className="decision" role="alertdialog" aria-label={t('Usunąć plik?', 'Remove file?')}>
          <span>{t(`Usunąć „${confirm.name}” z elementu?`, `Remove “${confirm.name}” from this component?`)}</span>
          <button onClick={() => { dispatch('documents.removeFile', { path: confirm.path }); setConfirm(null); }}>{t('Usuń', 'Remove')}</button>
          <button className="ghost" onClick={() => setConfirm(null)}>{t('Anuluj', 'Cancel')}</button>
        </div>)}
      {preview && <div className="lightbox" onClick={() => setPreview(null)} role="dialog" aria-label={t('Podgląd', 'Preview')}><img src={preview} alt="" /></div>}
    </div>);
}
