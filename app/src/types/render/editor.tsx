// Render editor (R2): shots from the saved cameras of the connected 3D scene – camera, resolution, finish option,
// lighting tier – rendered off-screen with the desktop tier (soft shadows + ambient occlusion, sRGB + ACES), shown,
// downloadable as PNG and published as the component's Image output (the PNG is staged as a file of the component).
import './render.css';
import { useEffect, useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { PRESETS, RENDER, RenderPart, type Shot } from './model';
import { defaultOptions, normaliseScene } from './scene/shared/adapter';
import { renderStill, type StillResult } from './scene/shared/still';

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(b: Blob): Promise<string | undefined> {
  try { return hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())); } catch { return undefined; }
}
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'render';

export default function RenderEditor(props: EditorProps) {
  const { component, inputs, locale, dispatch } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const host = hostExtras(props);
  const part = useMemo(() => { const r = RenderPart.safeParse(readPart<RenderPart>(component.parts, RENDER) ?? {}); return r.success ? r.data : { shots: [], published: null }; }, [component.parts]);
  const sources = inputs.scene ?? [];
  const [src, setSrc] = useState(0);
  const scene = useMemo(() => normaliseScene(sources[Math.min(src, Math.max(0, sources.length - 1))]?.payload), [sources, src]);
  const cameras = scene.cameras;
  const [selId, setSelId] = useState<string | null>(part.shots[0]?.id ?? null);
  const sel = part.shots.find(s => s.id === selId) ?? null;
  const [draft, setDraft] = useState<Shot | null>(sel);
  useEffect(() => { setDraft(sel); }, [selId, sel?.camera, sel?.width, sel?.height, sel?.name, JSON.stringify(sel?.options)]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(StillResult & { url: string; shot: string }) | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const newShot = (cameraId?: string) => {
    const cam = cameras.find(c => c.id === cameraId) ?? cameras[0]; if (!cam) return;
    const id = `S${(part.shots.reduce((m, s) => Math.max(m, Number(s.id.replace(/\D/g, '')) || 0), 0) + 1)}`;
    const shot = { id, name: cam.name, camera: cam.id, width: 1920, height: 1080, options: { ...(cam.options ?? {}) } };
    dispatch('render.putShot', shot as unknown as Json, { label: t(`Nowe ujęcie ${cam.name}`, `New shot ${cam.name}`) });
    setSelId(id);
  };
  const saveDraft = () => {
    if (!draft || readOnly) return;
    const { image: _i, ...rest } = draft;
    dispatch('render.putShot', rest as unknown as Json, { label: t(`Ujęcie ${draft.name}`, `Shot ${draft.name}`) });
  };
  const dirty = !!draft && !!sel && JSON.stringify({ ...draft, image: undefined }) !== JSON.stringify({ ...sel, image: undefined });

  const render = async () => {
    const shot = draft; if (!shot) return;
    const cam = cameras.find(c => c.id === shot.camera);
    if (!cam) { setMsg(t('Kamera tego ujęcia nie istnieje już w scenie.', 'This shot’s camera is no longer in the scene.')); return; }
    setBusy(true); setMsg(t('Renderowanie…', 'Rendering…'));
    try {
      const options = new Map(defaultOptions(scene.options));
      for (const [g, o] of Object.entries(shot.options)) options.set(g, o);
      const r = await renderStill({ scene, camera: cam, width: shot.width, height: shot.height, tier: shot.tier, options, resolve: p => { try { return props.blobUrl(p) || null; } catch { return null; } } });
      setResult(old => { if (old) URL.revokeObjectURL(old.url); return { ...r, url: URL.createObjectURL(r.blob), shot: shot.id }; });
      setMsg(t(`Gotowe: ${r.width}×${r.height} w ${(r.ms / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} s${r.textures.failed ? `, ${r.textures.failed} tekstur niedostępnych` : ''}.`,
        `Done: ${r.width}×${r.height} in ${(r.ms / 1000).toFixed(1)} s${r.textures.failed ? `, ${r.textures.failed} textures unavailable` : ''}.`));
    } catch (e) {
      setMsg(t('Nie udało się wyrenderować: ', 'Rendering failed: ') + (e as Error).message);
    } finally { setBusy(false); }
  };
  const fileName = (s: Shot) => `${slug(component.component.name)}-${slug(s.name)}-${s.width}x${s.height}.png`;
  const download = () => {
    if (!result || !draft) return;
    const a = document.createElement('a'); a.href = result.url; a.download = fileName(draft); a.click();
  };
  const publish = async () => {
    if (!result || !draft || readOnly) return;
    if (dirty) saveDraft();
    if (!host.stageFile) { setMsg(t('Zapis obrazu w projekcie nie jest dostępny w tym widoku – pobierz PNG.', 'Storing the image in the project is not available here – download the PNG.')); return; }
    setBusy(true);
    try {
      const file = new File([result.blob], fileName(draft), { type: 'image/png' });
      const staged = await host.stageFile(file);
      const sha = staged.sha256?.replace(/^sha256:/, '') || await sha256Hex(result.blob);
      const cam = cameras.find(c => c.id === draft.camera);
      dispatch('render.setImage', { shot: draft.id, image: { blob: staged.path, ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { sha256: sha } : {}), width_px: result.width, height_px: result.height, at: new Date().toISOString(), ...(cam ? { camera: cam.name.slice(0, 80) } : {}) }, publish: true } as unknown as Json,
        { label: t(`Obraz ${draft.name}`, `Image ${draft.name}`) });
      setMsg(t('Opublikowano jako wyjście „Obraz”.', 'Published as the “Image” output.'));
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };

  const presetOf = (s: Shot) => PRESETS.find(p => p.w === s.width && p.h === s.height)?.id ?? 'custom';
  const stored = sel?.image ? (() => { try { return props.blobUrl(sel.image!.blob); } catch { return ''; } })() : '';

  if (!sources.length) return <div className="page rd-root"><div className="rd-empty"><h2>{t('Wizualizacja', 'Render')}</h2><p>{t('Podłącz scenę 3D (Model budynku → wyjście „Scena 3D”) do wejścia „Sceny 3D”.', 'Connect a 3D scene (Building model → “3D scene” output) to the “3D scenes” input.')}</p></div></div>;

  return (
    <div className="rd-root">
      <aside className="rd-list" aria-label={t('Ujęcia', 'Shots')}>
        {sources.length > 1 && (
          <label className="rd-field">{t('Scena', 'Scene')}
            <select value={src} onChange={e => setSrc(Number(e.target.value))}>{sources.map((s, i) => <option key={s.connectorId} value={i}>{t('Scena', 'Scene')} {i + 1}</option>)}</select>
          </label>)}
        <h3>{t('Ujęcia', 'Shots')}</h3>
        <ul>
          {part.shots.map(s => (
            <li key={s.id}>
              <button type="button" className={`rd-shot${s.id === selId ? ' on' : ''}`} aria-pressed={s.id === selId} onClick={() => setSelId(s.id)}>
                <span>{s.name}</span>
                <span className="meta">{s.width}×{s.height}{s.image ? t(' · obraz', ' · image') : ''}{part.published === s.id ? t(' · opublikowany', ' · published') : ''}</span>
              </button>
            </li>))}
          {!part.shots.length && <li className="meta">{t('Brak ujęć.', 'No shots yet.')}</li>}
        </ul>
        {cameras.length ? (
          <label className="rd-field">{t('Nowe ujęcie z kamery', 'New shot from camera')}
            <select value="" disabled={readOnly} onChange={e => { if (e.target.value) newShot(e.target.value); }}>
              <option value="">{t('wybierz…', 'choose…')}</option>
              {cameras.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        ) : <p className="hint">{t('W scenie nie ma zapisanych kamer. Zapisz ujęcie w Modelu budynku: Widok 3D → Zapisane widoki.', 'The scene has no saved cameras. Save one in the Building model: 3D view → Saved views.')}</p>}
      </aside>
      <section className="rd-main">
        {!draft ? <div className="rd-empty"><p>{t('Wybierz lub dodaj ujęcie.', 'Choose or add a shot.')}</p></div> : (<>
          <form className="rd-form" onSubmit={e => { e.preventDefault(); saveDraft(); }}>
            <label className="rd-field">{t('Nazwa', 'Name')}<input value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value || draft.name })} disabled={readOnly} /></label>
            <label className="rd-field">{t('Kamera', 'Camera')}
              <select value={draft.camera} onChange={e => setDraft({ ...draft, camera: e.target.value })} disabled={readOnly}>
                {!cameras.some(c => c.id === draft.camera) && <option value={draft.camera}>{draft.camera} ({t('brak w scenie', 'missing')})</option>}
                {cameras.map(c => <option key={c.id} value={c.id}>{c.name} · {c.lens_mm ?? Math.round(12 / Math.tan((c.fovDeg * Math.PI) / 360))} mm{c.verticalCorrection ? t(' · piony', ' · verticals') : ''}</option>)}
              </select>
            </label>
            <label className="rd-field">{t('Rozdzielczość', 'Resolution')}
              <select value={presetOf(draft)} onChange={e => { const p = PRESETS.find(x => x.id === e.target.value); if (p) setDraft({ ...draft, width: p.w, height: p.h }); }} disabled={readOnly}>
                {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label[locale]}</option>)}
                <option value="custom">{t('własna', 'custom')}</option>
              </select>
            </label>
            <span className="rd-wh">
              <label>{t('szer.', 'w')}<input type="number" min={16} max={8192} value={draft.width} onChange={e => setDraft({ ...draft, width: Math.max(16, Math.min(8192, Math.round(Number(e.target.value) || 16))) })} disabled={readOnly} /></label>
              <label>{t('wys.', 'h')}<input type="number" min={16} max={8192} value={draft.height} onChange={e => setDraft({ ...draft, height: Math.max(16, Math.min(8192, Math.round(Number(e.target.value) || 16))) })} disabled={readOnly} /></label>
              <span className="meta">px</span>
            </span>
            {scene.options.map(g => (
              <fieldset key={g.group} className="rd-field rd-opts">
                <legend>{t('Wariant', 'Option')}: {g.label}</legend>
                {g.options.map(o => (
                  <label key={o.id} className="rd-radio"><input type="radio" name={`opt-${g.group}`} checked={(draft.options[g.group] ?? defaultOptions([g]).get(g.group)) === o.id} onChange={() => setDraft({ ...draft, options: { ...draft.options, [g.group]: o.id } })} disabled={readOnly} /> {o.name}</label>))}
              </fieldset>))}
            <label className="rd-field">{t('Oświetlenie', 'Lighting')}
              <select value={draft.tier} onChange={e => setDraft({ ...draft, tier: e.target.value as Shot['tier'] })} disabled={readOnly}>
                <option value="desktop">{t('Pełne (cienie miękkie, okluzja)', 'Full (soft shadows, occlusion)')}</option>
                <option value="phone">{t('Szybkie (bez cieni)', 'Fast (no shadows)')}</option>
              </select>
            </label>
            <div className="rd-actions">
              <button type="submit" className="btn sm" disabled={!dirty || readOnly}>{t('Zapisz ujęcie', 'Save shot')}</button>
              <button type="button" className="btn sm primary" onClick={render} disabled={busy || !cameras.some(c => c.id === draft.camera)}>{busy ? t('Renderowanie…', 'Rendering…') : t('Renderuj', 'Render')}</button>
              <button type="button" className="btn sm" onClick={download} disabled={!result || result.shot !== draft.id}>{t('Pobierz PNG', 'Download PNG')}</button>
              <button type="button" className="btn sm" onClick={publish} disabled={!result || result.shot !== draft.id || busy || readOnly}>{t('Opublikuj jako Obraz', 'Publish as Image')}</button>
              <button type="button" className="btn sm danger" onClick={() => { dispatch('render.removeShot', { id: draft.id }); setSelId(null); }} disabled={readOnly}>{t('Usuń', 'Delete')}</button>
            </div>
            <p className="rd-msg" role="status" aria-live="polite">{msg}</p>
          </form>
          <figure className="rd-preview">
            {result && result.shot === draft.id ? <img src={result.url} alt={t(`Podgląd ujęcia ${draft.name}`, `Preview of ${draft.name}`)} />
              : stored ? <img src={stored} alt={t(`Obraz ujęcia ${draft.name}`, `Image of ${draft.name}`)} />
              : <div className="rd-empty"><p>{t('Brak obrazu – kliknij „Renderuj”.', 'No image – click “Render”.')}</p></div>}
            {sel?.image && <figcaption className="meta">{t('Zapisany obraz', 'Stored image')}: {sel.image.width_px}×{sel.image.height_px} · {sel.image.at.slice(0, 16).replace('T', ' ')}</figcaption>}
          </figure>
        </>)}
      </section>
    </div>);
}
