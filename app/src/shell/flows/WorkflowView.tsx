// Workflow view (Fabric: the task-flow canvas above the items list). Tasks drawn as coloured cards in lanes (columns =
// suggested order), logical arrows between them (dashed – NOT data connections), assigned components inside each card,
// per-task status, the next suggested step, "+" = create a recommended component for the task (create + assign + wire
// in one changeset), drop a component on a card to assign it. Phone: a vertical list. Optional: with no workflow the
// view is a one-line invitation, never a gate.
import { useMemo, useRef, useState } from 'react';
import type { ComponentId } from '../../core/model';
import { Banner, Button, Dialog, I, Icon, IconButton, Input, Menu, Pill, Select, Sheet, categoryToken, useToast, type MenuItem } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { TypeIcon } from '../common';
import { R } from '../router';
import {
  TASK_KINDS, TASK_STATE, exportWorkflow, unassignedMatches, fileNameFor, importWorkflow, kindInfo, taskColumns, topoOrder, workflowOps,
  type FlowFormat, type TaskStatus, type WorkflowInstance, type WorkflowSettings,
} from '../../flows';
import { readComponentDrag, setComponentDrag, tr, useWorkflows, DRAG_MIME, type Locale } from './useWorkflows';
import { TaskPanel } from './TaskPanel';
import { WorkflowPickerDialog } from './WorkflowPicker';
import './flows.css';

export interface TaskSelection { flow: string; task: string }
export interface WorkflowViewProps {
  /** Controlled selection (e.g. from the route `?task=flow:task`); uncontrolled when omitted. */
  selected?: TaskSelection;
  /** Called when a task is selected / cleared – the components list filters by it. */
  onSelect?(sel: TaskSelection | undefined): void;
  onOpenComponent?(id: ComponentId): void;
  /** Show the task panel beside the lane when a task is selected (default true). */
  showPanel?: boolean;
}

const CW = 212, CH = 140, GX = 44, GY = 14;

function useLayout(inst: WorkflowInstance | undefined) {
  return useMemo(() => {
    if (!inst) return { pos: {} as Record<string, { x: number; y: number }>, w: 0, h: 0 };
    const col = taskColumns(inst.def);
    const rows: Record<number, string[]> = {};
    for (const id of topoOrder(inst.def)) (rows[col[id]] ??= []).push(id);
    const pos: Record<string, { x: number; y: number }> = {};
    let maxR = 0;
    for (const [c, ids] of Object.entries(rows)) { ids.forEach((id, r) => { pos[id] = { x: Number(c) * (CW + GX), y: r * (CH + GY) }; }); maxR = Math.max(maxR, ids.length); }
    const cols = Object.keys(rows).length;
    return { pos, w: Math.max(0, cols * (CW + GX) - GX), h: Math.max(0, maxR * (CH + GY) - GY) };
  }, [inst]);
}

function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WorkflowView({ selected: selIn, onSelect, onOpenComponent, showPanel = true }: WorkflowViewProps) {
  const { locale: loc, snap, navigate, isPhone, typeName, registry } = useShell();
  const isPlannedType = (ty: string) => registry.get(ty)?.manifest.maturity === 'planned';
  const locale = loc as Locale;
  const api = useWorkflows();
  const toast = useToast();
  const { wf, statuses, edit, createForTask } = api;
  const [selLocal, setSelLocal] = useState<TaskSelection | undefined>();
  const sel = onSelect ? selIn : selLocal;
  const select = (s: TaskSelection | undefined) => { if (onSelect) onSelect(s); else setSelLocal(s); };
  const [viewFlow, setViewFlow] = useState<string | undefined>();
  const inst = wf.flows.find(f => f.id === (sel?.flow ?? viewFlow ?? wf.active)) ?? wf.flows[0];
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('myhouse.flows.collapsed') === '1'; } catch { return false; } });
  const setColl = (v: boolean) => { setCollapsed(v); try { localStorage.setItem('myhouse.flows.collapsed', v ? '1' : '0'); } catch { /* private mode */ } };
  const [dialog, setDialog] = useState<null | 'add' | 'saveAs' | 'rename' | 'remove'>(null);
  const [text, setText] = useState('');
  const [dropOn, setDropOn] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const layout = useLayout(inst);
  if (!snap.current) return null;
  const ws = snap.current.workspace.id;
  const comps = snap.current.components;
  const live = Object.values(comps).filter(c => !c.component.lifecycle.deleted);
  const open = (id: string) => (onOpenComponent ? onOpenComponent(id) : navigate(R.component(ws, id)));

  const dialogs = (
    <>
      <WorkflowPickerDialog open={dialog === 'add'} onClose={() => setDialog(null)} onAdded={id => { setViewFlow(id); setColl(false); }} />
      <Dialog open={dialog === 'saveAs'} onClose={() => setDialog(null)} title={tr(locale, 'saveAs')} closeLabel={tr(locale, 'close')}
        footer={<><Button onClick={() => setDialog(null)}>{tr(locale, 'cancel')}</Button><Button variant="primary" disabled={!text.trim()} onClick={() => { const p = api.saveAsFlow(text); if (p) { setViewFlow(p.flowId); setDialog(null); setColl(false); } }}>{tr(locale, 'save')}</Button></>}>
        <form className="fl-dialogbody" onSubmit={e => { e.preventDefault(); const p = text.trim() && api.saveAsFlow(text); if (p) { setViewFlow(p.flowId); setDialog(null); } }}>
          <p className="ds-hint fl-nomargin">{tr(locale, 'saveAsLead')}</p>
          <Input label={tr(locale, 'name')} value={text} onChange={e => setText(e.target.value)} data-autofocus />
        </form>
      </Dialog>
      {inst && <Dialog open={dialog === 'rename'} onClose={() => setDialog(null)} title={tr(locale, 'rename')} closeLabel={tr(locale, 'close')}
        footer={<><Button onClick={() => setDialog(null)}>{tr(locale, 'cancel')}</Button><Button variant="primary" disabled={!text.trim()} onClick={() => { if (edit(tr(locale, 'rename'), w => workflowOps.rename(w, inst.id, text.trim()))) setDialog(null); }}>{tr(locale, 'save')}</Button></>}>
        <form onSubmit={e => { e.preventDefault(); if (text.trim() && edit(tr(locale, 'rename'), w => workflowOps.rename(w, inst.id, text.trim()))) setDialog(null); }}>
          <Input label={tr(locale, 'name')} value={text} onChange={e => setText(e.target.value)} data-autofocus />
        </form>
      </Dialog>}
      {inst && <Dialog open={dialog === 'remove'} onClose={() => setDialog(null)} title={`${tr(locale, 'remove')}: ${inst.def.name[locale]}`} closeLabel={tr(locale, 'close')}
        footer={<><Button onClick={() => setDialog(null)}>{tr(locale, 'cancel')}</Button><Button variant="danger" onClick={() => { if (edit(tr(locale, 'remove'), w => workflowOps.remove(w, inst.id))) { select(undefined); setViewFlow(undefined); setDialog(null); } }}>{tr(locale, 'remove')}</Button></>}>
        <p className="fl-nomargin">{tr(locale, 'removeHint')}</p>
      </Dialog>}
      <input ref={fileRef} type="file" accept=".yaml,.yml,.json,application/json,text/yaml" hidden onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        try { const def = importWorkflow(await f.text()); const p = api.applyFlow(def, { mode: 'new' }); if (p) setViewFlow(p.flowId); }
        catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
      }} />
    </>
  );

  // ---------- no workflow: one quiet line, never a gate ----------
  if (!inst) {
    return (
      <section className="fl-empty" aria-label={tr(locale, 'flows')}>
        <span className="ds-hint ds-grow">{tr(locale, 'optional')}</span>
        <Button size="sm" icon={I.create} onClick={() => setDialog('add')}>{tr(locale, 'add')}</Button>
        {live.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setText(locale === 'pl' ? 'Mój przepływ' : 'My workflow'); setDialog('saveAs'); }}>{tr(locale, 'saveAs')}</Button>}
        <Button size="sm" variant="ghost" icon={I.upload} onClick={() => fileRef.current?.click()}>{tr(locale, 'import')}</Button>
        {dialogs}
      </section>
    );
  }

  const st = statuses[inst.id] ?? {};
  const next = api.next(inst);
  const taskName = (id: string) => inst.def.tasks.find(t => t.id === id)?.name[locale] ?? id;
  const compName = (id: string) => comps[id]?.component.name ?? id;
  const exportAs = (f: FlowFormat) => download(exportWorkflow(inst.def, f), fileNameFor(inst.def, f), f === 'json' ? 'application/json' : 'text/yaml');
  const moreItems: MenuItem[] = [
    { id: 'add', label: tr(locale, 'add'), icon: I.create, onSelect: () => setDialog('add') },
    { id: 'save', label: tr(locale, 'saveAs'), icon: I.copy, disabled: !live.length, onSelect: () => { setText(locale === 'pl' ? 'Mój przepływ' : 'My workflow'); setDialog('saveAs'); } },
    { id: 's1', label: '', separator: true },
    { id: 'rename', label: tr(locale, 'rename'), icon: I.edit, onSelect: () => { setText(inst.def.name[locale]); setDialog('rename'); } },
    { id: 'yaml', label: tr(locale, 'exportYaml'), icon: I.download, onSelect: () => exportAs('yaml') },
    { id: 'json', label: tr(locale, 'exportJson'), icon: I.download, onSelect: () => exportAs('json') },
    { id: 'import', label: tr(locale, 'import'), icon: I.upload, onSelect: () => fileRef.current?.click() },
    { id: 's2', label: '', separator: true },
    { id: 'remove', label: tr(locale, 'remove'), icon: I.trash, danger: true, onSelect: () => setDialog('remove') },
  ];
  const addTaskItems: MenuItem[] = TASK_KINDS.map(k => ({ id: k.id, label: `${k.glyph}  ${k.label[locale]}`, onSelect: () => {
    let newId = '';
    if (edit(tr(locale, 'addTask'), w => { const r = workflowOps.addTask(w, inst.id, k.id); newId = r.taskId; return r.wf; })) select({ flow: inst.id, task: newId });
  } }));

  const nextLine = (() => {
    const v = (task: string, c?: string, type?: string) => ({ task: taskName(task), c: c ? compName(c) : '', type: type ? typeName(type) : '' });
    switch (next.kind) {
      case 'create': return { text: next.type ? tr(locale, 'nextCreate', v(next.task, undefined, next.type)) : tr(locale, 'nextCreateAny', v(next.task)),
        action: next.type ? <Button size="sm" variant="primary" icon={I.create} data-next="create" onClick={() => createForTask(inst.id, next.task, next.type!)}>{tr(locale, 'create')}</Button>
          : <Button size="sm" onClick={() => select({ flow: inst.id, task: next.task })}>{tr(locale, 'open')}</Button> };
      case 'assign': return { text: tr(locale, 'nextAssign', v(next.task, next.component)),
        action: <Button size="sm" variant="primary" icon={I.link} data-next="assign" onClick={() => edit(tr(locale, 'assign'), w => workflowOps.assign(w, inst.id, [next.component], next.task))}>{tr(locale, 'assignNow')}</Button> };
      case 'fix': return { text: tr(locale, 'nextFix', v(next.task, next.component)), action: <Button size="sm" onClick={() => open(next.component)}>{tr(locale, 'open')}</Button> };
      case 'update': return { text: tr(locale, 'nextUpdate', v(next.task, next.component)), action: <Button size="sm" onClick={() => open(next.component)}>{tr(locale, 'open')}</Button> };
      case 'finish': return { text: tr(locale, 'nextFinish', v(next.task)), action: <Button size="sm" icon={I.check} onClick={() => edit(tr(locale, 'markDone'), w => workflowOps.setDone(w, inst.id, next.task, true))}>{tr(locale, 'markDone')}</Button> };
      case 'complete': return { text: tr(locale, 'complete') };
      default: return null;
    }
  })();

  const onDrop = (taskId: string) => (e: React.DragEvent) => {
    e.preventDefault(); setDropOn(null);
    const id = readComponentDrag(e);
    if (id && comps[id]) edit(tr(locale, 'assign'), w => workflowOps.assign(w, inst.id, [id], taskId));
  };
  const dragOver = (taskId: string) => (e: React.DragEvent) => {
    const types = [...e.dataTransfer.types];
    if (types.includes(DRAG_MIME) || types.includes('text/plain')) { e.preventDefault(); e.dataTransfer.dropEffect = 'link'; if (dropOn !== taskId) setDropOn(taskId); }
  };

  const card = (taskId: string, phone = false) => {
    const t = inst.def.tasks.find(x => x.id === taskId)!;
    const s: TaskStatus | undefined = st[taskId];
    const info = kindInfo(t.kind), cat = categoryToken(info.category);
    const on = sel?.flow === inst.id && sel.task === taskId;
    const soon = !!s?.soon;
    const ts = soon ? { label: { pl: tr('pl', 'soon'), en: tr('en', 'soon') }, glyph: '◌', tone: 'neutral' as const } : s ? TASK_STATE[s.state] : TASK_STATE.empty;
    const shown = s?.components.slice(0, phone ? 6 : 2) ?? [];
    const rest = (s?.components.length ?? 0) - shown.length;
    const createItems: MenuItem[] = [
      // planned placeholder types stay visible but disabled ("(wkrótce)"), after the ready ones
      ...[...t.recommendedTypes].sort((a, b) => Number(isPlannedType(a)) - Number(isPlannedType(b))).map(ty => isPlannedType(ty)
        ? { id: ty, label: `${tr(locale, 'create')}: ${typeName(ty)} ${tr(locale, 'soonSuffix')}`, disabled: true, title: tr(locale, 'soonTip') }
        : { id: ty, label: `${tr(locale, 'create')}: ${typeName(ty)}`, onSelect: () => { createForTask(inst.id, taskId, ty); } }),
      ...(t.recommendedTypes.length ? [{ id: 'sep', label: '', separator: true }] : []),
      { id: 'assign', label: tr(locale, 'assignExisting'), icon: I.link, onSelect: () => select({ flow: inst.id, task: taskId }) },
    ];
    // components of a recommended type made outside the workflow and not assigned to any task yet
    const fits = s && dropOn !== taskId ? unassignedMatches(inst, snap.current!, taskId).filter(lc => s.missingTypes.includes(lc.component.type.id)) : [];
    const pos = layout.pos[taskId];
    const before = inst.def.edges.filter(e => e.to === taskId).map(e => taskName(e.from));
    return (
      <div key={taskId} className={'fl-card' + (on ? ' is-on' : '') + (dropOn === taskId ? ' is-drop' : '') + (phone ? ' fl-card--phone' : '') + (soon ? ' is-soon' : '')} data-task={taskId} data-state={soon ? 'soon' : s?.state ?? 'empty'}
        title={soon ? tr(locale, 'soonTask') : undefined}
        style={phone ? { borderLeftColor: cat.color } : { left: pos?.x, top: pos?.y, width: CW, height: CH, borderLeftColor: cat.color }}
        onDragOver={dragOver(taskId)} onDragLeave={() => setDropOn(d => (d === taskId ? null : d))} onDrop={onDrop(taskId)}>
        <button type="button" className="fl-card__head" aria-pressed={on} onClick={() => select(on ? undefined : { flow: inst.id, task: taskId })}
          aria-label={`${t.name[locale]} – ${info.label[locale]} – ${ts.label[locale]}${s?.components.length ? ` – ${tr(locale, 'components', { n: s.components.length })}` : ''}`}>
          <span className="fl-glyph" style={{ background: cat.tint, color: cat.color }} aria-hidden="true">{info.glyph}</span>
          <span className="fl-card__name">{t.name[locale]}</span>
        </button>
        <div className="fl-card__status">
          <span className={`fl-state fl-state--${ts.tone}`}><span aria-hidden="true">{ts.glyph}</span> {ts.label[locale]}</span>
          {rest > 0 && <button type="button" className="fl-chip fl-chip--more" onClick={() => select({ flow: inst.id, task: taskId })} aria-label={`+${rest}: ${t.name[locale]}`}>+{rest}</button>}
          {phone && before.length > 0 && <span className="ds-hint">{tr(locale, 'after')}: {before.join(', ')}</span>}
        </div>
        <div className="fl-card__chips">
          {shown.map(id => (
            <button key={id} type="button" className="fl-chip" draggable onDragStart={e => setComponentDrag(e, id)} onClick={() => open(id)} title={compName(id)} data-chip={id}>
              <TypeIcon typeId={comps[id].component.type.id} size={14} /><span>{compName(id)}</span>
            </button>
          ))}
          {fits.length > 0 && (
            <button type="button" className="fl-card__match" data-match={fits[0].component.id}
              title={tr(locale, 'matchAssign', { c: fits[0].component.name, task: t.name[locale] })}
              aria-label={tr(locale, 'matchAssign', { c: fits[0].component.name, task: t.name[locale] })}
              onClick={() => edit(tr(locale, 'assign'), w => workflowOps.assign(w, inst.id, [fits[0].component.id], taskId))}>
              {tr(locale, 'matchHint', { list: fits.slice(0, 2).map(f => f.component.name).join(', ') + (fits.length > 2 ? ` +${fits.length - 2}` : '') })}
            </button>
          )}
          {!shown.length && !fits.length && dropOn !== taskId && <span className="fl-card__hint">{t.recommendedTypes.slice(0, 2).map(typeName).join(', ') || info.label[locale]}</span>}
          {dropOn === taskId && <span className="fl-card__hint">{tr(locale, 'dropHere')}</span>}
        </div>
        <div className="fl-card__add">
          <Menu size="sm" icon={I.create} label={`${tr(locale, 'createFor')}: ${t.name[locale]}`} items={createItems} />
        </div>
      </div>
    );
  };

  const order = topoOrder(inst.def);
  const selTask = sel?.flow === inst.id ? inst.def.tasks.find(t => t.id === sel.task) : undefined;
  const flowSelector = (wf as WorkflowSettings).flows.length > 1
    ? <Select label={tr(locale, 'flow')} hideLabel value={inst.id} onChange={v => { setViewFlow(v); select(undefined); }} options={wf.flows.map(f => ({ value: f.id, label: f.def.name[locale] }))} />
    : <strong className="fl-title">{inst.def.name[locale]}</strong>;

  return (
    <section className={'fl-view' + (collapsed ? ' is-collapsed' : '') + (isPhone ? ' is-phone' : '')} aria-label={`${tr(locale, 'flow')}: ${inst.def.name[locale]}`}>
      <div className="fl-toolbar">
        <span className="ds-caps fl-label">{tr(locale, 'flow')}</span>
        {flowSelector}
        <span className="ds-hint">{tr(locale, 'taskCount', { n: inst.def.tasks.length })}</span>
        <span className="ds-grow" />
        {!collapsed && <Menu label={tr(locale, 'addTask')} items={addTaskItems} trigger={({ toggle, ref, open: o }) => (
          <button ref={ref} type="button" className="ds-btn ds-btn--secondary ds-btn--sm" aria-haspopup="menu" aria-expanded={o} aria-label={tr(locale, 'addTask')} data-add-task onClick={toggle}>
            <Icon d={I.create} size={16} />{!isPhone && <span className="ds-btn__label">{tr(locale, 'addTask')}</span>}</button>)} />}
        <Menu size="sm" label={tr(locale, 'more')} items={moreItems} />
        <IconButton size="sm" icon={collapsed ? I.chevronRight : I.chevronDown} label={collapsed ? tr(locale, 'expand') : tr(locale, 'collapse')} aria-expanded={!collapsed} onClick={() => setColl(!collapsed)} />
      </div>
      {!collapsed && <>
        {nextLine && inst.def.tasks.length > 0 && (
          <div className="fl-next" role="status"><span className="ds-caps">{tr(locale, 'next')}:</span> <span className="ds-grow">{nextLine.text}</span>{nextLine.action}</div>
        )}
        {!inst.def.tasks.length ? <Banner tone="accent" glyph="i">{tr(locale, 'emptyFlow')}</Banner> : (
          <div className="fl-body">
            {isPhone ? (
              <ol className="fl-list">{order.map(id => <li key={id}>{card(id, true)}</li>)}</ol>
            ) : (
              <div className="fl-lane" role="group" aria-label={tr(locale, 'tasks')}>
                <div className="fl-lane__inner" style={{ width: layout.w + 8, height: layout.h + 8 }}>
                  <svg className="fl-arrows" width={layout.w + 8} height={layout.h + 8} aria-hidden="true" focusable="false">
                    <defs><marker id="fl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--ink-3)" /></marker></defs>
                    {inst.def.edges.map(e => {
                      const a = layout.pos[e.from], b = layout.pos[e.to];
                      if (!a || !b) return null;
                      const x1 = a.x + CW, y1 = a.y + CH / 2, x2 = b.x - 2, y2 = b.y + CH / 2, mx = (x1 + x2) / 2;
                      const hi = sel?.flow === inst.id && (sel.task === e.from || sel.task === e.to);
                      return <path key={e.from + '>' + e.to} d={b.x > a.x ? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}` : `M${a.x + CW / 2},${a.y + CH} L${b.x + CW / 2},${b.y - 2}`}
                        fill="none" stroke={hi ? 'var(--accent)' : 'var(--ink-3)'} strokeWidth={hi ? 2 : 1.25} strokeDasharray="5 4" markerEnd="url(#fl-arrow)" />;
                    })}
                  </svg>
                  {order.map(id => card(id))}
                </div>
              </div>
            )}
            {showPanel && selTask && !isPhone && (
              <aside className="fl-side"><TaskPanel flowId={inst.id} taskId={selTask.id} onClose={() => select(undefined)} onOpenComponent={onOpenComponent} /></aside>
            )}
          </div>
        )}
        {selTask && <p className="ds-hint fl-filterhint">{tr(locale, 'filterHint', { task: selTask.name[locale] })} <button type="button" className="sh-link" onClick={() => select(undefined)}>{tr(locale, 'clear')}</button></p>}
      </>}
      {showPanel && isPhone && selTask && (
        <Sheet open side="bottom" title={selTask.name[locale]} onClose={() => select(undefined)} closeLabel={tr(locale, 'close')}>
          <TaskPanel flowId={inst.id} taskId={selTask.id} onOpenComponent={onOpenComponent} />
        </Sheet>
      )}
      {dialogs}
    </section>
  );
}

// ---------- connections-canvas overlay ----------
export interface CanvasTaskGroup { flow: string; task: string; name: string; color: string; tint: string; glyph: string; state: TaskStatus['state']; components: ComponentId[] }

/** Task groups of a flow for drawing coloured hulls / badges around nodes on the connections canvas. */
export function canvasTaskGroups(wf: WorkflowSettings, statuses: Record<string, Record<string, TaskStatus>>, locale: Locale, flowId?: string): CanvasTaskGroup[] {
  const inst = wf.flows.find(f => f.id === (flowId ?? wf.active)) ?? wf.flows[0];
  if (!inst) return [];
  return topoOrder(inst.def).map(id => {
    const t = inst.def.tasks.find(x => x.id === id)!;
    const info = kindInfo(t.kind), cat = categoryToken(info.category);
    const s = statuses[inst.id]?.[id];
    return { flow: inst.id, task: id, name: t.name[locale], color: cat.color, tint: cat.tint, glyph: info.glyph, state: s?.state ?? 'empty', components: s?.components ?? [] };
  });
}

/**
 * Floating legend for the connections canvas: the active flow's tasks as coloured rows. Hover / focus / click a task to
 * highlight its components (`onHighlight(ids)`; the canvas dims the rest), drop a canvas node on a row to assign.
 */
export function WorkflowCanvasOverlay({ onHighlight, onAssigned }: { onHighlight?(ids: ComponentId[] | null): void; onAssigned?(): void }) {
  const { locale: loc } = useShell();
  const locale = loc as Locale;
  const { wf, statuses, edit } = useWorkflows();
  const [pinned, setPinned] = useState<string | null>(null);
  const groups = canvasTaskGroups(wf, statuses, locale);
  if (!groups.length) return null;
  const flow = groups[0].flow;
  return (
    <aside className="fl-overlay" aria-label={tr(locale, 'onCanvas')}>
      <p className="ds-caps fl-nomargin">{wf.flows.find(f => f.id === flow)?.def.name[locale]}</p>
      <ul>
        {groups.map(g => {
          const ts = TASK_STATE[g.state];
          return (
            <li key={g.task}>
              <button type="button" aria-pressed={pinned === g.task} className={'fl-overlay__row' + (pinned === g.task ? ' is-on' : '')}
                onMouseEnter={() => !pinned && onHighlight?.(g.components)} onMouseLeave={() => !pinned && onHighlight?.(null)}
                onFocus={() => !pinned && onHighlight?.(g.components)} onBlur={() => !pinned && onHighlight?.(null)}
                onClick={() => { const on = pinned === g.task; setPinned(on ? null : g.task); onHighlight?.(on ? null : g.components); }}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); const id = readComponentDrag(e); if (id && edit(tr(locale, 'assign'), w => workflowOps.assign(w, flow, [id], g.task))) onAssigned?.(); }}>
                <span className="fl-swatch" style={{ background: g.color }} aria-hidden="true" />
                <span className="ds-grow">{g.name}</span>
                <Pill tone={ts.tone} glyph={ts.glyph}>{g.components.length}</Pill>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
