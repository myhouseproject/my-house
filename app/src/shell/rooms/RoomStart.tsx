// Start view of a room on its own floor (owner request 2026-12-10). Four ways in, like a planner app: pick a shape,
// type the sizes in cells (also as YAML text), draw the walls, or use a room you already have (a floor plan or the
// 3D model of this workspace). Shapes and sizes become walls, one room, a door and a window on the room's own floor
// plan in ONE changeset (one undo step). Finished rooms for inspiration are a placeholder for later.
// Lazy chunk: opened from the room's editor (EditorHost dialog 'room').
import { useMemo, useState, type ReactNode } from 'react';
import { dump as yamlDump, load as yamlLoad } from 'js-yaml';
import { Banner, Button, Dialog, I, Icon, Input, Segmented, Select, TextArea, cx, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { bindUndo } from '../undoBind';
import { roomsOf } from '../typeTemplates';
import type { StringKey } from '../i18n';
import { roomKind } from './kinds';
import { planIsEmpty, planUseRoom, roomSettingsOf } from './plan';
import { SHAPES, SHAPE_CUTS, area_m2, defaultSpec, docToSpec, outline, specCommands, specToDoc, validateSpec, wallLetter, wallsOf, type RoomSpec, type ShapeId } from './shapes';

type Step = 'choose' | 'shape' | 'cells' | 'use';

export function RoomStart({ tool, onClose }: { tool: string; onClose(): void }) {
  const { t, snap, runtime, registry, navigate } = useShell();
  const toast = useToast();
  const state = snap.current!;
  const lc = state.components[tool];
  const settings = roomSettingsOf(lc?.component.settings);
  const kind = roomKind(settings?.kind ?? '');
  const name = lc?.component.name ?? '';
  const size: [number, number] = kind?.size ?? [4000, 3500];
  const [step, setStep] = useState<Step>('choose');
  const [spec, setSpec] = useState<RoomSpec>(() => defaultSpec(name, 'rect', size));
  const [busy, setBusy] = useState(false);
  const ws = state.workspace.id;
  const tt = (k: string, v?: Record<string, string | number>) => t(k as StringKey, v);
  /** Shapes and sizes build on the room's own floor only while nothing is drawn there. */
  const canBuild = !!settings?.plan && planIsEmpty(state, settings.plan);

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

  const options: { id: Step | 'draw' | 'inspire'; icon: string; title: string; text: string; disabled?: boolean }[] = [
    { id: 'shape', icon: 'M4 4h10v6h6v10H4z', title: t('room.opt.shape'), text: t('room.opt.shapeD'), disabled: !canBuild },
    { id: 'cells', icon: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14', title: t('room.opt.cells'), text: t('room.opt.cellsD'), disabled: !canBuild },
    { id: 'draw', icon: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', title: t('room.opt.draw'), text: t('room.opt.drawD'), disabled: !settings?.plan },
    { id: 'use', icon: 'M3 3h8v8H3zM13 13h8v8h-8zM11 7h6v6', title: t('room.opt.use'), text: t('room.opt.useD') },
    { id: 'inspire', icon: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z', title: t('room.opt.inspire'), text: t('room.opt.inspireD'), disabled: true },
  ];
  const choose = (id: (typeof options)[number]['id']) => {
    if (id === 'draw') { onClose(); if (settings?.plan) navigate(R.component(ws, settings.plan)); return; }
    if (id === 'shape' || id === 'cells' || id === 'use') setStep(id);
  };

  const footer = step === 'choose'
    ? <><span className="ds-grow" /><Button onClick={onClose}>{t('room.later')}</Button></>
    : <><Button variant="ghost" icon={I.chevronLeft} onClick={() => setStep('choose')}>{t('room.back')}</Button><span className="ds-grow" />
      <Button onClick={onClose}>{t('room.later')}</Button>
      {step === 'cells' && <Button variant="primary" loading={busy} disabled={!!Object.keys(validateSpec(spec)).length} onClick={() => { void build(); }} data-testid="room-build">{t('room.build')}</Button>}</>;

  return (
    <Dialog open onClose={onClose} width={960} title={t('room.start.title', { room: name })} closeLabel={t('c.close')} footer={footer}>
      {step === 'choose' && <>
        <p className="ds-hint sh-rs-lead">{t('room.start.lead')}</p>
        {!canBuild && <Banner tone="accent" glyph="ℹ">{settings?.plan ? t('room.hasWalls') : t('room.usesOther')}</Banner>}
        <div className="sh-rs-options" role="list">
          {options.map(o => (
            <div key={o.id} role="listitem">
              <button type="button" className={cx('sh-rs-option', o.id === 'inspire' && 'is-later')} disabled={o.disabled} data-testid={`room-opt-${o.id}`} onClick={() => choose(o.id)}>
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

      {step === 'use' && <UseRoom tool={tool} own={settings?.plan} onDone={onClose} />}
    </Dialog>
  );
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
              const sh = v as ShapeId, d = defaultSpec(spec.name, sh, [spec.width, spec.length], spec.ceiling);
              onChange({ ...d, door: spec.door && d.door, window: spec.window && d.window });
            }} options={SHAPES.map(sh => ({ value: sh, label: tt(`room.shape.${sh}`) }))} />
            <div className="sh-rs-cells__row">{num(t('room.f.width'), 'width')}{num(t('room.f.length'), 'length')}</div>
            {SHAPE_CUTS[spec.shape].length > 0 && <div className="sh-rs-cells__row">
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
        <table className="sh-rs-walls">
          <caption className="ds-sr">{t('room.wallsTitle')}</caption>
          <thead><tr><th scope="col">{t('room.wallCol')}</th><th scope="col">{t('room.lengthCol')}</th></tr></thead>
          <tbody>{walls.map((w, i) => (
            <tr key={w.letter}><th scope="row">{w.letter}</th><td>{(w.length / 10).toFixed(0)} cm{spec.door?.wall === i ? ` · ${t('room.f.door')}` : ''}{spec.window?.wall === i ? ` · ${t('room.f.window')}` : ''}</td></tr>
          ))}</tbody>
        </table>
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
  const rooms = useMemo(() => roomsOf(state, snap.outputs, registry).filter(r => r.component !== own && r.component !== tool), [state, snap.outputs, registry, own, tool]);
  if (!rooms.length) return <p className="ds-hint" data-testid="room-use-none">{t('room.useNone')}</p>;
  const pick = (r: (typeof rooms)[number]) => {
    try {
      const item = state.components[r.component]?.component.name ?? r.component;
      const text = t('room.linked', { room: state.components[tool]?.component.name ?? tool, source: `${r.name} (${item})` });
      runtime.transact(text, planUseRoom(state, registry, tool, { component: r.component, port: r.port, urn: r.urn, id: r.id }) as never);
      toast({ text, action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
      onDone();
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); }
  };
  return (
    <div className="sh-rs-use" role="list">
      {rooms.map(r => (
        <div key={`${r.component}:${r.id}`} role="listitem">
          <button type="button" className="sh-rs-use__room" data-testid={`room-use-${r.id}`} onClick={() => pick(r)}>
            <Icon d="M4 4h16v16H4z" size={18} />
            <span><strong>{r.name}</strong> <span className="ds-muted">{r.id} · {t('room.useIn', { item: state.components[r.component]?.component.name ?? r.component })}</span></span>
          </button>
        </div>
      ))}
    </div>
  );
}
