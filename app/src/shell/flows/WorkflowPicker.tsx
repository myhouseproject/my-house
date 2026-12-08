// Workflow picker (Fabric: "Select a task flow" with predesigned flows): cards grouped by theme, each with a lane
// preview; "Bez przepływu" is always the first and default choice. Also the dialogs that use it: adding a workflow
// to the open workspace (new / replace / append, import from file) and "Nowy obszar roboczy → wybierz przepływ pracy".
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, Input, Segmented, Select, categoryToken, useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import {
  WORKFLOWS, WORKFLOW_GROUPS, importWorkflow, kindInfo, taskColumns, topoOrder, type WorkflowDefinition,
} from '../../flows';
import { createWorkspaceWithFlow, tr, useWorkflows, type Locale } from './useWorkflows';
import './flows.css';

/** Mini lane preview of a flow; each bar names its task on hover (SVG title). The card's task line carries the meaning. */
export function FlowPreview({ def, width = 220, height = 64, locale = 'pl' }: { def: Pick<WorkflowDefinition, 'tasks' | 'edges'>; width?: number; height?: number; locale?: Locale }) {
  const col = taskColumns(def);
  const cols = Math.max(1, ...Object.values(col).map(c => c + 1));
  const rows: Record<number, string[]> = {};
  for (const t of def.tasks) (rows[col[t.id]] ??= []).push(t.id);
  const maxRows = Math.max(1, ...Object.values(rows).map(r => r.length));
  const cw = width / cols, rh = height / maxRows;
  const pos: Record<string, { x: number; y: number }> = {};
  for (const [c, ids] of Object.entries(rows)) ids.forEach((id, i) => { pos[id] = { x: Number(c) * cw + 3, y: i * rh + (height - ids.length * rh) / 2 + 2 }; });
  const w = Math.max(6, cw - 10), h = Math.max(4, Math.min(14, rh - 4));
  return (
    <svg className="fl-preview" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
      {def.edges.map(e => { const a = pos[e.from], b = pos[e.to]; return a && b ? <line key={e.from + e.to} x1={a.x + w} y1={a.y + h / 2} x2={b.x} y2={b.y + h / 2} stroke="var(--line-strong)" strokeWidth={1.5} /> : null; })}
      {def.tasks.map(t => { const p = pos[t.id]; return p ? <rect key={t.id} x={p.x} y={p.y} width={w} height={h} rx={3} fill={categoryToken(kindInfo(t.kind).category).color} opacity={0.85} data-task={t.id}><title>{t.name[locale]}</title></rect> : null; })}
    </svg>
  );
}

/** Task names of a flow in suggested order as tiny chips (what the preview bars are); long flows end with "+N". */
export function TaskChips({ def, locale, max = 6 }: { def: Pick<WorkflowDefinition, 'tasks' | 'edges'>; locale: Locale; max?: number }) {
  const names = topoOrder(def).map(id => def.tasks.find(t => t.id === id)!).map(t => ({ id: t.id, name: t.name[locale], color: categoryToken(kindInfo(t.kind).category).color }));
  const shown = names.slice(0, max), rest = names.length - shown.length;
  return (
    <span className="fl-pick__tasks" title={names.map(n => n.name).join(' → ')}>
      <span className="ds-sr">{tr(locale, 'tasks')}: </span>
      {shown.map(n => <span key={n.id} className="fl-taskchip"><span className="fl-taskchip__dot" style={{ background: n.color }} aria-hidden="true" />{n.name}</span>)}
      {rest > 0 && <span className="fl-taskchip fl-taskchip--more">+{rest}</span>}
    </span>
  );
}

export interface WorkflowPickerProps {
  /** Selected library flow id; null = "Bez przepływu". */
  value: string | null;
  onChange(id: string | null): void;
  /** Show the "Bez przepływu" card (default true). */
  allowNone?: boolean;
  /** Extra definitions (e.g. imported) shown in the "Własny" group. */
  extra?: WorkflowDefinition[];
}

export function WorkflowPicker({ value, onChange, allowNone = true, extra = [] }: WorkflowPickerProps) {
  const { locale } = useShell();
  const all = useMemo(() => [...WORKFLOWS, ...extra], [extra]);
  const ref = useRef<HTMLDivElement>(null);
  const options: (string | null)[] = [...(allowNone ? [null] : []), ...all.map(w => w.id)];
  const onKey = (e: React.KeyboardEvent) => {
    const i = options.indexOf(value);
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + options.length) % options.length;
    if (n < 0) return;
    e.preventDefault(); onChange(options[n]);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus());
  };
  const card = (id: string | null, title: string, lead: string, def?: WorkflowDefinition) => {
    const on = value === id;
    return (
      <button key={id ?? '__none'} type="button" role="radio" aria-checked={on} tabIndex={on || (value === undefined && id === null) ? 0 : -1}
        className={'fl-pick' + (on ? ' is-on' : '')} data-flow={id ?? 'none'} onClick={() => onChange(id)}>
        <span className="fl-pick__title">{title}</span>
        <span className="fl-pick__lead">{lead}</span>
        {def && def.tasks.length > 0 && <>
          <FlowPreview def={def} locale={locale as Locale} />
          <TaskChips def={def} locale={locale as Locale} />
          <span className="fl-pick__meta">{tr(locale, 'taskCount', { n: def.tasks.length })}</span>
        </>}
      </button>
    );
  };
  const groups = WORKFLOW_GROUPS.map(g => ({ g, items: all.filter(w => (w.group ?? 'custom') === g.id) })).filter(x => x.items.length);
  return (
    <div ref={ref} className="fl-picker" role="radiogroup" aria-label={tr(locale, 'choose')} onKeyDown={onKey}>
      {allowNone && <div className="fl-picker__grid">{card(null, tr(locale, 'none'), tr(locale, 'noneLead'))}</div>}
      {groups.map(({ g, items }) => (
        <section key={g.id} className="fl-picker__group" aria-label={g.label[locale]}>
          <h3 className="ds-caps">{g.label[locale]}</h3>
          <div className="fl-picker__grid">{items.map(w => card(w.id, w.name[locale], w.description[locale], w))}</div>
        </section>
      ))}
    </div>
  );
}

/** Read a picked file as a workflow definition (YAML or JSON). */
export async function readWorkflowFile(file: File): Promise<WorkflowDefinition> {
  return importWorkflow(await file.text());
}

/** Dialog: add a workflow to the open workspace (as new / replace current / append to current), or import one. */
export function WorkflowPickerDialog({ open, onClose, onAdded }: { open: boolean; onClose(): void; onAdded?(flowId: string): void }) {
  const { locale } = useShell();
  const toast = useToast();
  const { wf, applyFlow } = useWorkflows();
  const [sel, setSel] = useState<string | null>('projekt-wnetrz');
  const [mode, setMode] = useState<'new' | 'replace' | 'append'>('new');
  const [extra, setExtra] = useState<WorkflowDefinition[]>([]);
  const [starters, setStarters] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setMode('new'); setStarters(false); } }, [open]);
  const def = [...WORKFLOWS, ...extra].find(w => w.id === sel);
  const confirm = () => {
    if (!def) return;
    const plan = applyFlow(def, { mode, into: mode === 'new' ? undefined : wf.active, starters: starters && !!def.starters?.length });
    if (plan) { onAdded?.(plan.flowId); onClose(); }
  };
  return (
    <Dialog open={open} onClose={onClose} width={960} title={tr(locale, 'add')} closeLabel={tr(locale, 'close')} subtitle={tr(locale, 'optional')}
      footer={<>
        <Button onClick={() => fileRef.current?.click()}>{tr(locale, 'import')}</Button>
        <span className="ds-grow" />
        <Button onClick={onClose}>{tr(locale, 'cancel')}</Button>
        <Button variant="primary" disabled={!def} onClick={confirm}>{tr(locale, 'add')}</Button>
      </>}>
      <input ref={fileRef} type="file" accept=".yaml,.yml,.json,application/json,text/yaml" hidden data-testid="flow-import" onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        try {
          const d = await readWorkflowFile(f);
          const id = WORKFLOWS.some(w => w.id === d.id) ? `${d.id}-import` : d.id;
          setExtra(x => [...x.filter(y => y.id !== id), { ...d, id, group: 'custom' }]); setSel(id);
          toast({ text: `${tr(locale, 'imported')}: ${d.name[locale]}`, tone: 'success' });
        } catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
      }} />
      <div className="fl-dialogbody">
        {wf.flows.length > 0 && (
          <Segmented<'new' | 'replace' | 'append'> label={tr(locale, 'flow')} value={mode} onChange={setMode}
            options={[{ value: 'new', label: tr(locale, 'asNew') }, { value: 'replace', label: tr(locale, 'replace') }, { value: 'append', label: tr(locale, 'append') }]} />
        )}
        {def?.starters?.length ? <label className="fl-check"><input type="checkbox" checked={starters} onChange={e => setStarters(e.target.checked)} /> {tr(locale, 'starters')} ({def.starters.length})</label> : null}
        <WorkflowPicker value={sel} onChange={setSel} allowNone={false} extra={extra} />
      </div>
    </Dialog>
  );
}

/**
 * "Nowy obszar roboczy" with an optional workflow step. Default: "Bez przepływu". A drop-in replacement for the shell's
 * NewWorkspaceDialog (F mounts it): same name/kind fields, plus the picker and the starter-components checkbox.
 */
export function NewWorkspaceFlowDialog({ open, onClose, initialFlow = null }: { open: boolean; onClose(): void; initialFlow?: string | null }) {
  const { locale, runtime, registry, navigate } = useShell();
  const toast = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'house' | 'library' | 'sandbox'>('house');
  const [flow, setFlow] = useState<string | null>(initialFlow);
  const [starters, setStarters] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(''); setKind('house'); setFlow(initialFlow); setStarters(true); } }, [open, initialFlow]);
  const def = flow ? WORKFLOWS.find(w => w.id === flow) ?? null : null;
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const r = await createWorkspaceWithFlow(runtime, registry, { name: name.trim(), kind, flow: def, starters: starters && !!def?.starters?.length, locale: locale as Locale });
      onClose(); navigate(R.ws(r.ws));
    } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} width={960} title={tr(locale, 'newWorkspace')} closeLabel={tr(locale, 'close')}
      footer={<><Button onClick={onClose}>{tr(locale, 'cancel')}</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create} data-testid="ws-create">{tr(locale, 'createWs')}</Button></>}>
      <form className="fl-dialogbody" onSubmit={e => { e.preventDefault(); void create(); }}>
        <div className="fl-row">
          <Input label={tr(locale, 'wsName')} value={name} onChange={e => setName(e.target.value)} data-autofocus placeholder="Dom – …" />
          <Select label={locale === 'pl' ? 'Rodzaj' : 'Kind'} value={kind} onChange={v => setKind(v as 'house')} options={[
            { value: 'house', label: locale === 'pl' ? 'Dom' : 'House' }, { value: 'library', label: locale === 'pl' ? 'Biblioteka' : 'Library' }, { value: 'sandbox', label: locale === 'pl' ? 'Brudnopis' : 'Sandbox' }]} />
        </div>
        <h3 className="ds-h3">{tr(locale, 'choose')} <span className="ds-hint">({locale === 'pl' ? 'opcjonalnie' : 'optional'})</span></h3>
        <p className="ds-hint fl-nomargin">{tr(locale, 'optional')}</p>
        {def?.starters?.length ? <label className="fl-check"><input type="checkbox" checked={starters} onChange={e => setStarters(e.target.checked)} /> {tr(locale, 'starters')} ({def.starters.length})</label> : null}
        <WorkflowPicker value={flow} onChange={setFlow} />
      </form>
    </Dialog>
  );
}
