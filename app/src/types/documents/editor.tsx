// Documents editor (E12-F01-S03/S04): file grid with search, tag and kind filters; preview pane (PDF page by page via
// the pdf.js worker, images with EXIF orientation); version stack per file (same name → new version; restore /
// remove); tags, kind, note; "Użyj jako…" → PDF underlay / library price list / cost quote / survey evidence in one
// changeset; after an upload "Co to jest?" suggests the kind and the use from MIME, name and first bytes.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, readPart } from '../../sdk';
import { Icon, ICONS, L } from '../../sdk/ui';
import { FILES, ICON, KINDS, KIND_LABEL, versionCount, type FileEntry, type FilesPart, type Kind } from './model';
import { isImage, isPdf } from './compute';
import { candidates, planUseAs, suggest, USE_AS, type Command, type UseAs } from './useas';
import './documents.css';

const size = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB');
type Transact = (label: string, commands: Command[]) => string;

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function DocumentsEditor(props: EditorProps) {
  const { component, locale, dispatch, blobUrl, project, openComponent } = props;
  const t = L(locale);
  const host = hostExtras(props), frame = frameOf(props);
  const transact = (props as EditorProps & { transact?: Transact }).transact;
  const ro = !!frame?.readOnly;
  const part = readPart<FilesPart>(component.parts, FILES);
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [sel, setSel] = useState<string | null>(part.files[0]?.path ?? null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<FileEntry | null>(null);
  const [asked, setAsked] = useState<{ path: string; kind: Kind; uses: UseAs[] } | null>(null);
  const notify = (m: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => (frame ? frame.notify(m, tone) : host.notify?.(m));
  const run = (type: string, payload: unknown) => { if (!ro) dispatch(type, payload as Json); };

  const tags = useMemo(() => [...new Set(part.files.flatMap(f => f.tags ?? []))].sort((a, b) => a.localeCompare(b, 'pl')), [part.files]);
  const shown = part.files.filter(f => (!q || [f.name, f.note, ...(f.tags ?? [])].some(s => s?.toLowerCase().includes(q.toLowerCase())))
    && (!tag || f.tags?.includes(tag)) && (!kind || f.kind === kind));
  const current = part.files.find(f => f.path === sel) ?? null;

  const add = async (list: File[]) => {
    if (!list.length || !host.stageFile || ro) return;
    setBusy(true);
    try {
      const files: FileEntry[] = [];
      let first: { path: string; kind: Kind; uses: UseAs[] } | null = null;
      for (const file of list) {
        const bytes = await file.arrayBuffer();
        const staged = await host.stageFile(file);
        const pdf = isPdf({ mime: file.type, name: file.name });
        const pages = pdf ? await (await import('./pdf/client')).listPages(bytes) : [];
        const s = suggest({ name: file.name, mime: file.type }, new Uint8Array(bytes.slice(0, 2048)));
        const prev = part.files.find(f => f.name.trim().toLowerCase() === file.name.trim().toLowerCase());
        files.push({ path: staged.path, name: file.name, mime: file.type || 'application/octet-stream', size: staged.size,
          sha256: staged.sha256.replace(/^sha256:/, '') || await sha256Hex(bytes), ...(pages.length ? { pages } : {}), ...(prev?.kind ? {} : { kind: s.kind }) });
        if (prev && pdf && prev.pages?.length && pages.length && prev.pages.length !== pages.length) notify(t(`„${file.name}”: nowa wersja ma ${pages.length} str. (poprzednia ${prev.pages.length})`, `“${file.name}”: new version has ${pages.length} pages (was ${prev.pages.length})`), 'warning');
        if (!first) first = { path: staged.path, kind: s.kind, uses: s.uses };
      }
      dispatch('documents.addFiles', { files } as never);
      if (first) { setSel(first.path); if (first.uses.length) setAsked(first); }
    } catch (e) { notify((e as Error).message, 'danger'); } finally { setBusy(false); }
  };

  const useAs = (f: FileEntry, use: UseAs, target?: string) => {
    if (!transact) { notify(t('„Użyj jako” wymaga nowszej powłoki aplikacji (transact).', '“Use as” needs a newer app shell (transact).'), 'warning'); return; }
    try {
      const plan = planUseAs(project, component.component.id, f, use, { target, locale });
      transact(plan.label, plan.commands);
      notify(plan.created ? t('Utworzono i podłączono składnik', 'Component created and connected') : t('Podłączono do składnika', 'Connected to the component'), 'success');
      openComponent?.(plan.component, []);
    } catch (e) { notify((e as Error).message, 'danger'); }
  };

  const rescan = async (f: FileEntry) => {
    try {
      const res = await fetch(blobUrl(f.path));
      const pages = await (await import('./pdf/client')).listPages(await res.arrayBuffer());
      if (pages.length) run('documents.setPages', { path: f.path, pages }); else notify(t('Nie znaleziono stron', 'No pages found'), 'warning');
    } catch (e) { notify((e as Error).message, 'danger'); }
  };

  return (
    <div className="docs">
      <div className="docs-main">
        <div className={'docs-drop' + (drag ? ' on' : '')} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]); }}>
          <Icon d={ICONS.upload} size={22} />
          <div className="grow"><b>{t('Prześlij pliki', 'Upload files')}</b>
            <div className="meta">{host.stageFile
              ? t('PDF, zdjęcia, skany, oferty – przeciągnij tutaj albo wybierz. Plik o tej samej nazwie staje się nową wersją.', 'PDF, photos, scans, offers – drop here or choose. A file with the same name becomes a new version.')
              : t('Przesyłanie niedostępne w tym widoku.', 'Upload is not available in this view.')}</div></div>
          <button className="docs-btn primary" disabled={!host.stageFile || busy || ro} onClick={() => input.current?.click()}>{busy ? t('Przesyłanie…', 'Uploading…') : t('Wybierz pliki', 'Choose files')}</button>
          <input ref={input} type="file" multiple hidden onChange={e => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
        {asked && (() => {
          const f = part.files.find(x => x.path === asked.path);
          if (!f) return null;
          return <div className="docs-ask" role="status">
            <b>{t('Co to jest?', 'What is it?')}</b> {f.name} – {t('wygląda na', 'looks like')} <i>{KIND_LABEL[asked.kind][locale]}</i>.
            {asked.uses.map(u => <button key={u} className="docs-btn" onClick={() => { useAs(f, u); setAsked(null); }}>{t('Użyj jako', 'Use as')}: {USE_AS[u].label[locale]}</button>)}
            <button className="docs-link" onClick={() => setAsked(null)}>{t('Tylko zachowaj', 'Just keep it')}</button>
          </div>;
        })()}
        <div className="docs-bar" role="search">
          <label>{t('Szukaj', 'Search')}<input value={q} onChange={e => setQ(e.target.value)} /></label>
          <label>{t('Tag', 'Tag')}<select value={tag} onChange={e => setTag(e.target.value)}><option value="">{t('wszystkie', 'all')}</option>{tags.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>{t('Rodzaj', 'Kind')}<select value={kind} onChange={e => setKind(e.target.value as Kind | '')}><option value="">{t('wszystkie', 'all')}</option>{KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k][locale]}</option>)}</select></label>
          <span className="meta">{shown.length} / {part.files.length}</span>
        </div>
        {shown.length ? <div className="docs-grid" role="list">{shown.map(f => (
          <button key={f.path} role="listitem" className="docs-card" aria-pressed={f.path === sel} onClick={() => setSel(f.path)}>
            {isImage(f) ? <img className="docs-thumb" src={blobUrl(f.path)} alt="" loading="lazy" /> : <div className="docs-thumb doc"><Icon d={ICON} size={30} /><span>{isPdf(f) ? 'PDF' : f.name.split('.').pop()?.toUpperCase()}</span></div>}
            <b>{f.name}</b>
            <span className="meta">{size(f.size)}{f.pages ? ` · ${f.pages.length} ${t('str.', 'pp.')}` : ''}{versionCount(f) > 1 ? ` · v${versionCount(f)}` : ''}{f.kind ? ` · ${KIND_LABEL[f.kind][locale]}` : ''}</span>
            {f.tags?.length ? <span>{f.tags.map(x => <span key={x} className="docs-pill">{x}</span>)}</span> : null}
          </button>))}</div>
          : <div className="docs-empty">{part.files.length ? t('Żaden plik nie spełnia filtrów.', 'No file matches the filters.') : t('Brak plików. Prześlij pierwszy plik.', 'No files yet. Upload the first one.')}</div>}
      </div>

      <aside className="docs-pane" aria-label={t('Podgląd i szczegóły', 'Preview and details')}>
        {current ? <Details key={current.path} f={current} {...{ locale, run, ro, blobUrl, useAs, rescan, project, setConfirm }} canUseAs={!!transact} /> : <p className="meta">{t('Wybierz plik, aby zobaczyć podgląd.', 'Pick a file to preview it.')}</p>}
      </aside>

      {confirm && (
        <div className="docs-confirm" role="alertdialog" aria-label={t('Usunąć plik?', 'Remove file?')}>
          <span>{t(`Usunąć „${confirm.name}” ze wszystkimi wersjami (${versionCount(confirm)})?`, `Remove “${confirm.name}” with all its versions (${versionCount(confirm)})?`)}</span>
          <button className="docs-btn danger" onClick={() => { run('documents.removeFile', { path: confirm.path }); setConfirm(null); setSel(null); }}>{t('Usuń', 'Remove')}</button>
          <button className="docs-btn" onClick={() => setConfirm(null)}>{t('Anuluj', 'Cancel')}</button>
        </div>)}
    </div>);
}

function Details({ f, locale, run, ro, blobUrl, useAs, rescan, project, setConfirm, canUseAs }: {
  f: FileEntry; locale: 'pl' | 'en'; run: (type: string, p: unknown) => void; ro: boolean; blobUrl: (p: string) => string;
  useAs: (f: FileEntry, u: UseAs, target?: string) => void; rescan: (f: FileEntry) => void; project: EditorProps['project'];
  setConfirm: (f: FileEntry) => void; canUseAs: boolean;
}) {
  const t = L(locale);
  const [page, setPage] = useState(1);
  const [img, setImg] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [use, setUse] = useState<UseAs>(isPdf(f) ? 'underlay' : 'evidence');
  const [target, setTarget] = useState('');
  const pages = f.pages?.length ?? 0;
  useEffect(() => {
    if (!isPdf(f) || typeof Worker === 'undefined') return;
    let url: string | null = null, live = true;
    setErr('');
    import('./pdf/client').then(m => m.renderPage(f.path, blobUrl(f.path), page, 900)).then(r => { if (!live) return; url = URL.createObjectURL(r.blob); setImg(url); })
      .catch(e => live && setErr((e as Error).message));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [f.path, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const cands = candidates(project, use);
  return <>
    <h2>{f.name}</h2>
    <div className="docs-preview">
      {isImage(f) ? <img src={blobUrl(f.path)} alt={f.name} style={{ imageOrientation: 'from-image' }} />
        : isPdf(f) ? (img ? <img src={img} alt={t(`Strona ${page} z ${pages || '?'}`, `Page ${page} of ${pages || '?'}`)} /> : <div className="docs-thumb doc">{err ? `⚠ ${err}` : t('Renderowanie strony…', 'Rendering page…')}</div>)
          : <div className="docs-thumb doc"><Icon d={ICON} size={36} /></div>}
    </div>
    {isPdf(f) && <div className="docs-bar">
      <button className="docs-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label={t('Poprzednia strona', 'Previous page')}>‹</button>
      <span>{t('Strona', 'Page')} {page} / {pages || '?'}</span>
      <button className="docs-btn" disabled={!!pages && page >= pages} onClick={() => setPage(p => p + 1)} aria-label={t('Następna strona', 'Next page')}>›</button>
      {!pages && !ro && <button className="docs-btn" onClick={() => rescan(f)}>{t('Odczytaj strony', 'Read pages')}</button>}
    </div>}
    <p className="meta">{size(f.size)} · {f.mime}{f.added ? ` · ${t('przesłano', 'added')} ${f.added}` : ''} · <a href={blobUrl(f.path)} target="_blank" rel="noreferrer">{t('Otwórz', 'Open')}</a></p>

    <div className="docs-form">
      <label>{t('Rodzaj', 'Kind')}<select value={f.kind ?? ''} disabled={ro} onChange={e => run('documents.setKind', { path: f.path, kind: e.target.value || null })}>
        <option value="">–</option>{KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k][locale]}</option>)}</select></label>
      <label>{t('Tagi (przecinek)', 'Tags (comma)')}<input defaultValue={(f.tags ?? []).join(', ')} disabled={ro}
        onBlur={e => { const tags = e.target.value.split(',').map(s => s.trim()).filter(Boolean); if (tags.join(',') !== (f.tags ?? []).join(',')) run('documents.setTags', { path: f.path, tags }); }} /></label>
      <label className="wide">{t('Opis', 'Note')}<textarea rows={2} defaultValue={f.note ?? ''} disabled={ro} onBlur={e => { if (e.target.value !== (f.note ?? '')) run('documents.setFileNote', { path: f.path, note: e.target.value }); }} /></label>
    </div>

    <h3>{t('Wersje', 'Versions')} ({versionCount(f)})</h3>
    <ol className="docs-versions">
      <li><b>v{versionCount(f)}</b> {f.added ?? ''} · {size(f.size)} <span className="docs-pill ok">{t('bieżąca', 'current')}</span></li>
      {(f.history ?? []).map((h, i) => <li key={h.path}>
        v{versionCount(f) - 1 - i} {h.added ?? ''} · {size(h.size)}{h.name !== f.name ? ` · ${h.name}` : ''} · <a href={blobUrl(h.path)} target="_blank" rel="noreferrer">{t('otwórz', 'open')}</a>
        {!ro && <> · <button className="docs-link" onClick={() => run('documents.restoreVersion', { path: f.path, version: h.path })}>{t('przywróć', 'restore')}</button>
          {' '}<button className="docs-link" aria-label={t('Usuń wersję', 'Remove version')} onClick={() => run('documents.removeVersion', { path: f.path, version: h.path })}>✕</button></>}
      </li>)}
    </ol>

    {!ro && <>
      <h3>{t('Użyj jako…', 'Use as…')}</h3>
      <div className="docs-form">
        <label>{t('Cel', 'Target')}<select value={use} onChange={e => { setUse(e.target.value as UseAs); setTarget(''); }}>
          {(Object.keys(USE_AS) as UseAs[]).filter(u => u !== 'underlay' || isPdf(f) || isImage(f)).map(u => <option key={u} value={u}>{USE_AS[u].label[locale]}</option>)}</select></label>
        <label>{t('Składnik', 'Component')}<select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">{t('+ nowy składnik', '+ new component')}</option>{cands.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <button className="docs-btn primary" disabled={!canUseAs} title={canUseAs ? undefined : t('Wymaga nowszej powłoki aplikacji', 'Needs a newer app shell')} onClick={() => useAs(f, use, target || undefined)}>{t('Użyj', 'Use')}</button>
      </div>
      <button className="docs-btn danger" onClick={() => setConfirm(f)}>{t('Usuń plik', 'Remove file')}</button>
    </>}
  </>;
}
