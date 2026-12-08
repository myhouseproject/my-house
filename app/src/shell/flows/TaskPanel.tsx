// Task panel (Fabric: the task-flow side pane with task details): edit the task, create recommended components,
// assign / unassign components (the non-drag alternative to dropping on a card), arrows, done flag, delete.
import { useEffect, useState } from 'react';
import type { ComponentId } from '../../core/model';
import { Button, I, IconButton, Input, Pill, Select, StatusPill, categoryToken, type MenuItem } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { TypeIcon } from '../common';
import { R } from '../router';
import { TASK_KINDS, TASK_STATE, checkLabel, kindInfo, workflowOps, type TaskKind } from '../../flows';
import { tr, useWorkflows } from './useWorkflows';
import './flows.css';

export interface TaskPanelProps {
  flowId: string;
  taskId: string;
  onClose?(): void;
  onOpenComponent?(id: ComponentId): void;
}

export function TaskPanel({ flowId, taskId, onClose, onOpenComponent }: TaskPanelProps) {
  const { locale, snap, registry, navigate, typeName } = useShell();
  const { wf, statuses, edit, createForTask } = useWorkflows();
  const inst = wf.flows.find(f => f.id === flowId);
  const task = inst?.def.tasks.find(t => t.id === taskId);
  const [name, setName] = useState(task?.name[locale] ?? '');
  const [desc, setDesc] = useState(task?.description[locale] ?? '');
  const [pick, setPick] = useState('');
  const [arrowTo, setArrowTo] = useState('');
  useEffect(() => { setName(task?.name[locale] ?? ''); setDesc(task?.description[locale] ?? ''); }, [task?.id, task?.name, task?.description, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!inst || !task || !snap.current) return null;
  const st = statuses[flowId]?.[taskId];
  const info = kindInfo(task.kind);
  const cat = categoryToken(info.category);
  const comps = snap.current.components;
  const open = (id: string) => (onOpenComponent ? onOpenComponent(id) : navigate(R.component(snap.current!.workspace.id, id)));
  const live = Object.values(comps).filter(c => !c.component.lifecycle.deleted);
  const unassignedHere = live.filter(c => inst.assignments[c.component.id] !== taskId)
    .sort((a, b) => Number(task.recommendedTypes.includes(b.component.type.id)) - Number(task.recommendedTypes.includes(a.component.type.id)) || a.component.name.localeCompare(b.component.name, locale));
  const tName = (id: string) => inst.def.tasks.find(t => t.id === id)?.name[locale] ?? id;
  const before = inst.def.edges.filter(e => e.to === taskId).map(e => e.from);
  const after = inst.def.edges.filter(e => e.from === taskId).map(e => e.to);
  const saveName = () => { const v = name.trim(); if (v && v !== task.name[locale]) edit(tr(locale, 'rename'), w => workflowOps.updateTask(w, flowId, taskId, { name: { ...task.name, [locale]: v, ...(task.name.pl === task.name.en ? { pl: v, en: v } : {}) } })); else setName(task.name[locale]); };
  const saveDesc = () => { if (desc !== task.description[locale]) edit(tr(locale, 'description'), w => workflowOps.updateTask(w, flowId, taskId, { description: { ...task.description, [locale]: desc } })); };
  const ts = st ? TASK_STATE[st.state] : undefined;
  return (
    <div className="fl-panel" role="region" aria-label={`${tr(locale, 'task')}: ${task.name[locale]}`}>
      <div className="fl-panel__head" style={{ borderTopColor: cat.color }}>
        <span className="fl-glyph" style={{ background: cat.tint, color: cat.color }} aria-hidden="true">{info.glyph}</span>
        <div className="ds-grow">
          <p className="ds-caps fl-nomargin">{info.label[locale]}</p>
          <h2 className="ds-h3 fl-nomargin">{task.name[locale]}</h2>
        </div>
        {onClose && <IconButton icon={I.close} label={tr(locale, 'close')} onClick={onClose} />}
      </div>
      {ts && <div className="fl-row"><Pill tone={ts.tone} glyph={ts.glyph}>{ts.label[locale]}</Pill>
        {st!.markedDone && st!.state !== 'done' && <span className="ds-hint">{locale === 'pl' ? 'było oznaczone jako gotowe' : 'was marked done'}</span>}</div>}

      <section className="fl-panel__sec">
        <h3 className="ds-caps">{tr(locale, 'recommended')}</h3>
        <ul className="fl-reclist">
          {task.recommendedTypes.map(ty => {
            const m = registry.get(ty)?.manifest;
            const has = st && !st.missingTypes.includes(ty);
            return (
              <li key={ty}>
                <TypeIcon typeId={ty} tinted size={20} />
                <span className="ds-grow">{typeName(ty)}{m?.maturity === 'planned' && <span className="ds-hint"> {tr(locale, 'soonSuffix')}</span>}</span>
                {has && <span className="fl-ok" aria-label={locale === 'pl' ? 'jest' : 'present'}>✓</span>}
                <Button size="sm" icon={I.create} data-create-type={ty} disabled={m?.maturity === 'planned'} title={m?.maturity === 'planned' ? tr(locale, 'soonTip') : undefined} onClick={() => createForTask(flowId, taskId, ty)}>{tr(locale, 'create')}</Button>
              </li>
            );
          })}
          {!task.recommendedTypes.length && <li className="ds-hint">{locale === 'pl' ? 'Dowolne typy składników.' : 'Any component types.'}</li>}
        </ul>
      </section>

      <section className="fl-panel__sec">
        <h3 className="ds-caps">{tr(locale, 'assigned')} ({st?.components.length ?? 0})</h3>
        {st?.components.length ? (
          <ul className="fl-assigned">
            {st.components.map(id => {
              const lc = comps[id];
              return (
                <li key={id}>
                  <TypeIcon typeId={lc.component.type.id} size={20} />
                  <button type="button" className="sh-link ds-grow fl-left" onClick={() => open(id)}>{lc.component.name}</button>
                  <StatusPill compact locale={locale} freshness={snap.statuses[id]?.freshness} />
                  <IconButton size="sm" icon={I.unplug} label={`${tr(locale, 'unassign')}: ${lc.component.name}`} onClick={() => edit(tr(locale, 'unassign'), w => workflowOps.assign(w, flowId, [id], null))} />
                </li>
              );
            })}
          </ul>
        ) : <p className="ds-hint fl-nomargin">{tr(locale, 'noAssigned')}</p>}
        {unassignedHere.length > 0 && (
          <div className="fl-row fl-row--end">
            <Select label={tr(locale, 'assignExisting')} value={pick} onChange={setPick} placeholder="—"
              options={unassignedHere.map(c => {
                const other = inst.assignments[c.component.id];
                return { value: c.component.id, label: `${c.component.name} · ${typeName(c.component.type.id)}${other ? ` (${tName(other)})` : ''}` };
              })} />
            <Button disabled={!pick} onClick={() => { if (edit(tr(locale, 'assign'), w => workflowOps.assign(w, flowId, [pick], taskId))) setPick(''); }}>{tr(locale, 'assign')}</Button>
          </div>
        )}
      </section>

      {(task.deliverables.length > 0 || (task.checks?.length ?? 0) > 0) && (
        <section className="fl-panel__sec">
          {task.deliverables.length > 0 && <><h3 className="ds-caps">{tr(locale, 'deliverables')}</h3><ul className="fl-bullets">{task.deliverables.map((d, i) => <li key={i}>{d[locale]}</li>)}</ul></>}
          {(task.checks?.length ?? 0) > 0 && <><h3 className="ds-caps">{tr(locale, 'checks')}</h3><div className="fl-row">{task.checks!.map(c => <Pill key={c}>{checkLabel(c, locale)}</Pill>)}</div></>}
        </section>
      )}

      <section className="fl-panel__sec">
        <Input label={tr(locale, 'name')} value={name} onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') saveName(); }} />
        <label className="ds-field"><span className="ds-label">{tr(locale, 'description')}</span>
          <textarea className="fl-textarea" rows={3} value={desc} onChange={e => setDesc(e.target.value)} onBlur={saveDesc} /></label>
        <Select label={tr(locale, 'kind')} value={task.kind} onChange={v => edit(tr(locale, 'kind'), w => workflowOps.updateTask(w, flowId, taskId, { kind: v as TaskKind }))}
          options={TASK_KINDS.map(k => ({ value: k.id, label: `${k.glyph} ${k.label[locale]}` }))} />
      </section>

      <section className="fl-panel__sec">
        <h3 className="ds-caps">{tr(locale, 'arrows')}</h3>
        {before.length > 0 && <p className="fl-nomargin">{tr(locale, 'after')}: {before.map(b => (
          <Pill key={b} onRemove={() => edit(tr(locale, 'arrows'), w => workflowOps.disconnect(w, flowId, b, taskId))} removeLabel={`${locale === 'pl' ? 'Usuń strzałkę' : 'Remove arrow'} ${tName(b)} → ${task.name[locale]}`}>{tName(b)}</Pill>))}</p>}
        {after.length > 0 && <p className="fl-nomargin">{tr(locale, 'before')}: {after.map(a => (
          <Pill key={a} onRemove={() => edit(tr(locale, 'arrows'), w => workflowOps.disconnect(w, flowId, taskId, a))} removeLabel={`${locale === 'pl' ? 'Usuń strzałkę' : 'Remove arrow'} ${task.name[locale]} → ${tName(a)}`}>{tName(a)}</Pill>))}</p>}
        <div className="fl-row fl-row--end">
          <Select label={tr(locale, 'connectTo')} value={arrowTo} onChange={setArrowTo} placeholder="—"
            options={inst.def.tasks.filter(t => t.id !== taskId && !after.includes(t.id)).map(t => ({ value: t.id, label: t.name[locale] }))} />
          <Button disabled={!arrowTo} onClick={() => { if (edit(tr(locale, 'arrows'), w => workflowOps.connect(w, flowId, taskId, arrowTo))) setArrowTo(''); }}>{locale === 'pl' ? 'Dodaj' : 'Add'}</Button>
        </div>
      </section>

      <div className="fl-row fl-panel__foot">
        <Button icon={I.check} onClick={() => edit(st?.markedDone ? tr(locale, 'unmarkDone') : tr(locale, 'markDone'), w => workflowOps.setDone(w, flowId, taskId, !st?.markedDone))}>
          {st?.markedDone ? tr(locale, 'unmarkDone') : tr(locale, 'markDone')}</Button>
        <span className="ds-grow" />
        <Button variant="danger" icon={I.trash} title={tr(locale, 'deleteTaskHint')} onClick={() => { if (edit(tr(locale, 'deleteTask'), w => workflowOps.removeTask(w, flowId, taskId))) onClose?.(); }}>{tr(locale, 'deleteTask')}</Button>
      </div>
      <p className="ds-hint fl-nomargin">{tr(locale, 'deleteTaskHint')}</p>
    </div>
  );
}

/**
 * Menu items for a component row (⋯ → "Przypisz do zadania"): the keyboard / non-drag way to assign from the list.
 * Returns [] when the workspace has no workflow.
 */
export function useTaskAssignItems(): (id: ComponentId) => MenuItem[] {
  const { locale } = useShell();
  const { wf, edit } = useWorkflows();
  const inst = wf.flows.find(f => f.id === wf.active) ?? wf.flows[0];
  return (id: ComponentId) => {
    if (!inst) return [];
    const cur = inst.assignments[id];
    return [
      { id: 'flow-sep', label: '', separator: true },
      ...inst.def.tasks.map(t => ({ id: `flow-${t.id}`, label: `${tr(locale, 'assign')}: ${t.name[locale]}`, icon: cur === t.id ? I.check : undefined, disabled: cur === t.id,
        onSelect: () => { edit(tr(locale, 'assign'), w => workflowOps.assign(w, inst.id, [id], t.id)); } })),
      ...(cur ? [{ id: 'flow-unassign', label: tr(locale, 'unassign'), icon: I.unplug, onSelect: () => { edit(tr(locale, 'unassign'), w => workflowOps.assign(w, inst.id, [id], null)); } }] : []),
    ];
  };
}

