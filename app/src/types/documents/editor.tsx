// Documents (E12-F01-S03/S04) on the v2 editor contract (ux-v2 S6c). The canvas is the preview of the chosen file
// (PDF page by page through the pdf.js worker, images with EXIF orientation) and the drop zone; everything else is
// declared:
//   Files     Upload files · Use as underlay · Use as… ▾ (price list, quote, survey evidence) │ More tools (Read pages,
//             Remove file)
//   Check     Check files
//   View bar  Page ▾ (PDF) · zoom (host)
//   Panes     Properties (kind, tags, note, "Use as" target; versions under More settings; file data in Technical
//             data), List (search + files grouped by kind – the keyboard path)
// Results of the user's actions go to the status bar (frame.report); upload / read failures are shown inline in the
// canvas and the pane (StateView error with Details), never as a toast. "What is it?" after an upload suggests the
// kind and the use from MIME, name and the first bytes.
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps, Json, Urn } from '../../sdk';
import { frameOf, hostExtras, readPart, useEditorChrome } from '../../sdk';
import type { ChromeCommand } from '../../sdk/chrome';
import { Button, FieldList, Input, ListRows, PropsSection, Select, StateView, TextArea, detailsText } from '../../sdk/ui/kit';
import { FILES, ICON, KINDS, versionCount, type FileEntry, type FilesPart, type Kind } from './model';
import { KIND_LABEL } from './labels';
import { isImage, isPdf } from './compute';
import { onFiles, takeFiles } from '../../sdk/pendingFiles';
import { candidates, planUseAs, suggest, USE_AS, type Command, type UseAs } from './useas';
import './documents.css';

const size = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB');
type Transact = (label: string, commands: Command[]) => string;
type Err = { text: string; details?: unknown } | null;
const READ_ONLY = 'This is a past version or a view-only screen – it cannot be changed.';
const ICONS = {
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4', underlay: 'M4 4h16v16H4zM4 9h16M9 4v16', useas: 'M5 12h14M13 6l6 6-6 6',
  pages: 'M7 3h7l5 5v13H7zM10 13h6M10 17h6', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', check: 'M5 12l5 5 9-10', more: 'M5 12h.01M12 12h.01M19 12h.01',
};

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const kindOf = (f: FileEntry): Kind => f.kind ?? (isPdf(f) ? 'drawing' : isImage(f) ? 'photo' : 'other');

export default function DocumentsEditor(props: EditorProps) {
  const { component, dispatch, blobUrl, project, openComponent } = props;
  const host = hostExtras(props), frame = frameOf(props);
  const transact = props.transact as Transact | undefined;
  const ro = !!frame?.readOnly;
  const part = readPart<FilesPart>(component.parts, FILES);
  const { workspace, id } = component.component;
  const urnOf = (path: string) => `${workspace}/${id}#${path}` as Urn;
  const fromSel = (sel: readonly string[]) => sel.map(u => u.slice(u.indexOf('#') + 1)).find(p => part.files.some(f => f.path === p));
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [sel, setSel] = useState<string | null>(() => fromSel(props.selection) ?? part.files[0]?.path ?? null);
  useEffect(() => { const s = fromSel(props.selection); if (s) setSel(s); }, [props.selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Err>(null);
  const [asked, setAsked] = useState<{ path: string; kind: Kind; uses: UseAs[] } | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const current = part.files.find(f => f.path === sel) ?? part.files[0] ?? null;
  useEffect(() => { setPage(1); }, [current?.path]);
  useEffect(() => frame?.onReveal?.(urns => { const s = fromSel(urns); if (s) setSel(s); }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const report = (t: string) => frame?.report?.(t, { undo: true });
  const run = (type: string, payload: unknown, done?: string) => {
    if (ro) return false;
    try { dispatch(type, payload as Json); if (done) report(done); setErr(null); return true; }
    catch (e) { setErr({ text: 'This change could not be made. Your project is safe.', details: e }); return false; }
  };
  const choose = (path: string) => { setSel(path); props.select([urnOf(path)]); };

  const add = async (list: File[], then?: 'underlay') => {
    if (!list.length || !host.stageFile || ro) return;
    setBusy(true); setErr(null);
    const warnings: string[] = [], refused: string[] = [], failed: string[] = [];
    const files: FileEntry[] = [];
    let first: { path: string; kind: Kind; uses: UseAs[] } | null = null, cleaned = 0;
    try {
      const { prepareForStaging } = await import('./upload');
      for (const original of list) {
        try {
          let file: File;                                          // images are stored without camera location
          try { const r = await prepareForStaging(original); file = r.file; if (r.cleaned) cleaned++; }
          catch { refused.push(original.name); continue; }
          const bytes = await file.arrayBuffer();
          const staged = await host.stageFile(file);
          const pdf = isPdf({ mime: file.type, name: file.name });
          let pages: FileEntry['pages'] = [];
          if (pdf) {
            try { pages = await (await import('./pdf/client')).listPages(bytes); }
            catch { warnings.push(`The pages of “${file.name}” could not be read – use “Read pages” later.`); }
          }
          const s = suggest({ name: file.name, mime: file.type }, new Uint8Array(bytes.slice(0, 2048)));
          const prev = part.files.find(f => f.name.trim().toLowerCase() === file.name.trim().toLowerCase());
          files.push({ path: staged.path, name: file.name, mime: file.type || 'application/octet-stream', size: staged.size,
            sha256: staged.sha256.replace(/^sha256:/, '') || await sha256Hex(bytes), ...(pages?.length ? { pages } : {}), ...(prev?.kind ? {} : { kind: s.kind }) });
          if (prev && pdf && prev.pages?.length && pages?.length && prev.pages.length !== pages.length) warnings.push(`“${file.name}”: the new version has ${pages.length} pages (the previous one had ${prev.pages.length}).`);
          if (!first) first = { path: staged.path, kind: s.kind, uses: s.uses };
        } catch { failed.push(original.name); }
      }
      if (files.length) {
        dispatch('documents.addFiles', { files } as never);
        report(`${files.length === 1 ? `“${files[0].name}” uploaded` : `${files.length} files uploaded`}${cleaned ? ' (camera location removed from photos)' : ''}.${warnings.length ? ' ' + warnings.join(' ') : ''}`);
        if (first) { choose(first.path); if (first.uses.length) setAsked(first); }
        // Home "I have a plan": the chosen file goes straight to the project's PDF underlay (acceptance-5 A)
        const lead = files[0];
        if (then === 'underlay' && lead && (isPdf(lead) || isImage(lead))) useAs(lead, 'underlay');
      }
      const msgs = [
        ...(refused.length ? [`${refused.map(n => `“${n}”`).join(', ')} could not be read as ${refused.length === 1 ? 'an image' : 'images'}, so ${refused.length === 1 ? 'it was' : 'they were'} not added (a photo is never stored with its location). Choose a JPEG or PNG.`] : []),
        ...(failed.length ? [`${failed.map(n => `“${n}”`).join(', ')} could not be uploaded – try again.`] : []),
      ];
      if (msgs.length) setErr({ text: (files.length ? `${files.length} of ${list.length} uploaded. ` : 'Nothing was added. ') + msgs.join(' ') });
    } catch (e) {
      setErr({ text: files.length ? `${files.map(f => `“${f.name}”`).join(', ')} were stored but could not be added to the list. Try uploading them again.` : 'Nothing was added. Try again or choose another file.', details: e });
    } finally { setBusy(false); }
  };

  // files chosen on Home "I have a plan": before this editor opened (taken now) or after it (the chooser closed later, #840)
  const addRef = useRef(add); addRef.current = add;
  useEffect(() => {
    const p = takeFiles(id); if (p?.files.length) void add(p.files, p.use);
    return onFiles(id, q => { if (q.files.length) void addRef.current(q.files, q.use); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const useAs = (f: FileEntry, use: UseAs, target?: string) => {
    if (!transact) { setErr({ text: '“Use as” is not available in this view. Open the project in the app to connect the file.' }); return; }
    try {
      const plan = planUseAs(project, component.component.id, f, use, { target, locale: 'en' });
      transact(plan.label, plan.commands);
      report(plan.created ? `${USE_AS[use].name.en} created from “${f.name}”.` : `“${f.name}” connected to ${project.components[plan.component]?.component.name ?? plan.component}.`);
      setAsked(null);
      openComponent?.(plan.component, []);
    } catch (e) { setErr({ text: `“${f.name}” could not be used as ${USE_AS[use].label.en.toLowerCase()}. Your project is safe.`, details: e }); }
  };

  const rescan = async (f: FileEntry) => {
    try {
      const res = await fetch(blobUrl(f.path));
      const pages = await (await import('./pdf/client')).listPages(await res.arrayBuffer());
      if (pages.length) run('documents.setPages', { path: f.path, pages }, `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} read from “${f.name}”.`);
      else setErr({ text: `No pages were found in “${f.name}”. It may be damaged; upload it again.` });
    } catch (e) { setErr({ text: `The pages of “${f.name}” could not be read. The file is unchanged.`, details: e }); }
  };

  // ───────── chrome ─────────
  const pages = current?.pages?.length ?? 0;
  const uploadWhy = ro ? READ_ONLY : !host.stageFile ? 'Uploading is not available in this view.' : busy ? 'Uploading…' : undefined;
  const fileWhy = ro ? READ_ONLY : !current ? 'Upload a file first.' : undefined;
  const dis = (reason?: string): Pick<ChromeCommand, 'disabled'> => (reason ? { disabled: { reason } } : {});
  const useCmd = (u: UseAs): ChromeCommand => ({ id: `documents.use.${u}`, label: USE_AS[u].label.en, icon: ICONS.useas, run: () => current && useAs(current, u),
    ...dis(fileWhy ?? (!transact ? '“Use as” is not available in this view.' : u === 'underlay' && current && !isPdf(current) && !isImage(current) ? 'An underlay takes a PDF or an image.' : undefined)) });
  const shown = part.files.filter(f => !q || [f.name, f.note, ...(f.tags ?? [])].some(s => s?.toLowerCase().includes(q.toLowerCase())));
  const summary = !part.files.length ? 'Documents: no files yet.'
    : `Documents: ${part.files.length} ${part.files.length === 1 ? 'file' : 'files'}. Showing “${current?.name}”${current && isPdf(current) ? `, page ${page} of ${pages || 'unknown'}` : ''}.`;
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'files', label: 'Files', commands: [
        { id: 'documents.upload', label: 'Upload files', icon: ICONS.upload, keywords: ['add', 'pdf', 'photo'], run: () => input.current?.click(), ...dis(uploadWhy) },
        { ...useCmd('underlay'), id: 'documents.useUnderlay', label: 'Use as underlay', icon: ICONS.underlay, groupStart: true },
        { id: 'documents.useAs', label: 'Use as…', icon: ICONS.useas, kind: 'menu', items: (['pricelist', 'quote', 'evidence'] as UseAs[]).map(useCmd) },
        { id: 'documents.moreTools', label: 'More tools', icon: ICONS.more, kind: 'menu', items: [
          { id: 'documents.readPages', label: 'Read pages', icon: ICONS.pages, run: () => current && void rescan(current), ...dis(fileWhy ?? (current && !isPdf(current) ? 'Only a PDF has pages.' : undefined)) },
          { id: 'documents.remove', label: 'Remove file', icon: ICONS.trash, run: () => { if (current && run('documents.removeFile', { path: current.path }, `“${current.name}” removed with ${versionCount(current) === 1 ? 'its only version' : `all ${versionCount(current)} versions`}.`)) setSel(null); }, ...dis(fileWhy) },
        ] },
      ] },
      { id: 'check', label: 'Check', commands: [{ id: 'documents.check', label: 'Check files', icon: ICONS.check, run: () => frame?.openPane?.('check') }] },
    ],
    viewBar: {
      items: current && isPdf(current) && pages > 1 ? [{ type: 'select' as const, id: 'page', label: 'Page', value: String(page), options: Array.from({ length: pages }, (_, i) => ({ value: String(i + 1), label: `Page ${i + 1} of ${pages}` })), onChange: (v: string) => setPage(Number(v)) }] : [],
      ...(current ? { zoom: { percent: zoom, zoomIn: () => setZoom(z => Math.min(400, Math.round(z * 1.25))), zoomOut: () => setZoom(z => Math.max(25, Math.round(z * 0.8))), fit: () => setZoom(100) } } : {}),
    },
    panes: {
      props: { subtitle: current ? `File “${current.name}”` : 'No file selected', render: c => current
        ? <FileProps key={current.path} f={current} readOnly={ro || c.readOnly} mode={c.mode} run={run} useAs={useAs} canUseAs={!!transact} project={project} blobUrl={blobUrl} err={err} asked={asked?.path === current.path ? asked : null} dismiss={() => setAsked(null)} rescan={rescan} />
        : <StateView kind="nothing-selected" compact text={part.files.length ? 'Nothing selected. Pick a file in the List.' : 'No files yet. Upload a PDF, a photo or a scan.'}>
          <FieldList className="ds-flist" rows={[['Files', String(part.files.length)], ['PDF pages', String(part.files.reduce((s, f) => s + (f.pages?.length ?? 0), 0))]]} />
        </StateView> },
      list: { subtitle: `${part.files.length} ${part.files.length === 1 ? 'file' : 'files'}`, render: () => <div className="docs-list">
        <Input label="Search files" value={q} placeholder="Name, tag or note" onChange={e => setQ(e.target.value)} data-testid="docs-search" />
        <ListRows label="Files" selected={current?.path ?? null} onSelect={choose}
          empty={<StateView kind="empty" compact text={part.files.length ? `No file matches “${q}”.` : 'No files yet.'} primary={part.files.length ? { label: 'Clear search', onClick: () => setQ('') } : undefined} />}
          groups={KINDS.map(k => ({ id: k, label: KIND_LABEL[k].en, rows: shown.filter(f => kindOf(f) === k).map(f => ({ id: f.path, label: f.name, value: f.pages?.length ? `${f.pages.length} p.` : size(f.size), testId: `docs-file-${f.name}` })) }))} />
      </div> },
    },
    status: { hint: busy ? 'Uploading…' : !current ? 'Upload a PDF, a photo or a scan: drop it on the drawing area or use Upload files.' : isPdf(current) ? `“${current.name}”: page ${page} of ${pages || 'unknown'}. A file with the same name becomes a new version.` : `“${current.name}”. A file with the same name becomes a new version.`,
      tone: err ? 'danger' : undefined, facts: [{ id: 'n', text: `${part.files.length} files` }, ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])] },
    canvasSummary: summary,
    elementLabel: urn => part.files.find(f => f.path === String(urn).slice(String(urn).indexOf('#') + 1))?.name,
  }));

  // ───────── canvas ─────────
  return (
    <div className={'docs' + (drag ? ' is-drag' : '')} data-canvas-focus="" tabIndex={0} role="region" aria-label={summary}
      onDragOver={e => { if (ro) return; e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]); }}>
      <input ref={input} type="file" multiple hidden onChange={e => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} data-testid="docs-file-input" />
      {err && <div className="docs-err"><StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined}
        primary={{ label: 'Dismiss', onClick: () => setErr(null) }} /></div>}
      {busy && <div className="docs-busy" role="status">Uploading…</div>}
      {current ? <Preview key={current.path} f={current} page={page} zoom={zoom} blobUrl={blobUrl} />
        : <div className="docs-empty"><StateView kind="empty" title="No files yet" text="Upload the plans, photos, scans and offers of this project. Drop files here, or choose them. A file with the same name becomes a new version."
          primary={!uploadWhy ? { label: 'Upload files', onClick: () => input.current?.click(), testId: 'docs-upload' } : undefined} /></div>}
    </div>);
}

function Preview({ f, page, zoom, blobUrl }: { f: FileEntry; page: number; zoom: number; blobUrl(p: string): string }) {
  const [img, setImg] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [nonce, retry] = useReducer((x: number) => x + 1, 0);
  const pages = f.pages?.length ?? 0;
  useEffect(() => {
    if (!isPdf(f) || typeof Worker === 'undefined') return;
    let url: string | null = null, live = true;
    setErr(null); setImg(null);
    import('./pdf/client').then(m => m.renderPage(f.path, blobUrl(f.path), page, 1200)).then(r => { if (!live) return; url = URL.createObjectURL(r.blob); setImg(url); })
      .catch(e => live && setErr(e));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [f.path, page, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = { width: `${zoom}%` };
  return <div className="docs-preview">
    {isImage(f) ? <img src={blobUrl(f.path)} alt={f.name} style={style} />
      : isPdf(f) ? (err ? <StateView kind="error" compact text={`Page ${page} of “${f.name}” could not be shown.`} details={detailsText(err)} primary={{ label: 'Try again', onClick: retry }} />
        : img ? <img src={img} alt={`“${f.name}”, page ${page} of ${pages || 'unknown'}`} style={style} data-testid="docs-page" />
          : <StateView kind="loading" compact text={`Showing page ${page}…`} />)
        : <StateView kind="empty" compact icon={ICON} text={`“${f.name}” (${f.mime || 'unknown type'}) cannot be previewed here.`} />}
  </div>;
}

/** A text field that writes only what the user typed (no stale re-send after an undo). */
function DraftText({ label, stored, onSave, disabled, multiline, placeholder }: { label: string; stored: string; onSave(v: string): void; disabled: boolean; multiline?: boolean; placeholder?: string }) {
  const [text, setText] = useState(stored);
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setText(stored); }, [stored]);
  const commit = () => { const was = typed.current; typed.current = false; if (was && text !== stored) onSave(text); };
  const common = { label, value: text, disabled, placeholder, onBlur: commit };
  return multiline
    ? <TextArea {...common} rows={3} onChange={e => { typed.current = true; setText(e.target.value); }} />
    : <Input {...common} onChange={e => { typed.current = true; setText(e.target.value); }} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}

function FileProps({ f, readOnly, mode, run, useAs, canUseAs, project, blobUrl, err, asked, dismiss, rescan }: {
  f: FileEntry; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, done?: string): boolean; useAs(f: FileEntry, u: UseAs, target?: string): void; canUseAs: boolean;
  project: EditorProps['project']; blobUrl(p: string): string; err: Err; asked: { kind: Kind; uses: UseAs[] } | null; dismiss(): void; rescan(f: FileEntry): void;
}) {
  const uses = (Object.keys(USE_AS) as UseAs[]).filter(u => u !== 'underlay' || isPdf(f) || isImage(f));
  const [use, setUse] = useState<UseAs>(uses[0]);
  const [target, setTarget] = useState('');
  const cands = useMemo(() => candidates(project, use), [project, use]);
  return <div className="docs-props">
    {err && <StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} />}
    {asked && !readOnly && <div className="docs-ask" role="status" data-testid="docs-ask">
      <b>What is it?</b> <span>It looks like: {KIND_LABEL[asked.kind].en}.</span>
      <div className="docs-row">{asked.uses.map(u => <Button key={u} size="sm" disabled={!canUseAs} onClick={() => useAs(f, u)}>Use as: {USE_AS[u].label.en}</Button>)}
        <Button size="sm" variant="ghost" onClick={dismiss}>Just keep it</Button></div>
    </div>}
    <PropsSection tier="main">
      <Select label="Kind" value={f.kind ?? ''} disabled={readOnly} placeholder="–" options={KINDS.map(k => ({ value: k, label: KIND_LABEL[k].en }))}
        onChange={v => run('documents.setKind', { path: f.path, kind: v || null }, v ? `“${f.name}” is now ${KIND_LABEL[v as Kind].en.toLowerCase()}.` : undefined)} />
      <DraftText label="Tags (comma separated)" stored={(f.tags ?? []).join(', ')} disabled={readOnly} placeholder="e.g. ground floor, rev B"
        onSave={v => run('documents.setTags', { path: f.path, tags: v.split(',').map(s => s.trim()).filter(Boolean) }, 'Tags saved.')} />
      <DraftText multiline label="Note" stored={f.note ?? ''} disabled={readOnly} onSave={v => run('documents.setFileNote', { path: f.path, note: v }, 'Note saved.')} />
      {!readOnly && <>
        <Select label="Use as" value={use} options={uses.map(u => ({ value: u, label: USE_AS[u].label.en }))} onChange={v => { setUse(v as UseAs); setTarget(''); }} />
        <Select label="In part" value={target} placeholder={`New ${USE_AS[use].name.en.toLowerCase()} part`} options={cands.map(c => ({ value: c.id, label: c.name }))} onChange={setTarget} />
        <Button size="sm" variant="primary" disabled={!canUseAs} onClick={() => useAs(f, use, target || undefined)} data-testid="docs-use">Use</Button>
      </>}
    </PropsSection>
    <PropsSection tier="more" kind="document" marked={versionCount(f) > 1} title={`Versions (${versionCount(f)})`}>
      <ol className="docs-versions">
        <li><b>v{versionCount(f)}</b> {f.added ?? ''} · {size(f.size)} · current</li>
        {(f.history ?? []).map((h, i) => <li key={h.path}>
          v{versionCount(f) - 1 - i} {h.added ?? ''} · {size(h.size)}{h.name !== f.name ? ` · ${h.name}` : ''} · <a href={blobUrl(h.path)} target="_blank" rel="noreferrer">Open</a>
          {!readOnly && <> · <Button size="sm" variant="ghost" onClick={() => run('documents.restoreVersion', { path: f.path, version: h.path }, `Version ${versionCount(f) - 1 - i} of “${f.name}” restored.`)}>Restore</Button>
            <Button size="sm" variant="ghost" aria-label={`Remove version ${versionCount(f) - 1 - i}`} onClick={() => run('documents.removeVersion', { path: f.path, version: h.path }, 'Version removed.')}>Remove</Button></>}
        </li>)}
      </ol>
      {isPdf(f) && !f.pages?.length && !readOnly && <Button size="sm" onClick={() => rescan(f)}>Read pages</Button>}
      <a href={blobUrl(f.path)} target="_blank" rel="noreferrer">Open the file in a new tab</a>
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[['Name', f.name], ['Type', f.mime], ['Size', size(f.size)], ['Pages', String(f.pages?.length ?? '–')], ['Added', f.added ?? '–'], ['SHA-256', f.sha256.slice(0, 16) + '…'], ['Stored as', f.path]]} />
    </PropsSection>
  </div>;
}
