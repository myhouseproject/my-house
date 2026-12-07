// Project building blocks shared by Home and the project page (Main.dc.html, Project.dc.html): the project summary
// (stages, next step, facts, part states), the part state pill, the facts row, the stage strip, the Next step banner
// and the "New part" menu. Stages are guidance only (flows/stages.ts) – nothing here disables a part.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { ComponentId, LoadedComponent, ProjectState } from '../../core/model';
import { Button, I, Icon, cx, menuKey } from '../../sdk/ui/kit';
import { notify } from '../notify/notify';
import { useShell } from '../context';
import { R } from '../router';
import { downloadBundle } from '../overlays';
import { isEmptyComponent, partsPristine } from '../editor/ModesStrip';
import { STAGE_SETS, currentStage, nextStep, stageStatus, startingPointOf, type NextStep, type StageDef, type StageStatus, type StartingPoint } from '../../flows/stages';
import { projectFacts, writeStageCache, type Facts } from './projectModel';
import { isSourcePart, partState, type PartStateInfo } from '../parts';
import type { StringKey } from '../i18n';

export interface ProjectSummary {
  state: ProjectState;
  starting: StartingPoint;
  stages: StageStatus[];
  current: StageStatus | undefined;
  next: NextStep;
  facts: Facts;
  partStates: Record<ComponentId, PartStateInfo>;
  live: LoadedComponent[];
}

/** Summary of the OPEN project (only the open project is loaded). Writes the per-device stage cache. */
export function useProjectSummary(): ProjectSummary | null {
  const { snap, registry } = useShell();
  const state = snap.current;
  const summary = useMemo(() => {
    if (!state) return null;
    const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
    const empty = new Map<ComponentId, boolean>();
    for (const lc of live) {
      const p = registry.get(lc.component.type.id);
      empty.set(lc.component.id, p ? isEmptyComponent(p, lc, (snap.outputs[lc.component.id] ?? {}) as Record<string, unknown>) : false);
    }
    // a part made automatically from empty parts is not started either (a massing of an empty plan is not "Done")
    for (let changed = true, guard = 0; changed && guard < 20; guard++) {
      changed = false;
      for (const lc of live) {
        const id = lc.component.id, p = registry.get(lc.component.type.id);
        if (empty.get(id) || !p || !lc.component.connectors.length) continue;
        const srcs = lc.component.connectors.map(k => String(k.source.component)).filter(s => !s.includes('/'));
        if (srcs.length && srcs.every(s => empty.get(s)) && partsPristine(p, lc)) { empty.set(id, true); changed = true; }
      }
    }
    const input = {
      state, statuses: snap.statuses, problems: snap.problems,
      isEmpty: (id: ComponentId) => empty.get(id) ?? false,
      isPlanned: (type: string) => !registry.get(type) || registry.get(type)!.manifest.maturity === 'planned',
      isComplete: (id: ComponentId, stage: StageDef) => partCompleteForStage(state.components[id], stage, (snap.outputs[id] ?? {}) as Record<string, unknown>, lc => surfacesTargeted(lc, snap.outputs)),
    };
    const starting = startingPointOf(state);
    const set = STAGE_SETS[starting];
    const stages = stageStatus(input, set);
    const partStates: Record<ComponentId, PartStateInfo> = {};
    for (const lc of live) {
      partStates[lc.component.id] = partState(snap.statuses[lc.component.id], snap.problems, lc.component.id, { empty: empty.get(lc.component.id) ?? false, source: isSourcePart(lc.component.type.id) });
    }
    return { state, starting, stages, current: currentStage(stages), next: nextStep(input, set), facts: projectFacts(state, snap.outputs as never, registry, snap.problems), partStates, live } satisfies ProjectSummary;
  }, [state, snap.statuses, snap.problems, snap.outputs, registry]);
  useEffect(() => {
    if (!summary?.current) return;
    writeStageCache(summary.state.workspace.id, { index: summary.current.index, total: summary.stages.length, label: summary.current.stage.label, toFix: summary.facts.toFix, at: new Date().toISOString(), starting: summary.starting, state: summary.current.state, remarks: summary.current.remarks });
  }, [summary]);
  return summary;
}

/** Surfaces a finishes part works on, read generically from what its `surfaces` connector delivers (element filter and
 *  the part's own room filter applied; reveals left out). */
export function surfacesTargeted(lc: LoadedComponent, outputs: Record<string, Record<string, unknown> | undefined>): string[] {
  const frag = (u: string) => u.split('#').pop() ?? u;
  const room = Object.values(lc.parts as Record<string, unknown>).map(p => (p as { room?: unknown } | null)?.room).find(r => typeof r === 'string') as string | undefined;
  const out: string[] = [];
  for (const k of lc.component.connectors.filter(k => k.target.port === 'surfaces')) {
    const src = String(k.source.component).split('/').pop()!;
    const set = outputs[src]?.[k.source.port] as { surfaces?: { urn: string; room: string; kind: string }[] } | undefined;
    const allowed = k.filter?.kind === 'elements' ? new Set(k.filter.urns.map(frag)) : null;
    for (const sf of set?.surfaces ?? []) {
      if (sf.kind === 'reveal' || (allowed && !allowed.has(frag(sf.urn)))) continue;
      if (room && frag(sf.room) !== frag(room) && sf.room !== room) continue;
      out.push(sf.urn);
    }
  }
  return out;
}

/** "Massing and roof" is not Done while the building model has no roof (the model keeps its roofs in a `roofs`
 *  list of its own part; read generically – the shell never imports a type). Other parts: complete when started. */
export function partCompleteForStage(lc: LoadedComponent | undefined, stage: StageDef, outputs: Record<string, unknown> = {}, targetedSurfaces?: (lc: LoadedComponent) => string[]): boolean {
  if (!lc) return false;
  const type = lc.component.type.id, parts = Object.values(lc.parts as Record<string, unknown>) as Record<string, unknown>[];
  const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  // acceptance-5 N5 (read generically – the shell never imports a type):
  // Floor plan: Done needs walls AND rooms
  if (stage.id === 'plan' && type === 'myhouse.floorplan') return len((outputs.level as { walls?: unknown[] } | undefined)?.walls) > 0 && len((outputs.rooms as { rooms?: unknown[] } | undefined)?.rooms) > 0;
  // Plot: the building is placed (geo-referenced) on an own plot
  if (stage.id === 'plot' && type === 'myhouse.site') return parts.some(p => p && p.geo && Array.isArray(p.parcels) && (p.parcels as { role?: string }[]).some(x => (x.role ?? 'own') === 'own'));
  // Interiors: a room sheet has its room; finishes cover the floor AND the walls of the room (one tiled floor is not Done)
  if (stage.id === 'interiors' && type === 'myhouse.room') return parts.some(p => p && typeof p.room === 'string' && !!p.room);
  if (stage.id === 'interiors' && type === 'myhouse.cladding') {
    // finished = every surface the part targets (its connected surfaces, its room only when it has one) has a finish
    const lay = outputs.layout as { options?: { id: string; active?: boolean }[]; finishes?: { surface: string; option?: string; bands?: { kind: string }[] }[] } | undefined;
    const opt = lay?.options?.find(o => o.active)?.id ?? 'A';
    const frag = (u: string) => u.split('#').pop() ?? u;
    const done = new Set((lay?.finishes ?? []).filter(f => (f.option ?? 'A') === opt && (f.bands ?? []).some(b => b.kind !== 'none')).map(f => frag(f.surface)));
    const targets = targetedSurfaces?.(lc) ?? [];
    return targets.length ? targets.every(u => done.has(frag(u))) : done.size > 0;
  }
  if (stage.id === 'massing' && lc.component.type.id === 'myhouse.model') {
    return Object.values(lc.parts as Record<string, unknown>).some(p => Array.isArray((p as { roofs?: unknown } | null)?.roofs) && (p as { roofs: unknown[] }).roofs.length > 0);
  }
  return true;
}

/** The one display name of a type (its manifest name) – the same in the New part menu, the Parts table, the rail
 *  (shortened, shell/parts.ts railLabel) and as the default name of a new part. */
export function useKindLabel() {
  const { typeName } = useShell();
  return (typeId: string) => typeName(typeId);
}
export const stageLabelKey = (set: StartingPoint, id: string) => `stage.${set}.${id}` as StringKey;

/** Latest change of a project's parts (ISO), for "changed today at 19:42". */
export const lastChanged = (live: LoadedComponent[]) => live.map(c => c.component.lifecycle.modified?.at).filter(Boolean).sort().at(-1) as string | undefined;

// ---------- state pill ----------
const STATE_TONE: Record<PartStateInfo['state'], string> = { 'to-fix': 'warning', 'to-review': 'accent', refreshing: 'accent', 'not-started': 'neutral', 'up-to-date': 'success' };
const STATE_GLYPH: Record<PartStateInfo['state'], string> = { 'to-fix': '⚠', 'to-review': '↻', refreshing: '↻', 'not-started': '○', 'up-to-date': '✓' };
export function partStateText(t: ReturnType<typeof useShell>['t'], s: PartStateInfo): string {
  switch (s.state) {
    case 'to-fix': return t('state.toFix', { n: s.n });
    case 'to-review': return t('state.to-review');
    case 'refreshing': return t('state.refreshing');
    case 'not-started': return t('state.not-started');
    default: return s.loaded ? t('state.loaded') : t('state.up-to-date');
  }
}
/** One plain state per part (shell/parts.ts): word + glyph, never colour alone (spec §2, §12). */
export function PartStatePill({ state }: { state: PartStateInfo | undefined }) {
  const { t } = useShell();
  const s = state ?? { state: 'up-to-date' as const, n: 0 };
  return <span className={`pj-state pj-state--${STATE_TONE[s.state]}`}><span aria-hidden="true" className="pj-state__glyph">{STATE_GLYPH[s.state]}</span>{partStateText(t, s)}</span>;
}

// ---------- facts ----------
export function FactValue({ value, hint }: { value: string | undefined; hint?: string }) {
  const { t } = useShell();
  if (value !== undefined) return <>{value}</>;
  return <><span>{t('fact.none')}</span>{hint && <span className="pj-facts__hint">{hint}</span>}</>;
}
export function remarksText(t: ReturnType<typeof useShell>['t'], n: number) { return n === 1 ? t('fact.remark') : t('fact.remarks', { n }); }
export function ToFixValue({ n }: { n: number }) {
  const { t } = useShell();
  return n ? <span className="pj-warn"><span aria-hidden="true">⚠ </span>{remarksText(t, n)}</span> : <span className="pj-ok"><span aria-hidden="true">✓ </span>{t('fact.noRemarks')}</span>;
}

export function useFactFormat() {
  const { t, locale } = useShell();
  const tag = locale === 'pl' ? 'pl-PL' : 'en-GB';
  return {
    area: (f: Facts) => (f.netArea === undefined ? undefined : `${new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(f.netArea)} m²`),
    rooms: (f: Facts) => (f.rooms === undefined ? undefined : String(f.rooms)),
    cost: (f: Facts) => (f.cost === undefined ? undefined : `${new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(f.cost)} zł`),
    hint: (k: string | undefined) => (k ? t(`fact.hint.${k}` as StringKey) : undefined),
  };
}

// ---------- stage strip ----------
export function stageStateText(t: ReturnType<typeof useShell>['t'], s: StageStatus) {
  return s.state === 'remarks' ? (s.remarks === 1 ? t('stages.state.remark') : t('stages.state.remarks', { n: s.remarks })) : t(`stages.state.${s.state}` as StringKey);
}
/** The current stage in ONE wording for Home, Projects and the project page: "Stage 2 of 6: Floor plan · 1 remark".
 *  The state is the same word the stage strip shows (Done / In progress / Not started / n remarks). */
export function currentStageText(t: ReturnType<typeof useShell>['t'], c: { n: number; m: number; name: string; state?: StageStatus['state']; remarks?: number }): string {
  const state = c.state ? stageStateText(t, { state: c.state, remarks: c.remarks ?? 0 } as StageStatus) : '';
  return `${t('home2.stageOf', { n: c.n, m: c.m })} ${c.name}${state ? ` · ${state}` : ''}`;
}
const STAGE_GLYPH = { done: '✓', remarks: '⚠', progress: '◐', 'not-started': '' } as const;

/** Stage chips: clicking filters the Parts table to that stage (aria-pressed); it never disables anything. */
export function StageStrip({ summary, filter, onFilter }: { summary: ProjectSummary; filter?: string; onFilter(id: string | undefined): void }) {
  const { t } = useShell();
  return (
    <ol className="pj-stages" style={{ gridTemplateColumns: `repeat(${summary.stages.length}, minmax(0, 1fr))` }} data-testid="stage-strip">
      {summary.stages.map(s => {
        const name = t(stageLabelKey(summary.starting, s.stage.id));
        const isCur = summary.current?.stage.id === s.stage.id;
        const st = stageStateText(t, s);
        return (
          <li key={s.stage.id}>
            <button type="button" className={cx('pj-stage', `is-${s.state}`, isCur && 'is-current', filter === s.stage.id && 'is-on')} aria-current={isCur ? 'step' : undefined}
              aria-pressed={filter === s.stage.id} aria-label={t('stages.chip', { n: s.index + 1, name, state: st })} data-stage={s.stage.id}
              onClick={() => onFilter(filter === s.stage.id ? undefined : s.stage.id)}>
              <span className="pj-stage__bar" aria-hidden="true" />
              <strong className="pj-stage__name">{s.index + 1}. {name}</strong>
              <span className={`pj-stage__state pj-stage__state--${s.state}`}>{STAGE_GLYPH[s.state] && <span aria-hidden="true">{STAGE_GLYPH[s.state]} </span>}{st}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Mini progress bar for Home cards: decorative (the text says "Stage n of m"). */
export function StageBars({ index, total, states }: { index: number; total: number; states?: StageStatus['state'][] }) {
  return <span className="pj-bars" aria-hidden="true">{Array.from({ length: total }, (_, i) => <span key={i} className={cx('pj-bars__b', (states ? states[i] === 'done' : i < index) && 'is-done', i === index && 'is-cur')} />)}</span>;
}

// ---------- next step ----------
export interface NextStepView { text: string; primary?: { label: string; run(): void; testId: string }; secondary?: { label: string; run(): void } }

export function useNextStepView(summary: ProjectSummary | null): NextStepView | null {
  const { t, navigate, overlays, runtime } = useShell();
  const kind = useKindLabel();
  if (!summary) return null;
  const ws = summary.state.workspace.id;
  const name = (id: ComponentId) => summary.state.components[id]?.component.name ?? id;
  const n = summary.next;
  const stage = (s: StageStatus) => t(stageLabelKey(summary.starting, s.stage.id));
  switch (n.kind) {
    case 'fix': return {
      text: t('next.fix', { part: name(n.component), message: remarkText(n.problem) }),
      primary: { label: t('next.fixBtn', { part: name(n.component) }), testId: 'next-primary', run: () => navigate(R.component(ws, n.component, { sel: n.problem.urn ? [n.problem.urn] : undefined })) },
      secondary: { label: n.remarks === 2 ? t('next.showBoth') : t('next.showAll', { n: n.remarks }), run: () => navigate(R.component(ws, n.component, { pane: 'check' })) },
    };
    case 'open': return { text: t('next.open', { n: n.stage.index + 1, stage: stage(n.stage), part: name(n.component) }), primary: { label: t('next.openBtn', { part: name(n.component) }), testId: 'next-primary', run: () => navigate(R.component(ws, n.component)) } };
    case 'create': return n.type
      ? { text: t('next.create', { n: n.stage.index + 1, stage: stage(n.stage), kind: kind(n.type).toLowerCase() }), primary: { label: t('next.createBtn', { kind: kind(n.type).toLowerCase() }), testId: 'next-primary', run: () => overlays.openNew({ ws, type: n.type }) } }
      : { text: t('next.createAny', { n: n.stage.index + 1, stage: stage(n.stage) }), primary: { label: t('next.createAnyBtn'), testId: 'next-primary', run: () => overlays.openNew({ ws }) } };
    case 'review': return { text: t('next.review', { part: name(n.component) }), primary: { label: t('next.reviewBtn', { part: name(n.component) }), testId: 'next-primary', run: () => navigate(R.component(ws, n.component)) } };
    default: return { text: t('next.complete'), primary: { label: t('next.completeBtn'), testId: 'next-primary', run: () => void downloadBundle(runtime).then(() => notify({ kind: 'result', text: t('proj.exported') })) } };
  }
}

/** Plain remark text: the rule's hint when the message is a technical engine line ("x › y: compute failed: …"). */
export function remarkText(p: { message: string; hint?: string }): string {
  const technical = /compute failed|›|^[a-z]+\.[a-z]/i.test(p.message);
  if (technical && p.hint) return p.hint;
  return technical ? p.message.replace(/^.*compute failed:\s*/i, '') : p.message;
}

export function NextStepBanner({ view }: { view: NextStepView }) {
  const { t } = useShell();
  return (
    <div className="pj-next" data-testid="next-step">
      <span className="pj-next__text"><strong>{t('next.label')}</strong> {view.text}</span>
      {view.primary && <Button variant="primary" data-testid={view.primary.testId} onClick={view.primary.run}>{view.primary.label}</Button>}
      {view.secondary && <Button onClick={view.secondary.run}>{view.secondary.label}</Button>}
    </div>
  );
}

// ---------- New part menu (10 entries, spec §3.3 / §9) ----------
interface Entry { id: string; type: string }
const ENTRIES: Entry[] = [
  { id: 'floorplan', type: 'myhouse.floorplan' }, { id: 'model', type: 'myhouse.model' }, { id: 'section', type: 'myhouse.section' },
  { id: 'site', type: 'myhouse.site' }, { id: 'room', type: 'myhouse.room' }, { id: 'cladding', type: 'myhouse.cladding' },
  { id: 'schedule', type: 'myhouse.schedule' }, { id: 'costs', type: 'myhouse.costs' }, { id: 'sheet', type: 'myhouse.sheet' },
  { id: 'file', type: 'myhouse.documents' },
];

/** "New part": a menu of the ten kinds; an entry opens the creation sheet with the type chosen (the sheet connects the
 *  new part to what it needs). Planned kinds are marked "Coming later" and cannot be created. */
export function NewPartMenu({ ws }: { ws: string }) {
  const { t, overlays, registry, isPhone, typeName } = useShell();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus();
    const close = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', close); return () => removeEventListener('mousedown', close);
  }, [open]);
  const onKey = (e: ReactKeyboardEvent) => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    // two-column grid: left/right move by one, up/down by a row
    const k = e.key === 'ArrowRight' ? 'ArrowDown' : e.key === 'ArrowLeft' ? 'ArrowUp' : e.key;
    const act = e.key === 'ArrowDown' && !isPhone ? { focus: Math.min(els.length - 1, i + 2) } : e.key === 'ArrowUp' && !isPhone ? { focus: Math.max(0, i - 2) } : menuKey(k, i, els.length);
    if (!act) return;
    if ('focus' in act) { e.preventDefault(); els[act.focus]?.focus(); } else { setOpen(false); btn.current?.focus(); }
  };
  const pick = (type?: string) => { setOpen(false); overlays.openNew({ ws, type }); };
  return (
    <div className="pj-newpart">
      <button ref={btn} type="button" className="ds-btn ds-btn--primary ds-btn--md" aria-haspopup="menu" aria-expanded={open} data-testid="newpart-open" onClick={() => setOpen(o => !o)}>
        <Icon d={I.create} size={18} /><span className="ds-btn__label">{t('newpart.button')}</span></button>
      {open && (
        <div ref={list} role="menu" aria-label={t('newpart.menu')} className="pj-newpart__menu" onKeyDown={onKey}>
          {/* ux-v2 S6e: planned kinds (no editor yet) are hidden, not listed as "Coming later" */}
          {ENTRIES.filter(e => { const m = registry.get(e.type)?.manifest; return !!m && m.maturity !== 'planned'; }).map(e => {
            const later = false;
            return (
              <button key={e.id} type="button" role="menuitem" className="pj-newpart__item" data-testid={`newpart-${e.id}`} aria-disabled={later || undefined}
                onClick={() => { if (!later) pick(e.type); }}>
                <span><strong>{typeName(e.type)}</strong>{later && <span className="pj-newpart__later"> · {t('newpart.later')}</span>}<br />
                  <span className="pj-newpart__d">{t(`newpart.${e.id}.d` as StringKey)}</span></span>
              </button>
            );
          })}
          <button type="button" role="menuitem" className="pj-newpart__item pj-newpart__all" data-testid="newpart-all" onClick={() => pick()}>
            <span><Icon d={I.list} size={16} /> {t('newpart.other')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
