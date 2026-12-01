// Photos & scans editor (E12-F02-S01): gallery (date order), the photo with an annotation layer (arrow, text,
// circle, measurement overlay – two clicks each, keyboard-free alternative: none needed beyond clicks + typed
// values), the plan with pins where photos were taken (click to place, second click sets the camera direction;
// typed X/Y as the non-drag alternative) and links to rooms/walls (click on the plan or the list).
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, inputPayloads, readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { PHOTOS, PhotosPart, isHeic, type Annotation, type LevelGeom, type Photo } from './model';
import { readExif } from './exif';
import { roomAt } from './compute';
import './photos.css';

type Tool = 'none' | 'arrow' | 'text' | 'measure' | 'circle';
type PlanTool = 'none' | 'pin' | 'link';

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function PhotosEditor(props: EditorProps) {
  const { component, locale, dispatch, blobUrl, inputs, openComponent } = props;
  const t = L(locale);
  const frame = frameOf(props), host = hostExtras(props);
  const ro = !!frame?.readOnly;
  const part = PhotosPart.parse(readPart<PhotosPart>(component.parts, PHOTOS));
  const plans = inputPayloads<LevelGeom>(inputs, 'plan');
  const photos = [...part.photos].sort((a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? '') || a.id.localeCompare(b.id));
  const [sel, setSel] = useState<string | undefined>(photos[0]?.id);
  const cur = part.photos.find(p => p.id === sel);
  const [tool, setTool] = useState<Tool>('none');
  const [pending, setPending] = useState<[number, number] | null>(null);
  const [text, setText] = useState('');
  const [value, setValue] = useState('');
  const [planTool, setPlanTool] = useState<PlanTool>('none');
  const [levelIdx, setLevelIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const run = (type: string, payload: unknown) => { if (!ro) dispatch(type, payload as Json); };
  const notify = (m: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => (frame ? frame.notify(m, tone) : host.notify?.(m));
  const plan = plans[Math.min(levelIdx, plans.length - 1)];

  const upload = async (list: File[]) => {
    if (!host.stageFile || !list.length) return;
    setBusy(true);
    try {
      const out: Record<string, unknown>[] = [];
      for (const f of list) {
        const bytes = await f.arrayBuffer();
        const exif = readExif(new Uint8Array(bytes.slice(0, 256 * 1024)));
        const s = await host.stageFile(f);
        out.push({ path: s.path, name: f.name, mime: f.type || (isHeic(f) ? 'image/heic' : 'application/octet-stream'), size: s.size, sha256: s.sha256.replace(/^sha256:/, '') || await sha256Hex(bytes),
          ...(exif.takenAt ? { takenAt: exif.takenAt } : {}), ...(exif.orientation ? { orientation: exif.orientation } : {}), ...(exif.width && exif.height ? { width: exif.width, height: exif.height } : {}),
          kind: /skan|scan|szkic/i.test(f.name) ? 'scan' : 'photo' });
      }
      run('photos.add', { photos: out });
    } catch (e) { notify((e as Error).message, 'danger'); } finally { setBusy(false); }
  };

  const clickPhoto = (e: MouseEvent<SVGSVGElement>) => {
    if (!cur || tool === 'none' || ro) return;
    const r = e.currentTarget.getBoundingClientRect();
    const p: [number, number] = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
    const q = (v: number) => Math.round(v * 1000) / 1000;
    const pt: [number, number] = [q(p[0]), q(p[1])];
    if (tool === 'text') { if (text.trim()) run('photos.annotate', { id: cur.id, annotation: { kind: 'text', a: pt, text: text.trim() } }); return; }
    if (!pending) { setPending(pt); return; }
    const v = Number(value.replace(',', '.'));
    run('photos.annotate', { id: cur.id, annotation: { kind: tool, a: pending, b: pt, ...(tool === 'measure' && v > 0 ? { value_mm: v, status: 'measured' } : {}), ...(text.trim() && tool !== 'measure' ? { text: text.trim() } : {}) } });
    setPending(null);
  };

  // plan view box
  const box = useMemo(() => {
    if (!plan) return null;
    const pts = [...plan.walls.flatMap(w => w.footprint), ...plan.rooms.flatMap(r => r.polygon)];
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, pad = Math.max(w, h) * 0.05;
    return { x0: x0 - pad, y0: y0 - pad, w: w + 2 * pad, h: h + 2 * pad };
  }, [plan]);
  const clickPlan = (e: MouseEvent<SVGSVGElement>) => {
    if (!cur || !box || ro || planTool === 'none') return;
    const svg = e.currentTarget, ctm = svg.getScreenCTM();
    if (!ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const p: [number, number] = [pt.x, pt.y];
    if (planTool === 'pin') {
      if (cur.pin && cur.level === plan.level.id && Math.hypot(p[0] - cur.pin[0], p[1] - cur.pin[1]) > box.w / 60 && pending === null && cur.heading_deg === undefined) {
        // second click: direction
        run('photos.setPin', { id: cur.id, pin: cur.pin, level: plan.level.id, heading_deg: (Math.atan2(-(p[1] - cur.pin[1]), p[0] - cur.pin[0]) * 180) / Math.PI });
        return;
      }
      run('photos.setPin', { id: cur.id, pin: p, level: plan.level.id, heading_deg: null });
      const room = roomAt(plan.rooms, p);
      if (room && !cur.elements.includes(room)) run('photos.link', { id: cur.id, add: [room] });
    } else {
      const room = roomAt(plan.rooms, p);
      if (room) run('photos.link', cur.elements.includes(room) ? { id: cur.id, remove: [room] } : { id: cur.id, add: [room] });
    }
  };

  const label = (urn: string) => urn.split('#').pop();
  return (
    <div className="ph">
      <aside className="ph-gallery" aria-label={t('Galeria', 'Gallery')}>
        <button className="ph-btn primary" disabled={!host.stageFile || busy || ro} onClick={() => input.current?.click()}>{busy ? t('Przesyłanie…', 'Uploading…') : t('+ Zdjęcia / skany', '+ Photos / scans')}</button>
        <input ref={input} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={e => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
        {photos.length ? <ul role="list">{photos.map(p => (
          <li key={p.id}><button className="ph-thumb" aria-pressed={p.id === sel} onClick={() => { setSel(p.id); setPending(null); }}>
            {isHeic(p) ? <span className="ph-heic">HEIC</span> : <img src={blobUrl(p.path)} alt="" loading="lazy" />}
            <span><b>{p.caption ?? p.name}</b><span className="meta">{p.takenAt?.replace('T', ' ').slice(0, 16) ?? ''}{p.pin ? ' · 📍' : ''}{p.annotations.length ? ` · ✎${p.annotations.length}` : ''}</span></span>
          </button></li>))}</ul> : <p className="meta">{t('Brak zdjęć. Dodaj zdjęcia z telefonu albo skany.', 'No photos yet. Add phone photos or scans.')}</p>}
      </aside>

      <main className="ph-main">
        {cur ? <>
          <div className="ph-tools" role="toolbar" aria-label={t('Adnotacje', 'Annotations')}>
            {(['none', 'arrow', 'text', 'circle', 'measure'] as Tool[]).map(k => <button key={k} className="ph-btn" aria-pressed={tool === k} disabled={ro && k !== 'none'} onClick={() => { setTool(k); setPending(null); }}>
              {({ none: t('Podgląd', 'View'), arrow: t('Strzałka', 'Arrow'), text: t('Tekst', 'Text'), circle: t('Okrąg', 'Circle'), measure: t('Wymiar', 'Dimension') })[k]}</button>)}
            {(tool === 'text' || tool === 'arrow' || tool === 'circle') && <label>{t('Tekst', 'Text')}<input value={text} onChange={e => setText(e.target.value)} /></label>}
            {tool === 'measure' && <label>{t('Długość [mm]', 'Length [mm]')}<input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} /></label>}
            {tool !== 'none' && <span className="meta">{tool === 'text' ? t('Kliknij miejsce na zdjęciu.', 'Click a spot on the photo.') : pending ? t('Kliknij drugi punkt.', 'Click the second point.') : t('Kliknij pierwszy punkt.', 'Click the first point.')}</span>}
          </div>
          <div className="ph-photo">
            {isHeic(cur) ? <div className="ph-heic big">{t('HEIC – przeglądarka nie wyświetla tego formatu. Otwórz plik albo prześlij JPEG.', 'HEIC – this browser cannot display it. Open the file or upload a JPEG.')} <a href={blobUrl(cur.path)} target="_blank" rel="noreferrer">{t('Otwórz', 'Open')}</a></div>
              : <img src={blobUrl(cur.path)} alt={cur.caption ?? cur.name} />}
            <svg className="ph-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" onClick={clickPhoto} style={{ cursor: tool === 'none' ? 'default' : 'crosshair' }} aria-hidden={tool === 'none'}>
              <defs><marker id="ph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#ffd400" /></marker></defs>
              {cur.annotations.map(a => <AnnotationMark key={a.id} a={a} />)}
              {pending && <circle cx={pending[0] * 1000} cy={pending[1] * 1000} r={8} fill="#ffd400" />}
            </svg>
          </div>
          {cur.annotations.length > 0 && <ul className="ph-annos">{cur.annotations.map(a => <li key={a.id}>{({ arrow: '→', text: 'T', circle: '○', measure: '↔' })[a.kind]} {a.text ?? ''}{a.value_mm ? ` ${a.value_mm} mm` : ''}
            {!ro && <button className="ph-link" aria-label={t('Usuń adnotację', 'Remove annotation')} onClick={() => run('photos.removeAnnotation', { id: cur.id, annotation: a.id })}>✕</button>}</li>)}</ul>}
        </> : <div className="ph-empty">{t('Wybierz zdjęcie z galerii.', 'Pick a photo in the gallery.')}</div>}
      </main>

      <aside className="ph-side" aria-label={t('Rzut i opis', 'Plan and details')}>
        {cur && <div className="ph-form">
          <label>{t('Opis', 'Caption')}<input key={cur.id + 'c'} defaultValue={cur.caption ?? ''} disabled={ro} onBlur={e => { if (e.target.value !== (cur.caption ?? '')) run('photos.describe', { id: cur.id, caption: e.target.value }); }} /></label>
          <label>{t('Tagi (przecinek)', 'Tags (comma)')}<input key={cur.id + 't'} defaultValue={cur.tags.join(', ')} disabled={ro} onBlur={e => { const tags = e.target.value.split(',').map(s => s.trim()).filter(Boolean); if (tags.join() !== cur.tags.join()) run('photos.describe', { id: cur.id, caption: cur.caption ?? '', tags }); }} /></label>
          <span className="meta">{cur.takenAt ? `${t('Zrobione', 'Taken')} ${cur.takenAt.replace('T', ' ')}` : ''}{cur.width ? ` · ${cur.width}×${cur.height}` : ''}</span>
        </div>}
        <h3>{t('Rzut', 'Plan')}</h3>
        {plan && box ? <>
          {plans.length > 1 && <select value={levelIdx} onChange={e => setLevelIdx(Number(e.target.value))} aria-label={t('Kondygnacja', 'Level')}>{plans.map((p, i) => <option key={i} value={i}>{p.level.name ?? p.level.id}</option>)}</select>}
          <div className="ph-tools">
            <button className="ph-btn" aria-pressed={planTool === 'pin'} disabled={!cur || ro} onClick={() => setPlanTool(planTool === 'pin' ? 'none' : 'pin')}>{t('Wstaw pinezkę', 'Place pin')}</button>
            <button className="ph-btn" aria-pressed={planTool === 'link'} disabled={!cur || ro} onClick={() => setPlanTool(planTool === 'link' ? 'none' : 'link')}>{t('Powiąż pomieszczenie', 'Link room')}</button>
          </div>
          {planTool === 'pin' && <p className="meta">{t('Kliknij miejsce zdjęcia; drugie kliknięcie ustawia kierunek aparatu.', 'Click where the photo was taken; a second click sets the camera direction.')}</p>}
          <svg className="ph-plan" viewBox={`${box.x0} ${box.y0} ${box.w} ${box.h}`} onClick={clickPlan} role="img" aria-label={t('Rzut z pinezkami zdjęć', 'Plan with photo pins')}>
            {plan.rooms.map(r => <polygon key={r.urn} points={r.polygon.map(p => p.join(',')).join(' ')} className={cur?.elements.includes(r.urn) ? 'ph-room on' : 'ph-room'} />)}
            {plan.walls.map(w => <polygon key={w.urn} points={w.footprint.map(p => p.join(',')).join(' ')} className="ph-wall" />)}
            {part.photos.filter(p => p.pin && (!p.level || p.level === plan.level.id)).map(p => {
              const s = box.w / 60, h = p.heading_deg !== undefined ? (p.heading_deg * Math.PI) / 180 : null;
              return <g key={p.id} className={p.id === sel ? 'ph-pin on' : 'ph-pin'} onClick={ev => { if (planTool === 'none') { ev.stopPropagation(); setSel(p.id); } }}>
                {h !== null && <path d={`M${p.pin![0]} ${p.pin![1]} L${p.pin![0] + Math.cos(h - 0.4) * s * 3} ${p.pin![1] - Math.sin(h - 0.4) * s * 3} L${p.pin![0] + Math.cos(h + 0.4) * s * 3} ${p.pin![1] - Math.sin(h + 0.4) * s * 3}Z`} className="ph-cone" />}
                <circle cx={p.pin![0]} cy={p.pin![1]} r={s} /><title>{p.caption ?? p.name}</title></g>;
            })}
          </svg>
        </> : <p className="meta">{t('Podłącz rzut (Geometria kondygnacji), aby wstawiać pinezki.', 'Connect a plan (level geometry) to place pins.')}</p>}
        {cur && <div className="ph-form">
          <span className="meta">{t('Pinezka (mm), wpisz zamiast klikania:', 'Pin (mm), type instead of clicking:')}</span>
          <PinForm key={cur.id + (cur.pin?.join() ?? '')} cur={cur} disabled={ro} level={plan?.level.id} onSet={(pin, heading) => run('photos.setPin', { id: cur.id, pin, ...(plan ? { level: plan.level.id } : {}), heading_deg: heading })} t={t} />
          <h3>{t('Powiązane elementy', 'Linked elements')}</h3>
          {cur.elements.length ? <ul>{cur.elements.map(u => <li key={u}>{openComponent ? <button className="ph-link" onClick={() => openComponent(u.split('#')[0].split('/').pop()!, [u])}>{label(u)}</button> : label(u)}
            {!ro && <button className="ph-link" aria-label={t('Usuń powiązanie', 'Unlink')} onClick={() => run('photos.link', { id: cur.id, remove: [u] })}>✕</button>}</li>)}</ul> : <p className="meta">{t('Brak – wstaw pinezkę albo powiąż pomieszczenie.', 'None – place a pin or link a room.')}</p>}
          {!ro && plan && <select value="" onChange={e => e.target.value && run('photos.link', { id: cur.id, add: [e.target.value] })} aria-label={t('Dodaj element', 'Add element')}>
            <option value="">{t('+ powiąż element…', '+ link element…')}</option>
            {[...plan.rooms.map(r => r.urn), ...plan.walls.map(w => w.urn)].filter(u => !cur.elements.includes(u)).map(u => <option key={u} value={u}>{label(u)}</option>)}</select>}
          {!ro && <button className="ph-btn danger" onClick={() => run('photos.remove', { id: cur.id })}>{t('Usuń zdjęcie', 'Remove photo')}</button>}
        </div>}
      </aside>
    </div>);
}

function PinForm({ cur, disabled, onSet, t }: { cur: Photo; disabled: boolean; level?: string; onSet: (pin: [number, number] | null, heading: number | null) => void; t: (pl: string, en: string) => string }) {
  const [x, setX] = useState(cur.pin?.[0]?.toString() ?? ''), [y, setY] = useState(cur.pin?.[1]?.toString() ?? ''), [h, setH] = useState(cur.heading_deg?.toString() ?? '');
  const n = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : null; };
  return <form className="ph-pinform" onSubmit={e => { e.preventDefault(); const X = n(x), Y = n(y); if (X !== null && Y !== null) onSet([X, Y], n(h)); }}>
    <label>X<input inputMode="decimal" value={x} onChange={e => setX(e.target.value)} disabled={disabled} /></label>
    <label>Y<input inputMode="decimal" value={y} onChange={e => setY(e.target.value)} disabled={disabled} /></label>
    <label>{t('Kierunek °', 'Heading °')}<input inputMode="decimal" value={h} onChange={e => setH(e.target.value)} disabled={disabled} /></label>
    <button className="ph-btn" type="submit" disabled={disabled}>{t('Ustaw', 'Set')}</button>
    {cur.pin && <button className="ph-btn" type="button" disabled={disabled} onClick={() => onSet(null, null)}>{t('Usuń', 'Clear')}</button>}
  </form>;
}

function AnnotationMark({ a }: { a: Annotation }) {
  const A = [a.a[0] * 1000, a.a[1] * 1000], B = a.b ? [a.b[0] * 1000, a.b[1] * 1000] : null;
  const label = a.kind === 'measure' && a.value_mm ? `${a.value_mm} mm` : a.text;
  const mid = B ? [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] : A;
  return <g className="ph-anno">
    {a.kind === 'arrow' && B && <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} markerEnd="url(#ph-arrow)" />}
    {a.kind === 'measure' && B && <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} markerStart="url(#ph-arrow)" markerEnd="url(#ph-arrow)" />}
    {a.kind === 'circle' && B && <circle cx={A[0]} cy={A[1]} r={Math.hypot(B[0] - A[0], B[1] - A[1])} />}
    {label && <text x={mid[0]} y={mid[1] - 10} textAnchor="middle">{label}</text>}
  </g>;
}
