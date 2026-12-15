// Start view of a room on its own floor (owner request 2026-12-10). Four ways in, like a planner app: pick a shape,
// type the sizes in cells (also as YAML text), draw the walls, or use a room you already have (a floor plan or the
// 3D model of this workspace). Shapes and sizes become walls, one room, a door and a window on the room's own floor
// plan in ONE changeset (one undo step). Finished rooms for inspiration are a placeholder for later.
// Lazy chunk: opened from the room's editor (EditorHost dialog 'room').
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { dump as yamlDump, load as yamlLoad } from 'js-yaml';
import { Banner, Button, Dialog, I, Icon, Input, Segmented, Select, TextArea, cx, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { bindUndo } from '../undoBind';
import { roomsOf } from '../typeTemplates';
import type { StringKey } from '../i18n';
import { roomKind } from './kinds';
import { lockedTo, planIsEmpty, planUseRoom, roomSettingsOf } from './plan';
import { planJoinHouse } from './join';
import { specFromRoomPlan, specFromTrace } from './fromsource';
import { BriefRoom } from './BriefRoom';
import { inspirationCommands, inspirationSpec, inspirationsFor, type Inspiration } from './inspirations';
import { BUILTIN as FURNITURE } from '../../types/furnishing/model';
import { styleById } from '../../kernel/interiors/styles';
import { ROOM_WALL, SHAPES, SHAPE_CUTS, area_m2, defaultSpec, docToSpec, outline, setTurn, specCommands, specToDoc, turnsOf, validateSpec, wallLetter, wallsOf, type RoomSpec, type ShapeId } from './shapes';

type Step = 'choose' | 'shape' | 'cells' | 'use' | 'inspire' | 'trace' | 'brief';

export function RoomStart({ tool, onClose }: { tool: string; onClose(): void }) {
  const { t, snap, runtime, registry, navigate, locale } = useShell();
  const toast = useToast();
  const state = snap.current!;
  const lc = state.components[tool];
  const settings = roomSettingsOf(lc?.component.settings);
  const kind = roomKind(settings?.kind ?? '');
  const name = lc?.component.name ?? '';
  const size: [number, number] = kind?.size ?? [4000, 3500];
  // a room with walls of its own opens on "Join the house" (shapes and sizes only build on an empty floor)
  const [step, setStep] = useState<Step>(() => settings?.plan && !lockedTo(lc?.component.settings) && !planIsEmpty(state, settings.plan) ? 'use' : 'choose');
  const [spec, setSpec] = useState<RoomSpec>(() => defaultSpec(name, 'rect', size));
  const [busy, setBusy] = useState(false);
  const ws = state.workspace.id;
  const tt = (k: string, v?: Record<string, string | number>) => t(k as StringKey, v);
  /** Shapes and sizes build on the room's own floor only while nothing is drawn there. */
  const locked = !!lockedTo(lc?.component.settings);
  const canBuild = !locked && !!settings?.plan && planIsEmpty(state, settings.plan);

  const build = async () => {
    if (!canBuild || !settings?.plan || Object.keys(validateSpec(spec)).length) return;
    setBusy(true);
    try {
      await registry.get('myhouse.floorplan')?.loadCommands?.();
      runtime.transact(t('room.done', { room: spec.name }), specCommands(spec, `${ws}/${settings.plan}`) as never);
      toast({ text: t('room.done', { room: spec.name }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      onClose();
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); setBusy(false); }
  };

  const inspirations = inspirationsFor(settings?.kind).filter(x => (lc?.component.type.id === 'myhouse.kitchen' ? !!x.runs : lc?.component.type.id === 'myhouse.furnishing' ? !!x.items : false));
  const useInspiration = async (x: Inspiration, lock = true) => {
    if (!canBuild || !settings?.plan || !lc) return;
    setBusy(true);
    try {
      await registry.get('myhouse.floorplan')?.loadCommands?.();
      await registry.get(lc.component.type.id)?.loadCommands?.();
      const sizes = Object.fromEntries(FURNITURE.map(c => [c.key, c.size]));
      const label = lock ? t('room.insp.done', { name: x.name[locale] }) : t('room.brief.done', { room: name });
      const taken = JSON.stringify(lc.parts).match(/"id":"[A-Za-z][A-Za-z0-9_.-]*"/g)?.map(m => m.slice(6, -1)) ?? [];
      runtime.transact(label, inspirationCommands(x, { ws, plan: settings.plan, tool, toolType: lc.component.type.id, name, settings, sizes, taken, lock }) as never);
      toast({ text: label, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      onClose();
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); setBusy(false); }
  };

  const furnishable = lc?.component.type.id === 'myhouse.kitchen' || lc?.component.type.id === 'myhouse.furnishing';
  const options: { id: Step | 'draw' | 'inspire' | 'scan'; icon: string; title: string; text: string; disabled?: boolean }[] = [
    { id: 'shape', icon: 'M4 4h10v6h6v10H4z', title: t('room.opt.shape'), text: t('room.opt.shapeD'), disabled: !canBuild },
    { id: 'cells', icon: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14', title: t('room.opt.cells'), text: t('room.opt.cellsD'), disabled: !canBuild },
    { id: 'draw', icon: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', title: t('room.opt.draw'), text: t('room.opt.drawD'), disabled: locked || !settings?.plan },
    { id: 'trace', icon: 'M4 4h16v16H4zM8 15l3-4 3 3 2-2 2 3', title: t('room.opt.trace'), text: t('room.opt.traceD'), disabled: !canBuild },
    { id: 'scan', icon: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8', title: t('room.opt.scan'), text: t('room.opt.scanD'), disabled: !canBuild },
    { id: 'use', icon: 'M3 3h8v8H3zM13 13h8v8h-8zM11 7h6v6', title: t('room.opt.use'), text: t('room.opt.useD'), disabled: locked },
    { id: 'brief', icon: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5', title: t('room.opt.brief'), text: t('room.opt.briefD'), disabled: !canBuild || !furnishable },
    { id: 'inspire', icon: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z', title: t('room.opt.inspire'), text: t('room.opt.inspireD'), disabled: !canBuild || !inspirations.length },
  ];
  const choose = (id: (typeof options)[number]['id']) => {
    if (id === 'draw') { onClose(); if (settings?.plan) navigate(R.component(ws, settings.plan)); return; }
    if (id === 'scan') { scanInput?.click(); return; }
    if (id === 'shape' || id === 'cells' || id === 'use' || id === 'inspire' || id === 'trace' || id === 'brief') setStep(id);
  };

  // feature 4: an Apple RoomPlan export (JSON) becomes the wall table, reviewed in the cells before building
  let scanInput: HTMLInputElement | null = null;
  const readScan = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = specFromRoomPlan(name, JSON.parse(await f.text()));
      setSpec({ ...r.spec, name }); setStep('cells');
      const n = r.skipped.doors + r.skipped.windows;
      toast({ text: n ? t('room.scan.doneSkipped', { walls: r.walls, n }) : t('room.scan.done', { walls: r.walls }) });
    } catch (e) { const m = (e as Error).message; toast({ text: tt(m.startsWith('room.') ? m : 'room.err.scan'), tone: 'danger' }); }
  };

  const footer = step === 'choose'
    ? <><span className="ds-grow" /><Button onClick={onClose}>{t('room.later')}</Button></>
    : <><Button variant="ghost" icon={I.chevronLeft} onClick={() => setStep('choose')}>{t('room.back')}</Button><span className="ds-grow" />
      <Button onClick={onClose}>{t('room.later')}</Button>
      {step === 'cells' && <Button variant="primary" loading={busy} disabled={!!Object.keys(validateSpec(spec)).length} onClick={() => { void build(); }} data-testid="room-build">{t('room.build')}</Button>}</>;

  return (
    <Dialog open onClose={onClose} width={960} title={t('room.start.title', { room: name })} closeLabel={t('c.close')} footer={footer}>
      <input ref={el => { scanInput = el; }} type="file" accept=".json,application/json" hidden data-testid="room-scan-file" onChange={e => { void readScan(e.target.files?.[0]); e.target.value = ''; }} />
      {step === 'choose' && <>
        <p className="ds-hint sh-rs-lead">{t('room.start.lead')}</p>
        {!canBuild && <Banner tone="accent" glyph="ℹ">{settings?.plan ? t('room.hasWalls') : t('room.usesOther')}</Banner>}
        <div className="sh-rs-options" role="list">
          {options.map(o => (
            <div key={o.id} role="listitem">
              <button type="button" className="sh-rs-option" disabled={o.disabled} data-testid={`room-opt-${o.id}`} onClick={() => choose(o.id)}>
                <span className="sh-rs-option__icon" aria-hidden="true"><Icon d={o.icon} size={22} /></span>
                <span className="sh-rs-option__title">{o.title}</span>
                <span className="ds-hint">{o.text}</span>
              </button>
            </div>
          ))}
        </div>
      </>}

      {step === 'shape' && (
        <div className="sh-rs-shapes" role="list">
          {SHAPES.map(sh => {
            const s = defaultSpec(name, sh, size);
            return (
              <div key={sh} role="listitem">
                <button type="button" className="sh-rs-shape" data-testid={`room-shape-${sh}`} onClick={() => { setSpec(s); setStep('cells'); }}>
                  <ShapePreview spec={s} w={150} h={110} plain />
                  <span className="sh-rs-option__title">{tt(`room.shape.${sh}`)}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {step === 'cells' && <SpecEditor spec={spec} onChange={setSpec} />}

      {step === 'inspire' && <>
        <p className="ds-hint sh-rs-lead">{t('room.insp.lead')}</p>
        {!inspirations.length && <p className="ds-hint">{t('room.insp.none')}</p>}
        <div className="sh-rs-shapes" role="list">
          {inspirations.map(x => (
            <div key={x.id} role="listitem">
              <button type="button" className="sh-rs-shape" disabled={busy} data-testid={`room-insp-${x.id}`} onClick={() => { void useInspiration(x); }}>
                <ShapePreview spec={inspirationSpec(x, name)} w={150} h={110} plain />
                <span className="sh-rs-option__title">{x.name[locale]}</span>
                <span className="ds-hint">{styleById(x.style)?.name[locale]} · {x.lead[locale]}</span>
              </button>
            </div>
          ))}
        </div>
      </>}

      {step === 'trace' && <TraceRoom onDone={corners => { try { setSpec({ ...specFromTrace(name, corners.pts, corners.scale, spec.ceiling), name }); setStep('cells'); } catch (e) { toast({ text: tt((e as Error).message), tone: 'danger' }); } }} />}

      {step === 'brief' && <BriefRoom name={name} kind={settings?.kind} size={size} busy={busy} onBuild={x => { void useInspiration(x, false); }} />}

      {step === 'use' && <UseRoom tool={tool} own={settings?.plan} onDone={onClose} />}
    </Dialog>
  );
}

// ---------- trace a plan picture (feature 4) ----------
type Pt2 = [number, number];
/** Load a picture of a plan, click two points of a known length and type it, then click the room's corners in
 *  order (click the first corner again, or press "Use these walls"). The picture stays in this browser tab only. */
function TraceRoom({ onDone }: { onDone(r: { pts: Pt2[]; scale: { a: Pt2; b: Pt2; mm: number } }): void }) {
  const { t } = useShell();
  const [img, setImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const [scale, setScale] = useState<Pt2[]>([]);
  const [mm, setMm] = useState('');
  const [pts, setPts] = useState<Pt2[]>([]);
  const load = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => { setImg({ url, w: im.naturalWidth, h: im.naturalHeight }); setScale([]); setPts([]); };
    im.onerror = () => URL.revokeObjectURL(url);
    im.src = url;
  };
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url); }, [img]);   // the old picture goes on change and close
  const scaled = scale.length === 2 && Number(mm) > 0;
  const finish = (p = pts) => { if (scaled && p.length >= 3) onDone({ pts: p, scale: { a: scale[0], b: scale[1], mm: Number(mm) * 10 } }); };
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget, m = svg.getScreenCTM(); if (!m || !img) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()), p: Pt2 = [Math.round(q.x), Math.round(q.y)];
    if (scale.length < 2) { setScale([...scale, p]); return; }
    if (!scaled) return;
    const r = Math.max(img.w, img.h) / 80;
    if (pts.length >= 3 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < r) { finish(); return; }
    setPts([...pts, p]);
  };
  const r = img ? Math.max(img.w, img.h) / 160 : 4;
  return (
    <div className="sh-rs-trace">
      <p className="ds-hint">{!img ? t('room.trace.load') : scale.length < 2 ? t('room.trace.scale') : !scaled ? t('room.trace.length') : t('room.trace.corners')}</p>
      <div className="ds-row">
        <input type="file" accept="image/*" aria-label={t('room.trace.file')} onChange={e => load(e.target.files?.[0])} data-testid="room-trace-file" />
        {scale.length === 2 && <Input label={t('room.trace.mm')} type="number" suffix="cm" value={mm} onChange={e => setMm(e.target.value)} data-testid="room-trace-mm" />}
        <Button size="sm" disabled={!pts.length && !scale.length} onClick={() => (pts.length ? setPts(pts.slice(0, -1)) : setScale(scale.slice(0, -1)))}>{t('room.trace.undo')}</Button>
        <Button size="sm" variant="primary" disabled={!scaled || pts.length < 3} onClick={() => finish()} data-testid="room-trace-done">{t('room.trace.done')}</Button>
      </div>
      {img && (
        <svg className="sh-rs-trace__pic" viewBox={`0 0 ${img.w} ${img.h}`} role="img" aria-label={t('room.trace.pic')} onClick={click}>
          <image href={img.url} width={img.w} height={img.h} />
          {scale.length > 0 && <polyline points={scale.map(p => p.join(',')).join(' ')} fill="none" stroke="var(--warning-fg)" strokeWidth={r / 2} />}
          {scale.map((p, i) => <circle key={`s${i}`} cx={p[0]} cy={p[1]} r={r} fill="var(--warning-fg)" />)}
          {pts.length > 0 && <polyline points={pts.map(p => p.join(',')).join(' ')} fill="rgba(0,0,0,.08)" stroke="var(--accent)" strokeWidth={r / 2} />}
          {pts.map((p, i) => <circle key={`p${i}`} cx={p[0]} cy={p[1]} r={r} fill="var(--accent)" />)}
        </svg>
      )}
    </div>
  );
}

// ---------- the wall table (feature 1): length, angle, height, thickness per wall ----------
/** Editing a length or an angle turns the room into a custom shape; the last wall closes the outline (shown as auto).
 *  Height and thickness are per wall; empty = the room's ceiling / the 12 cm partition. */
function WallTable({ spec, onChange }: { spec: RoomSpec; onChange(s: RoomSpec): void }) {
  const { t } = useShell();
  const tt = (k: string, v?: Record<string, string | number>) => t(k as StringKey, v);
  const turns = turnsOf(spec), n = turns.length, errs = validateSpec(spec);
  const cm = (mm: number) => String(Math.round(mm / 10));
  const prop = (i: number, k: 'height' | 'thickness', v: string) => {
    const props = Array.from({ length: n }, (_, j) => spec.wallProps?.[j] ?? null);
    const cur = { ...(props[i] ?? {}) }; const x = Number(v);
    if (v.trim() === '' || !Number.isFinite(x)) delete cur[k]; else cur[k] = Math.round(x * 10);
    props[i] = Object.keys(cur).length ? cur : null;
    onChange({ ...spec, wallProps: props.some(Boolean) ? props : undefined });
  };
  const cell = (label: string, value: string, on: (v: string) => void, opts: { auto?: boolean; suffix: string; placeholder?: string; testid: string }) => (
    <Input label={label} hideLabel type="number" inputMode="decimal" suffix={opts.suffix} value={value} placeholder={opts.placeholder} disabled={opts.auto} data-testid={opts.testid}
      onChange={e => on(e.target.value)} />
  );
  return <>
    <table className="sh-rs-walls" data-testid="room-walls">
      <caption className="ds-sr">{t('room.wallsTitle')}</caption>
      <thead><tr><th scope="col">{t('room.wallCol')}</th><th scope="col">{t('room.lengthCol')}</th><th scope="col">{tt('room.angleCol')}</th><th scope="col">{tt('room.heightCol')}</th><th scope="col">{tt('room.thickCol')}</th></tr></thead>
      <tbody>{turns.map((w, i) => {
        const L = wallLetter(i), auto = i === n - 1;   // the last wall closes the outline
        const angleAuto = i >= n - 2;                  // both corners of the closing wall follow from the others
        return (
          <tr key={L}>
            <th scope="row">{L}{spec.door?.wall === i ? ' 🚪' : ''}{spec.window?.wall === i ? ' ▭' : ''}</th>
            <td>{cell(tt('room.f.wallLen', { w: L }), cm(w.len), v => { const x = Number(v); if (Number.isFinite(x) && x > 0) onChange(setTurn(spec, i, { len: Math.round(x * 10) })); }, { auto, suffix: 'cm', testid: `room-wall-len-${L}` })}</td>
            <td>{cell(tt('room.f.wallAngle', { w: L }), String(Math.round(w.angle * 10) / 10), v => { const x = Number(v); if (Number.isFinite(x) && x > 0 && x < 360) onChange(setTurn(spec, i, { angle: x })); }, { auto: angleAuto, suffix: '°', testid: `room-wall-angle-${L}` })}</td>
            <td>{cell(tt('room.f.wallHeight', { w: L }), spec.wallProps?.[i]?.height !== undefined ? cm(spec.wallProps[i]!.height!) : '', v => prop(i, 'height', v), { suffix: 'cm', placeholder: cm(spec.ceiling + 250), testid: `room-wall-h-${L}` })}</td>
            <td>{cell(tt('room.f.wallThick', { w: L }), spec.wallProps?.[i]?.thickness !== undefined ? cm(spec.wallProps[i]!.thickness!) : '', v => prop(i, 'thickness', v), { suffix: 'cm', placeholder: cm(ROOM_WALL.thickness), testid: `room-wall-t-${L}` })}</td>
          </tr>
        );
      })}</tbody>
    </table>
    {(errs.turns || errs.wallProps) && <Banner tone="warning" glyph="⚠">{[errs.turns, errs.wallProps].filter(Boolean).map(k => tt(k!)).join(' ')}</Banner>}
    <p className="ds-hint">{tt('room.wallsHint')}</p>
  </>;
}

// ---------- sizes in cells, or as YAML ----------
function SpecEditor({ spec, onChange }: { spec: RoomSpec; onChange(s: RoomSpec): void }) {
  const { t } = useShell();
  const tt = (k: string, v?: Record<string, string | number>) => t(k as StringKey, v);
  const [view, setView] = useState<'cells' | 'yaml'>('cells');
  const [text, setText] = useState('');
  const [textErr, setTextErr] = useState<string | null>(null);
  const errs = validateSpec(spec);
  const walls = wallsOf(spec);
  const wallOpts = walls.map((w, i) => ({ value: String(i), label: tt('room.f.wallN', { w: w.letter }) }));
  const cm = (mm: number) => String(Math.round(mm / 10));
  const set = (patch: Partial<RoomSpec>) => onChange({ ...spec, ...patch });
  const num = (label: string, key: 'width' | 'length' | 'cutW' | 'cutL' | 'ceiling') => (
    <Input label={label} type="number" inputMode="decimal" min={0} step={1} suffix="cm" value={cm(spec[key])} data-testid={`room-f-${key}`}
      error={errs[key] ? tt(errs[key]!) : undefined} onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ [key]: Math.round(v * 10) } as Partial<RoomSpec>); }} />
  );
  const toYaml = () => { setText(yamlDump(specToDoc(spec), { lineWidth: 100, flowLevel: 1 })); setTextErr(null); };
  const fromYaml = (v: string) => {
    setText(v);
    try { onChange(docToSpec(yamlLoad(v), spec)); setTextErr(null); } catch (e) { setTextErr(tt((e as Error).message.startsWith('room.') ? (e as Error).message : 'room.err.yaml')); }
  };
  const fitWall = (i: number) => Math.min(Math.max(0, i), walls.length - 1);

  return (
    <div className="sh-rs-spec">
      <div className="sh-rs-spec__form">
        <Segmented<'cells' | 'yaml'> label={t('room.view')} value={view} onChange={v => { if (v === 'yaml') toYaml(); setView(v); }}
          options={[{ value: 'cells', label: t('room.view.cells') }, { value: 'yaml', label: t('room.view.yaml') }]} />
        {view === 'cells' ? (
          <div className="sh-rs-cells" data-testid="room-cells">
            <Input label={t('room.f.name')} value={spec.name} onChange={e => set({ name: e.target.value })} />
            <Select label={t('room.f.shape')} value={spec.shape} onChange={v => {
              const sh = v as ShapeId; if (sh === 'custom') return;
              const d = defaultSpec(spec.name, sh, [spec.width, spec.length], spec.ceiling);
              onChange({ ...d, door: spec.door && d.door, window: spec.window && d.window, ...(spec.wallProps && wallsOf(d).length === wallsOf(spec).length ? { wallProps: spec.wallProps } : {}) });
            }} options={[...SHAPES, ...(spec.shape === 'custom' ? ['custom' as const] : [])].map(sh => ({ value: sh, label: tt(`room.shape.${sh}`) }))} />
            {spec.shape !== 'custom' && <div className="sh-rs-cells__row">{num(t('room.f.width'), 'width')}{num(t('room.f.length'), 'length')}</div>}
            {spec.shape !== 'custom' && SHAPE_CUTS[spec.shape].length > 0 && <div className="sh-rs-cells__row">
              {SHAPE_CUTS[spec.shape].includes('cutW') && num(t('room.f.cutW'), 'cutW')}
              {SHAPE_CUTS[spec.shape].includes('cutL') && num(t('room.f.cutL'), 'cutL')}
            </div>}
            {num(t('room.f.ceiling'), 'ceiling')}
            <fieldset className="sh-rs-cells__open"><legend>{t('room.f.door')}</legend>
              <Select label={t('room.f.onWall')} value={spec.door ? String(spec.door.wall) : ''} placeholder={t('room.f.none')} options={wallOpts}
                onChange={v => set({ door: v === '' ? null : { wall: fitWall(Number(v)), width: spec.door?.width ?? 900 } })} />
              {spec.door && <Input label={t('room.f.openWidth')} type="number" suffix="cm" value={cm(spec.door.width)} error={errs.door ? tt(errs.door) : undefined}
                onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && spec.door) set({ door: { ...spec.door, width: Math.round(v * 10) } }); }} />}
            </fieldset>
            <fieldset className="sh-rs-cells__open"><legend>{t('room.f.window')}</legend>
              <Select label={t('room.f.onWall')} value={spec.window ? String(spec.window.wall) : ''} placeholder={t('room.f.none')} options={wallOpts}
                onChange={v => set({ window: v === '' ? null : { wall: fitWall(Number(v)), width: spec.window?.width ?? 1200, sill: spec.window?.sill ?? 900 } })} />
              {spec.window && <>
                <Input label={t('room.f.openWidth')} type="number" suffix="cm" value={cm(spec.window.width)} error={errs.window ? tt(errs.window) : undefined}
                  onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && spec.window) set({ window: { ...spec.window, width: Math.round(v * 10) } }); }} />
                <Input label={t('room.f.sill')} type="number" suffix="cm" value={cm(spec.window.sill)}
                  onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && spec.window) set({ window: { ...spec.window, sill: Math.round(v * 10) } }); }} />
              </>}
            </fieldset>
          </div>
        ) : (
          <div className="sh-rs-yaml">
            <TextArea label={t('room.view.yaml')} hideLabel rows={14} spellCheck={false} value={text} onChange={e => fromYaml(e.target.value)} data-testid="room-yaml" className="sh-rs-yaml__text" />
            {textErr ? <Banner tone="danger" glyph="✕">{textErr}</Banner> : <p className="ds-hint">{t('room.yamlHint')}</p>}
            {Object.values(errs).length > 0 && !textErr && <Banner tone="warning" glyph="⚠">{[...new Set(Object.values(errs))].map(k => tt(k!)).join(' ')}</Banner>}
          </div>
        )}
      </div>
      <div className="sh-rs-spec__side">
        <ShapePreview spec={spec} w={380} h={290} />
        <p className="sh-rs-area">{t('room.area', { a: area_m2(spec).toFixed(2) })}</p>
        <WallTable spec={spec} onChange={onChange} />
      </div>
    </div>
  );
}

/** The outline scaled into a box, walls lettered, door and window marked on their walls. */
function ShapePreview({ spec, w, h, plain }: { spec: RoomSpec; w: number; h: number; plain?: boolean }) {
  const { t } = useShell();
  const bad = Object.keys(validateSpec(spec)).some(k => ['width', 'length', 'cutW', 'cutL'].includes(k));
  const o = bad ? outline({ ...spec, shape: 'rect' }) : outline(spec);
  const pad = plain ? 10 : 28;
  const xs = o.map(p => p[0]), ys = o.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), sw = Math.max(...xs) - minX || 1, sh = Math.max(...ys) - minY || 1;
  const k = Math.min((w - 2 * pad) / sw, (h - 2 * pad) / sh);
  const ox = (w - sw * k) / 2, oy = (h - sh * k) / 2;
  const P = (p: [number, number]) => [ox + (p[0] - minX) * k, oy + (p[1] - minY) * k] as const;
  const pts = o.map(P);
  const mark = (wall: number, width: number, cls: string): ReactNode => {
    const a = o[wall], b = o[(wall + 1) % o.length]; if (!a || !b) return null;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), f0 = Math.max(0, (L - width) / 2 / L), f1 = Math.min(1, (L + width) / 2 / L);
    const p0 = P([a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0]), p1 = P([a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1]);
    return <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} className={cls} />;
  };
  return (
    <svg className={cx('sh-rs-preview', plain && 'is-plain')} width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('room.preview')}>
      <polygon points={pts.map(p => p.join(',')).join(' ')} className="sh-rs-preview__room" />
      {!plain && !bad && spec.door && mark(spec.door.wall, spec.door.width, 'sh-rs-preview__door')}
      {!plain && !bad && spec.window && mark(spec.window.wall, spec.window.width, 'sh-rs-preview__window')}
      {!plain && pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1;
        return <text key={i} x={mx + (dy / d) * 14} y={my - (dx / d) * 14 + 4} textAnchor="middle" className="sh-rs-preview__letter">{wallLetter(i)}</text>;
      })}
    </svg>
  );
}

// ---------- use a room you already have ----------
function UseRoom({ tool, own, onDone }: { tool: string; own?: string; onDone(): void }) {
  const { t, snap, runtime, registry } = useShell();
  const toast = useToast();
  const state = snap.current!;
  const join = !!own && !planIsEmpty(state, own);
  // joining goes onto the house, never onto another room's own walls
  const owns = useMemo(() => new Set(Object.values(state.components).map(c => roomSettingsOf(c.component.settings)?.plan).filter(Boolean)), [state]);
  const rooms = useMemo(() => roomsOf(state, snap.outputs, registry).filter(r => r.component !== own && r.component !== tool && (!join || !owns.has(r.urn.split('#')[0].split('/').pop()))), [state, snap.outputs, registry, own, tool, join, owns]);
  if (!rooms.length) return join ? <OtherHouses tool={tool} onDone={onDone} /> : <p className="ds-hint" data-testid="room-use-none">{t('room.useNone')}</p>;
  // the room already has walls of its own (join, above): "Join the house" moves its things onto the chosen room and
  // bins the own walls (owner rule 2026-12-12: nothing is drawn twice)
  const pick = async (r: (typeof rooms)[number]) => {
    try {
      const item = state.components[r.component]?.component.name ?? r.component;
      const room = state.components[tool]?.component.name ?? tool;
      const src = { component: r.component, port: r.port, urn: r.urn, id: r.id };
      if (join) {
        for (const c of Object.values(state.components)) await registry.get(c.component.type.id)?.loadCommands?.();
        const plan = planJoinHouse(state, snap.outputs as never, registry, tool, src);
        const text = t('room.join.done', { room, source: `${r.name} (${item})` }) + (plan.height ? ` ${t('room.join.height', { to: plan.height.to, from: plan.height.from ?? '–' })}` : '')
          + (plan.openingsAdded.length ? ` ${t('room.join.openings', { list: plan.openingsAdded.join(', ') })}` : '');
        const go = () => { runtime.transact(text, plan.commands as never); toast({ text, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); onDone(); };
        // #881: doors or windows that fit no house wall would go to the bin with the own walls – ask first
        if (plan.openingsLost.length) { toast({ text: t('room.join.lost', { list: plan.openingsLost.join(', ') }), tone: 'warning', action: { label: t('room.join.anyway'), onClick: go } }); return; }
        go();
        return;
      }
      const text = t('room.linked', { room, source: `${r.name} (${item})` });
      runtime.transact(text, planUseRoom(state, registry, tool, src) as never);
      toast({ text, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      onDone();
    } catch (e) { const m = (e as Error).message; toast({ text: m.startsWith('room.join.') ? t(m as StringKey) : m, tone: 'danger' }); }
  };
  return (<>
    {join && <p className="ds-hint" data-testid="room-join-lead">{t('room.join.lead')}</p>}
    <div className="sh-rs-use" role="list">
      {rooms.map(r => (
        <div key={`${r.component}:${r.id}`} role="listitem">
          <button type="button" className="sh-rs-use__room" data-testid={`room-use-${r.id}`} onClick={() => { void pick(r); }}>
            <Icon d="M4 4h16v16H4z" size={18} />
            <span><strong>{r.name}</strong> <span className="ds-muted">{r.id} · {t('room.useIn', { item: state.components[r.component]?.component.name ?? r.component })}</span></span>
          </button>
        </div>
      ))}
    </div>
  </>);
}

// ---------- the house is in another workspace ----------
/** A room started in a workspace of its own joins a house kept in another workspace: its items are copied there
 *  (bring.ts), then joined onto the house room; this workspace is left as it is (the toast says it can be deleted). */
function OtherHouses({ tool, onDone }: { tool: string; onDone(): void }) {
  const { t, snap, runtime, registry, navigate } = useShell();
  const toast = useToast();
  const src = snap.current!;
  const [ws, setWs] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ ws: string; rooms: ReturnType<typeof roomsOf> } | null>(null);
  const others = snap.workspaces.filter(w => w.id !== src.workspace.id && w.kind === 'house');
  useEffect(() => {
    if (!ws) { setFound(null); return; }
    let live = true;
    void runtime.readWorkspace(ws).then(r => {
      if (live) void import('./bring').then(m => { if (live) setFound({ ws, rooms: m.houseRoomsOf(r.state, r.outputs, registry) }); });
    }).catch(e => { if (live && (e as Error).name !== 'AbortError') toast({ text: (e as Error).message, tone: 'danger' }); });
    return () => { live = false; };
  }, [ws]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!others.length) return <p className="ds-hint" data-testid="room-use-none">{t('room.useNone')}</p>;
  const pick = async (r: ReturnType<typeof roomsOf>[number]) => {
    setBusy(true);
    try {
      const from = src.workspace.name, room = src.components[tool]?.component.name ?? tool;
      const { planBringRoom } = await import('./bring');
      let broughtTool = tool;
      await runtime.openWorkspace(ws);
      let bringId = '';
      try {
        const target = runtime.getSnapshot().current!;
        for (const c of [...Object.values(src.components), ...Object.values(target.components)]) await registry.get(c.component.type.id)?.loadCommands?.();
        const bring = planBringRoom(src, target, tool);
        bringId = runtime.transact(t('room.join.bring', { room, from }), bring.commands as never);
        await runtime.idle();
        const join = planJoinHouse(runtime.getSnapshot().current!, runtime.getSnapshot().outputs as never, registry, bring.tool, { component: r.component, port: r.port, urn: r.urn, id: r.id });
        runtime.transact(t('room.join.done', { room, source: r.name }), join.commands as never);
        broughtTool = bring.tool;
      } catch (e) {
        // anything refused after the switch takes the copy back out and returns to the room: nothing is kept twice
        if (bringId && runtime.getSnapshot().undo.at(-1)?.id === bringId) { runtime.undo(); await runtime.idle(); }
        await runtime.openWorkspace(src.workspace.id);
        throw e;
      }
      const text = t('room.join.done', { room, source: r.name });
      toast({ text: `${text}. ${t('room.join.oldWs', { from })}` });
      onDone();
      navigate(R.component(ws, broughtTool));
    } catch (e) { const m = (e as Error).message; toast({ text: m.startsWith('room.join.') ? t(m as StringKey) : m, tone: 'danger' }); }
    finally { setBusy(false); }
  };
  return (<>
    <p className="ds-hint" data-testid="room-join-other">{t('room.join.otherLead')}</p>
    <Select label={t('room.join.otherWs')} value={ws} onChange={setWs} placeholder="—" options={others.map(w => ({ value: w.id, label: w.name }))} />
    {found?.ws === ws && !found.rooms.length && <p className="ds-hint" data-testid="room-join-other-none">{t('room.join.otherNone')}</p>}
    {found?.ws === ws && <div className="sh-rs-use" role="list">
      {found.rooms.map(r => (
        <div key={`${r.component}:${r.id}`} role="listitem">
          <button type="button" className="sh-rs-use__room" disabled={busy} data-testid={`room-join-other-${r.id}`} onClick={() => { void pick(r); }}>
            <Icon d="M4 4h16v16H4z" size={18} />
            <span><strong>{r.name}</strong> <span className="ds-muted">{r.id}</span></span>
          </button>
        </div>
      ))}
    </div>}
  </>);
}

