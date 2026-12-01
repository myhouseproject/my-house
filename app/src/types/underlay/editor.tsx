// Underlay editor (ux.md §4.13): pages · tiled viewer with loupe · calibration panel.
// ① pick two points (loupe 8×, snaps to PDF vector endpoints) ② type the real distance (expression grammar)
// ③ optional check pair → residual; declared scale 1:n compared with the measured one; rotation by aligning a line,
// crop, opacity, lock. Every pick also has a typed alternative (coordinates in pt/px).
import { useEffect, useMemo, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { fmtNum, inputPayloads, parseLength, readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { MM_PER_PT, dist, paperOf, payloadOf, solve } from './calibrate';
import { UNDERLAY, type Calibration, type FileSet, type PdfPageSet, type Pt, type ScaledUnderlayOut, type UnderlayPage, type UnderlayPart } from './model';
import { pagesOf } from './compute';
import { UnderlayView, type Mark, type Seg } from './view';
import { tileClient } from './render/client';
import { cleanSegments, decodeSegments, encodeSegments } from './vectors';
import './underlay.css';

type Pick = 'a' | 'b' | 'c' | 'd' | 'align-a' | 'align-b' | 'crop-a' | 'crop-b' | null;
type Mode = Calibration['mode'];
const isImage = (f: { mime: string; name: string }) => f.mime.startsWith('image/') && !/svg/i.test(f.mime) && /\.(jpe?g|png|webp)$/i.test(f.name);

interface Draft { mode: Mode; a?: Pt; b?: Pt; dist: string; c?: Pt; d?: Pt; checkDist: string; declared: string; align?: { a?: Pt; b?: Pt }; crop?: { a?: Pt; b?: Pt } }
const draftOf = (p?: UnderlayPage): Draft => ({
  mode: p?.calibration?.mode ?? 'two-point', a: p?.calibration?.pair?.a, b: p?.calibration?.pair?.b,
  dist: p?.calibration?.pair ? p.calibration.pair.expression ?? String(p.calibration.pair.distance_mm) : '',
  c: p?.calibration?.check?.a, d: p?.calibration?.check?.b, checkDist: p?.calibration?.check ? p.calibration.check.expression ?? String(p.calibration.check.distance_mm) : '',
  declared: String(p?.calibration?.scale ?? p?.declaredScale ?? ''),
});

export default function UnderlayEditor({ component, locale, dispatch, inputs, outputs, blobUrl }: EditorProps) {
  const t = L(locale);
  const part = readPart<UnderlayPart>(component.parts, UNDERLAY);
  const pages = useMemo(() => pagesOf(component.parts, inputs), [component.parts, inputs]);
  const { workspace, id } = component.component;
  const [sel, setSel] = useState<string | undefined>(pages[0]?.id);
  const page = pages.find(p => p.id === sel) ?? pages[0];
  const virtual = !!page && !part.pages.some(p => p.id === page.id);      // first connected page, not yet added
  const [draft, setDraft] = useState<Draft>(() => draftOf(page));
  const [pick, setPick] = useState<Pick>(null);
  const [rotText, setRotText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [showVec, setShowVec] = useState(false);
  const [vecBusy, setVecBusy] = useState(false);
  useEffect(() => { setDraft(draftOf(page)); setPick(null); setRotText(String(page?.rotationDeg ?? 0)); }, [page?.id, page?.calibration, page?.declaredScale, page?.rotationDeg]); // eslint-disable-line react-hooks/exhaustive-deps

  // pages offered by the connected inputs that are not in the underlay yet
  const offered = useMemo(() => {
    const have = new Set(part.pages.map(p => `${p.source.blob}#${p.source.page}`));
    const pdf = inputPayloads<PdfPageSet>(inputs, 'source').flatMap(s => s.pages).map(p => ({ kind: 'pdf' as const, blob: p.blob, page: p.page, size: p.sizePt, name: p.blob.split('/').pop() ?? p.blob }));
    const files = inputPayloads<FileSet>(inputs, 'files').flatMap(s => s.files);
    const img = files.filter(isImage).map(f => ({ kind: 'image' as const, blob: f.blob, page: 1, size: [0, 0] as Pt, name: f.name }));
    // PDFs whose pages the Documents component could not list (compressed object streams): pdf.js reads them on add
    const listed = new Set(pdf.map(x => x.blob));
    const pdfFiles = files.filter(f => (f.mime === 'application/pdf' || /\.pdf$/i.test(f.name)) && !listed.has(f.blob)).map(f => ({ kind: 'pdf' as const, blob: f.blob, page: 0, size: [0, 0] as Pt, name: f.name }));
    return [...pdf, ...pdfFiles, ...img].filter(x => !have.has(`${x.blob}#${x.page}`));
  }, [inputs, part.pages]);

  const out = outputs.underlay as ScaledUnderlayOut | undefined;
  const blobReady = useBlobUrl(blobUrl, page?.source.blob);
  const pub = out?.pages?.find(p => p.id === page?.id);

  // live preview of the draft calibration
  const parsed = (s: string) => { const p = parseLength(s); return p && !p.relative && p.value > 0 ? p : null; };
  const pd = parsed(draft.dist), cd = parsed(draft.checkDist), decl = Number(draft.declared.replace(',', '.'));
  const preview = useMemo(() => {
    if (!page) return null;
    const cal: Calibration | undefined = draft.mode === 'declared' ? (decl > 0 ? { mode: 'declared', scale: decl } : undefined)
      : draft.a && draft.b && pd ? { mode: draft.mode, pair: { a: draft.a, b: draft.b, distance_mm: pd.value }, ...(draft.c && draft.d && cd ? { check: { a: draft.c, b: draft.d, distance_mm: cd.value } } : {}) } : undefined;
    const p: UnderlayPage = { ...page, ...(cal ? { calibration: cal } : {}), ...(decl > 0 && draft.mode !== 'declared' ? { declaredScale: decl } : {}) };
    return { cal, solved: solve(p) };
  }, [page, draft, pd, cd, decl]);

  if (!page) return (
    <div className="page ul-page"><section className="card ul-empty">
      <h2>{t('Podkład w skali', 'Scaled underlay')}</h2>
      <p>{t('Podłącz Dokumentację z PDF rzutu (wejście „Strony PDF”) lub ze zdjęciem/obrazem (wejście „Obrazy”).', 'Connect a Documents component with a plan PDF (input “PDF pages”) or an image (input “Images”).')}</p>
      {offered.length > 0 && <AddPage offered={offered} locale={locale} blobUrl={blobUrl} onAdd={a => dispatch('underlay.addPage', a as never)} />}
    </section></div>);

  const url = blobReady;
  const source = !url || (page.source.kind === 'image' && !page.source.size[0]) ? null : { key: page.source.blob, url, kind: page.source.kind, page: page.source.page };
  const locked = !!page.locked && !virtual;
  const setPoint = (p: Pt) => {
    const next: Record<Exclude<Pick, null>, () => void> = {
      a: () => { setDraft(d => ({ ...d, a: p })); setPick('b'); },
      b: () => { setDraft(d => ({ ...d, b: p })); setPick(null); },
      c: () => { setDraft(d => ({ ...d, c: p })); setPick('d'); },
      d: () => { setDraft(d => ({ ...d, d: p })); setPick(null); },
      'align-a': () => { setDraft(d => ({ ...d, align: { a: p } })); setPick('align-b'); },
      'align-b': () => { const a = draft.align?.a; setPick(null); if (a) run('underlay.setRotation', { page: page.id, align: { a, b: p } }); },
      'crop-a': () => { setDraft(d => ({ ...d, crop: { a: p } })); setPick('crop-b'); },
      'crop-b': () => { const a = draft.crop?.a; setPick(null); if (a) run('underlay.setCrop', { page: page.id, crop: [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.abs(p[0] - a[0]) || 1, Math.abs(p[1] - a[1]) || 1] }); },
    };
    if (pick) next[pick]();
  };
  const run = (type: string, payload: Record<string, unknown>) => {
    setMsg(null);
    try {
      if (virtual) dispatch('underlay.addPage', { id: page.id, name: page.name, source: page.source, ...(page.declaredScale ? { declaredScale: page.declaredScale } : {}) });
      dispatch(type, payload as never);
    } catch (e) { setMsg((e as Error).message); }
  };
  // E14-F01-S07: extract the page's own line work into the snap layer (pdf.js operator list in the render worker)
  const extractVectors = async () => {
    if (!source || page.source.kind !== 'pdf') return;
    setVecBusy(true); setMsg(null);
    try {
      const v = await tileClient().vectors(source);
      const c = cleanSegments(v.segments, 1);
      run('underlay.setVectors', { page: page.id, vectors: { data: encodeSegments(c.segments), count: c.segments.length / 4, truncated: c.truncated || v.truncated, minLength_pt: 1 } });
      setShowVec(true);
    } catch (e) { setMsg((e as Error).message); } finally { setVecBusy(false); }
  };
  const save = () => {
    if (!preview?.cal) { setMsg(t('Wskaż dwa punkty i wpisz odległość (np. 9450 albo 9,45 m).', 'Pick two points and type the distance (e.g. 9450 or 9.45 m).')); return; }
    const cal = preview.cal.pair && pd ? { ...preview.cal, pair: { ...preview.cal.pair, expression: pd.expression }, ...(preview.cal.check && cd ? { check: { ...preview.cal.check, expression: cd.expression } } : {}) } : preview.cal;
    if (decl > 0 && draft.mode !== 'declared' && decl !== page.declaredScale) run('underlay.setDeclaredScale', { page: page.id, scale: decl });
    run('underlay.calibrate', { page: page.id, calibration: cal });
  };

  const marks: Mark[] = [
    ...(draft.a ? [{ id: 'A', at: draft.a, label: 'A', tone: 'a' as const }] : []), ...(draft.b ? [{ id: 'B', at: draft.b, label: 'B', tone: 'a' as const }] : []),
    ...(draft.c ? [{ id: 'C', at: draft.c, label: 'C', tone: 'check' as const }] : []), ...(draft.d ? [{ id: 'D', at: draft.d, label: 'D', tone: 'check' as const }] : []),
    ...(draft.align?.a ? [{ id: 'R', at: draft.align.a, label: '⟲', tone: 'align' as const }] : []), ...(draft.crop?.a ? [{ id: 'K', at: draft.crop.a, label: '⬚', tone: 'crop' as const }] : []),
  ];
  const segs: Seg[] = [
    ...(draft.a && draft.b ? [{ a: draft.a, b: draft.b, tone: 'a' as const, label: pd ? `${fmtNum(pd.value, locale)} mm` : undefined }] : []),
    ...(draft.c && draft.d ? [{ a: draft.c, b: draft.d, tone: 'check' as const, label: cd ? `${fmtNum(cd.value, locale)} mm` : undefined }] : []),
    ...(page.align ? [{ a: page.align.a, b: page.align.b, tone: 'align' as const }] : []),
    ...(showVec && page.vectors ? vecSegs(page.vectors.data) : []),
  ];
  const sv = preview?.solved;
  const pickLabel: Record<Exclude<Pick, null>, string> = {
    a: t('Wskaż punkt A (początek wymiaru)', 'Pick point A (start of the dimension)'), b: t('Wskaż punkt B (koniec wymiaru)', 'Pick point B (end of the dimension)'),
    c: t('Para kontrolna: punkt C', 'Check pair: point C'), d: t('Para kontrolna: punkt D', 'Check pair: point D'),
    'align-a': t('Linia do poziomu: pierwszy punkt', 'Line to horizontal: first point'), 'align-b': t('Linia do poziomu: drugi punkt', 'Line to horizontal: second point'),
    'crop-a': t('Przycięcie: pierwszy narożnik', 'Crop: first corner'), 'crop-b': t('Przycięcie: przeciwny narożnik', 'Crop: opposite corner'),
  };

  return (
    <div className="page ul-page">
      <div className="ul-grid">
        <nav className="card ul-pages" aria-label={t('Strony podkładu', 'Underlay pages')}>
          <h2>{t('Strony', 'Pages')}</h2>
          <ul>{pages.map(p => (
            <li key={p.id}><button className={'ul-pg' + (p.id === page.id ? ' on' : '')} aria-current={p.id === page.id} onClick={() => setSel(p.id)}>
              <b>{p.name}</b><small>{p.source.kind === 'pdf' ? `PDF s.${p.source.page}` : t('obraz', 'image')} · {p.calibration ? (p.locked ? t('skalibrowana 🔒', 'calibrated 🔒') : t('skalibrowana', 'calibrated')) : t('bez kalibracji', 'not calibrated')}</small>
            </button></li>))}</ul>
          {offered.length > 0 && <AddPage offered={offered} locale={locale} blobUrl={blobUrl} onAdd={a => dispatch('underlay.addPage', a as never)} />}
        </nav>
        <section className="card ul-viewer">
          <div className="ul-toolbar" role="toolbar" aria-label={t('Narzędzia', 'Tools')}>
            <span className="ul-title">{page.name}</span>
            {pick ? <span className="ul-pickhint" role="status">{pickLabel[pick]} · <button className="link" onClick={() => setPick(null)}>{t('Anuluj', 'Cancel')}</button></span>
              : <span className="meta">{t('Przeciągnij, aby przesunąć; kółko/szczypanie – powiększenie.', 'Drag to pan; wheel/pinch to zoom.')}</span>}
          </div>
          {source ? <UnderlayView source={source} size={page.source.size} picking={!!pick} marks={marks} segs={segs} crop={page.crop} locale={locale} onPoint={setPoint} onError={m => setMsg(m)} />
            : <p className="meta ul-pad">{t('Obraz bez rozmiaru – dodaj go ponownie.', 'Image without size – add it again.')}</p>}
          <p className="meta ul-pad">{t('Wskazówka: wybieraj punkty na długiej, zwymiarowanej linii. Lupa 8× przyciąga do końców linii z PDF.', 'Tip: pick points on a long, dimensioned line. The 8× loupe snaps to line ends in the PDF.')}</p>
        </section>
        <aside className="card ul-panel" aria-label={t('Kalibracja', 'Calibration')}>
          <h2>{t('Kalibracja', 'Calibration')}</h2>
          <p className="meta">{page.source.kind === 'pdf' ? `PDF s.${page.source.page}` : page.source.name ?? t('obraz', 'image')} · {paperOf(page.source.size) ?? ''} {fmtNum(page.source.size[0], locale, 0)}×{fmtNum(page.source.size[1], locale, 0)} {page.source.kind === 'pdf' ? 'pt' : 'px'}</p>
          {locked && <div className="ul-locked">🔒 {t('Podkład zablokowany po kalibracji.', 'Underlay locked after calibration.')} <button className="btn sm" onClick={() => run('underlay.setLocked', { page: page.id, locked: false })}>{t('Odblokuj', 'Unlock')}</button></div>}
          <fieldset className="ul-modes" disabled={locked}><legend>{t('Metoda', 'Method')}</legend>
            {(['two-point', 'scale-bar', 'declared'] as Mode[]).map(m => <label key={m}><input type="radio" name="mode" checked={draft.mode === m} disabled={m === 'declared' && page.source.kind !== 'pdf'} onChange={() => setDraft(d => ({ ...d, mode: m }))} />
              {{ 'two-point': t('Dwa punkty', 'Two points'), 'scale-bar': t('Podziałka', 'Scale bar'), declared: t('Skala deklarowana', 'Declared scale') }[m]}</label>)}
          </fieldset>
          {draft.mode !== 'declared' && (
            <fieldset className="ul-step" disabled={locked}>
              <legend>① {draft.mode === 'scale-bar' ? t('Końce podziałki', 'Scale bar ends') : t('Dwa punkty', 'Two points')}</legend>
              <PointRow label="A" p={draft.a} onPick={() => setPick('a')} onSet={p => setDraft(d => ({ ...d, a: p }))} locale={locale} active={pick === 'a'} />
              <PointRow label="B" p={draft.b} onPick={() => setPick('b')} onSet={p => setDraft(d => ({ ...d, b: p }))} locale={locale} active={pick === 'b'} />
              <label className="ul-field">② {t('Rzeczywista odległość A→B', 'Real distance A→B')}
                <input inputMode="decimal" value={draft.dist} placeholder="9450 / 9,45 m / 400+550cm" onChange={e => setDraft(d => ({ ...d, dist: e.target.value }))} aria-invalid={!!draft.dist && !pd} />
                {pd && <small>= {fmtNum(pd.value, locale)} mm</small>}</label>
              <div className="ul-sub">③ {t('Kontrola (druga para)', 'Check (second pair)')}
                <PointRow label="C" p={draft.c} onPick={() => setPick('c')} onSet={p => setDraft(d => ({ ...d, c: p }))} locale={locale} active={pick === 'c'} />
                <PointRow label="D" p={draft.d} onPick={() => setPick('d')} onSet={p => setDraft(d => ({ ...d, d: p }))} locale={locale} active={pick === 'd'} />
                <label className="ul-field">{t('Odległość C→D', 'Distance C→D')}<input inputMode="decimal" value={draft.checkDist} onChange={e => setDraft(d => ({ ...d, checkDist: e.target.value }))} aria-invalid={!!draft.checkDist && !cd} /></label>
              </div>
            </fieldset>)}
          {page.source.kind === 'pdf' && <label className="ul-field">{draft.mode === 'declared' ? t('Skala 1:', 'Scale 1:') : t('Skala z rysunku 1:', 'Stated scale 1:')}
            <input inputMode="decimal" value={draft.declared} disabled={locked && draft.mode === 'declared'} placeholder="100" onChange={e => setDraft(d => ({ ...d, declared: e.target.value }))} /></label>}
          {sv && <div className="ul-result" role="status">
            {sv.measuredScale !== undefined && <div>{t('Skala', 'Scale')} ≈ <b>1:{fmtNum(sv.measuredScale, locale)}</b> <small>({fmtNum(sv.mmPerPx, locale, 3)} mm/{page.source.kind === 'pdf' ? 'pt' : 'px'})</small></div>}
            {sv.measuredScale === undefined && <div>{fmtNum(sv.mmPerPx, locale, 3)} mm/px</div>}
            {sv.deviationPct !== undefined && Math.abs(sv.deviationPct) > 0.5 && <div className="ul-warn">⚠ {t(`Deklarowana 1:${sv.declared} różni się o ${fmtNum(Math.abs(sv.deviationPct), locale, 2)}%`, `Declared 1:${sv.declared} differs by ${fmtNum(Math.abs(sv.deviationPct), locale, 2)}%`)}</div>}
            {sv.deviationPct !== undefined && Math.abs(sv.deviationPct) <= 0.5 && <div className="ul-ok">✓ {t(`Zgodna z deklarowaną 1:${sv.declared}`, `Agrees with declared 1:${sv.declared}`)}</div>}
            {sv.residual_mm !== undefined && <div className={sv.residualPct! > 0.05 ? 'ul-warn' : 'ul-ok'}>{t('Odchyłka pary kontrolnej', 'Check pair residual')}: {fmtNum(sv.residual_mm, locale, 1)} mm ({fmtNum(sv.residualPct!, locale, 3)}%)</div>}
            {draft.a && draft.b && <div className="meta">A→B {fmtNum(dist(draft.a, draft.b), locale, 1)} {page.source.kind === 'pdf' ? `pt = ${fmtNum(dist(draft.a, draft.b) * MM_PER_PT, locale, 1)} mm ${t('na papierze', 'on paper')}` : 'px'}</div>}
          </div>}
          {!locked && <button className="btn primary ul-save" onClick={save}>{t('Zapisz kalibrację', 'Save calibration')}</button>}
          {msg && <p className="ul-err" role="alert">{msg}</p>}
          <h3>{t('Obrót', 'Rotation')}</h3>
          <div className="ul-row">
            <button className="btn sm" disabled={locked} onClick={() => setPick('align-a')}>{t('Wyrównaj linię do poziomu', 'Align a line to horizontal')}</button>
            <label className="ul-inline"><input inputMode="decimal" disabled={locked} value={rotText} onChange={e => setRotText(e.target.value)} aria-label={t('Obrót w stopniach', 'Rotation in degrees')} />°</label>
            <button className="btn sm" disabled={locked || !Number.isFinite(Number(rotText.replace(',', '.')))} onClick={() => run('underlay.setRotation', { page: page.id, deg: Number(rotText.replace(',', '.')) })}>{t('Ustaw', 'Set')}</button>
          </div>
          {pub?.rotationResidualDeg !== undefined && <p className={'meta ' + (pub.rotationResidualDeg > 0.2 ? 'ul-warn' : '')}>{t('Odchyłka kąta linii kontrolnej', 'Check line angle residual')}: {fmtNum(pub.rotationResidualDeg, locale, 2)}°</p>}
          <h3>{t('Przycięcie i krycie', 'Crop and opacity')}</h3>
          <div className="ul-row">
            <button className="btn sm" disabled={locked} onClick={() => setPick('crop-a')}>{t('Przytnij', 'Crop')}</button>
            {page.crop && <button className="btn sm" disabled={locked} onClick={() => run('underlay.setCrop', { page: page.id, crop: null })}>{t('Bez przycięcia', 'No crop')}</button>}
          </div>
          <label className="ul-field">{t('Krycie', 'Opacity')} {Math.round((page.opacity ?? 0.4) * 100)}%
            <input type="range" min={0} max={100} step={5} defaultValue={Math.round((page.opacity ?? 0.4) * 100)} key={page.id + (page.opacity ?? 0.4)}
              onPointerUp={e => run('underlay.setOpacity', { page: page.id, opacity: Number((e.target as HTMLInputElement).value) / 100 })}
              onKeyUp={e => run('underlay.setOpacity', { page: page.id, opacity: Number((e.target as HTMLInputElement).value) / 100 })} /></label>
          {!virtual && page.calibration && <label className="ul-check"><input type="checkbox" checked={!!page.locked} onChange={e => run('underlay.setLocked', { page: page.id, locked: e.target.checked })} />{t('Zablokuj podkład', 'Lock underlay')}</label>}
          <h3>{t('Pochodzenie', 'Provenance')}</h3>
          <p className="ul-prov">◐ {(pub ?? payloadOf(page, `${workspace}/${id}#${page.id}`)).provenance.label[locale]}</p>
          <p className="meta">{t('Elementy narysowane na tym podkładzie dostają status „projekt” i to źródło – do czasu pomiaru.', 'Elements traced on this underlay get status “design” and this source – until measured.')}</p>
          {!virtual && <div className="ul-row"><RenamePage page={page} locale={locale} onRename={name => run('underlay.renamePage', { page: page.id, name })} />
            <button className="btn sm" onClick={() => run('underlay.removePage', { page: page.id })}>{t('Usuń stronę', 'Remove page')}</button></div>}
          {page.source.kind === 'pdf' && <section className="ul-step" aria-label={t('Warstwa wektorowa', 'Vector layer')}>
            <h3>{t('Warstwa wektorowa PDF', 'PDF vector layer')}</h3>
            <p className="meta">{page.vectors ? t(`${page.vectors.count} odcinków${page.vectors.truncated ? ' (przycięte do limitu)' : ''} – rzut przyciąga do nich ściany (◇ PDF) i pozwala je obrysować (tryb Obrys).`, `${page.vectors.count} segments${page.vectors.truncated ? ' (capped)' : ''} – the plan snaps walls to them (◇ PDF) and traces them (Trace mode).`)
              : t('Wyodrębnij linie rysunku – ściany na rzucie będą przyciągać do linii architekta.', "Extract the drawing's lines – walls on the plan will snap to the architect's lines.")}</p>
            <div className="ul-row">
              <button className="btn sm" disabled={vecBusy || !source} onClick={() => void extractVectors()}>{vecBusy ? t('Wyodrębnianie…', 'Extracting…') : page.vectors ? t('Wyodrębnij ponownie', 'Extract again') : t('Wyodrębnij wektory', 'Extract vectors')}</button>
              {page.vectors && <label><input type="checkbox" checked={showVec} onChange={e => setShowVec(e.target.checked)} /> {t('pokaż', 'show')}</label>}
              {page.vectors && <button className="btn sm" onClick={() => run('underlay.setVectors', { page: page.id, vectors: null })}>{t('Usuń', 'Remove')}</button>}
            </div>
          </section>}
        </aside>
      </div>
    </div>);
}

/** blobUrl() may return '' while the store loads the bytes (BrowserBlobStore.url) – poll briefly until it resolves. */
export function useBlobUrl(blobUrl: (p: string) => string, path: string | undefined): string {
  const [url, setUrl] = useState(() => (path ? blobUrl(path) : ''));
  useEffect(() => {
    if (!path) { setUrl(''); return; }
    let n = 0, h: ReturnType<typeof setTimeout> | undefined;
    const tryIt = () => { const u = blobUrl(path); if (u) setUrl(u); else if (n++ < 100) h = setTimeout(tryIt, 200); };
    tryIt();
    return () => { if (h) clearTimeout(h); };
  }, [path, blobUrl]);
  return url;
}

export async function waitBlobUrl(blobUrl: (p: string) => string, path: string, ms = 20000): Promise<string> {
  for (let t = 0; t < ms; t += 200) { const u = blobUrl(path); if (u) return u; await new Promise(r => setTimeout(r, 200)); }
  throw new Error('Plik niedostępny / file not available: ' + path);
}

function PointRow({ label, p, onPick, onSet, locale, active }: { label: string; p?: Pt; onPick(): void; onSet(p: Pt): void; locale: 'pl' | 'en'; active: boolean }) {
  const t = L(locale);
  const [txt, setTxt] = useState('');
  useEffect(() => setTxt(p ? `${p[0]}; ${p[1]}` : ''), [p]);
  const commit = () => { const m = txt.replace(/,/g, '.').match(/^\s*(-?\d+(?:\.\d+)?)\s*[; ]\s*(-?\d+(?:\.\d+)?)\s*$/); if (m) onSet([Number(m[1]), Number(m[2])]); };
  return (
    <div className="ul-pt">
      <button className={'btn sm' + (active ? ' primary' : '')} onClick={onPick} aria-pressed={active}>{t('Wskaż', 'Pick')} {label}</button>
      <input value={txt} onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} placeholder="x; y" aria-label={t(`Współrzędne punktu ${label} (x; y)`, `Point ${label} coordinates (x; y)`)} />
    </div>);
}

function RenamePage({ page, locale, onRename }: { page: UnderlayPage; locale: 'pl' | 'en'; onRename(n: string): void }) {
  const [name, setName] = useState(page.name);
  useEffect(() => setName(page.name), [page.name]);
  return <input className="ul-name" value={name} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== page.name) onRename(name.trim()); }} aria-label={L(locale)('Nazwa strony', 'Page name')} />;
}

function AddPage({ offered, locale, onAdd, blobUrl }: { offered: { kind: 'pdf' | 'image'; blob: string; page: number; size: Pt; name: string }[]; locale: 'pl' | 'en'; onAdd(a: Record<string, unknown>): void; blobUrl(p: string): string }) {
  const t = L(locale);
  const [i, setI] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageNo, setPageNo] = useState('1');
  const [err, setErr] = useState<string | null>(null);
  const o = offered[Math.min(i, offered.length - 1)];
  const add = async () => {
    if (!o) return;
    let size = o.size, page = o.page || Math.max(1, Math.round(Number(pageNo)) || 1);
    if (!size[0]) {
      setBusy(true);
      try {
        const info = await tileClient().open({ key: o.blob, url: await waitBlobUrl(blobUrl, o.blob), kind: o.kind, page });
        if (o.kind === 'pdf' && page > info.pages) throw new Error(t(`PDF ma ${info.pages} stron`, `The PDF has ${info.pages} pages`));
        size = [Math.round(info.size[0] * 100) / 100, Math.round(info.size[1] * 100) / 100];
      } catch (e) { setBusy(false); setErr((e as Error).message); return; }
      setBusy(false);
    }
    setErr(null);
    onAdd({ name: name.trim() || (o.kind === 'pdf' ? `${t('Strona', 'Page')} ${page}` : o.name), source: { kind: o.kind, blob: o.blob, page, size, name: o.name } });
    setName('');
  };
  return (
    <div className="ul-add">
      <select value={i} onChange={e => setI(Number(e.target.value))} aria-label={t('Strona do dodania', 'Page to add')}>
        {offered.map((x, k) => <option key={x.blob + x.page} value={k}>{x.kind === 'pdf' ? (x.page ? `${x.name} – s.${x.page}` : `${x.name} (PDF)`) : x.name}</option>)}
      </select>
      {o?.kind === 'pdf' && !o.page && <label className="ul-inline">{t('Strona', 'Page')} <input inputMode="numeric" value={pageNo} onChange={e => setPageNo(e.target.value)} aria-label={t('Numer strony PDF', 'PDF page number')} /></label>}
      <input value={name} onChange={e => setName(e.target.value)} placeholder={t('Nazwa, np. Rzut parteru', 'Name, e.g. Ground floor')} aria-label={t('Nazwa strony', 'Page name')} />
      <button className="btn sm" disabled={busy} onClick={add}>{busy ? t('Czytam PDF…', 'Reading PDF…') : t('Dodaj stronę', 'Add page')}</button>
      {err && <p className="ul-err" role="alert">{err}</p>}
    </div>);
}

/** At most 4000 segments drawn in the preview (the full layer is published). */
function vecSegs(data: string): Seg[] {
  const v = decodeSegments(data), out: Seg[] = [];
  for (let i = 0; i + 3 < v.length && out.length < 4000; i += 4) out.push({ a: [v[i], v[i + 1]], b: [v[i + 2], v[i + 3]], tone: 'check' });
  return out;
}
