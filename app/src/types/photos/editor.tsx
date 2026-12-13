// Photos & scans (E12-F02-S01) on the v2 editor contract (ux-v2 S6c). The canvas shows either the chosen photo with its
// annotation layer and the gallery strip, or the plan with the pins where photos were taken. Declared chrome:
//   Photos    Add photos · Arrow · Text · Circle · Dimension │ Pin to plan · More tools (Link room, Remove photo)
//   Check     Check photos
//   View bar  Show: Photo | Plan · Level ▾ · zoom (host)
//   Panes     Properties (caption, tags, kind, annotation text / length while a tool is on; pin, direction, linked
//             elements and annotations under More settings; file data in Technical data), List (photos and scans)
// Every upload is stored WITHOUT the camera location (photo-clean.ts): JPEG GPS data is emptied in place, other formats
// are re-encoded; a photo that cannot be cleaned is refused inline. Two-click placements have a keyboard path: arrows
// move a crosshair on the photo / plan, Enter places the point; pins can also be typed (X, Y, direction).
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { EditorProps, Json, Urn } from '../../sdk';
import { frameOf, hostExtras, inputPayloads, readPart, useEditorChrome } from '../../sdk';
import type { ChromeCommand } from '../../sdk/chrome';
import { Button, FieldList, Input, ListRows, NumberField, PageStrip, PropsSection, Select, StateView, detailsText } from '../../sdk/ui/kit';
import { PHOTOS, PhotosPart, isHeic, type Annotation, type LevelGeom, type Photo } from './model';
import { readExif } from './exif';
import { roomAt } from './compute';
import './photos.css';

type Tool = 'none' | 'arrow' | 'text' | 'measure' | 'circle' | 'pin' | 'link';
type Show = 'photo' | 'plan';
type Err = { text: string; details?: unknown } | null;
type Pt = [number, number];
const READ_ONLY = 'This is a past version or a view-only screen – it cannot be changed.';
const TOOL_LABEL: Record<Exclude<Tool, 'none'>, string> = { arrow: 'Arrow', text: 'Text', circle: 'Circle', measure: 'Dimension', pin: 'Pin to plan', link: 'Link room' };
const ICON = {
  add: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10v6M9 13h6', arrow: 'M5 19 19 5M19 5h-7M19 5v7', text: 'M5 6h14M12 6v13', circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  measure: 'M3 12h18M3 9v6M21 9v6', pin: 'M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', link: 'M10 14l4-4M8 16a3 3 0 0 1 0-4l2-2M16 8a3 3 0 0 1 0 4l-2 2',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', check: 'M5 12l5 5 9-10', select: 'M5 3l12 9-6 1-3 6z', more: 'M5 12h.01M12 12h.01M19 12h.01',
};

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}
const label = (urn: string) => urn.split('#').pop() ?? urn;
const when = (p: Photo) => p.takenAt?.replace('T', ' ').slice(0, 16) ?? '';
const q3 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

export default function PhotosEditor(props: EditorProps) {
  const { component, dispatch, blobUrl, inputs, openComponent } = props;
  const frame = frameOf(props), host = hostExtras(props);
  const ro = !!frame?.readOnly;
  const part = PhotosPart.parse(readPart<PhotosPart>(component.parts, PHOTOS));
  const plans = inputPayloads<LevelGeom>(inputs, 'plan');
  const photos = useMemo(() => [...part.photos].sort((a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? '') || a.id.localeCompare(b.id)), [part.photos]);
  const { workspace, id } = component.component;
  const urnOf = (pid: string) => `${workspace}/${id}#${pid}` as Urn;
  const fromSel = (sel: readonly string[]) => sel.map(u => u.split('#')[1]).find(x => x && part.photos.some(p => p.id === x));
  const [sel, setSel] = useState<string | undefined>(() => fromSel(props.selection) ?? photos[0]?.id);
  useEffect(() => { const s = fromSel(props.selection); if (s) setSel(s); }, [props.selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = part.photos.find(p => p.id === sel) ?? photos[0];
  const [tool, setTool] = useState<Tool>('none');
  const [show, setShow] = useState<Show>('photo');
  const [pending, setPending] = useState<Pt | null>(null);
  const [text, setText] = useState('');
  const [value, setValue] = useState<number | null>(null);
  const [levelIdx, setLevelIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Err>(null);
  const [zoom, setZoom] = useState(100);
  const input = useRef<HTMLInputElement>(null);
  const plan = plans[Math.min(levelIdx, plans.length - 1)];
  useEffect(() => frame?.onReveal?.(urns => { const s = fromSel(urns); if (s) { setSel(s); setShow('photo'); } }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const report = (t: string) => frame?.report?.(t, { undo: true });
  const run = (type: string, payload: unknown, done?: string): boolean => {
    if (ro) return false;
    try { dispatch(type, payload as Json); if (done) report(done); setErr(null); return true; }
    catch (e) { setErr({ text: /two points/i.test(String(e)) ? 'This annotation needs two points.' : /Pusty|empty/i.test(String(e)) ? 'Type the text of the note first (Properties).' : 'This change could not be made. Your project is safe.', details: e }); return false; }
  };
  const choose = (pid: string) => { setSel(pid); setPending(null); props.select([urnOf(pid)]); };

  const upload = async (list: File[]) => {
    if (!host.stageFile || !list.length || ro) return;
    setBusy(true); setErr(null);
    const refused: string[] = [], failed: string[] = [];
    let cleaned = 0;
    const out: Record<string, unknown>[] = [];
    try {
      const { withoutLocation } = await import('../../sdk/image-clean');
      for (const f0 of list) {
        try {
          const raw = await f0.arrayBuffer();
          const exif = readExif(new Uint8Array(raw.slice(0, 256 * 1024)));
          let f: File;
          try { const r = await withoutLocation(f0); f = r.file; if (r.removed) cleaned++; }
          catch { refused.push(f0.name); continue; }
          const s = await host.stageFile(f);
          out.push({ path: s.path, name: f.name, mime: f.type || (isHeic(f) ? 'image/heic' : 'application/octet-stream'), size: s.size, sha256: s.sha256.replace(/^sha256:/, '') || await sha256Hex(await f.arrayBuffer()),
            ...(exif.takenAt ? { takenAt: exif.takenAt } : {}), ...(exif.orientation ? { orientation: exif.orientation } : {}), ...(exif.width && exif.height ? { width: exif.width, height: exif.height } : {}),
            kind: /skan|scan|szkic|sketch/i.test(f.name) ? 'scan' : 'photo' });
        } catch { failed.push(f0.name); }
      }
      if (out.length) {
        dispatch('photos.add', { photos: out } as never);
        report(`${out.length === 1 ? `“${out[0].name}” added` : `${out.length} photos added`}${cleaned ? ' – camera location removed' : ''}.`);
      }
      const msgs = [
        ...(refused.length ? [`${refused.map(n => `“${n}”`).join(', ')} could not be read, so ${refused.length === 1 ? 'it was' : 'they were'} not added (a photo is never stored with its location). Choose a JPEG or PNG.`] : []),
        ...(failed.length ? [`${failed.map(n => `“${n}”`).join(', ')} could not be stored – try ${failed.length === 1 ? 'it' : 'them'} again.`] : []),
      ];
      if (msgs.length) setErr({ text: (out.length ? `${out.length} of ${list.length} added. ` : 'Nothing was added. ') + msgs.join(' ') });
    } catch (e) { setErr({ text: `${out.length ? `${out.length} photos were stored but not added to the gallery.` : 'Nothing was added.'} Try again.`, details: e }); } finally { setBusy(false); }
  };

  // ───────── placing points (click or keyboard crosshair) ─────────
  const placeOnPhoto = useStableFn((pt: Pt) => {
    if (!cur || ro || !['arrow', 'text', 'circle', 'measure'].includes(tool)) return;
    if (tool === 'text') { if (!text.trim()) { setErr({ text: 'Type the text of the note in Properties first, then place it.' }); frame?.openPane?.('props'); return; } run('photos.annotate', { id: cur.id, annotation: { kind: 'text', a: pt, text: text.trim() } }, 'Note added to the photo.'); return; }
    if (!pending) { setPending(pt); return; }
    run('photos.annotate', { id: cur.id, annotation: { kind: tool, a: pending, b: pt, ...(tool === 'measure' && value && value > 0 ? { value_mm: value, status: 'measured' } : {}), ...(text.trim() && tool !== 'measure' ? { text: text.trim() } : {}) } },
      `${TOOL_LABEL[tool as 'arrow']} added to the photo.`);
    setPending(null);
  });
  const box = useMemo(() => {
    if (!plan) return null;
    const pts = [...plan.walls.flatMap(w => w.footprint), ...plan.rooms.flatMap(r => r.polygon)];
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, pad = Math.max(w, h) * 0.05;
    return { x0: x0 - pad, y0: y0 - pad, w: w + 2 * pad, h: h + 2 * pad };
  }, [plan]);
  const placeOnPlan = useStableFn((p: Pt) => {
    if (!cur || !plan || !box || ro) return;
    if (tool === 'pin') {
      if (pending) {
        const h = (Math.atan2(-(p[1] - pending[1]), p[0] - pending[0]) * 180) / Math.PI;
        run('photos.setPin', { id: cur.id, pin: pending, level: plan.level.id, heading_deg: h }, 'Pin and camera direction set.');
        setPending(null); setTool('none'); return;
      }
      const room = roomAt(plan.rooms, p);
      if (props.transact) {
        props.transact('Pin photo', [{ type: 'photos.setPin', payload: { id: cur.id, pin: p, level: plan.level.id, heading_deg: null } as Json },
          ...(room && !cur.elements.includes(room) ? [{ type: 'photos.link', payload: { id: cur.id, add: [room] } as Json }] : [])]);
      } else { run('photos.setPin', { id: cur.id, pin: p, level: plan.level.id, heading_deg: null }); if (room && !cur.elements.includes(room)) run('photos.link', { id: cur.id, add: [room] }); }
      report(`Photo pinned${room ? ` in ${label(room)}` : ''}. Place a second point for the camera direction, or press Esc.`);
      setPending([Math.round(p[0]), Math.round(p[1])]);
    } else if (tool === 'link') {
      const room = roomAt(plan.rooms, p);
      if (room) run('photos.link', cur.elements.includes(room) ? { id: cur.id, remove: [room] } : { id: cur.id, add: [room] }, cur.elements.includes(room) ? `Unlinked from ${label(room)}.` : `Linked to ${label(room)}.`);
    }
  });
  const startTool = (t: Tool) => {
    setPending(null); setErr(null);
    const next = tool === t ? 'none' : t;
    setTool(next);
    if (next === 'pin' || next === 'link') setShow('plan');
    else if (next !== 'none') setShow('photo');
  };
  const cancel = useStableFn(() => { setPending(null); setTool('none'); });

  // ───────── chrome ─────────
  const photoWhy = ro ? READ_ONLY : !cur ? 'Add a photo first.' : cur && isHeic(cur) ? 'This browser cannot show HEIC photos – upload a JPEG to annotate it.' : undefined;
  const planWhy = ro ? READ_ONLY : !cur ? 'Add a photo first.' : !plan || !box ? 'Connect a floor plan to this part in Dependencies to pin photos.' : undefined;
  const dis = (reason?: string): Pick<ChromeCommand, 'disabled'> => (reason ? { disabled: { reason } } : {});
  const toolCmd = (t: Exclude<Tool, 'none'>, icon: string, why: string | undefined, extra: Partial<ChromeCommand> = {}): ChromeCommand =>
    ({ id: `photos.${t}`, label: TOOL_LABEL[t], icon, kind: 'tool', active: tool === t, run: () => startTool(t), ...dis(why), ...extra });
  const hint = busy ? 'Adding photos…' : !cur ? 'Add photos from the phone or scans. The camera location is removed before a photo is stored.'
    : tool === 'none' ? `${cur.caption ?? cur.name}${when(cur) ? `, ${when(cur)}` : ''}. Choose a tool to annotate, or Pin to plan.`
      : tool === 'text' ? 'Text: click a spot on the photo (or move the crosshair with the arrow keys and press Enter). Type the text in Properties.'
        : tool === 'pin' ? (pending ? 'Place a second point for the camera direction, or press Esc to keep only the pin.' : 'Pin to plan: click where the photo was taken (or use the arrow keys and Enter). You can also type X and Y in Properties.')
          : tool === 'link' ? 'Link room: click a room on the plan to link or unlink the photo.'
            : pending ? 'Place the second point.' : `${TOOL_LABEL[tool]}: place the first point (click, or arrow keys and Enter).`;
  const summary = !cur ? 'Photos and scans: none yet.'
    : `Photos and scans: ${part.photos.length}. ${show === 'plan' ? `Plan ${plan?.level.name ?? ''} with ${part.photos.filter(p => p.pin).length} pins.` : `Showing “${cur.caption ?? cur.name}”${when(cur) ? ` taken ${when(cur)}` : ''}, ${cur.annotations.length} annotations${cur.pin ? ', pinned on the plan' : ''}.`}`;
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'photos', label: 'Photos', commands: [
        { id: 'photos.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: tool === 'none', run: () => startTool('none') },
        { id: 'photos.add', label: 'Add photos', icon: ICON.add, run: () => input.current?.click(), ...dis(ro ? READ_ONLY : !host.stageFile ? 'Adding photos is not available in this view.' : busy ? 'Adding photos…' : undefined) },
        { ...toolCmd('arrow', ICON.arrow, photoWhy), groupStart: true },
        toolCmd('text', ICON.text, photoWhy),
        toolCmd('measure', ICON.measure, photoWhy, { action: 'tool.dimension' }),
        { ...toolCmd('pin', ICON.pin, planWhy, { shortcut: 'P' }), groupStart: true },
        { id: 'photos.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', items: [
          toolCmd('circle', ICON.circle, photoWhy),
          toolCmd('link', ICON.link, planWhy),
          { id: 'photos.remove', label: 'Remove photo', icon: ICON.trash, run: () => { if (cur && run('photos.remove', { id: cur.id }, `Photo “${cur.caption ?? cur.name}” removed.`)) setSel(undefined); }, ...dis(ro ? READ_ONLY : !cur ? 'Add a photo first.' : undefined) },
        ] },
      ] },
      { id: 'check', label: 'Check', commands: [{ id: 'photos.check', label: 'Check photos', icon: ICON.check, run: () => frame?.openPane?.('check') }] },
    ],
    activeTab: tool !== 'none' ? 'photos' : undefined,
    viewBar: {
      items: [
        { type: 'segmented' as const, id: 'show', label: 'Show', value: show, options: [{ value: 'photo', label: 'Photo' }, { value: 'plan', label: 'Plan' }], onChange: (v: string) => { setShow(v as Show); setPending(null); } },
        ...(show === 'plan' && plans.length > 1 ? [{ type: 'select' as const, id: 'level', label: 'Level', value: String(levelIdx), options: plans.map((p, i) => ({ value: String(i), label: p.level.name ?? p.level.id })), onChange: (v: string) => setLevelIdx(Number(v)) }] : []),
      ],
      ...(cur && show === 'photo' ? { zoom: { percent: zoom, zoomIn: () => setZoom(z => Math.min(400, Math.round(z * 1.25))), zoomOut: () => setZoom(z => Math.max(25, Math.round(z * 0.8))), fit: () => setZoom(100) } } : {}),
    },
    panes: {
      props: { subtitle: cur ? `Photo “${cur.caption ?? cur.name}”` : 'No photo selected', render: c => cur
        ? <PhotoProps key={cur.id} cur={cur} readOnly={ro || c.readOnly} mode={c.mode} run={run} tool={tool} text={text} setText={setText} value={value} setValue={setValue} err={err} plan={plan} openComponent={openComponent} />
        : <StateView kind="nothing-selected" compact text={part.photos.length ? 'Nothing selected. Pick a photo in the List.' : 'No photos yet. Use Add photos.'} /> },
      list: { subtitle: `${part.photos.length} photos and scans`, render: () => <ListRows label="Photos and scans" selected={cur?.id ?? null} onSelect={choose}
        empty={<StateView kind="empty" compact text="No photos yet." />}
        groups={[{ id: 'photo', label: 'Photos', rows: photos.filter(p => p.kind !== 'scan').map(p => ({ id: p.id, label: p.caption ?? p.name, value: when(p).slice(0, 10), testId: `ph-row-${p.id}` })) },
          { id: 'scan', label: 'Scans', rows: photos.filter(p => p.kind === 'scan').map(p => ({ id: p.id, label: p.caption ?? p.name, value: when(p).slice(0, 10), testId: `ph-row-${p.id}` })) }]} /> },
    },
    status: { hint, tone: err ? 'danger' : undefined, facts: [{ id: 'n', text: `${part.photos.length} photos` }, ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])] },
    canvasSummary: summary,
    elementLabel: urn => { const p = part.photos.find(x => x.id === String(urn).split('#')[1]); return p ? p.caption ?? p.name : undefined; },
  }));

  // ───────── canvas ─────────
  return (
    <div className="ph" onDragOver={e => { if (!ro) e.preventDefault(); }} onDrop={e => { e.preventDefault(); void upload([...e.dataTransfer.files]); }}>
      <input ref={input} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={e => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} data-testid="ph-file-input" />
      {err && <div className="ph-err"><StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} primary={{ label: 'Dismiss', onClick: () => setErr(null) }} /></div>}
      {!cur ? <div className="ph-empty" data-canvas-focus="" tabIndex={0} role="region" aria-label={summary}>
        <StateView kind="empty" title="No photos yet" text="Add site photos and scans of sketches. The camera location is removed before a photo is stored; the date stays."
          primary={!ro && host.stageFile ? { label: 'Add photos', onClick: () => input.current?.click(), testId: 'ph-add' } : undefined} />
      </div>
        : show === 'plan'
          ? (plan && box ? <PlanView plan={plan} box={box} photos={part.photos} sel={cur.id} tool={tool} pending={pending} label={summary} onPlace={placeOnPlan} onPick={choose} onCancel={cancel} />
            : <div className="ph-empty" data-canvas-focus="" tabIndex={0} role="region" aria-label={summary}><StateView kind="empty" text="No floor plan is connected. Connect a floor plan to this part in Dependencies to pin photos where they were taken." /></div>)
          : <PhotoView cur={cur} url={blobUrl(cur.path)} tool={tool} pending={pending} zoom={zoom} label={summary} onPlace={placeOnPhoto} onCancel={cancel} />}
      {photos.length > 0 && <PageStrip className="ph-strip" orientation="horizontal" label="Gallery" value={cur?.id ?? ''} onChange={choose}
        pages={photos.map(p => ({ id: p.id, label: p.caption ?? p.name, thumb: isHeic(p) ? <span className="ph-heic">HEIC</span> : <img src={blobUrl(p.path)} alt="" loading="lazy" /> }))} />}
    </div>);
}

/** Keyboard crosshair shared by the photo and the plan: arrows move it (Shift ×10), Enter places, Esc cancels. */
function useCrosshair(active: boolean, start: () => Pt, step: number, clamp: (p: Pt) => Pt, onPlace: (p: Pt) => void, onCancel: () => void) {
  const [at, setAt] = useState<Pt | null>(null);
  useEffect(() => { if (!active) setAt(null); }, [active]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!active || e.ctrlKey || e.metaKey) return;
    const d: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (d[e.key]) { e.preventDefault(); const s = step * (e.shiftKey ? 10 : 1), from = at ?? start(); setAt(clamp([from[0] + d[e.key][0] * s, from[1] + d[e.key][1] * s])); return; }
    if (e.key === 'Enter') { e.preventDefault(); onPlace(at ?? start()); return; }
    if (e.key === 'Escape') { e.preventDefault(); setAt(null); onCancel(); }
  };
  return { at, onKeyDown };
}

function PhotoView({ cur, url, tool, pending, zoom, label: aria, onPlace, onCancel }: { cur: Photo; url: string; tool: Tool; pending: Pt | null; zoom: number; label: string; onPlace(p: Pt): void; onCancel(): void }) {
  const drawing = ['arrow', 'text', 'circle', 'measure'].includes(tool);
  const cross = useCrosshair(drawing, () => pending ?? [0.5, 0.5], 0.01, p => [q3(p[0]), q3(p[1])], p => onPlace([q3(p[0]), q3(p[1])]), onCancel);
  const click = (e: MouseEvent<SVGSVGElement>) => {
    if (!drawing) return;
    const r = e.currentTarget.getBoundingClientRect();
    onPlace([q3((e.clientX - r.left) / r.width), q3((e.clientY - r.top) / r.height)]);
  };
  return <div className="ph-stage" data-canvas-focus="" tabIndex={0} role="application" aria-roledescription="drawing" aria-label={aria} onKeyDown={cross.onKeyDown} data-testid="ph-canvas">
    <div className="ph-photo" style={{ width: `${zoom}%` }}>
      {isHeic(cur) ? <StateView kind="empty" compact text="This browser cannot show HEIC photos. Open the file, or upload a JPEG." />
        : <img src={url} alt={cur.caption ?? cur.name} />}
      <svg className="ph-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" onClick={click} style={{ cursor: drawing ? 'crosshair' : 'default' }} aria-hidden="true">
        <defs><marker id="ph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#ffd400" /></marker></defs>
        {cur.annotations.map(a => <AnnotationMark key={a.id} a={a} />)}
        {pending && <circle cx={pending[0] * 1000} cy={pending[1] * 1000} r={8} fill="#ffd400" />}
        {cross.at && <g className="ph-cross"><line x1={cross.at[0] * 1000 - 20} y1={cross.at[1] * 1000} x2={cross.at[0] * 1000 + 20} y2={cross.at[1] * 1000} /><line x1={cross.at[0] * 1000} y1={cross.at[1] * 1000 - 20} x2={cross.at[0] * 1000} y2={cross.at[1] * 1000 + 20} /></g>}
      </svg>
    </div>
  </div>;
}

function PlanView({ plan, box, photos, sel, tool, pending, label: aria, onPlace, onPick, onCancel }: {
  plan: LevelGeom; box: { x0: number; y0: number; w: number; h: number }; photos: Photo[]; sel: string; tool: Tool; pending: Pt | null; label: string;
  onPlace(p: Pt): void; onPick(id: string): void; onCancel(): void;
}) {
  const placing = tool === 'pin' || tool === 'link';
  const cross = useCrosshair(placing, () => pending ?? [box.x0 + box.w / 2, box.y0 + box.h / 2], Math.max(50, Math.round(box.w / 100 / 50) * 50),
    p => [Math.round(Math.min(box.x0 + box.w, Math.max(box.x0, p[0]))), Math.round(Math.min(box.y0 + box.h, Math.max(box.y0, p[1])))], onPlace, onCancel);
  const click = (e: MouseEvent<SVGSVGElement>) => {
    if (!placing) return;
    const ctm = e.currentTarget.getScreenCTM(); if (!ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    onPlace([Math.round(pt.x), Math.round(pt.y)]);
  };
  const s = box.w / 60;
  return <div className="ph-stage" data-canvas-focus="" tabIndex={0} role="application" aria-roledescription="drawing" aria-label={aria} onKeyDown={cross.onKeyDown} data-testid="ph-plan">
    <svg className="ph-plan" viewBox={`${box.x0} ${box.y0} ${box.w} ${box.h}`} onClick={click} style={{ cursor: placing ? 'crosshair' : 'default' }} aria-hidden="true">
      {plan.rooms.map(r => <polygon key={r.urn} points={r.polygon.map(p => p.join(',')).join(' ')} className={photos.find(p => p.id === sel)?.elements.includes(r.urn) ? 'ph-room on' : 'ph-room'} />)}
      {plan.walls.map(w => <polygon key={w.urn} points={w.footprint.map(p => p.join(',')).join(' ')} className="ph-wall" />)}
      {photos.filter(p => p.pin && (!p.level || p.level === plan.level.id)).map(p => {
        const h = p.heading_deg !== undefined ? (p.heading_deg * Math.PI) / 180 : null;
        return <g key={p.id} className={p.id === sel ? 'ph-pin on' : 'ph-pin'} onClick={ev => { if (!placing) { ev.stopPropagation(); onPick(p.id); } }}>
          {h !== null && <path d={`M${p.pin![0]} ${p.pin![1]} L${p.pin![0] + Math.cos(h - 0.4) * s * 3} ${p.pin![1] - Math.sin(h - 0.4) * s * 3} L${p.pin![0] + Math.cos(h + 0.4) * s * 3} ${p.pin![1] - Math.sin(h + 0.4) * s * 3}Z`} className="ph-cone" />}
          <circle cx={p.pin![0]} cy={p.pin![1]} r={s} /></g>;
      })}
      {pending && <circle cx={pending[0]} cy={pending[1]} r={s * 0.6} className="ph-pending" />}
      {cross.at && <g className="ph-cross"><line x1={cross.at[0] - s * 2} y1={cross.at[1]} x2={cross.at[0] + s * 2} y2={cross.at[1]} /><line x1={cross.at[0]} y1={cross.at[1] - s * 2} x2={cross.at[0]} y2={cross.at[1] + s * 2} /></g>}
    </svg>
  </div>;
}

function DraftInput({ label: l, stored, onSave, disabled, placeholder }: { label: string; stored: string; onSave(v: string): void; disabled: boolean; placeholder?: string }) {
  const [t, setT] = useState(stored);
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setT(stored); }, [stored]);
  const commit = () => { const was = typed.current; typed.current = false; if (was && t !== stored) onSave(t); };
  return <Input label={l} value={t} disabled={disabled} placeholder={placeholder} onChange={e => { typed.current = true; setT(e.target.value); }} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}

function PhotoProps({ cur, readOnly, mode, run, tool, text, setText, value, setValue, err, plan, openComponent }: {
  cur: Photo; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, done?: string): boolean; tool: Tool;
  text: string; setText(v: string): void; value: number | null; setValue(v: number | null): void; err: Err; plan?: LevelGeom; openComponent?: EditorProps['openComponent'];
}) {
  const annotating = tool === 'text' || tool === 'arrow' || tool === 'circle';
  return <div className="ph-props">
    {err && <StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} />}
    <PropsSection tier="main">
      {annotating && <Input label={tool === 'text' ? 'Note text' : 'Label (optional)'} value={text} onChange={e => setText(e.target.value)} data-testid="ph-anno-text" />}
      {tool === 'measure' && <NumberField label="Real length" value={value} unit="mm" locale="en" min={1} onCommit={v => setValue(v)} hint="The length written on the photo, e.g. a tape reading." />}
      <DraftInput label="Caption" stored={cur.caption ?? ''} disabled={readOnly} placeholder="e.g. Kitchen wall before plastering" onSave={v => run('photos.describe', { id: cur.id, caption: v }, 'Caption saved.')} />
      <DraftInput label="Tags (comma separated)" stored={cur.tags.join(', ')} disabled={readOnly}
        onSave={v => run('photos.describe', { id: cur.id, caption: cur.caption ?? '', tags: v.split(',').map(s => s.trim()).filter(Boolean) }, 'Tags saved.')} />
      <Select label="Kind" value={cur.kind} disabled={readOnly} options={[{ value: 'photo', label: 'Photo' }, { value: 'scan', label: 'Scan or sketch' }]}
        onChange={v => run('photos.describe', { id: cur.id, caption: cur.caption ?? '', kind: v }, v === 'scan' ? 'Marked as a scan.' : 'Marked as a photo.')} />
    </PropsSection>
    <PropsSection tier="more" kind="photo" marked={!!cur.pin || cur.elements.length > 0 || cur.annotations.length > 0}>
      <PinFields cur={cur} disabled={readOnly} level={plan?.level.id} run={run} />
      <div className="ph-group"><span className="ds-label">Linked elements</span>
        {cur.elements.length ? <ul className="ph-ul">{cur.elements.map(u => <li key={u}>
          {openComponent ? <Button size="sm" variant="ghost" onClick={() => openComponent(u.split('#')[0].split('/').pop()!, [u])}>{label(u)}</Button> : label(u)}
          {!readOnly && <Button size="sm" variant="ghost" aria-label={`Unlink ${label(u)}`} onClick={() => run('photos.link', { id: cur.id, remove: [u] }, `Unlinked from ${label(u)}.`)}>Unlink</Button>}</li>)}</ul>
          : <span className="ds-hint">None – pin the photo on the plan or link a room.</span>}
        {!readOnly && plan && <Select label="Link an element" value="" placeholder="Choose a room or wall…" onChange={v => v && run('photos.link', { id: cur.id, add: [v] }, `Linked to ${label(v)}.`)}
          options={[...plan.rooms.map(r => r.urn), ...plan.walls.map(w => w.urn)].filter(u => !cur.elements.includes(u)).map(u => ({ value: u, label: label(u) }))} />}
      </div>
      <div className="ph-group"><span className="ds-label">Annotations ({cur.annotations.length})</span>
        <ul className="ph-ul">{cur.annotations.map(a => <li key={a.id}>{({ arrow: 'Arrow', text: 'Text', circle: 'Circle', measure: 'Dimension' })[a.kind]} {a.text ?? ''}{a.value_mm ? ` ${a.value_mm} mm` : ''}
          {!readOnly && <Button size="sm" variant="ghost" aria-label={`Remove annotation ${a.id}`} onClick={() => run('photos.removeAnnotation', { id: cur.id, annotation: a.id }, 'Annotation removed.')}>Remove</Button>}</li>)}</ul>
      </div>
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[['File', cur.name], ['Type', cur.mime], ['Taken', cur.takenAt ?? '–'], ['Size', cur.width ? `${cur.width} × ${cur.height} px` : '–'], ['Location', 'Removed when stored'], ['Stored as', cur.path]]} />
    </PropsSection>
  </div>;
}

/** Pin typed instead of clicked (the non-pointer path): X / Y in plan mm and the camera direction. */
function PinFields({ cur, disabled, level, run }: { cur: Photo; disabled: boolean; level?: string; run(type: string, p: unknown, done?: string): boolean }) {
  const set = (pin: Pt | null, heading: number | null | undefined) => run('photos.setPin', { id: cur.id, pin, ...(level && pin ? { level } : {}), ...(heading !== undefined ? { heading_deg: heading } : {}) }, pin ? 'Pin set.' : 'Pin removed.');
  return <div className="ph-group">
    <NumberField label="Pin X" value={cur.pin?.[0] ?? null} unit="mm" locale="en" readOnly={disabled} onCommit={v => set([v, cur.pin?.[1] ?? 0], undefined)} />
    <NumberField label="Pin Y" value={cur.pin?.[1] ?? null} unit="mm" locale="en" readOnly={disabled} onCommit={v => set([cur.pin?.[0] ?? 0, v], undefined)} />
    <NumberField label="Camera direction" kind="number" unit="°" value={cur.heading_deg ?? null} min={0} max={359} readOnly={disabled || !cur.pin} onCommit={v => cur.pin && set(cur.pin, v)} hint={cur.pin ? '0° = east, 90° = north' : 'Pin the photo first.'} />
    {cur.pin && !disabled && <Button size="sm" variant="ghost" onClick={() => set(null, null)}>Remove pin</Button>}
  </div>;
}

function AnnotationMark({ a }: { a: Annotation }) {
  const A = [a.a[0] * 1000, a.a[1] * 1000], B = a.b ? [a.b[0] * 1000, a.b[1] * 1000] : null;
  const text = a.kind === 'measure' && a.value_mm ? `${a.value_mm} mm` : a.text;
  const mid = B ? [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] : A;
  return <g className="ph-anno">
    {a.kind === 'arrow' && B && <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} markerEnd="url(#ph-arrow)" />}
    {a.kind === 'measure' && B && <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} markerStart="url(#ph-arrow)" markerEnd="url(#ph-arrow)" />}
    {a.kind === 'circle' && B && <circle cx={A[0]} cy={A[1]} r={Math.hypot(B[0] - A[0], B[1] - A[1])} />}
    {text && <text x={mid[0]} y={mid[1] - 10} textAnchor="middle">{text}</text>}
  </g>;
}
