// Render on the v2 editor contract (ux-v2 plan S6d): the canvas is the picture of the chosen shot (the last render, else
// the stored image). Shots come from the saved cameras of the connected 3D scene. Declared chrome:
//   Render    New shot ▾ (one item per saved camera) │ Render R · Download PNG · Publish as image │ Delete shot
//   Check     Check the render
//   Panes     Properties (shot, name, camera, resolution, lighting; size in pixels and finish variants under More
//             settings; the stored image in Technical data), List (shots)
// The renderer (three.js, soft shadows + ambient occlusion) is loaded only when the user renders.
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import './render.css';
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, readPart } from '../../sdk';
import { useEditorChrome } from '../../sdk/frame';
import { Button, FieldList, Input, ListRows, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { RENDER, RenderPart, type AiImage, type Shot } from './model';
import { STYLES } from '../../kernel/interiors/styles';
const AI_STYLE_NAMES: Record<string, Record<Locale, string>> = Object.fromEntries(STYLES.map(s => [s.id, s.name]));
import { PRESETS } from './presets';
import { defaultOptions, normaliseScene } from './scene/shared/adapter';
import type { StillResult } from './scene/shared/still';
import { tr, type RdKey } from './strings';
import type { Locale } from '../../sdk/i18n';

type T = (k: RdKey, v?: Record<string, string | number>) => string;

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(b: Blob): Promise<string | undefined> {
  try { return hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())); } catch { return undefined; }
}
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'render';
const ICON = {
  add: 'M12 5v14M5 12h14', render: 'M3 7h4l2-3h6l2 3h4v12H3zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  publish: 'M12 21V9M7 14l5-5 5 5M5 3h14', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', check: 'M5 12l5 5 9-10',
};

/** The picture of the shot (memoised: chrome updates never repaint it). */
const Picture = memo(function Picture({ url, alt, caption, busy, t }: { url: string; alt: string; caption?: string; busy: boolean; t: T }) {
  if (typeof window !== 'undefined') { const w = window as unknown as { __mhCount?: Record<string, number> }; if (w.__mhCount) w.__mhCount.rdCanvas = (w.__mhCount.rdCanvas ?? 0) + 1; }
  return <figure className="rd-preview" aria-busy={busy}>
    {url ? <img src={url} alt={alt} /> : <StateView kind={busy ? 'loading' : 'empty'} compact text={t(busy ? 'rendering' : 'noPicture')} />}
    {caption && <figcaption className="ds-hint">{caption}</figcaption>}
  </figure>;
});

export default function RenderEditor(props: EditorProps) {
  const { component, inputs, dispatch } = props;
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const host = hostExtras(props);
  const L = (props.locale ?? 'en') as Locale;
  const t = useCallback<T>((k, v) => tr(L, k, v), [L]);
  const READ_ONLY = { reason: t('readOnly') };
  const part = useMemo(() => { const r = RenderPart.safeParse(readPart<RenderPart>(component.parts, RENDER) ?? {}); return r.success ? r.data : { shots: [], published: null, kept: null }; }, [component.parts]);
  const sources = inputs.scene ?? [];
  const [src, setSrc] = useState(0);
  const scene = useMemo(() => normaliseScene(sources[Math.min(src, Math.max(0, sources.length - 1))]?.payload), [sources, src]);
  const cameras = scene.cameras;
  const selFromHost = part.shots.find(s => props.selection.some(u => u === s.id || u.endsWith(`#${s.id}`)))?.id;
  const [selId, setSelId] = useState<string | null>(selFromHost ?? part.shots[0]?.id ?? null);
  useEffect(() => { if (selFromHost) setSelId(selFromHost); }, [selFromHost]);
  const sel = part.shots.find(s => s.id === selId) ?? part.shots[0] ?? null;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(StillResult & { url: string; shot: string; key: string }) | null>(null);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const keyOf = (s: Shot) => JSON.stringify([s.camera, s.width, s.height, s.options, s.tier]);

  const put = (s: Shot, label: string) => { if (ro) return; const { image: _i, ai: _a, ...rest } = s; dispatch('render.putShot', rest as unknown as Json, { label }); };
  const newShot = (cameraId: string) => {
    const cam = cameras.find(c => c.id === cameraId); if (!cam || ro) return;
    const id = `S${(part.shots.reduce((m, s) => Math.max(m, Number(s.id.replace(/\D/g, '')) || 0), 0) + 1)}`;
    dispatch('render.putShot', { id, name: cam.name, camera: cam.id, width: 1920, height: 1080, options: { ...(cam.options ?? {}) } } as unknown as Json, { label: t('newShotLabel', { name: cam.name }) });
    setSelId(id);
    frame?.report?.(t('added', { name: cam.name }), { undo: true });
  };
  const render = async () => {
    const shot = sel; if (!shot) return;
    const cam = cameras.find(c => c.id === shot.camera);
    if (!cam) { frame?.notify?.(t('camMissing'), 'warning'); return; }
    setBusy(true); frame?.report?.(t('rendering'));
    try {
      let renderStill: typeof import('./scene/shared/still').renderStill;
      try { ({ renderStill } = await import('./scene/shared/still')); }    // three.js only when rendering
      catch (e) { console.error(e); frame?.notify?.(t('rendererFailed'), 'warning'); return; }
      const options = new Map(defaultOptions(scene.options));
      for (const [g, o] of Object.entries(shot.options)) options.set(g, o);
      const r = await renderStill({ scene, camera: cam, width: shot.width, height: shot.height, tier: shot.tier, options, resolve: p => { try { return props.blobUrl(p) || null; } catch { return null; } } });
      setResult(old => { if (old) URL.revokeObjectURL(old.url); return { ...r, url: URL.createObjectURL(r.blob), shot: shot.id, key: keyOf(shot) }; });
      frame?.report?.(t('rendered', { w: r.width, h: r.height, s: (r.ms / 1000).toFixed(1) }) + (r.textures.failed ? t('texturesFailed', { n: r.textures.failed }) : ''));
    } catch (e) {
      console.error(e);
      frame?.notify?.(t('renderFailed'), 'warning');
    } finally { setBusy(false); }
  };
  const fresh = !!result && !!sel && result.shot === sel.id && result.key === keyOf(sel);
  const fileName = (s: Shot) => `${slug(component.component.name)}-${slug(s.name)}-${s.width}x${s.height}.png`;
  const download = () => { if (!fresh || !sel) return; const a = document.createElement('a'); a.href = result!.url; a.download = fileName(sel); a.click(); frame?.report?.(t('downloaded', { file: fileName(sel) })); };
  const publish = async () => {
    if (!fresh || !sel || ro || !host.stageFile) return;
    setBusy(true);
    try {
      const file = new File([result!.blob], fileName(sel), { type: 'image/png' });
      const staged = await host.stageFile(file);
      const sha = staged.sha256?.replace(/^sha256:/, '') || await sha256Hex(result!.blob);
      const cam = cameras.find(c => c.id === sel.camera);
      dispatch('render.setImage', { shot: sel.id, image: { blob: staged.path, ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { sha256: sha } : {}), width_px: result!.width, height_px: result!.height, at: new Date().toISOString(), ...(cam ? { camera: cam.name.slice(0, 80) } : {}) }, publish: true } as unknown as Json,
        { label: t('imageLabel', { name: sel.name }) });
      frame?.report?.(t('published'), { undo: true });
    } catch (e) { console.error(e); frame?.notify?.(t('storeFailed'), 'warning'); } finally { setBusy(false); }
  };
  const stored = sel?.image ? (() => { try { return props.blobUrl(sel.image!.blob); } catch { return ''; } })() : '';
  // feature 10: AI image from the shot's picture (the fresh render, else the stored one)
  const [aiFresh, setAiFresh] = useState<{ url: string; blob: Blob; shot: string; key: string; style: string; path?: string } | null>(null);
  useEffect(() => () => { if (aiFresh) URL.revokeObjectURL(aiFresh.url); }, [aiFresh]);
  const pictureBlob = async (): Promise<Blob | null> => {
    if (fresh) return result!.blob;
    if (!stored) return null;
    try { return await (await fetch(stored)).blob(); } catch { return null; }
  };
  const makeAi = async (prompt: string, style: string, key: string) => {
    if (!sel) return;
    const pic = await pictureBlob(); if (!pic) { frame?.notify?.(t('aiNeedPic'), 'warning'); return; }
    setBusy(true); frame?.report?.(t('aiMaking'));
    try {
      const { aiRender, AI_PROVIDER } = await import('./ai');
      const r = await aiRender(pic, { prompt, width: sel.width, height: sel.height, key });
      const staged = !ro && host.stageFile ? await host.stageFile(new File([r.blob], `ai-${fileName(sel)}`, { type: r.blob.type || 'image/png' })) : null;
      setAiFresh(old => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(r.blob), blob: r.blob, shot: sel.id, key: keyOf(sel), style, ...(staged ? { path: staged.path } : {}) }; });
      if (staged) {
        const ai: AiImage = { blob: staged.path, width_px: r.width, height_px: r.height, at: new Date().toISOString(), provider: AI_PROVIDER, style, prompt };
        dispatch('render.setAiImage', { shot: sel.id, ai } as unknown as Json, { label: t('aiLabel', { name: sel.name }) });
        frame?.report?.(t('aiDone'), { undo: true });
      } else frame?.report?.(t('aiDoneLocal'));
    } catch (e) { const m = (e as Error).message; frame?.notify?.(m === 'aiNoKey' ? t('aiNoKey') : t('aiFailed', { why: m }), 'warning'); }
    finally { setBusy(false); }
  };
  // the fresh AI picture counts only while it is still the shot's stored one (or, not stored, while the shot is unchanged)
  const aiOwn = !!sel && !!aiFresh && aiFresh.shot === sel.id && (aiFresh.path ? sel.ai?.blob === aiFresh.path : aiFresh.key === keyOf(sel));
  const aiUrl = sel ? (aiOwn ? aiFresh!.url : sel.ai ? (() => { try { return props.blobUrl(sel.ai!.blob); } catch { return ''; } })() : '') : '';
  const aiStyle = aiOwn ? aiFresh!.style : sel?.ai?.style;
  const remove = () => { if (!sel || ro) return; dispatch('render.removeShot', { id: sel.id }); setSelId(null); frame?.report?.(t('deleted', { name: sel.name }), { undo: true }); };

  const noShot = !sel ? { reason: t('whyNoShot') } : undefined;
  const noPic = noShot ?? (!fresh ? { reason: t('whyNoPic') } : undefined);
  const renderWhy = noShot ?? (busy ? { reason: t('rendering') } : sel && !cameras.some(c => c.id === sel.camera) ? { reason: t('whyCam') } : undefined);
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'render', label: t('tab'), commands: [
        cameras.length
          ? { id: 'render.new', label: t('newShot'), icon: ICON.add, kind: 'menu', ...(ro ? { disabled: READ_ONLY } : {}),
            items: cameras.map(c => ({ id: `render.new-${c.id}`, label: t('fromCamera', { name: c.name }), icon: ICON.add, run: () => newShot(c.id) })) }
          : { id: 'render.new', label: t('newShot'), icon: ICON.add, disabled: { reason: t('whyNoCams') } },
        { id: 'render.render', label: t('render'), icon: ICON.render, shortcut: 'R', groupStart: true, run: () => { void render(); }, ...(renderWhy ? { disabled: renderWhy } : {}) },
        { id: 'render.download', label: t('download'), icon: ICON.download, run: download, ...(noPic ? { disabled: noPic } : {}) },
        { id: 'render.publish', label: t('publish'), icon: ICON.publish, run: () => { void publish(); }, ...(ro ? { disabled: READ_ONLY } : noPic ? { disabled: noPic } : !host.stageFile ? { disabled: { reason: t('whyNoStore') } } : {}) },
        { id: 'render.delete', label: t('delete'), icon: ICON.trash, groupStart: true, run: remove, ...(ro ? { disabled: READ_ONLY } : noShot ? { disabled: noShot } : {}) },
      ] },
      { id: 'check', label: t('tabCheck'), commands: [{ id: 'render.check', label: t('check'), icon: ICON.check, run: () => frame?.openPane?.('check') }] },
    ],
    viewBar: sources.length > 1 ? { items: [{ type: 'select', id: 'scene', label: t('scene'), value: String(src), options: sources.map((_, i) => ({ value: String(i), label: t('sceneN', { n: i + 1 }) })), onChange: v => setSrc(Number(v)) }] } : undefined,
    panes: {
      props: { subtitle: sel ? t('subShot', { name: sel.name }) : t('subNone'), render: c => sel
        ? <><ShotProps t={t} L={L} shot={sel} shots={part.shots} cameras={cameras} options={scene.options} readOnly={ro || c.readOnly} mode={c.mode} put={put} choose={setSelId} published={part.published === sel.id} />
          <AiSection t={t} L={L} shot={sel} busy={busy} hasPicture={fresh || !!stored} aiUrl={aiUrl} readOnly={ro || c.readOnly} make={(p, st, k) => { void makeAi(p, st, k); }} picture={pictureBlob} name={fileName(sel)}
            report={m => frame?.report?.(m)} removeAi={() => { setAiFresh(null); dispatch('render.setAiImage', { shot: sel.id, ai: null } as unknown as Json, { label: t('aiRemove') }); }} key={sel.id} /></>
        : <StateView kind="nothing-selected" compact text={t(cameras.length ? 'addShot' : 'noCams')} /> },
      list: { subtitle: t('listSub'), render: () => <ListRows label={t('shots')} selected={sel?.id ?? null} onSelect={id => setSelId(id)}
        empty={<p className="ds-hint">{t('noShots')}</p>}
        groups={[{ id: 'shots', label: t('shots'), rows: part.shots.map(s => ({ id: s.id, label: s.name, value: `${s.width}×${s.height}${part.published === s.id ? t('vPublished') : s.image ? t('vPicture') : ''}` })) }]} /> },
    },
    status: { hint: t(!sources.length ? 'hintNoScene' : !sel ? 'hintNoShot' : fresh ? 'hintFresh' : 'hintRender'),
      facts: [...(sel ? [{ id: 'size', text: `${sel.width}×${sel.height} px` }] : []), ...(ro ? [{ id: 'ro', text: t('factRo'), tone: 'warning' as const }] : [])] },
    canvasSummary: !sel ? t('sumNone') : t('sum', { name: sel.name, w: sel.width, h: sel.height, state: t(fresh ? 'stNew' : stored ? 'stStored' : 'stNone') }),
    elementLabel: id => part.shots.find(s => s.id === id || id.endsWith(`#${s.id}`))?.name,
  }));

  const regionProps = { 'data-canvas-focus': '', tabIndex: -1, role: 'region', 'aria-label': sel ? t('region', { name: sel.name }) : t('regionNone') } as const;
  if (!sources.length) return <div className="rd" {...regionProps}><StateView kind="empty" text={t('emptyScene')} /></div>;
  return <div className="rd" {...regionProps}>
    {!sel ? <StateView kind="empty" text={t(cameras.length ? 'emptyShots' : 'emptyCams')} />
      : <Picture url={fresh ? result!.url : stored} busy={busy} t={t} alt={t('region', { name: sel.name })}
        caption={fresh ? t('capNew', { w: result!.width, h: result!.height }) : sel.image ? t('capStored', { w: sel.image.width_px, h: sel.image.height_px, at: sel.image.at.slice(0, 16).replace('T', ' ') }) + (part.published === sel.id ? t('vPublished') : '') : undefined} />}
    {sel && aiUrl && <Picture url={aiUrl} busy={false} t={t} alt={t('aiTitle')} caption={t('aiCaption', { style: (aiStyle && AI_STYLE_NAMES[aiStyle]?.[L]) || aiStyle || '–' })} />}
  </div>;
}

function DraftText({ label, stored, onSave, disabled }: { label: string; stored: string; onSave(v: string): void; disabled: boolean }) {
  const st = useRef({ v: stored, typed: false }), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { if (!st.current.typed) { st.current.v = stored; redraw(); } }, [stored]);
  return <Input label={label} value={st.current.v} disabled={disabled} maxLength={80}
    onChange={e => { st.current = { v: e.target.value, typed: true }; redraw(); }}
    onBlur={() => { const { v, typed } = st.current; st.current = { v: stored, typed: false }; if (typed && v.trim() && v !== stored) { st.current.v = v; onSave(v.trim()); } redraw(); }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); st.current = { v: stored, typed: false }; redraw(); } }} />;
}

type Cam = ReturnType<typeof normaliseScene>['cameras'][number];
type Opt = ReturnType<typeof normaliseScene>['options'][number];
function ShotProps({ t, L, shot, shots, cameras, options, readOnly, mode, put, choose, published }: { t: T; L: Locale; shot: Shot; shots: Shot[]; cameras: Cam[]; options: Opt[]; readOnly: boolean; mode: 'basic' | 'pro'; put(s: Shot, label: string): void; choose(id: string): void; published: boolean }) {
  const preset = PRESETS.find(p => p.w === shot.width && p.h === shot.height)?.id ?? 'custom';
  return <div className="rd-props">
    <PropsSection tier="main">
      {shots.length > 1 && <Select label={t('shot')} value={shot.id} onChange={choose} options={shots.map(s => ({ value: s.id, label: s.name }))} />}
      <DraftText label={t('name')} stored={shot.name} disabled={readOnly} onSave={v => put({ ...shot, name: v }, t('shotLabel', { name: v }))} />
      <Select label={t('camera')} value={shot.camera} disabled={readOnly} onChange={v => put({ ...shot, camera: v }, t('shotCamera'))}
        options={[...(!cameras.some(c => c.id === shot.camera) ? [{ value: shot.camera, label: t('camMissingOpt', { id: shot.camera }) }] : []), ...cameras.map(c => ({ value: c.id, label: `${c.name} · ${c.lens_mm ?? Math.round(12 / Math.tan((c.fovDeg * Math.PI) / 360))} mm${c.verticalCorrection ? t('verticals') : ''}` }))]} />
      <Select label={t('resolution')} value={preset} disabled={readOnly} onChange={v => { const p = PRESETS.find(x => x.id === v); if (p) put({ ...shot, width: p.w, height: p.h }, t('shotLabel', { name: `${p.w}×${p.h}` })); }}
        options={[...PRESETS.map(p => ({ value: p.id, label: p.label[L] })), { value: 'custom', label: t('custom'), disabled: true }]} />
      <Select label={t('lighting')} value={shot.tier} disabled={readOnly} onChange={v => put({ ...shot, tier: v as Shot['tier'] }, t('shotLighting'))}
        options={[{ value: 'desktop', label: t('full') }, { value: 'phone', label: t('fast') }]} />
    </PropsSection>
    <PropsSection tier="more" kind="render-shot" marked={preset === 'custom' || Object.keys(shot.options).length > 0}>
      <NumberField label={t('width')} kind="number" unit="px" value={shot.width} min={16} max={8192} disabled={readOnly} onCommit={v => put({ ...shot, width: Math.round(v) }, t('shotWidth'))} />
      <NumberField label={t('height')} kind="number" unit="px" value={shot.height} min={16} max={8192} disabled={readOnly} onCommit={v => put({ ...shot, height: Math.round(v) }, t('shotHeight'))} />
      {options.map(g => <Select key={g.group} label={t('variant', { name: g.label })} value={shot.options[g.group] ?? defaultOptions([g]).get(g.group) ?? ''} disabled={readOnly}
        onChange={v => put({ ...shot, options: { ...shot.options, [g.group]: v } }, t('variant', { name: g.label }))} options={g.options.map(o => ({ value: o.id, label: o.name }))} />)}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[[t('tShotId'), shot.id], [t('tCamId'), shot.camera], [t('tStored'), shot.image ? `${shot.image.width_px}×${shot.image.height_px}, ${shot.image.at.slice(0, 16).replace('T', ' ')}` : '—'], [t('tPublished'), t(published ? 'yes' : 'no')]]} />
    </PropsSection>
  </div>;
}

/** AI image (feature 10): style + own words → prompt; with the owner's fal.ai key the picture is redrawn photo-like,
 *  without one the prompt, the picture and its outline are offered for any tool. Keys stay in this browser. */
function AiSection({ t, L, shot, busy, hasPicture, aiUrl, readOnly, make, picture, name, report, removeAi }: { t: T; L: Locale; shot: Shot; busy: boolean; hasPicture: boolean; aiUrl: string; readOnly: boolean; make(prompt: string, style: string, key: string): void; picture(): Promise<Blob | null>; name: string; report(m: string): void; removeAi(): void }) {
  const [ai, setAi] = useState<typeof import('./ai') | null>(null);
  useEffect(() => { let on = true; void import('./ai').then(m => { if (on) setAi(m); }); return () => { on = false; }; }, []);
  const [style, setStyle] = useState(shot.ai?.style ?? 'scandinavian');
  const [extra, setExtra] = useState('');
  const [key, setKey] = useState('');            // saved key (enables the button)
  const [typed, setTyped] = useState('');
  const [editKey, setEditKey] = useState(false);
  useEffect(() => { if (ai) { setKey(ai.falKey()); setTyped(ai.falKey()); } }, [ai]);
  if (!ai) return null;
  const prompt = ai.aiPrompt(style, extra);
  const save = (b: Blob, file: string) => { const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  return <PropsSection tier="more" kind="render-ai" title={t('aiTitle')} marked={!!shot.ai}>
    <Select label={t('aiStyle')} value={style} onChange={setStyle} options={ai.AI_STYLES.map(s => ({ value: s.id, label: s.name[L] }))} />
    <Input label={t('aiExtra')} value={extra} placeholder={t('aiExtraPh')} maxLength={300} onChange={e => setExtra(e.target.value)} />
    <p className="ds-hint" title={prompt}>{t('aiPrompt')}: {prompt.slice(0, 160)}{prompt.length > 160 ? '…' : ''}</p>
    <div className="rd-ai-row">
      <Button size="sm" variant="primary" loading={busy} disabled={!key || !hasPicture || readOnly} onClick={() => make(prompt, style, key)}>{t('aiMake')}</Button>
      <Button size="sm" onClick={() => { void navigator.clipboard?.writeText(prompt).then(() => report(t('aiCopied'))); }}>{t('aiCopy')}</Button>
      <Button size="sm" disabled={!hasPicture} onClick={() => { void picture().then(async b => { if (b) save(await ai.outlineOf(b), `outline-${name}`); }); }}>{t('aiOutline')}</Button>
      {aiUrl && <Button size="sm" onClick={() => { void fetch(aiUrl).then(r => r.blob()).then(b => save(b, `ai-${name}`)); }}>{t('aiDownload')}</Button>}
      {shot.ai && !readOnly && <Button size="sm" variant="ghost" onClick={removeAi}>{t('aiRemove')}</Button>}
    </div>
    <Button size="sm" variant="ghost" onClick={() => setEditKey(!editKey)}>{key ? t('aiKeySet') : t('aiKeyAdd')}</Button>
    {editKey && <div className="rd-ai-row">
      <Input label={t('aiKey')} type="password" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} />
      <Button size="sm" onClick={() => { ai.setFalKey(typed); setKey(typed.trim()); setEditKey(false); }}>{t('save')}</Button>
    </div>}
    <p className="ds-hint">{key ? t('aiKeyHint') : t('aiNoKeyHint')}</p>
  </PropsSection>;
}
